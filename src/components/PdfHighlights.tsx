import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, FileText, Highlighter, Pencil, Search, Trash2, X } from 'lucide-react';
import { useStore } from '../store/store';
import type { PdfHighlight } from '../lib/types';
import { filterHighlights, highlightColors, highlightTitles, pdfDisplayTitle } from '../lib/pdf';

/** Colour swatches offered when editing a highlight. */
const SWATCHES = ['#ffe066', '#a9e34b', '#74c0fc', '#faa2c1', '#d0bfff', '#ffc078', '#ff8787', '#63e6be'];

/**
 * Searchable browser for every PDF highlight in the vault. Filter by one or
 * more PDFs, by colour, by title, or by free text (highlight text, title, note
 * or tags). Clicking a result jumps the PDF to that passage.
 */
export function PdfHighlightsBrowser() {
  const open = useStore((s) => s.pdfHighlightsOpen);
  const initialPaths = useStore((s) => s.pdfHighlightsPaths);
  const close = useStore((s) => s.closePdfHighlights);
  const ws = useStore((s) => s.ws);
  const followPdfAnchor = useStore((s) => s.followPdfAnchor);
  const updatePdfHighlight = useStore((s) => s.updatePdfHighlight);
  const deletePdfHighlight = useStore((s) => s.deletePdfHighlight);
  const pushToast = useStore((s) => s.pushToast);

  const [paths, setPaths] = useState<string[]>([]);
  const [color, setColor] = useState<string | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [draftTags, setDraftTags] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  // Reset the filters each time the browser is opened.
  useEffect(() => {
    if (!open) return;
    setPaths(initialPaths);
    setColor(null);
    setTitle(null);
    setQuery('');
    setEditing(null);
    const t = setTimeout(() => searchRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [open, initialPaths]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  const all = ws.pdfHighlights ?? [];
  const pdfs = ws.pdfs ?? [];
  const docTitle = (path: string) => {
    const doc = pdfs.find((d) => d.path === path);
    return doc ? pdfDisplayTitle(doc) : (path.split('/').pop() ?? path).replace(/\.pdf$/i, '');
  };

  const colors = useMemo(() => highlightColors(all), [all]);
  const titles = useMemo(() => highlightTitles(all), [all]);
  const results = useMemo(() => {
    const list = filterHighlights(all, { paths, color, title, query });
    return [...list].sort((a, b) => b.createdAt - a.createdAt);
  }, [all, paths, color, title, query]);

  if (!open) return null;

  const togglePath = (path: string) => setPaths((prev) => (prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]));
  const startEdit = (h: PdfHighlight) => {
    setEditing(h.id);
    setDraftTitle(h.title ?? '');
    setDraftNote(h.note ?? '');
    setDraftTags((h.tags ?? []).join(', '));
  };
  const saveEdit = (h: PdfHighlight) => {
    const tags = draftTags
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    updatePdfHighlight(h.id, { title: draftTitle.trim() || undefined, note: draftNote.trim() || undefined, tags: tags.length ? tags : undefined });
    setEditing(null);
  };
  const jump = (h: PdfHighlight) => {
    close();
    followPdfAnchor({ path: h.path, page: h.page, ...(h.rects[0] ? { rect: h.rects[0] } : {}) });
  };

  return (
    <div className="overlay pdf-hl-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="pdf-hl-browser" role="dialog" aria-label="PDF highlights">
        <div className="pdf-hl-head">
          <Highlighter size={17} />
          <div className="pdf-hl-head-text">
            <h2>Highlights</h2>
            <span>
              {results.length} of {all.length} highlight{all.length === 1 ? '' : 's'}
              {paths.length ? ` · ${paths.length} PDF${paths.length === 1 ? '' : 's'} selected` : ''}
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={close} title="Close highlights" aria-label="Close highlights">
            <X size={16} />
          </button>
        </div>

        <div className="pdf-hl-filters">
          <div className="pdf-hl-search">
            <Search size={14} />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search highlight text, titles, notes or tags…"
              aria-label="Search highlights"
            />
            {query && (
              <button type="button" className="icon-btn" onClick={() => setQuery('')} title="Clear search" aria-label="Clear search">
                <X size={13} />
              </button>
            )}
          </div>

          <div className="pdf-hl-filter-row">
            <span className="pdf-hl-filter-label">PDFs</span>
            <div className="pdf-hl-chips">
              <button type="button" className={`pdf-hl-chip${paths.length === 0 ? ' active' : ''}`} onClick={() => setPaths([])}>
                All PDFs
              </button>
              {pdfs.map((d) => (
                <button
                  key={d.path}
                  type="button"
                  className={`pdf-hl-chip${paths.includes(d.path) ? ' active' : ''}`}
                  onClick={() => togglePath(d.path)}
                  title={d.path}
                >
                  {paths.includes(d.path) && <Check size={11} />}
                  <FileText size={11} /> {pdfDisplayTitle(d)}
                </button>
              ))}
            </div>
          </div>

          <div className="pdf-hl-filter-row">
            <span className="pdf-hl-filter-label">Colour</span>
            <div className="pdf-hl-chips">
              <button type="button" className={`pdf-hl-chip${color === null ? ' active' : ''}`} onClick={() => setColor(null)}>
                Any
              </button>
              {colors.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`pdf-hl-swatch${color === c ? ' active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setColor(color === c ? null : c)}
                  title={`Only ${c} highlights`}
                  aria-label={`Filter by colour ${c}`}
                  aria-pressed={color === c}
                />
              ))}
            </div>
          </div>

          {titles.length > 0 && (
            <div className="pdf-hl-filter-row">
              <span className="pdf-hl-filter-label">Title</span>
              <div className="pdf-hl-chips">
                <button type="button" className={`pdf-hl-chip${title === null ? ' active' : ''}`} onClick={() => setTitle(null)}>
                  Any
                </button>
                {titles.map((t) => (
                  <button key={t} type="button" className={`pdf-hl-chip${title === t ? ' active' : ''}`} onClick={() => setTitle(title === t ? null : t)}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="pdf-hl-list">
          {results.length === 0 && (
            <div className="pdf-hl-empty">
              <Highlighter size={26} />
              <h3>{all.length === 0 ? 'No highlights yet' : 'No highlights match these filters'}</h3>
              <p>
                {all.length === 0
                  ? 'Select text in any PDF and pick a colour to highlight it. Highlights are saved with the PDF and can be searched here.'
                  : 'Try clearing the search or choosing different PDFs, colours or titles.'}
              </p>
            </div>
          )}
          {results.map((h) => {
            const isEditing = editing === h.id;
            return (
              <div key={h.id} className="pdf-hl-card" style={{ ['--hl-color' as string]: h.color }}>
                <div className="pdf-hl-card-bar" style={{ background: h.color }} />
                <div className="pdf-hl-card-body">
                  <div className="pdf-hl-card-meta">
                    <button type="button" className="pdf-hl-doc" onClick={() => jump(h)} title="Open this passage in the PDF">
                      <BookOpen size={12} /> {docTitle(h.path)} · p. {h.page}
                    </button>
                    {h.title && <span className="pdf-hl-title">{h.title}</span>}
                    <span className="pdf-hl-card-actions">
                      <button type="button" className="icon-btn" onClick={() => (isEditing ? setEditing(null) : startEdit(h))} title="Edit title, note and tags" aria-label="Edit highlight">
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => {
                          deletePdfHighlight(h.id);
                          pushToast('Highlight deleted');
                        }}
                        title="Delete highlight"
                        aria-label="Delete highlight"
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  </div>
                  <button type="button" className="pdf-hl-quote" onClick={() => jump(h)} title="Jump to this passage">
                    {h.text}
                  </button>
                  {h.note && !isEditing && <div className="pdf-hl-note">{h.note}</div>}
                  {!!h.tags?.length && !isEditing && (
                    <div className="pdf-hl-tags">
                      {h.tags.map((t) => (
                        <span key={t} className="pdf-hl-tag">
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                  {isEditing && (
                    <div className="pdf-hl-edit">
                      <label>
                        <span>Title</span>
                        <input value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} placeholder="e.g. Definition, Exam pearl" aria-label="Highlight title" />
                      </label>
                      <label>
                        <span>Note</span>
                        <textarea value={draftNote} onChange={(e) => setDraftNote(e.target.value)} rows={2} placeholder="Your note on this passage…" aria-label="Highlight note" />
                      </label>
                      <label>
                        <span>Tags</span>
                        <input value={draftTags} onChange={(e) => setDraftTags(e.target.value)} placeholder="comma, separated, tags" aria-label="Highlight tags" />
                      </label>
                      <div className="pdf-hl-edit-colors">
                        {SWATCHES.map((c) => (
                          <button
                            key={c}
                            type="button"
                            className={`pdf-hl-swatch${h.color === c ? ' active' : ''}`}
                            style={{ background: c }}
                            onClick={() => updatePdfHighlight(h.id, { color: c })}
                            title={`Recolour to ${c}`}
                            aria-label={`Recolour to ${c}`}
                          />
                        ))}
                      </div>
                      <div className="pdf-hl-edit-actions">
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => saveEdit(h)}>
                          Save
                        </button>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
