import React, { useEffect, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { REF_TYPES, type RefName, type Reference, type RefType } from '../lib/types';
import { lookupDoi, normalizeDoi, type NewReference } from '../lib/citations';

export const REF_TYPE_LABELS: Record<RefType, string> = {
  'article-journal': 'Journal article',
  'article-magazine': 'Magazine article',
  'article-newspaper': 'Newspaper article',
  book: 'Book',
  chapter: 'Book chapter',
  report: 'Report / guideline',
  thesis: 'Thesis / dissertation',
  webpage: 'Web page',
  dataset: 'Dataset',
  software: 'Software / app',
  manuscript: 'Unpublished manuscript',
  other: 'Other',
};

interface Props {
  initial?: Reference;
  saveLabel?: string;
  onSave: (draft: NewReference) => void;
  onCancel: () => void;
}

interface NameRow {
  family: string;
  given: string;
  literal: boolean;
}

function toRows(names: RefName[] | undefined): NameRow[] {
  return (names ?? []).map((n) => ({ family: n.family, given: n.given ?? '', literal: !!n.literal || !n.given }));
}

function fromRows(rows: NameRow[]): RefName[] {
  const out: RefName[] = [];
  for (const r of rows) {
    const family = r.family.trim();
    const given = r.given.trim();
    if (!family && !given) continue;
    if (r.literal || !given) out.push({ family: family || given, literal: true });
    else out.push({ family, given });
  }
  return out;
}

const BLANK = {
  type: 'article-journal' as RefType,
  title: '',
  key: '',
  year: '',
  date: '',
  container: '',
  edition: '',
  volume: '',
  issue: '',
  pages: '',
  publisher: '',
  place: '',
  doi: '',
  url: '',
  accessed: '',
  abstract: '',
  tags: '',
  notes: '',
};

/** Modal form for adding or editing a reference in the built-in citation manager. */
export function ReferenceForm({ initial, saveLabel = 'Save reference', onSave, onCancel }: Props) {
  const [type, setType] = useState<RefType>(initial?.type ?? BLANK.type);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [key, setKey] = useState(initial?.key ?? '');
  const [authors, setAuthors] = useState<NameRow[]>(toRows(initial?.authors));
  const [editors, setEditors] = useState<NameRow[]>(toRows(initial?.editors));
  const [showEditors, setShowEditors] = useState(!!initial?.editors?.length);
  const [fields, setFields] = useState({
    year: initial?.year ? String(initial.year) : '',
    date: initial?.date ?? '',
    container: initial?.container ?? '',
    edition: initial?.edition ?? '',
    volume: initial?.volume ?? '',
    issue: initial?.issue ?? '',
    pages: initial?.pages ?? '',
    publisher: initial?.publisher ?? '',
    place: initial?.place ?? '',
    doi: initial?.doi ?? '',
    url: initial?.url ?? '',
    accessed: initial?.accessed ?? '',
    abstract: initial?.abstract ?? '',
    tags: (initial?.tags ?? []).join(', '),
    notes: initial?.notes ?? '',
  });
  const [doiInput, setDoiInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const f = (k: keyof typeof fields, v: string) => setFields((prev) => ({ ...prev, [k]: v }));
  const isJournal = type === 'article-journal' || type === 'article-magazine' || type === 'article-newspaper';
  const isChapter = type === 'chapter';
  const isBookLike = !isJournal && !isChapter && type !== 'webpage';

  const containerLabel = isJournal ? 'Journal' : isChapter ? 'Book title' : type === 'webpage' ? 'Website' : type === 'report' ? 'Issuing body' : type === 'thesis' ? 'University' : 'Series / container';
  const canSave = title.trim().length > 0 || authors.some((a) => a.family.trim());

  const lookup = async () => {
    const doi = normalizeDoi(doiInput || fields.doi);
    if (!doi) {
      setError('Enter a DOI (e.g. 10.1056/NEJMoa2034577) to fetch details.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const draft = await lookupDoi(doi);
      setType(draft.type);
      setTitle(draft.title);
      setAuthors(toRows(draft.authors));
      if (draft.editors?.length) {
        setEditors(toRows(draft.editors));
        setShowEditors(true);
      }
      setFields((prev) => ({
        ...prev,
        year: draft.year ? String(draft.year) : '',
        date: draft.date ?? '',
        container: draft.container ?? '',
        edition: draft.edition ?? '',
        volume: draft.volume ?? '',
        issue: draft.issue ?? '',
        pages: draft.pages ?? '',
        publisher: draft.publisher ?? '',
        place: draft.place ?? '',
        doi: draft.doi ?? doi,
        url: draft.url ?? '',
        abstract: draft.abstract ?? '',
        tags: (draft.tags ?? []).join(', '),
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    const yearNum = Number(fields.year);
    const tags = fields.tags
      .split(/[,;]/)
      .map((t) => t.trim().replace(/^#/, '').toLowerCase())
      .filter(Boolean);
    const draft: NewReference = {
      type,
      title: title.trim() || 'Untitled',
      ...(key.trim() ? { key: key.trim() } : {}),
      authors: fromRows(authors),
      ...(showEditors && fromRows(editors).length ? { editors: fromRows(editors) } : {}),
      ...(fields.year && Number.isFinite(yearNum) ? { year: yearNum } : {}),
      ...(fields.date.trim() ? { date: fields.date.trim() } : {}),
      ...(fields.container.trim() ? { container: fields.container.trim() } : {}),
      ...(fields.edition.trim() ? { edition: fields.edition.trim() } : {}),
      ...(fields.volume.trim() ? { volume: fields.volume.trim() } : {}),
      ...(fields.issue.trim() ? { issue: fields.issue.trim() } : {}),
      ...(fields.pages.trim() ? { pages: fields.pages.trim() } : {}),
      ...(fields.publisher.trim() ? { publisher: fields.publisher.trim() } : {}),
      ...(fields.place.trim() ? { place: fields.place.trim() } : {}),
      ...(fields.doi.trim() ? { doi: normalizeDoi(fields.doi) } : {}),
      ...(fields.url.trim() ? { url: fields.url.trim() } : {}),
      ...(fields.accessed.trim() ? { accessed: fields.accessed.trim() } : {}),
      ...(fields.abstract.trim() ? { abstract: fields.abstract.trim() } : {}),
      ...(tags.length ? { tags } : {}),
      ...(fields.notes.trim() ? { notes: fields.notes.trim() } : {}),
      source: initial?.source ?? 'manual',
      ...(initial?.zoteroKey ? { zoteroKey: initial.zoteroKey } : {}),
      ...(initial?.zoteroLibrary ? { zoteroLibrary: initial.zoteroLibrary } : {}),
    };
    if (initial) {
      // Preserve the original key unless the user renamed it.
      draft.key = key.trim() || initial.key;
    } else if (!key.trim()) {
      delete draft.key;
    }
    onSave(draft);
  };

  const setAuthor = (i: number, patch: Partial<NameRow>) => setAuthors((prev) => prev.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));
  const setEditor = (i: number, patch: Partial<NameRow>) => setEditors((prev) => prev.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  return (
    <form className="glossary-form ref-form" onSubmit={submit}>
      <div className="ref-doi-row">
        <label className="glossary-field ref-doi-field">
          <span className="glossary-label">Fill from DOI (Crossref)</span>
          <input className="eb-input" value={doiInput} onChange={(e) => setDoiInput(e.target.value)} placeholder="10.1056/NEJMoa2034577" aria-label="DOI lookup" />
        </label>
        <button type="button" className="btn btn-sm ref-doi-btn" onClick={() => void lookup()} disabled={busy} title="Fetch title, authors, journal and year from Crossref">
          {busy ? <Loader2 size={12} className="spin" /> : <Search size={12} />} Look up
        </button>
      </div>
      {error && (
        <div className="glossary-error" role="alert">
          {error}
        </div>
      )}

      <div className="ref-row-2">
        <label className="glossary-field">
          <span className="glossary-label">Type</span>
          <select className="eb-input" value={type} onChange={(e) => setType(e.target.value as RefType)} aria-label="Reference type">
            {REF_TYPES.map((t) => (
              <option key={t} value={t}>
                {REF_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="glossary-field">
          <span className="glossary-label">Citation key {initial ? '' : '(auto if empty)'}</span>
          <input className="eb-input ref-key-input" value={key} onChange={(e) => setKey(e.target.value)} placeholder="e.g. smith2023" aria-label="Citation key" />
        </label>
      </div>

      <label className="glossary-field">
        <span className="glossary-label">Title</span>
        <input className="eb-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title of the article, chapter or book" autoFocus aria-label="Title" />
      </label>

      <div className="glossary-field">
        <span className="glossary-label">Authors</span>
        {authors.length === 0 && <div className="glossary-hint">No authors yet — add one below. For organisations tick “Org”.</div>}
        {authors.map((a, i) => (
          <div key={i} className="ref-name-row">
            <input className="eb-input" value={a.family} onChange={(e) => setAuthor(i, { family: e.target.value })} placeholder={a.literal ? 'Organisation name' : 'Family name'} aria-label={`Author ${i + 1} family name`} />
            <input className="eb-input" value={a.given} onChange={(e) => setAuthor(i, { given: e.target.value, literal: false })} placeholder="Given names" aria-label={`Author ${i + 1} given names`} disabled={a.literal} />
            <label className="ref-org-toggle" title="Organisation or group author">
              <input type="checkbox" checked={a.literal} onChange={(e) => setAuthor(i, { literal: e.target.checked })} /> Org
            </label>
            <button type="button" className="icon-btn" onClick={() => setAuthors((prev) => prev.filter((_, idx) => idx !== i))} title="Remove author" aria-label="Remove author">
              <X size={13} />
            </button>
          </div>
        ))}
        <div className="ref-name-add">
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAuthors((prev) => [...prev, { family: '', given: '', literal: false }])}>
            + Add author
          </button>
          {!showEditors && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowEditors(true)}>
              + Add editors
            </button>
          )}
        </div>
      </div>

      {showEditors && (
        <div className="glossary-field">
          <span className="glossary-label">Editors</span>
          {editors.map((a, i) => (
            <div key={i} className="ref-name-row">
              <input className="eb-input" value={a.family} onChange={(e) => setEditor(i, { family: e.target.value })} placeholder={a.literal ? 'Organisation name' : 'Family name'} aria-label={`Editor ${i + 1} family name`} />
              <input className="eb-input" value={a.given} onChange={(e) => setEditor(i, { given: e.target.value, literal: false })} placeholder="Given names" aria-label={`Editor ${i + 1} given names`} disabled={a.literal} />
              <label className="ref-org-toggle" title="Organisation editor">
                <input type="checkbox" checked={a.literal} onChange={(e) => setEditor(i, { literal: e.target.checked })} /> Org
              </label>
              <button type="button" className="icon-btn" onClick={() => setEditors((prev) => prev.filter((_, idx) => idx !== i))} title="Remove editor" aria-label="Remove editor">
                <X size={13} />
              </button>
            </div>
          ))}
          <div className="ref-name-add">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditors((prev) => [...prev, { family: '', given: '', literal: false }])}>
              + Add editor
            </button>
          </div>
        </div>
      )}

      <div className="ref-row-3">
        <label className="glossary-field">
          <span className="glossary-label">Year</span>
          <input className="eb-input" value={fields.year} onChange={(e) => f('year', e.target.value.replace(/[^\d]/g, '').slice(0, 4))} placeholder="2024" inputMode="numeric" aria-label="Year" />
        </label>
        <label className="glossary-field">
          <span className="glossary-label">Full date (optional)</span>
          <input className="eb-input" value={fields.date} onChange={(e) => f('date', e.target.value)} placeholder="2024-03-12" aria-label="Full date" />
        </label>
        <label className="glossary-field">
          <span className="glossary-label">Accessed (web)</span>
          <input className="eb-input" value={fields.accessed} onChange={(e) => f('accessed', e.target.value)} placeholder="2024-04-01" aria-label="Accessed date" />
        </label>
      </div>

      <label className="glossary-field">
        <span className="glossary-label">{containerLabel}</span>
        <input className="eb-input" value={fields.container} onChange={(e) => f('container', e.target.value)} placeholder={isJournal ? 'e.g. New England Journal of Medicine' : isChapter ? 'Title of the book' : ''} aria-label={containerLabel} />
      </label>

      <div className="ref-row-4">
        {(isJournal || isBookLike || isChapter) && (
          <label className="glossary-field">
            <span className="glossary-label">Volume</span>
            <input className="eb-input" value={fields.volume} onChange={(e) => f('volume', e.target.value)} aria-label="Volume" />
          </label>
        )}
        {isJournal && (
          <label className="glossary-field">
            <span className="glossary-label">Issue</span>
            <input className="eb-input" value={fields.issue} onChange={(e) => f('issue', e.target.value)} aria-label="Issue" />
          </label>
        )}
        {(isJournal || isChapter) && (
          <label className="glossary-field">
            <span className="glossary-label">Pages</span>
            <input className="eb-input" value={fields.pages} onChange={(e) => f('pages', e.target.value)} placeholder="45–67" aria-label="Pages" />
          </label>
        )}
        {type === 'book' && (
          <label className="glossary-field">
            <span className="glossary-label">Edition</span>
            <input className="eb-input" value={fields.edition} onChange={(e) => f('edition', e.target.value)} placeholder="3rd" aria-label="Edition" />
          </label>
        )}
      </div>

      <div className="ref-row-2">
        {(isBookLike || isChapter) && (
          <label className="glossary-field">
            <span className="glossary-label">Publisher</span>
            <input className="eb-input" value={fields.publisher} onChange={(e) => f('publisher', e.target.value)} placeholder={type === 'thesis' ? 'University' : 'e.g. Elsevier'} aria-label="Publisher" />
          </label>
        )}
        {(isBookLike || isChapter) && (
          <label className="glossary-field">
            <span className="glossary-label">Place</span>
            <input className="eb-input" value={fields.place} onChange={(e) => f('place', e.target.value)} placeholder="e.g. Philadelphia" aria-label="Place" />
          </label>
        )}
      </div>

      <div className="ref-row-2">
        <label className="glossary-field">
          <span className="glossary-label">DOI</span>
          <input className="eb-input" value={fields.doi} onChange={(e) => f('doi', e.target.value)} placeholder="10.1056/…" aria-label="DOI" />
        </label>
        <label className="glossary-field">
          <span className="glossary-label">URL</span>
          <input className="eb-input" value={fields.url} onChange={(e) => f('url', e.target.value)} placeholder="https://…" aria-label="URL" />
        </label>
      </div>

      <label className="glossary-field">
        <span className="glossary-label">Tags (comma separated, shared with note tags)</span>
        <input className="eb-input" value={fields.tags} onChange={(e) => f('tags', e.target.value)} placeholder="e.g. cardiology, heart-failure" aria-label="Tags" />
      </label>

      <label className="glossary-field">
        <span className="glossary-label">Notes</span>
        <textarea className="eb-textarea" rows={2} value={fields.notes} onChange={(e) => f('notes', e.target.value)} placeholder="Your own notes on this source…" aria-label="Notes" />
      </label>

      <div className="eb-pop-actions">
        <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-sm btn-primary" disabled={!canSave}>
          {saveLabel}
        </button>
      </div>
    </form>
  );
}

interface ModalProps extends Omit<Props, 'onCancel'> {
  title: string;
  onClose: () => void;
}

/** Centered modal wrapping the reference form. */
export function ReferenceModal({ title, onClose, ...form }: ModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="glossary-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="glossary-modal ref-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="glossary-modal-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} title="Close" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <ReferenceForm {...form} onCancel={onClose} />
      </div>
    </div>
  );
}
