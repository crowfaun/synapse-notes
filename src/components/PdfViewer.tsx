import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { BookMarked, Bookmark, BookmarkPlus, ChevronLeft, ChevronRight, Copy, FileText, Highlighter, ImagePlus, ListTree, Loader2, NotebookPen, PanelRightClose, Pencil, Plus, Quote, Search, SquareDashedMousePointer, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { PdfAnchor, PdfBookmark, PdfHighlight, PdfOutlineItem, PdfRect, Reference, Tile } from '../lib/types';
import { useStore, getSettings } from '../store/store';
import { buildImageExcerpt, buildTextExcerpt, PDF_HIGHLIGHT_COLORS, pdfAnchorLabel, pdfDisplayTitle, pdfMetadataToReference, pdfReference, readOutline } from '../lib/pdf';
import { plainCitation } from '../lib/citationStyles';
import { formatOne } from '../lib/citations';
import { ReferenceModal } from './ReferenceForm';
import { PdfNotesPanel } from './PdfNotes';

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

/**
 * Normalised rectangles (0..1 of the page) covering the current text-layer
 * selection, one per line of text. Returns null when the selection is outside
 * the text layer.
 */
function selectionRects(root: HTMLElement | null): { text: string; rects: PdfRect[] } | null {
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
  if (text.length < 2) return null;
  const box = root.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  const raw: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const r of Array.from(range.getClientRects())) {
    if (r.width < 0.5 || r.height < 0.5) continue;
    raw.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  if (!raw.length) {
    const r = range.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) raw.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  // Merge fragments that sit on the same line (same vertical band).
  raw.sort((a, b) => a.top - b.top || a.left - b.left);
  const lines: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const r of raw) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.top - r.top) < Math.max(2, (last.bottom - last.top) * 0.45) && Math.abs(last.bottom - r.bottom) < Math.max(2, (last.bottom - last.top) * 0.45)) {
      last.left = Math.min(last.left, r.left);
      last.right = Math.max(last.right, r.right);
      last.top = Math.min(last.top, r.top);
      last.bottom = Math.max(last.bottom, r.bottom);
    } else {
      lines.push({ ...r });
    }
  }
  const rects: PdfRect[] = [];
  for (const l of lines) {
    const x = Math.max(0, Math.min(1, (l.left - box.left) / box.width));
    const y = Math.max(0, Math.min(1, (l.top - box.top) / box.height));
    const w = Math.max(0.002, Math.min(1 - x, (l.right - l.left) / box.width));
    const h = Math.max(0.002, Math.min(1 - y, (l.bottom - l.top) / box.height));
    rects.push([Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4, Math.round(w * 1e4) / 1e4, Math.round(h * 1e4) / 1e4]);
  }
  return { text, rects };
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
  const addPdfHighlight = useStore((s) => s.addPdfHighlight);
  const updatePdfHighlight = useStore((s) => s.updatePdfHighlight);
  const deletePdfHighlight = useStore((s) => s.deletePdfHighlight);
  const addPdfBookmark = useStore((s) => s.addPdfBookmark);
  const updatePdfBookmark = useStore((s) => s.updatePdfBookmark);
  const deletePdfBookmark = useStore((s) => s.deletePdfBookmark);
  const setPdfOutline = useStore((s) => s.setPdfOutline);
  const openPdfHighlights = useStore((s) => s.openPdfHighlights);
  const settings = getSettings(ws.settings);
  const refDoc = ws.pdfs?.find((d) => d.path === path);
  const reference = pdfReference(refDoc, ws.references);
  const docName = refDoc ? pdfDisplayTitle(refDoc) : (path.split('/').pop() ?? 'PDF').replace(/\.pdf$/i, '');
  const highlights = useMemo(() => (ws.pdfHighlights ?? []).filter((h) => h.path === path), [ws.pdfHighlights, path]);
  const bookmarks = useMemo(() => (ws.pdfBookmarks ?? []).filter((b) => b.path === path), [ws.pdfBookmarks, path]);
  const summaryNotes = useMemo(() => (ws.pdfNotes ?? []).filter((n) => n.path === path), [ws.pdfNotes, path]);
  const outline = refDoc?.outline ?? [];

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
  // ---- highlights, notes, bookmarks and the outline sidebar ----
  const [sideOpen, setSideOpen] = useState(false);
  const [sideTab, setSideTab] = useState<'outline' | 'bookmarks' | 'highlights' | 'notes'>('outline');
  const [hlTitle, setHlTitle] = useState('');
  const [hlNote, setHlNote] = useState('');
  const [hlTags, setHlTags] = useState('');
  const [activeHl, setActiveHl] = useState<string | null>(null);
  const [bmOpen, setBmOpen] = useState(false);
  const [bmTitle, setBmTitle] = useState('');
  const [bmFrom, setBmFrom] = useState('');
  const [bmTo, setBmTo] = useState('');
  const [bmNote, setBmNote] = useState('');
  const [bmExcerpt, setBmExcerpt] = useState('');
  const [bmHighlightId, setBmHighlightId] = useState<string | null>(null);
  const [bmEditing, setBmEditing] = useState<string | null>(null);
  const [bmDraft, setBmDraft] = useState<{ title: string; from: string; to: string; note: string }>({ title: '', from: '', to: '', note: '' });
  const [hlQuery, setHlQuery] = useState('');
  const [hlColorFilter, setHlColorFilter] = useState<string | null>(null);
  const [hlTitleFilter, setHlTitleFilter] = useState<string | null>(null);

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

  // Read the outline (bookmarks) embedded in the PDF once, and cache it on the PDF record.
  const outlineTried = useRef(false);
  useEffect(() => {
    if (!doc || outlineTried.current) return;
    outlineTried.current = true;
    void readOutline(doc as unknown as Parameters<typeof readOutline>[0]).then((items) => {
      if (items.length) setPdfOutline(path, items);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, path]);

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
        // No selection: a click on a highlighted passage opens its note popup.
        const wrap = pageWrapRef.current;
        if (wrap) {
          const box = wrap.getBoundingClientRect();
          if (box.width && box.height) {
            const nx = (clientX - box.left) / box.width;
            const ny = (clientY - box.top) / box.height;
            const hit = highlights.find((h) => h.page === pageNum && h.rects.some((r) => nx >= r[0] && nx <= r[0] + r[2] && ny >= r[1] && ny <= r[1] + r[3]));
            if (hit) openHighlight(hit);
          }
        }
        return;
      }
      setSelText(text);
      setMenu({ text, left: clientX, top: clientY });
    });
  };

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('.pdf-sel-menu') || t.closest('.pdf-snip-review') || t.closest('.pdf-hl-note-pop')) return;
      setMenu(null);
      setActiveHl(null);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  // ---- highlights ----
  /** Create a highlight from the current selection and open its note popup. */
  const createHighlight = (color: string, title?: string) => {
    const sel = selectionRects(textRef.current);
    if (!sel) {
      pushToast('Select some text in the PDF first');
      return;
    }
    const id = addPdfHighlight({ path, page: pageNum, text: sel.text, rects: sel.rects, color, title: title?.trim() || undefined });
    window.getSelection()?.removeAllRanges();
    setMenu(null);
    setSelText(null);
    setActiveHl(id);
    setHlTitle('');
    setHlNote('');
    setHlTags('');
    pushToast('Highlighted — add a note or title if you like');
  };

  const saveActiveHighlight = () => {
    if (!activeHl) return;
    const tags = hlTags
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    updatePdfHighlight(activeHl, {
      title: hlTitle.trim() || undefined,
      note: hlNote.trim() || undefined,
      tags: tags.length ? tags : undefined,
    });
    setActiveHl(null);
  };

  /** Save the open highlight's edits and bookmark it as an excerpt. */
  const bookmarkActiveHighlight = () => {
    const h = activeHighlight;
    if (!h) return;
    const tags = hlTags
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    updatePdfHighlight(h.id, { title: hlTitle.trim() || undefined, note: hlNote.trim() || undefined, tags: tags.length ? tags : undefined });
    setActiveHl(null);
    openBookmarkDialog({ title: hlTitle.trim() || h.text.slice(0, 40), from: h.page, to: h.page, note: hlNote.trim() || undefined, excerpt: h.text, highlightId: h.id });
  };

  const openHighlight = (h: PdfHighlight) => {
    setActiveHl(h.id);
    setHlTitle(h.title ?? '');
    setHlNote(h.note ?? '');
    setHlTags((h.tags ?? []).join(', '));
  };

  const jumpToHighlight = (h: PdfHighlight) => {
    if (h.page !== pageNum) setPageNum(h.page);
    setFlash(h.rects[0] ?? null);
    if (h.rects[0]) setTimeout(() => setFlash(null), 3200);
  };

  // ---- bookmarks ----
  const openBookmarkDialog = (preset?: { title?: string; from?: number; to?: number; note?: string; excerpt?: string; highlightId?: string }) => {
    setBmEditing(null);
    setBmTitle(preset?.title ?? '');
    setBmFrom(String(preset?.from ?? pageNum));
    setBmTo(String(preset?.to ?? pageNum));
    setBmNote(preset?.note ?? '');
    setBmExcerpt(preset?.excerpt ?? '');
    setBmHighlightId(preset?.highlightId ?? null);
    setBmOpen(true);
  };

  const saveBookmark = () => {
    const from = Math.max(1, Math.min(numPages || 9999, Math.round(Number(bmFrom) || pageNum)));
    const toRaw = Math.round(Number(bmTo) || from);
    const to = Math.max(from, Math.min(numPages || 9999, toRaw));
    const title = bmTitle.trim() || (to > from ? `pp. ${from}–${to}` : `p. ${from}`);
    addPdfBookmark({
      path,
      title,
      page: from,
      ...(to > from ? { endPage: to } : {}),
      ...(bmNote.trim() ? { note: bmNote.trim() } : {}),
      ...(bmExcerpt ? { excerpt: bmExcerpt } : {}),
      ...(bmHighlightId ? { highlightId: bmHighlightId } : {}),
    });
    setBmOpen(false);
    setSideOpen(true);
    setSideTab('bookmarks');
    pushToast(to > from ? `Bookmarked pp. ${from}–${to}` : `Bookmarked p. ${from}`);
  };

  const startEditBookmark = (b: PdfBookmark) => {
    setBmEditing(b.id);
    setBmDraft({ title: b.title, from: String(b.page), to: String(b.endPage ?? b.page), note: b.note ?? '' });
  };

  const saveEditBookmark = (b: PdfBookmark) => {
    const from = Math.max(1, Math.min(numPages || 9999, Math.round(Number(bmDraft.from) || b.page)));
    const to = Math.max(from, Math.min(numPages || 9999, Math.round(Number(bmDraft.to) || from)));
    updatePdfBookmark(b.id, {
      title: bmDraft.title.trim() || `p. ${from}`,
      page: from,
      endPage: to > from ? to : undefined,
      note: bmDraft.note.trim() || undefined,
    });
    setBmEditing(null);
  };

  const bookmarkCurrentPage = () => {
    const existing = bookmarks.find((b) => b.page === pageNum && !b.endPage && !b.highlightId);
    if (existing) {
      deletePdfBookmark(existing.id);
      pushToast(`Removed bookmark on p. ${pageNum}`);
      return;
    }
    addPdfBookmark({ path, title: `p. ${pageNum}`, page: pageNum });
    pushToast(`Bookmarked p. ${pageNum}`);
  };

  const pageBookmarked = bookmarks.some((b) => b.page === pageNum && !b.endPage && !b.highlightId);

  // ---- outline / bookmark / highlight sidebar filters ----
  const outlineItems: PdfOutlineItem[] = outline;
  const filteredHighlights = useMemo(() => {
    const q = hlQuery.trim().toLowerCase();
    return highlights
      .filter((h) => {
        if (hlColorFilter && h.color !== hlColorFilter) return false;
        if (hlTitleFilter && (h.title ?? '') !== hlTitleFilter) return false;
        if (!q) return true;
        return [h.text, h.title ?? '', h.note ?? '', ...(h.tags ?? [])].join(' ').toLowerCase().includes(q);
      })
      .sort((a, b) => a.page - b.page || a.createdAt - b.createdAt);
  }, [highlights, hlQuery, hlColorFilter, hlTitleFilter]);
  const hlTitles = useMemo(() => [...new Set(highlights.map((h) => h.title?.trim()).filter((t): t is string => !!t))].sort(), [highlights]);
  const hlColors = useMemo(() => [...new Set(highlights.map((h) => h.color))], [highlights]);
  const activeHighlight = activeHl ? highlights.find((h) => h.id === activeHl) ?? null : null;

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
      <button
        type="button"
        className={`pdf-tool${pageBookmarked ? ' active' : ''}`}
        onClick={bookmarkCurrentPage}
        title={pageBookmarked ? `Remove bookmark on p. ${pageNum}` : `Bookmark p. ${pageNum}`}
        aria-label={pageBookmarked ? `Remove bookmark on page ${pageNum}` : `Bookmark page ${pageNum}`}
        aria-pressed={pageBookmarked}
      >
        <Bookmark size={15} fill={pageBookmarked ? 'currentColor' : 'none'} />
      </button>
      <button type="button" className="pdf-tool" onClick={() => openBookmarkDialog()} title="Add a bookmark (page, page span or excerpt)" aria-label="Add bookmark">
        <BookmarkPlus size={15} />
      </button>
      <button
        type="button"
        className={`pdf-tool${sideOpen ? ' active' : ''}`}
        onClick={() => setSideOpen((o) => !o)}
        title="Outline, bookmarks and highlights"
        aria-label="Outline, bookmarks and highlights"
        aria-pressed={sideOpen}
      >
        <ListTree size={15} />
      </button>
      <button type="button" className="pdf-tool" onClick={() => openPdfHighlights(path)} title="Search all highlights in this PDF" aria-label="Search highlights in this PDF">
        <Highlighter size={15} />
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

      <div className="pdf-body">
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
              <div ref={textRef} className="textLayer pdf-textlayer" style={{ ['--total-scale-factor' as string]: scale }} />
              {highlights
                .filter((h) => h.page === pageNum)
                .map((h) =>
                  h.rects.map((r, i) => (
                    <div
                      key={`${h.id}-${i}`}
                      className={`pdf-hl-rect${activeHl === h.id ? ' active' : ''}`}
                      style={{ left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${r[2] * 100}%`, height: `${r[3] * 100}%`, background: h.color }}
                      title={h.title || h.text.slice(0, 80)}
                    />
                  )),
                )}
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

        {sideOpen && (
          <aside className="pdf-side" aria-label="PDF outline, bookmarks and highlights">
            <div className="pdf-side-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={sideTab === 'outline'} className={`pdf-side-tab${sideTab === 'outline' ? ' active' : ''}`} onClick={() => setSideTab('outline')} title="Outline (bookmarks embedded in the PDF)">
                <ListTree size={13} /> Outline
              </button>
              <button type="button" role="tab" aria-selected={sideTab === 'bookmarks'} className={`pdf-side-tab${sideTab === 'bookmarks' ? ' active' : ''}`} onClick={() => setSideTab('bookmarks')} title="Your bookmarks">
                <Bookmark size={13} /> Bookmarks <span className="pdf-side-count">{bookmarks.length}</span>
              </button>
              <button type="button" role="tab" aria-selected={sideTab === 'highlights'} className={`pdf-side-tab${sideTab === 'highlights' ? ' active' : ''}`} onClick={() => setSideTab('highlights')} title="Highlights in this PDF">
                <Highlighter size={13} /> Highlights <span className="pdf-side-count">{highlights.length}</span>
              </button>
              <button type="button" role="tab" aria-selected={sideTab === 'notes'} className={`pdf-side-tab${sideTab === 'notes' ? ' active' : ''}`} onClick={() => setSideTab('notes')} title="Summary notes you wrote while reading this PDF">
                <NotebookPen size={13} /> Notes <span className="pdf-side-count">{summaryNotes.length}</span>
              </button>
              <button type="button" className="icon-btn pdf-side-close" onClick={() => setSideOpen(false)} title="Close panel" aria-label="Close outline panel">
                <X size={13} />
              </button>
            </div>

            {sideTab === 'outline' && (
              <div className="pdf-side-body">
                {outlineItems.length === 0 && (
                  <div className="pdf-side-empty">
                    <ListTree size={20} />
                    <p>This PDF has no embedded outline. Add your own bookmarks with the <BookmarkPlus size={12} /> button.</p>
                  </div>
                )}
                {outlineItems.map((it, i) => (
                  <button
                    key={`${it.title}-${i}`}
                    type="button"
                    className={`pdf-outline-item${it.page === pageNum ? ' active' : ''}`}
                    style={{ paddingLeft: 10 + it.depth * 14 }}
                    onClick={() => it.page > 0 && goTo(it.page)}
                    title={it.page > 0 ? `Go to p. ${it.page}` : it.title}
                    disabled={it.page <= 0}
                  >
                    <span className="pdf-outline-title">{it.title}</span>
                    {it.page > 0 && <span className="pdf-outline-page">{it.page}</span>}
                  </button>
                ))}
              </div>
            )}

            {sideTab === 'bookmarks' && (
              <div className="pdf-side-body">
                <div className="pdf-side-actions">
                  <button type="button" className="btn btn-sm" onClick={() => openBookmarkDialog()}>
                    <BookmarkPlus size={12} /> Add bookmark
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => openBookmarkDialog({ from: pageNum, to: Math.min(numPages || pageNum, pageNum + 1) })} title="Bookmark a span of pages starting here">
                    Page span…
                  </button>
                </div>
                {bookmarks.length === 0 && (
                  <div className="pdf-side-empty">
                    <Bookmark size={20} />
                    <p>No bookmarks yet. Bookmark the current page, a page span, or an excerpt from a highlight.</p>
                  </div>
                )}
                {[...bookmarks]
                  .sort((a, b) => a.page - b.page)
                  .map((b) => {
                    const editing = bmEditing === b.id;
                    return (
                      <div key={b.id} className={`pdf-bm-item${b.page <= pageNum && pageNum <= (b.endPage ?? b.page) ? ' active' : ''}`}>
                        {editing ? (
                          <div className="pdf-bm-edit">
                            <input value={bmDraft.title} onChange={(e) => setBmDraft({ ...bmDraft, title: e.target.value })} placeholder="Bookmark title" aria-label="Bookmark title" />
                            <div className="pdf-bm-edit-row">
                              <label>
                                From p.
                                <input type="number" min={1} max={numPages || undefined} value={bmDraft.from} onChange={(e) => setBmDraft({ ...bmDraft, from: e.target.value })} aria-label="From page" />
                              </label>
                              <label>
                                To p.
                                <input type="number" min={1} max={numPages || undefined} value={bmDraft.to} onChange={(e) => setBmDraft({ ...bmDraft, to: e.target.value })} aria-label="To page" />
                              </label>
                            </div>
                            <input value={bmDraft.note} onChange={(e) => setBmDraft({ ...bmDraft, note: e.target.value })} placeholder="Note (optional)" aria-label="Bookmark note" />
                            <div className="pdf-bm-edit-actions">
                              <button type="button" className="btn btn-sm btn-primary" onClick={() => saveEditBookmark(b)}>
                                Save
                              </button>
                              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setBmEditing(null)}>
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <button type="button" className="pdf-bm-main" onClick={() => goTo(b.page)} title={`Go to p. ${b.page}`}>
                              <span className="pdf-bm-title">
                                {b.highlightId && <Highlighter size={11} />} {b.title}
                              </span>
                              <span className="pdf-bm-meta">
                                {b.endPage && b.endPage > b.page ? `pp. ${b.page}–${b.endPage}` : `p. ${b.page}`}
                                {b.excerpt ? ` · “${b.excerpt.slice(0, 60)}${b.excerpt.length > 60 ? '…' : ''}”` : ''}
                              </span>
                              {b.note && <span className="pdf-bm-note">{b.note}</span>}
                            </button>
                            <span className="pdf-bm-actions">
                              <button type="button" className="icon-btn" onClick={() => startEditBookmark(b)} title="Edit bookmark" aria-label="Edit bookmark">
                                <Pencil size={12} />
                              </button>
                              <button type="button" className="icon-btn" onClick={() => deletePdfBookmark(b.id)} title="Delete bookmark" aria-label="Delete bookmark">
                                <Trash2 size={12} />
                              </button>
                            </span>
                          </>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}

            {sideTab === 'notes' && (
              <div className="pdf-side-body pdf-side-notes">
                <PdfNotesPanel path={path} page={pageNum} variant="side" onJump={(p) => goTo(p)} />
              </div>
            )}

            {sideTab === 'highlights' && (
              <div className="pdf-side-body">
                <div className="pdf-side-search">
                  <Search size={12} />
                  <input value={hlQuery} onChange={(e) => setHlQuery(e.target.value)} placeholder="Search highlights…" aria-label="Search highlights in this PDF" />
                </div>
                <div className="pdf-side-filters">
                  {hlColors.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`pdf-hl-swatch${hlColorFilter === c ? ' active' : ''}`}
                      style={{ background: c }}
                      onClick={() => setHlColorFilter(hlColorFilter === c ? null : c)}
                      title="Filter by colour"
                      aria-label={`Filter by colour ${c}`}
                    />
                  ))}
                  {hlTitles.map((t) => (
                    <button key={t} type="button" className={`pdf-hl-chip${hlTitleFilter === t ? ' active' : ''}`} onClick={() => setHlTitleFilter(hlTitleFilter === t ? null : t)}>
                      {t}
                    </button>
                  ))}
                </div>
                {filteredHighlights.length === 0 && (
                  <div className="pdf-side-empty">
                    <Highlighter size={20} />
                    <p>{highlights.length === 0 ? 'No highlights yet. Select text in the PDF to highlight it.' : 'No highlights match these filters.'}</p>
                  </div>
                )}
                {filteredHighlights.map((h) => (
                  <div key={h.id} className="pdf-hl-item" style={{ ['--hl-color' as string]: h.color }}>
                    <button type="button" className="pdf-hl-item-main" onClick={() => jumpToHighlight(h)} title="Jump to this highlight">
                      <span className="pdf-hl-item-meta">
                        <span className="pdf-hl-dot" style={{ background: h.color }} /> p. {h.page}
                        {h.title ? ` · ${h.title}` : ''}
                      </span>
                      <span className="pdf-hl-item-text">{h.text}</span>
                      {h.note && <span className="pdf-hl-item-note">{h.note}</span>}
                    </button>
                    <span className="pdf-bm-actions">
                      <button type="button" className="icon-btn" onClick={() => openHighlight(h)} title="Edit highlight" aria-label="Edit highlight">
                        <Pencil size={12} />
                      </button>
                      <button type="button" className="icon-btn" onClick={() => deletePdfHighlight(h.id)} title="Delete highlight" aria-label="Delete highlight">
                        <Trash2 size={12} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      {selText && menu && (
        <div
          className="pdf-sel-menu"
          style={{ left: Math.max(8, Math.min(menu.left, window.innerWidth - 250)), top: Math.max(8, Math.min(menu.top + 14, window.innerHeight - 330)) }}
          onMouseDown={(e) => e.stopPropagation()}
          role="menu"
          aria-label="Excerpt actions"
        >
          <div className="pdf-sel-menu-title">
            <Highlighter size={12} /> Highlight · p. {pageNum}
          </div>
          <div className="pdf-hl-palette" role="group" aria-label="Highlight colours">
            {PDF_HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                className="pdf-hl-swatch"
                style={{ background: c.color }}
                onClick={() => createHighlight(c.color)}
                title={`Highlight in ${c.label}`}
                aria-label={`Highlight in ${c.label}`}
              />
            ))}
          </div>
          <div className="pdf-sel-sep" />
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

      {activeHighlight && (
        <div className="pdf-hl-note-pop" role="dialog" aria-label="Highlight details" onMouseDown={(e) => e.stopPropagation()}>
          <div className="pdf-hl-note-head">
            <span className="pdf-hl-dot" style={{ background: activeHighlight.color }} />
            <span>Highlight · p. {activeHighlight.page}</span>
            <button type="button" className="icon-btn pdf-cite-x" onClick={() => setActiveHl(null)} title="Close" aria-label="Close highlight details">
              <X size={13} />
            </button>
          </div>
          <div className="pdf-hl-note-quote">{activeHighlight.text}</div>
          <div className="pdf-hl-palette">
            {PDF_HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`pdf-hl-swatch${activeHighlight.color === c.color ? ' active' : ''}`}
                style={{ background: c.color }}
                onClick={() => updatePdfHighlight(activeHighlight.id, { color: c.color })}
                title={`Recolour to ${c.label}`}
                aria-label={`Recolour to ${c.label}`}
              />
            ))}
          </div>
          <label className="pdf-hl-field">
            <span>Title</span>
            <input value={hlTitle} onChange={(e) => setHlTitle(e.target.value)} placeholder="e.g. Definition, Exam pearl" aria-label="Highlight title" />
          </label>
          <label className="pdf-hl-field">
            <span>Note</span>
            <textarea value={hlNote} onChange={(e) => setHlNote(e.target.value)} rows={3} placeholder="Write a note on this passage…" aria-label="Highlight note" />
          </label>
          <label className="pdf-hl-field">
            <span>Tags</span>
            <input value={hlTags} onChange={(e) => setHlTags(e.target.value)} placeholder="comma, separated, tags" aria-label="Highlight tags" />
          </label>
          <div className="pdf-hl-note-actions">
            <button type="button" className="btn btn-sm btn-primary" onClick={saveActiveHighlight}>
              Save
            </button>
            <button type="button" className="btn btn-sm" onClick={bookmarkActiveHighlight} title="Bookmark this excerpt">
              <BookmarkPlus size={12} /> Bookmark excerpt
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                deletePdfHighlight(activeHighlight.id);
                setActiveHl(null);
                pushToast('Highlight deleted');
              }}
              title="Delete highlight"
            >
              <Trash2 size={12} />
            </button>
          </div>
        </div>
      )}

      {bmOpen && (
        <div className="overlay pdf-bm-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setBmOpen(false); }}>
          <div className="pdf-bm-dialog" role="dialog" aria-label="Add bookmark">
            <div className="pdf-bm-dialog-head">
              <BookmarkPlus size={15} /> <span>Add bookmark</span>
              <button type="button" className="icon-btn pdf-cite-x" onClick={() => setBmOpen(false)} title="Close" aria-label="Close bookmark dialog">
                <X size={14} />
              </button>
            </div>
            <label className="pdf-hl-field">
              <span>Title</span>
              <input autoFocus value={bmTitle} onChange={(e) => setBmTitle(e.target.value)} placeholder="e.g. Chapter 22 — Heart Failure" aria-label="Bookmark title" />
            </label>
            <div className="pdf-bm-dialog-row">
              <label className="pdf-hl-field">
                <span>From page</span>
                <input type="number" min={1} max={numPages || undefined} value={bmFrom} onChange={(e) => setBmFrom(e.target.value)} aria-label="From page" />
              </label>
              <label className="pdf-hl-field">
                <span>To page (optional span)</span>
                <input type="number" min={1} max={numPages || undefined} value={bmTo} onChange={(e) => setBmTo(e.target.value)} aria-label="To page" />
              </label>
            </div>
            <label className="pdf-hl-field">
              <span>Note (optional)</span>
              <textarea value={bmNote} onChange={(e) => setBmNote(e.target.value)} rows={2} placeholder="Why this matters…" aria-label="Bookmark note" />
            </label>
            {bmExcerpt && (
              <div className="pdf-bm-dialog-excerpt">
                <Highlighter size={12} /> “{bmExcerpt.length > 160 ? `${bmExcerpt.slice(0, 160)}…` : bmExcerpt}”
              </div>
            )}
            <div className="pdf-bm-dialog-actions">
              <button type="button" className="btn btn-sm btn-primary" onClick={saveBookmark}>
                Save bookmark
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setBmOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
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