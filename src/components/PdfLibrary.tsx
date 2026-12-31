import { useState } from 'react';
import { BookMarked, FileText, PanelLeftOpen, PanelRightOpen, Plus, SquareSplitHorizontal, Trash2 } from 'lucide-react';
import { useStore } from '../store/store';
import type { PdfDoc, Reference } from '../lib/types';
import { pdfDisplayTitle, pdfReference } from '../lib/pdf';
import { formatOne } from '../lib/citations';
import { plainCitation } from '../lib/citationStyles';
import { PdfPickButton } from './TileView';

/** Left-sidebar library of PDFs stored in the vault. */
export function PdfLibrary({ onDone }: { onDone?: () => void }) {
  const ws = useStore((s) => s.ws);
  const openPdfPage = useStore((s) => s.openPdfPage);
  const openPdfSplit = useStore((s) => s.openPdfSplit);
  const openPage = useStore((s) => s.openPage);
  const pushToast = useStore((s) => s.pushToast);
  const [confirm, setConfirm] = useState<string | null>(null);
  const pdfs = ws.pdfs ?? [];
  const refs = ws.references ?? [];
  const styleId = ws.settings?.citations?.style;

  const open = (doc: PdfDoc, mode: 'page' | 'split-left' | 'split-right') => {
    if (mode === 'page') {
      openPdfPage(doc.path, { page: doc.lastPage ?? 1 });
      onDone?.();
    } else {
      openPdfSplit(doc.path, { page: doc.lastPage ?? 1, side: mode === 'split-right' ? 'right' : 'left' });
    }
  };

  // The PDFs own page (if created) is the notes companion for it.
  const ownPage = (doc: PdfDoc) => ws.pages.find((p) => p.pdfPath === doc.path);

  const forget = (doc: PdfDoc) => {
    // Remove the entry from the library; the file itself stays in the vault folder.
    const next = { ...ws, pdfs: (ws.pdfs ?? []).filter((d) => d.path !== doc.path) };
    useStore.setState({ ws: next });
    pushToast(`Removed “${pdfDisplayTitle(doc)}” from the PDF library (the file stays in the vault)`);
  };

  return (
    <div className="pdf-library">
      <div className="pdf-library-head">
        <span className="pdf-library-title">
          <FileText size={14} /> PDF library
        </span>
        <PdfPickButton
          pageId={ws.activePageId ?? ws.pages[0]?.id ?? ''}
          label="Add PDF"
          primary
          onPicked={(path, doc) => {
            openPdfPage(path, { page: 1 });
            void doc;
            onDone?.();
          }}
        />
      </div>
      {pdfs.length === 0 ? (
        <div className="glossary-empty">
          <FileText size={24} />
          <h3>No PDFs yet</h3>
          <p>Add a textbook chapter, lecture slides or paper. It is copied into your vault, opens in the built-in reader, and can be cited and excerpted.</p>
        </div>
      ) : (
        <div className="pdf-library-list">
          {pdfs.map((doc) => {
            const ref: Reference | undefined = pdfReference(doc, refs);
            const page = ownPage(doc);
            return (
              <div key={doc.path} className={`pdf-lib-item${ws.pages.some((p) => p.id === ws.activePageId && p.pdfPath === doc.path) ? ' active' : ''}`}>
                <div className="pdf-lib-main">
                  <div className="pdf-lib-title" title={doc.path}>
                    {pdfDisplayTitle(doc)}
                  </div>
                  <div className="pdf-lib-meta">
                    {doc.pageCount ? `${doc.pageCount} pages` : 'PDF'}
                    {doc.size ? ` · ${doc.size > 1048576 ? `${(doc.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(doc.size / 1024))} KB`}` : ''}
                    {doc.lastPage && doc.lastPage > 1 ? ` · read to p. ${doc.lastPage}` : ''}
                  </div>
                  {ref ? (
                    <div className="pdf-lib-ref" title={plainCitation(formatOne(ref, styleId))}>
                      <BookMarked size={11} /> [@{ref.key}] {ref.authors?.[0]?.family ?? ''}{ref.year ? ` ${ref.year}` : ''}
                    </div>
                  ) : (
                    <div className="pdf-lib-ref unassigned">No citation assigned</div>
                  )}
                </div>
                <div className="pdf-lib-actions">
                  <button type="button" className="icon-btn" title="Open as its own page" aria-label={`Open ${pdfDisplayTitle(doc)} as its own page`} onClick={() => open(doc, 'page')}>
                    <FileText size={14} />
                  </button>
                  <button type="button" className="icon-btn" title="Open in the split window beside the canvas" aria-label={`Open ${pdfDisplayTitle(doc)} in a split window`} onClick={() => open(doc, 'split-left')}>
                    <SquareSplitHorizontal size={14} />
                  </button>
                  <button type="button" className="icon-btn" title="Open in the right sidebar" aria-label={`Open ${pdfDisplayTitle(doc)} in the right sidebar`} onClick={() => open(doc, 'split-right')}>
                    <PanelLeftOpen size={14} />
                  </button>
                  {page && (
                    <button
                      type="button"
                      className="icon-btn"
                      title="Open the notes page for this PDF"
                      aria-label="Open notes page"
                      onClick={() => {
                        openPage(page.id);
                        onDone?.();
                      }}
                    >
                      <PanelRightOpen size={14} />
                    </button>
                  )}
                  {confirm === doc.path ? (
                    <button
                      type="button"
                      className="btn btn-sm refs-del-confirm"
                      title="Confirm removal from the library"
                      onClick={() => {
                        forget(doc);
                        setConfirm(null);
                      }}
                    >
                      Remove?
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="icon-btn refs-del"
                      title="Remove from the PDF library"
                      aria-label="Remove from the PDF library"
                      onClick={() => {
                        setConfirm(doc.path);
                        setTimeout(() => setConfirm((c) => (c === doc.path ? null : c)), 3000);
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="pdf-library-foot">
        <Plus size={12} /> PDFs land next to your notes in the vault; “Open as page” creates a reading page with an excerpts column.
      </div>
    </div>
  );
}