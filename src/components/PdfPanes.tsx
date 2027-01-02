import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, PanelRightClose, Trash2 } from 'lucide-react';
import type { Page, PdfAnchor, PdfSplitState } from '../lib/types';
import { useStore, getSettings } from '../store/store';
import { MarkdownView } from '../lib/markdown';
import { citationRenderProps } from '../lib/citations';
import { findAttachment } from '../lib/attachments';
import { PdfViewer } from './PdfViewer';

const SPLIT_MIN = 320;
const SPLIT_DEFAULT = 560;

/**
 * Docked PDF pane shown beside the canvas (the split-window mode). With
 * `side === 'right'` it fills the right sidebar instead, so the sidebar's own
 * resize handle controls its width.
 */
export function PdfSplitPane({ split, onClose }: { split: PdfSplitState; onClose: () => void }) {
  const [width, setWidth] = useState(SPLIT_DEFAULT);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const dockedRight = split.side === 'right';

  const beginResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = { startX: e.clientX, startW: width };
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      // The pane is docked to the right: dragging left widens it.
      const max = Math.max(SPLIT_MIN, window.innerWidth - 360);
      setWidth(Math.min(max, Math.max(SPLIT_MIN, d.startW - (ev.clientX - d.startX))));
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (dockedRight) {
    return (
      <div className="pdf-split pdf-split-docked" role="complementary" aria-label="PDF in the right sidebar">
        <div className="pdf-split-inner">
          <PdfViewer key={split.path} path={split.path} mode="split" initialPage={split.page} highlight={split.rect} gotoNonce={split.nonce} onClose={onClose} />
        </div>
      </div>
    );
  }

  return (
    <div className="pdf-split" ref={ref} style={{ width }} role="complementary" aria-label="PDF split view">
      <div className="pdf-split-resize" onPointerDown={beginResize} title="Drag to resize the PDF pane" />
      <div className="pdf-split-inner">
        <PdfViewer key={split.path} path={split.path} mode="split" initialPage={split.page} highlight={split.rect} gotoNonce={split.nonce} onClose={onClose} />
      </div>
    </div>
  );
}

/**
 * Full-page PDF reader: the PDF fills the main area. Any note tiles on the
 * page (created by "excerpt tile" / "send to note" from the PDF's own page)
 * sit in a collapsible excerpts column on the right.
 */
export function PdfOwnPage({ page }: { page: Page }) {
  const ws = useStore((s) => s.ws);
  const pdfGoto = useStore((s) => s.pdfGoto);
  const followPdfAnchor = useStore((s) => s.followPdfAnchor);
  const openPageByTitle = useStore((s) => s.openPageByTitle);
  const removeTile = useStore((s) => s.removeTile);
  const pushToast = useStore((s) => s.pushToast);
  const citationRefs = ws.references;
  const styleId = getSettings(ws.settings).citations?.style;
  const attachments = ws.attachments;
  const notes = page.tiles.filter((t) => t.type === 'note' || t.type === 'callout');
  const [showNotes, setShowNotes] = useState(notes.length > 0);
  useEffect(() => {
    if (notes.length > 0) setShowNotes(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes.length > 0]);

  const goto = pdfGoto && pdfGoto.mode === 'own' && (pdfGoto.pageId === page.id || !pdfGoto.pageId) ? pdfGoto : null;
  const pages = ws.pages;
  const resolve = useCallback((title: string) => pages.find((p) => p.title.trim().toLowerCase() === title.trim().toLowerCase())?.id ?? null, [pages]);

  return (
    <div className="pdf-own">
      <div className="pdf-own-main">
        <PdfViewer key={page.pdfPath} path={page.pdfPath!} mode="page" initialPage={goto?.page} highlight={goto?.rect} gotoNonce={goto?.nonce} />
      </div>
      {notes.length > 0 && showNotes && (
        <aside className="pdf-notes" aria-label="Excerpts from this PDF">
          <div className="pdf-notes-head">
            <BookOpen size={14} />
            <span>Excerpts</span>
            <span className="pdf-notes-count">{notes.length}</span>
            <button type="button" className="icon-btn" onClick={() => setShowNotes(false)} title="Hide excerpts" aria-label="Hide excerpts">
              <PanelRightClose size={14} />
            </button>
          </div>
          <div className="pdf-notes-scroll">
            {notes.map((t) => (
              <div key={t.id} className="pdf-note-card" data-tile-id={t.id}>
                <div className="pdf-note-head">
                  <div className="pdf-note-title">{t.title || (t.id === 'main' ? page.title : 'Note')}</div>
                  <button
                    type="button"
                    className="pdf-note-del"
                    title="Delete this excerpt"
                    aria-label={`Delete excerpt: ${t.title || 'Note'}`}
                    onClick={() => {
                      removeTile(page.id, t.id);
                      pushToast('Excerpt deleted');
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <MarkdownView
                  source={t.content ?? ''}
                  compact
                  resolve={resolve}
                  onWikiLink={(title, heading, _resolved, tile) => openPageByTitle(title, heading, tile)}
                  resolveAttachment={(p) => findAttachment(attachments, p)}
                  pageId={page.id}
                  tileId={t.id}
                  {...citationRenderProps(page, citationRefs, styleId)}
                  onPdfAnchor={(anchor: PdfAnchor) => {
                    if (anchor.path === page.pdfPath) {
                      // Same PDF: jump the page's own viewer directly.
                      useStore.setState({ pdfGoto: { ...anchor, nonce: Date.now(), mode: 'own', pageId: page.id } });
                    } else {
                      followPdfAnchor(anchor, { pageId: page.id, tileId: t.id });
                    }
                  }}
                />
              </div>
            ))}
          </div>
        </aside>
      )}
      {notes.length > 0 && !showNotes && (
        <button type="button" className="pdf-notes-reopen btn btn-sm" onClick={() => setShowNotes(true)} title="Show the excerpts taken from this PDF">
          <BookOpen size={13} /> Excerpts · {notes.length}
        </button>
      )}
    </div>
  );
}