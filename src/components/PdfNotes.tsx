import { useCallback, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, FileText, NotebookPen, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useStore, getSettings } from '../store/store';
import type { PdfNote } from '../lib/types';
import { MarkdownView } from '../lib/markdown';
import { citationRenderProps } from '../lib/citations';
import { findAttachment } from '../lib/attachments';
import { pdfDisplayTitle } from '../lib/pdf';
import { WikiLinkTextarea } from './WikiLinkTextarea';

interface Props {
  /** Vault-relative path of the PDF the notes belong to. */
  path: string;
  /** Page the reader is on (used for new notes and the jump target). */
  page: number;
  /**
   * `side` lives in the PDF reader's side panel: notes for this PDF only, with
   * a composer for the current page. `panel` lives in the right sidebar: every
   * PDF's notes, grouped by PDF, so they can be read while writing tiles.
   */
  variant: 'side' | 'panel';
  /** Jump the reader to a page (side variant: the viewer that hosts the panel). */
  onJump?: (page: number) => void;
}

/** Summary notes written while reading PDFs. */
export function PdfNotesPanel({ path, page, variant, onJump }: Props) {
  const ws = useStore((s) => s.ws);
  const addPdfNote = useStore((s) => s.addPdfNote);
  const updatePdfNote = useStore((s) => s.updatePdfNote);
  const deletePdfNote = useStore((s) => s.deletePdfNote);
  const followPdfAnchor = useStore((s) => s.followPdfAnchor);
  const openPageByTitle = useStore((s) => s.openPageByTitle);
  const pushToast = useStore((s) => s.pushToast);
  const pages = ws.pages;
  const attachments = ws.attachments;
  const styleId = getSettings(ws.settings).citations?.style;
  const allNotes = ws.pdfNotes ?? [];
  const pdfs = ws.pdfs ?? [];

  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftText, setDraftText] = useState('');
  const [draftPage, setDraftPage] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [filterPath, setFilterPath] = useState<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const docTitle = useCallback(
    (p: string) => {
      const doc = pdfs.find((d) => d.path === p);
      return doc ? pdfDisplayTitle(doc) : (p.split('/').pop() ?? p).replace(/\.pdf$/i, '');
    },
    [pdfs],
  );

  const resolve = useCallback((t: string) => pages.find((p) => p.title.trim().toLowerCase() === t.trim().toLowerCase())?.id ?? null, [pages]);
  const resolveAttachment = useCallback((p: string) => findAttachment(attachments, p), [attachments]);
  const citationProps = useMemo(() => citationRenderProps(null, ws.references, styleId), [ws.references, styleId]);

  const notes = useMemo(() => {
    const list = variant === 'side' ? allNotes.filter((n) => n.path === path) : allNotes;
    return [...list].sort((a, b) => a.page - b.page || a.createdAt - b.createdAt);
  }, [allNotes, path, variant]);

  // Group by PDF (panel) or keep a flat page-ordered list (side).
  const groups = useMemo(() => {
    if (variant === 'side') return [{ path, notes }];
    const byPath = new Map<string, PdfNote[]>();
    for (const n of notes) {
      if (filterPath && n.path !== filterPath) continue;
      const list = byPath.get(n.path) ?? [];
      list.push(n);
      byPath.set(n.path, list);
    }
    return [...byPath.entries()].map(([p, list]) => ({ path: p, notes: list })).sort((a, b) => docTitle(a.path).localeCompare(docTitle(b.path)));
  }, [variant, notes, path, filterPath, docTitle]);

  const pathsWithNotes = useMemo(() => [...new Set(allNotes.map((n) => n.path))].sort((a, b) => docTitle(a).localeCompare(docTitle(b))), [allNotes, docTitle]);

  const submit = () => {
    const body = text.trim();
    if (!body) {
      composerRef.current?.focus();
      return;
    }
    addPdfNote({ path, page, ...(title.trim() ? { title: title.trim() } : {}), text: body });
    setTitle('');
    setText('');
    pushToast(`Note saved on p. ${page}`);
  };

  const startEdit = (n: PdfNote) => {
    setEditingId(n.id);
    setDraftTitle(n.title ?? '');
    setDraftText(n.text);
    setDraftPage(String(n.page));
  };

  const saveEdit = (n: PdfNote) => {
    const body = draftText.trim();
    if (!body) return;
    const p = Math.max(1, Math.round(Number(draftPage) || n.page));
    updatePdfNote(n.id, { title: draftTitle.trim() || undefined, text: body, page: p });
    setEditingId(null);
  };

  const jump = (n: PdfNote) => {
    if (variant === 'side' && onJump) onJump(n.page);
    else followPdfAnchor({ path: n.path, page: n.page });
  };

  const toggleGroup = (p: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });

  const renderNote = (n: PdfNote) => {
    const editing = editingId === n.id;
    return (
      <div key={n.id} className={`pdf-sum-card${editing ? ' editing' : ''}`} data-note-id={n.id}>
        <div className="pdf-sum-head">
          <button type="button" className="pdf-sum-page" onClick={() => jump(n)} title={`Jump to p. ${n.page}`}>
            p. {n.page}
          </button>
          {editing ? (
            <input className="pdf-sum-title-input" value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} placeholder="Title (optional)" aria-label="Note title" />
          ) : (
            <span className="pdf-sum-title">{n.title || 'Summary note'}</span>
          )}
          <span className="pdf-sum-actions">
            {editing ? (
              <>
                <button type="button" className="icon-btn" onClick={() => saveEdit(n)} title="Save note" aria-label="Save note">
                  <Check size={13} />
                </button>
                <button type="button" className="icon-btn" onClick={() => setEditingId(null)} title="Cancel" aria-label="Cancel editing">
                  <X size={13} />
                </button>
              </>
            ) : (
              <>
                <button type="button" className="icon-btn" onClick={() => startEdit(n)} title="Edit note" aria-label="Edit note">
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn pdf-sum-del"
                  onClick={() => {
                    deletePdfNote(n.id);
                    pushToast('Note deleted');
                  }}
                  title="Delete note"
                  aria-label="Delete note"
                >
                  <Trash2 size={13} />
                </button>
              </>
            )}
          </span>
        </div>
        {editing ? (
          <>
            <div className="pdf-sum-edit-row">
              <label>
                <span>Page</span>
                <input type="number" min={1} value={draftPage} onChange={(e) => setDraftPage(e.target.value)} aria-label="Note page" />
              </label>
            </div>
            <WikiLinkTextarea
              value={draftText}
              onChange={setDraftText}
              className="pdf-sum-input"
              placeholder="Write your summary… type [[ to link a page"
              ariaLabel="Edit note text"
              excludePageId={ws.activePageId ?? undefined}
              tilePageTitle={pages.find((p) => p.id === ws.activePageId)?.title}
            />
            <div className="pdf-sum-edit-actions">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => saveEdit(n)}>
                Save
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditingId(null)}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <div className="pdf-sum-body">
            <MarkdownView
              source={n.text}
              compact
              resolve={resolve}
              onWikiLink={(t, heading, _resolved, tile) => openPageByTitle(t, heading, tile)}
              resolveAttachment={resolveAttachment}
              pageId={ws.activePageId ?? ''}
              {...citationProps}
              onPdfAnchor={(anchor) => followPdfAnchor(anchor)}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`pdf-sum pdf-sum-${variant}`} aria-label="PDF summary notes">
      {variant === 'side' && (
        <div className="pdf-sum-composer">
          <div className="pdf-sum-composer-head">
            <NotebookPen size={13} />
            <span>Summary note · p. {page}</span>
          </div>
          <input className="pdf-sum-title-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional) — e.g. Cranial nerves overview" aria-label="New note title" />
          <WikiLinkTextarea
            value={text}
            onChange={setText}
            className="pdf-sum-input"
            placeholder="Write what this page is about in your own words… type [[ to link a page"
            ariaLabel="New summary note"
            textareaRef={composerRef}
            excludePageId={ws.activePageId ?? undefined}
            tilePageTitle={pages.find((p) => p.id === ws.activePageId)?.title}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="pdf-sum-composer-foot">
            <span className="pdf-sum-hint">Ctrl+Enter to save</span>
            <button type="button" className="btn btn-sm btn-primary" onClick={submit} disabled={!text.trim()}>
              <Plus size={12} /> Add note
            </button>
          </div>
        </div>
      )}

      {variant === 'panel' && pathsWithNotes.length > 1 && (
        <div className="pdf-sum-filters">
          <button type="button" className={`pdf-hl-chip${filterPath === null ? ' active' : ''}`} onClick={() => setFilterPath(null)}>
            All PDFs
          </button>
          {pathsWithNotes.map((p) => (
            <button key={p} type="button" className={`pdf-hl-chip${filterPath === p ? ' active' : ''}`} onClick={() => setFilterPath(filterPath === p ? null : p)} title={p}>
              <FileText size={11} /> {docTitle(p)}
            </button>
          ))}
        </div>
      )}

      <div className="pdf-sum-list">
        {groups.length === 0 && (
          <div className="pdf-sum-empty">
            <NotebookPen size={22} />
            <p>
              {variant === 'side'
                ? 'No summary notes for this PDF yet. Write one above while you read — it is saved with the PDF and shows up in the Notes tab of the right sidebar.'
                : 'No summary notes yet. Open a PDF, open its side panel and use the Notes tab to write summary notes while you read.'}
            </p>
          </div>
        )}
        {groups.map((g) => {
          const isCollapsed = collapsed.has(g.path);
          return (
            <div key={g.path} className="pdf-sum-group">
              {variant === 'panel' && (
                <button type="button" className="pdf-sum-group-head" onClick={() => toggleGroup(g.path)} aria-expanded={!isCollapsed} title={g.path}>
                  {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  <FileText size={13} />
                  <span className="pdf-sum-group-title">{docTitle(g.path)}</span>
                  <span className="pdf-sum-count">{g.notes.length}</span>
                </button>
              )}
              {!isCollapsed && g.notes.map(renderNote)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
