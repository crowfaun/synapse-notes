import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { BookMarked, ChevronLeft, ChevronRight, Copy, FileText, Highlighter, ImagePlus, Loader2, PanelRightClose, Plus, Quote, Search, SquareDashedMousePointer, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { PdfAnchor, PdfRect, Reference, Tile } from '../lib/types';
import { useStore, getSettings } from '../store/store';
import { buildImageExcerpt, buildTextExcerpt, pdfAnchorLabel, pdfDisplayTitle, pdfMetadataToReference, pdfReference } from '../lib/pdf';
import { plainCitation } from '../lib/citationStyles';
import { formatOne } from '../lib/citations';
import { ReferenceModal } from './ReferenceForm';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfMode = 'page' | 'tile' | 'split';

interface Props {
  /** Vault-relative path of the PDF. */
  path: string;
  mode: PdfMode;
  /** Start page (1-based). */
  initialPage?: number;
  /** A region to flash on the start page (excerpt link-back). */
  highlight?: PdfRect;
  /** Bump to re-apply `initialPage` / `highlight` (same-PDF jumps). */
  gotoNonce?: number;
  /** Tile persistence (tile mode). */
  tilePageId?: string;
  tileId?: string;
  tile?: Tile;
  /** Split mode: close the pane. */
  onClose?: () => void;
}

/** Asset base for pdf.js CMaps / standard fonts / wasm (shipped in public/pdfjs). */
function assetUrl(file: string): string {
  try {
    return new URL(`pdfjs/${file}`, document.baseURI).href;
  } catch {
    return `pdfjs/${file}`;
  }
}

const PDF_OPTIONS = {
  cMapUrl: assetUrl('cmaps/'),
  cMapPacked: true,
  standardFontDataUrl: assetUrl('standard_fonts/'),
  wasmUrl: assetUrl('wasm/'),
};

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;

type Reader = (offset: number, length: number) => Promise<Uint8Array | null>;

interface DocEntry {
  promise: Promise<PDFDocumentProxy>;
  doc?: PDFDocumentProxy;
}

/** One pdf.js document per path per session, so tiles / split / page views share the parsed file. */
const docCache = new Map<string, { promise: Promise<PDFDocumentProxy> }>();

function loadDoc(path: string, read: (p: string) => { length: number; read: Reader; bytes?: Uint8Array } | null): DocEntry {
  const cached = docCache.get(path);
  if (cached) return cached;
  const reader = read(path);
  let promise: Promise<PDFDocumentProxy>;
  if (!reader) {
    promise = Promise.reject(new Error(`The PDF “${path}” isn’t stored in this vault. Re-add the file to open it.`));
  } else {
    promise = pdfjsLib.getDocument({ ...PDF_OPTIONS, data: reader.bytes ?? undefined, range: reader.bytes ? undefined : (new PdfRangeTransport(reader.length, reader.read) as unknown as pdfjsLib.PDFDataRangeTransport) }).promise;
  }
  // A failed load should be retryable (e.g. the vault was reconnected).
  promise.catch(() => {
    if (docCache.get(path)?.promise === promise) docCache.delete(path);
  });
  const entry = { promise };
  docCache.set(path, entry);
  return entry;
}

/** Range transport that pulls bytes through a reader on demand. */
class PdfRangeTransport extends pdfjsLib.PDFDataRangeTransport {
  private readonly read: Reader;
  private aborted = false;

  constructor(length: number, read: Reader) {
      super(length, null, false);
    this.read = read;
  }

  override requestDataRange(begin: number, end: number): void {
    const want = Math.max(1, end - begin);
    void this.read(begin, want).then(
      (bytes) => {
        if (this.aborted) return;
        try {
          this.onDataRange(begin, bytes ?? new Uint8Array(0));
        } catch {
          // Listener already detached.
        }
      },
      () => {
        if (this.aborted) return;
        try {
          this.onDataRange(begin, new Uint8Array(0));
        } catch {
          // ignore
        }
      },
    );
  }

  override abort(): void {
    this.aborted = true;
  }
}

/** Free spot for a new excerpt tile: right of everything currently on the page. */
function nextExcerptSpot(page: { tiles: Tile[] } | undefined): { x: number; y: number } {
  const tiles = page?.tiles ?? [];
  if (!tiles.length) return { x: 40, y: 40 };
  const main = tiles.find((t) => t.id === 'main');
  const right = Math.max(...tiles.map((t) => t.x + t.w));
  const top = main?.y ?? Math.min(...tiles.map((t) => t.y));
  return { x: Math.round(right + 24), y: Math.round(top) };
}

/** Selected text inside the PDF text layer (null when the selection is outside it). */
function selectionText(root: HTMLElement | null): string | null {
  if (!root) return null;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  const text = sel
    .toString()
    .replace(/\u00ad/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length >= 2 ? text : null;
}

export function PdfViewer({ path, mode, initialPage, highlight, gotoNonce, tilePageId, tileId, tile, onClose }: Props) {
  const ws = useStore((s) => s.ws);
  const activePageId = useStore((s) => s.activePageId);
  const readPdfBytes = useStore((s) => s.readPdfBytes);
  const updatePdf = useStore((s) => s.updatePdf);
  const addPdfExcerpt = useStore((s) => s.addPdfExcerpt);
  const addAttachment = useStore((s) => s.addAttachment);
  const assignPdfReference = useStore((s) => s.assignPdfReference);
  const addReference = useStore((s) => s.addReference);
  const pushToast = useStore((s) => s.pushToast);
  const settings = getSettings(ws.settings);
  const refDoc = ws.pdfs?.find((d) => d.path === path);
  const reference = pdfReference(refDoc, ws.references);
  const docName = refDoc ? pdfDisplayTitle(refDoc) : (path.split('/').pop() ?? 'PDF').replace(/\.pdf$/i, '');

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(() => Math.max(1, initialPage ?? tile?.pdfPage ?? refDoc?.lastPage ?? 1));
  const [zoom, setZoom] = useState(() => tile?.pdfZoom ?? 1);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageInput, setPageInput] = useState(String(pageNum));
  const [fitScale, setFitScale] = useState(0.9);
  const [pageSize, setPageSize] = useState<{ w: number; h: number } | null>(null);
  const [flash, setFlash] = useState<PdfRect | null>(null);
  const [tool, setTool] = useState<'select' | 'snip'>('select');
  const [snip, setSnip] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [selText, setSelText] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ text: string; left: number; top: number } | null>(null);
  const [citeOpen, setCiteOpen] = useState(false);
  const [citeQuery, setCiteQuery] = useState('');
  const [refBusy, setRefBusy] = useState<'auto' | null>(null);
  const [addingRef, setAddingRef] = useState(false);
  const [savingSnip, setSavingSnip] = useState(false);
  const [reviewSnip, setReviewSnip] = useState<{ rect: PdfRect; dataUrl: string } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const pageWrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const renderTask = useRef<RenderTask | null>(null);
  const textLayerRef = useRef<InstanceType<typeof pdfjsLib.TextLayer> | null>(null);
  const lastGoto = useRef<number | undefined>(gotoNonce);
  const lastSavedPage = useRef<number | null>(null);
  const snipRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const metaTried = useRef(false);

  // ---- load the document ----
  useEffect(() => {
    let cancelled = false;
    let entry: DocEntry;
    try {
      entry = loadDoc(path, readPdfBytes);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setLoading(false);
      return;
    }
    setDoc(null);
    setLoading(true);
    setError(null);
    entry.promise.then(
      (d) => {
        if (cancelled) return;
        setDoc(d);
        setNumPages(d.numPages);
        setLoading(false);
        const known = useStore.getState().ws.pdfs?.find((x) => x.path === path);
        if (!known) updatePdf(path, { pageCount: d.numPages });
        else if (known.pageCount !== d.numPages) updatePdf(path, { pageCount: d.numPages });
        // Fill the title from PDF metadata when the user hasn't set one.
        if (!known?.title && !metaTried.current) {
          metaTried.current = true;
          void d
            .getMetadata()
            .then((m) => {
              const info = (m.info ?? {}) as Record<string, unknown>;
              const t = typeof info.Title === 'string' ? info.Title.trim() : '';
              if (t && t.length < 200 && t.toLowerCase() !== 'untitled') updatePdf(path, { title: t.replace(/\s+/g, ' ') });
            })
            .catch(() => {});
        }
      },
      (e) => {
        if (cancelled) return;
        setLoading(false);
        setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // Clamp the requested page once the page count is known.
  useEffect(() => {
    if (!numPages) return;
    const want = Math.min(numPages, Math.max(1, initialPage ?? pageNum));
    if (want !== pageNum) setPageNum(want);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numPages]);

  // Apply an external jump (excerpt link-back) to this viewer.
  useEffect(() => {
    if (gotoNonce === undefined || gotoNonce === lastGoto.current) return;
    lastGoto.current = gotoNonce;
    if (initialPage) setPageNum(Math.min(Math.max(1, initialPage), numPages || initialPage));
    setFlash(highlight ?? null);
    if (highlight) {
      const t = setTimeout(() => setFlash(null), 3200);
      return () => clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gotoNonce]);

  // ---- measure available width for fit-to-width ----
  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const pad = mode === 'split' ? 24 : mode === 'tile' ? 12 : 40;
    const avail = Math.max(160, el.clientWidth - pad);
    // PDF pages are 612pt wide; this is the scale for a 1.0 zoom (fit to width).
    setFitScale(avail / 612);
  }, [mode]);

  useEffect(() => {
    measure();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, loading]);

  const scale = Math.max(0.2, fitScale * zoom);

  // ---- render the current page ----
  useEffect(() => {
    if (!doc || !numPages) return;
    let cancelled = false;
    const pn = Math.min(numPages, Math.max(1, pageNum));
    doc
      .getPage(pn)
      .then((page) => {
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const textDiv = textRef.current;
        if (!canvas || !textDiv) return;
        const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        setPageSize({ w: viewport.width, h: viewport.height });
        renderTask.current?.cancel();
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return;
        const task = page.render({ canvas, canvasContext: ctx, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
        renderTask.current = task;
        task.promise.catch(() => {
          // RenderingCancelledException when the page changes mid-render — fine.
        });
        // Text layer for selection.
        textLayerRef.current?.cancel();
        textDiv.replaceChildren();
        const layer = new pdfjsLib.TextLayer({ textContentSource: page.streamTextContent(), container: textDiv, viewport });
        textLayerRef.current = layer;
        layer.render().catch(() => {
          // Cancelled when the page changes.
        });
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [doc, numPages, pageNum, scale]);

  useEffect(
    () => () => {
      renderTask.current?.cancel();
      textLayerRef.current?.cancel();
    },
    [],
  );

  // Remember the last page read (for reopening the PDF's own page).
  useEffect(() => {
    setPageInput(String(pageNum));
    lastSavedPage.current = pageNum;
    if (mode === 'tile' && tilePageId && tileId && tile && tile.pdfPage !== pageNum) {
      // Tiles persist their page so a tile reopens where the reader left off.
      const t = setTimeout(() => useStore.getState().updateTile(tilePageId, tileId, { pdfPage: pageNum }), 600);
      return () => clearTimeout(t);
    }
    if (mode === 'page') {
      const t = setTimeout(() => {
        const known = useStore.getState().ws.pdfs?.find((x) => x.path === path);
        if (known && known.lastPage !== pageNum) updatePdf(path, { lastPage: pageNum });
        else if (!known) updatePdf(path, { lastPage: pageNum });
      }, 800);
      return () => clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNum, mode]);

  const goTo = useCallback(
    (pn: number) => {
      if (!numPages) return;
      setPageNum(Math.min(numPages, Math.max(1, Math.round(pn))));
    },
    [numPages],
  );

  // Ctrl/⌘ + wheel zooms.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((z - Math.sign(e.deltaY) * 0.1) * 100) / 100)));
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, [loading]);

  // ---- text selection popup ----
  const onMouseUp = (e: React.MouseEvent) => {
    if (tool === 'snip') return;
    const { clientX, clientY } = e;
    // Let the browser finish updating the selection first.
    requestAnimationFrame(() => {
      const text = selectionText(textRef.current);
      if (!text) {
        setMenu(null);
        setSelText(null);
        return;
      }
      setSelText(text);
      setMenu({ text, left: clientX, top: clientY });
    });
  };

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('.pdf-sel-menu') || t.closest('.pdf-snip-review')) return;
      setMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  /** Where should an excerpt from this viewer go? */
  const targetPageId = (): string | null => {
    if (mode === 'tile' && tilePageId) return tilePageId;
    if (mode === 'split') {
      const state = useStore.getState();
      return state.activePageId ?? null;
    }
    return activePageId ?? useStore.getState().activePageId;
  };

  const citeSuffix = reference ? `[@${reference.key}]` : '';

  const sendText = (text: string, target: 'note' | 'tile' | 'clipboard') => {
    const anchor: PdfAnchor = { path, page: pageNum };
    const md = buildTextExcerpt(text, anchor, { cite: reference?.key });
    if (!md) return;
    setMenu(null);
    window.getSelection()?.removeAllRanges();
    setSelText(null);
    if (target === 'clipboard') {
      void navigator.clipboard?.writeText(md).then(
        () => pushToast('Excerpt copied as Markdown'),
        () => pushToast('Couldn’t access the clipboard'),
      );
      return;
    }
    const pid = targetPageId();
    if (!pid) {
      pushToast('Open a note page to send this excerpt to');
      return;
    }
    if (target === 'tile') {
      const state = useStore.getState();
      const spot = nextExcerptSpot(state.ws.pages.find((p) => p.id === pid));
      const id = state.addTile(pid, 'note', spot.x, spot.y);
      state.updateTile(pid, id, { title: 'Excerpt', content: md, pdfAnchor: anchor });
      pushToast('Excerpt tile created with a jump-back link');
      return;
    }
    addPdfExcerpt(pid, md);
    pushToast(`Excerpt added to “${useStore.getState().ws.pages.find((p) => p.id === pid)?.title ?? 'note'}”`);
  };

  // ---- picture snip ----
  const onPagePointerDown = (e: React.PointerEvent) => {
    if (tool !== 'snip' || e.button !== 0) return;
    const wrap = pageWrapRef.current;
    if (!wrap) return;
    e.preventDefault();
    e.stopPropagation();
    const box = wrap.getBoundingClientRect();
    const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
    const startX = clamp(e.clientX - box.left, box.width);
    const startY = clamp(e.clientY - box.top, box.height);
    snipRef.current = { x0: startX, y0: startY, x1: startX, y1: startY };
    setSnip({ x: startX, y: startY, w: 0, h: 0 });
    const onMove = (ev: PointerEvent) => {
      const s = snipRef.current;
      if (!s) return;
      s.x1 = clamp(ev.clientX - box.left, box.width);
      s.y1 = clamp(ev.clientY - box.top, box.height);
      setSnip({ x: Math.min(s.x0, s.x1), y: Math.min(s.y0, s.y1), w: Math.abs(s.x1 - s.x0), h: Math.abs(s.y1 - s.y0) });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const s = snipRef.current;
      snipRef.current = null;
      if (!s) return;
      const x = Math.min(s.x0, s.x1);
      const y = Math.min(s.y0, s.y1);
      const w = Math.abs(s.x1 - s.x0);
      const h = Math.abs(s.y1 - s.y0);
      setSnip(null);
      setTool('select');
      if (w < 8 || h < 8) return;
      void cropSnip(x, y, w, h, box.width, box.height);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const cropSnip = async (x: number, y: number, w: number, h: number, pageW: number, pageH: number) => {
    const canvas = canvasRef.current;
    if (!canvas || !pageW || !pageH) return;
    const sx = canvas.width / pageW;
    const sy = canvas.height / pageH;
    const cw = Math.max(1, Math.round(w * sx));
    const ch = Math.max(1, Math.round(h * sy));
    const out = document.createElement('canvas');
    out.width = cw;
    out.height = ch;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(canvas, Math.round(x * sx), Math.round(y * sy), cw, ch, 0, 0, cw, ch);
    const rect: PdfRect = [x / pageW, y / pageH, w / pageW, h / pageH];
    setReviewSnip({ rect, dataUrl: out.toDataURL('image/png') });
  };

  const blobFromDataUrl = (dataUrl: string): Blob => {
    const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: 'image/png' });
  };

  const saveSnip = async (where: 'note' | 'tile' | 'image') => {
    const s = reviewSnip;
    const pid = targetPageId();
    if (!s || !pid) {
      pushToast('Open a note page to send this snip to');
      return;
    }
    setSavingSnip(true);
    try {
      const base = docName.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60);
      const file = new File([blobFromDataUrl(s.dataUrl)], `${base} p${pageNum}.png`, { type: 'image/png' });
      const attachment = await addAttachment(pid, file);
      const anchor: PdfAnchor = { path, page: pageNum, rect: s.rect };
      const state = useStore.getState();
      if (where === 'tile') {
        const spot = nextExcerptSpot(state.ws.pages.find((p) => p.id === pid));
        const id = state.addTile(pid, 'note', spot.x, spot.y);
        state.updateTile(pid, id, { title: 'Excerpt', content: buildImageExcerpt(attachment, anchor, { width: 260 }), pdfAnchor: anchor });
        pushToast('Picture excerpt tile created');
      } else if (where === 'image') {
        const spot = nextExcerptSpot(state.ws.pages.find((p) => p.id === pid));
        const id = state.addTile(pid, 'occlusion', spot.x, spot.y);
        state.updateTile(pid, id, { image: attachment, title: `Labelled snip · p. ${pageNum}`, occlusions: [], pdfAnchor: anchor });
        pushToast('Labelled-image tile created from the snip');
      } else {
        const md = `${buildImageExcerpt(attachment, anchor, { width: 260 })}${citeSuffix ? ` ${citeSuffix}` : ''}`;
        addPdfExcerpt(pid, md);
        pushToast('Picture excerpt added to the note');
      }
      setReviewSnip(null);
    } catch (e) {
      pushToast(`Couldn’t save the snip: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSavingSnip(false);
    }
  };

  // ---- citation assignment ----
  const refs = ws.references ?? [];
  const refMatches = useMemo(() => {
    const q = citeQuery.trim().toLowerCase();
    if (!q) return refs.slice(0, 12);
    return refs.filter((r) => `${r.key} ${r.title} ${r.container ?? ''} ${(r.authors ?? []).map((a) => a.family).join(' ')} ${r.year ?? ''}`.toLowerCase().includes(q)).slice(0, 12);
  }, [refs, citeQuery]);

  const autoReference = async () => {
    if (!doc) return;
    setRefBusy('auto');
    try {
      const meta = await doc.getMetadata();
      const info = (meta.info ?? {}) as Record<string, unknown>;
      const draft = pdfMetadataToReference(info, { fileName: path.split('/').pop(), pdfPath: path });
      if (!draft) {
        pushToast('This PDF has no title or author metadata — add a reference instead');
        return;
      }
      const titleKey = draft.title.trim().toLowerCase();
      const existing = refs.find((r) => r.title.trim().toLowerCase() === titleKey && (r.year ?? 0) === (draft.year ?? 0));
      const ref: Reference = existing ?? addReference({ ...draft, source: 'manual' });
      assignPdfReference(path, ref.id);
      pushToast(existing ? `Linked to existing reference [@${ref.key}]` : `Reference [@${ref.key}] created from the PDF’s metadata`);
    } catch (e) {
      pushToast(`Couldn’t read the PDF metadata: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRefBusy(null);
    }
  };

  const styleId = settings.citations?.style;
  const citationLine = reference ? plainCitation(formatOne(reference, styleId)) : '';

  const headerTools = (
    <div className="pdf-tools">
      <button type="button" className="pdf-tool" onClick={() => goTo(pageNum - 1)} disabled={pageNum <= 1} title="Previous page" aria-label="Previous page">
        <ChevronLeft size={15} />
      </button>
      <span className="pdf-pagebox">
        <input
          className="pdf-pageinput"
          value={pageInput}
          aria-label="Page number"
          onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ''))}
          onBlur={() => goTo(Number(pageInput) || pageNum)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') goTo(Number(pageInput) || pageNum);
          }}
          onPointerDown={(e) => e.stopPropagation()}
        />
        <span>/ {numPages || '–'}</span>
      </span>
      <button type="button" className="pdf-tool" onClick={() => goTo(pageNum + 1)} disabled={!!numPages && pageNum >= numPages} title="Next page" aria-label="Next page">
        <ChevronRight size={15} />
      </button>
      <span className="pdf-tool-sep" />
      <button type="button" className="pdf-tool" onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - 0.15) * 100) / 100))} title="Zoom out" aria-label="Zoom out">
        <ZoomOut size={15} />
      </button>
      <button type="button" className="pdf-tool pdf-zoomval" onClick={() => setZoom(1)} title="Fit to width">
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" className="pdf-tool" onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + 0.15) * 100) / 100))} title="Zoom in" aria-label="Zoom in">
        <ZoomIn size={15} />
      </button>
      <span className="pdf-tool-sep" />
      <button
        type="button"
        className={`pdf-tool${tool === 'snip' ? ' active' : ''}`}
        onClick={() => {
          setTool((t) => (t === 'snip' ? 'select' : 'snip'));
          setMenu(null);
        }}
        title="Snip a picture from this page"
        aria-label="Snip a picture"
        aria-pressed={tool === 'snip'}
      >
        <SquareDashedMousePointer size={15} />
      </button>
      <button type="button" className={`pdf-tool${citeOpen ? ' active' : ''}`} onClick={() => setCiteOpen((o) => !o)} title={reference ? `Cited as [@${reference.key}]` : 'Assign a citation to this PDF'} aria-label="Citation for this PDF">
        <BookMarked size={15} />
      </button>
      {mode === 'split' && onClose && (
        <button type="button" className="pdf-tool" onClick={onClose} title="Close the PDF pane" aria-label="Close the PDF pane">
          <PanelRightClose size={15} />
        </button>
      )}
    </div>
  );

  return (
    <div className={`pdf-viewer pdf-mode-${mode}`} data-pdf-path={path}>
      {mode !== 'tile' && (
        <div className="pdf-head">
          <div className="pdf-head-title" title={path}>
            <FileText size={15} />
            <span className="pdf-title-text">{docName}</span>
            {reference && (
              <span className="pdf-cite-badge" title={citationLine}>
                {reference.authors?.[0]?.family ? `${reference.authors[0].family}${reference.authors.length > 1 ? ' et al.' : ''}` : reference.title.slice(0, 24)}
                {reference.year ? ` ${reference.year}` : ''} · [@{reference.key}]
              </span>
            )}
          </div>
          {headerTools}
        </div>
      )}
      {mode === 'tile' && (
        <div className="pdf-tile-bar" onPointerDown={(e) => e.stopPropagation()}>
          {headerTools}
        </div>
      )}

      {citeOpen && (
        <div className="pdf-cite-pop" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <div className="pdf-cite-pop-head">
            <BookMarked size={13} /> <span>Citation for this PDF</span>
            <button type="button" className="icon-btn pdf-cite-x" onClick={() => setCiteOpen(false)} title="Close" aria-label="Close citation picker">
              <X size={13} />
            </button>
          </div>
          {reference ? (
            <div className="pdf-cite-current">
              <div className="pdf-cite-current-title">{reference.title}</div>
              <div className="pdf-cite-current-text">{citationLine}</div>
              <div className="pdf-cite-current-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(plainCitation(formatOne(reference, styleId))).then(() => pushToast('Formatted citation copied'));
                  }}
                >
                  <Copy size={12} /> Copy citation
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    assignPdfReference(path, null);
                    pushToast('Citation unassigned from this PDF');
                  }}
                >
                  Unassign
                </button>
              </div>
            </div>
          ) : (
            <div className="pdf-cite-empty">
              <p>No reference is assigned to this PDF yet. Assign one so excerpts from it carry a citation.</p>
              <button type="button" className="btn btn-sm" onClick={() => void autoReference()} disabled={refBusy === 'auto' || !doc}>
                {refBusy === 'auto' ? <Loader2 size={12} className="spin" /> : <BookMarked size={12} />} Build from the PDF’s metadata
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setAddingRef(true)}>
                <Plus size={12} /> New reference
              </button>
            </div>
          )}
          {!reference && (
            <>
              <div className="pdf-cite-search">
                <Search size={13} />
                <input autoFocus value={citeQuery} onChange={(e) => setCiteQuery(e.target.value)} placeholder="Search your reference library…" aria-label="Search references to assign" onPointerDown={(e) => e.stopPropagation()} />
              </div>
              <div className="pdf-cite-list" role="listbox" aria-label="References">
                {refs.length === 0 && <div className="pdf-cite-none">Your library is empty — build a reference from the PDF or add one.</div>}
                {refs.length > 0 && refMatches.length === 0 && <div className="pdf-cite-none">No references match “{citeQuery}”.</div>}
                {refMatches.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className="pdf-cite-item"
                    role="option"
                    aria-selected={false}
                    onClick={() => {
                      assignPdfReference(path, r.id);
                      pushToast(`Assigned [@${r.key}] to this PDF`);
                    }}
                  >
                    <span className="pdf-cite-item-title">{r.title}</span>
                    <span className="pdf-cite-item-meta">
                      {r.authors?.[0]?.family ?? 'No author'}
                      {r.authors && r.authors.length > 1 ? ' et al.' : ''}
                      {r.year ? ` · ${r.year}` : ''} · @{r.key}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          {addingRef && (
            <ReferenceModal
              title="New reference for this PDF"
              onClose={() => setAddingRef(false)}
              onSave={(draft) => {
                const r = addReference({ ...draft, pdfPath: path });
                assignPdfReference(path, r.id);
                setAddingRef(false);
                pushToast(`Reference [@${r.key}] created and assigned`);
              }}
            />
          )}
        </div>
      )}

      {tool === 'snip' && (
        <div className="pdf-snip-hint" role="status">
          <SquareDashedMousePointer size={13} /> Drag a rectangle on the page to snip a picture ·{' '}
          <button type="button" className="pdf-linkbtn" onClick={() => setTool('select')}>
            Cancel
          </button>
        </div>
      )}

      <div className={`pdf-scroll${tool === 'snip' ? ' snip-mode' : ''}`} ref={scrollRef}>
        {loading && (
          <div className="pdf-state">
            <Loader2 size={22} className="spin" />
            <span>Opening {docName}…</span>
          </div>
        )}
        {error && !loading && (
          <div className="pdf-state pdf-state-error">
            <FileText size={22} />
            <span>{error}</span>
          </div>
        )}
        {!error && (
          <div
            className="pdf-page-outer"
            ref={pageWrapRef}
            style={{ width: pageSize?.w ?? undefined, height: pageSize?.h ?? undefined }}
            onPointerDown={tool === 'snip' ? onPagePointerDown : undefined}
            onMouseUp={onMouseUp}
          >
            <canvas ref={canvasRef} className="pdf-canvas" />
            <div ref={textRef} className="textLayer pdf-textlayer" />
            {flash && (
              <div
                className="pdf-anchor-highlight"
                style={{ left: `${flash[0] * 100}%`, top: `${flash[1] * 100}%`, width: `${flash[2] * 100}%`, height: `${flash[3] * 100}%` }}
              />
            )}
            {snip && snip.w > 0 && <div className="pdf-snip-box" style={{ left: snip.x, top: snip.y, width: snip.w, height: snip.h }} />}
          </div>
        )}
      </div>

      {selText && menu && (
        <div
          className="pdf-sel-menu"
          style={{ left: Math.max(8, Math.min(menu.left, window.innerWidth - 250)), top: Math.max(8, Math.min(menu.top + 14, window.innerHeight - 150)) }}
          onMouseDown={(e) => e.stopPropagation()}
          role="menu"
          aria-label="Excerpt actions"
        >
          <div className="pdf-sel-menu-title">
            <Quote size={12} /> Excerpt from p. {pageNum}
          </div>
          <button type="button" className="pdf-sel-item" onClick={() => sendText(menu.text, 'note')} title="Append a quote with a jump-back link to the note">
            <Quote size={13} /> Send to note
          </button>
          <button type="button" className="pdf-sel-item" onClick={() => sendText(menu.text, 'tile')} title="Create a new note tile holding the excerpt">
            <FileText size={13} /> New excerpt tile
          </button>
          <button type="button" className="pdf-sel-item" onClick={() => sendText(menu.text, 'clipboard')} title="Copy the excerpt as Markdown, with the citation and link-back">
            <Copy size={13} /> Copy as Markdown
          </button>
        </div>
      )}

      {reviewSnip && (
        <div className="pdf-snip-review" onPointerDown={(e) => e.stopPropagation()}>
          <div className="pdf-snip-review-head">
            <ImagePlus size={13} /> <span>Picture snip · p. {pageNum}</span>
            <button type="button" className="icon-btn pdf-cite-x" onClick={() => setReviewSnip(null)} title="Discard snip" aria-label="Discard snip">
              <X size={13} />
            </button>
          </div>
          <img src={reviewSnip.dataUrl} alt="Picture snip preview" className="pdf-snip-preview" />
          <div className="pdf-snip-actions">
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveSnip('note')} disabled={savingSnip}>
              <Quote size={12} /> Add to note
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void saveSnip('tile')} disabled={savingSnip}>
              <FileText size={12} /> Excerpt tile
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void saveSnip('image')} disabled={savingSnip} title="Save as a labelled-image tile so you can add cover boxes or labels">
              <Highlighter size={12} /> Labelled image
            </button>
          </div>
          <div className="pdf-snip-foot">Every option adds a link-back to p. {pageNum} of this PDF{reference ? ` and cites [@${reference.key}]` : ''}.</div>
        </div>
      )}
    </div>
  );
}

/** Badge used by markdown and tiles to jump back into a PDF at an anchored location. */
export function PdfAnchorButton({ anchor, label, from, className = '' }: { anchor: PdfAnchor; label?: string; from?: { pageId?: string; tileId?: string }; className?: string }) {
  const followPdfAnchor = useStore((s) => s.followPdfAnchor);
  return (
    <button
      type="button"
      className={`pdf-anchor-btn ${className}`}
      title={`Jump to p. ${anchor.page} in ${anchor.path.split('/').pop() ?? anchor.path}`}
      onClick={(e) => {
        e.stopPropagation();
        followPdfAnchor(anchor, from);
      }}
    >
      {label ?? pdfAnchorLabel(anchor)}
    </button>
  );
}