import React, { useMemo, useRef, useState } from 'react';
import { Check, ClipboardCopy, Download, FilePlus2, FileText, Loader2, Pencil, Plus, RefreshCw, Search, SquareSplitHorizontal, Trash2, Upload, X } from 'lucide-react';
import { getSettings, useStore } from '../store/store';
import { DEFAULT_CITATION_SETTINGS, type CitationSettings, type Reference } from '../lib/types';
import { formatOne, normalizeDoi, parseReferencesImport, searchReferences, toBibTeX, toRis, type NewReference } from '../lib/citations';
import { CITATION_STYLES, citationRuns, getCitationStyle, plainCitation } from '../lib/citationStyles';
import { ReferenceModal } from './ReferenceForm';
import { PdfPickButton } from './TileView';

interface Props {
  /** Compact layout for the right-hand sidebar; false renders the full-page library. */
  compact?: boolean;
  /** Page the user is looking at, so its citations can be listed first. */
  pageId?: string | null;
  /** Called when a citation is inserted into the active note (editor toolbar popover). */
  onInsertCite?: (key: string) => void;
}

type StyleKey = 'text' | 'vancouver' | 'ama' | 'apa' | 'harvard' | 'mla' | 'chicago';

function styledRef(ref: Reference, style: StyleKey, fallback: string): { text: string; plain: string } {
  const id = style === 'text' ? fallback : style;
  const text = formatOne(ref, id);
  return { text, plain: plainCitation(text) };
}

/** Citation manager: library list, style previews, DOI lookup, imports and Zotero sync. */
export function ReferencesView({ compact = false, pageId = null, onInsertCite }: Props) {
  const ws = useStore((s) => s.ws);
  const settings = getSettings(ws.settings);
  const citations: CitationSettings = { ...DEFAULT_CITATION_SETTINGS, ...(settings.citations ?? {}) };
  const styleId = getCitationStyle(citations.style).id;
  const refs = ws.references ?? [];
  const updateSettings = useStore((s) => s.updateSettings);
  const addReference = useStore((s) => s.addReference);
  const updateReference = useStore((s) => s.updateReference);
  const deleteReference = useStore((s) => s.deleteReference);
  const importReferences = useStore((s) => s.importReferences);
  const syncFromZotero = useStore((s) => s.syncFromZotero);
  const addReferenceFromDoi = useStore((s) => s.addReferenceFromDoi);
  const pushToast = useStore((s) => s.pushToast);
  const openPdfPage = useStore((s) => s.openPdfPage);
  const openPdfSplit = useStore((s) => s.openPdfSplit);
  const assignPdfReference = useStore((s) => s.assignPdfReference);

  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Reference | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [doi, setDoi] = useState('');
  const [busy, setBusy] = useState<'doi' | 'zotero' | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [zoteroOpen, setZoteroOpen] = useState(false);
  const [zoteroUrl, setZoteroUrl] = useState(citations.zoteroLocalUrl ?? 'http://127.0.0.1:23119');
  const [zoteroKey, setZoteroKey] = useState(citations.zoteroApiKey ?? '');
  const [zoteroUser, setZoteroUser] = useState(citations.zoteroUserId ?? '');
  const [copied, setCopied] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const page = pageId ? ws.pages.find((p) => p.id === pageId) : null;
  const workspaceActivePage = ws.activePageId ?? ws.pages[0]?.id ?? null;
  const citedHere = useMemo(() => {
    if (!page) return new Set<string>();
    const out = new Set<string>();
    for (const t of page.tiles) {
      if (t.type !== 'note' && t.type !== 'callout') continue;
      for (const m of (t.content ?? '').matchAll(/\[-?@([A-Za-z0-9_][\w:.-]*)/g)) out.add(m[1].replace(/\.+$/, ''));
    }
    return out;
  }, [page]);

  const filtered = useMemo(() => searchReferences(refs, query), [refs, query]);
  const ordered = useMemo(() => {
    if (!page) return filtered;
    // Cited-on-this-page references float to the top.
    return [...filtered].sort((a, b) => Number(citedHere.has(b.key)) - Number(citedHere.has(a.key)));
  }, [filtered, citedHere, page]);

  const copy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? null : c)), 1400);
    } catch {
      pushToast('Couldn’t access the clipboard');
    }
  };

  const runDoi = async () => {
    if (!normalizeDoi(doi)) {
      pushToast('Enter a DOI first');
      return;
    }
    setBusy('doi');
    try {
      const r = await addReferenceFromDoi(doi);
      pushToast(`Added “${r.title.slice(0, 60)}”`);
      setDoi('');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const runImport = (text: string) => {
    if (!text.trim()) return;
    try {
      const parsed = parseReferencesImport(text);
      if (!parsed.refs.length) {
        pushToast('No references found in that text');
        return;
      }
      const res = importReferences(parsed.refs);
      pushToast(`Imported ${parsed.format === 'csl' ? 'CSL-JSON' : parsed.format === 'bibtex' ? 'BibTeX' : 'RIS'}: ${res.added} added, ${res.updated} updated`);
      setImportText('');
      setImportOpen(false);
    } catch (e) {
      pushToast(`Import failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const runZotero = async () => {
    setBusy('zotero');
    updateSettings({ citations: { ...citations, zoteroLocalUrl: zoteroUrl.trim() || 'http://127.0.0.1:23119', zoteroApiKey: zoteroKey.trim() || undefined, zoteroUserId: zoteroUser.trim() || undefined } });
    try {
      const res = await syncFromZotero();
      pushToast(`Zotero: ${res.added} added, ${res.updated} updated (${res.total} items)`);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const exportLibrary = (kind: 'bibtex' | 'ris' | 'csl') => {
    const text = kind === 'bibtex' ? toBibTeX(refs) : kind === 'ris' ? toRis(refs) : JSON.stringify(refs.map((r) => ({ ...r })), null, 2);
    const blob = new Blob([text], { type: kind === 'bibtex' ? 'application/x-bibtex' : kind === 'ris' ? 'application/x-research-info-systems' : 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `synapse-references.${kind === 'bibtex' ? 'bib' : kind === 'ris' ? 'ris' : 'json'}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => runImport(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  const saveNew = (draft: NewReference) => {
    const r = addReference(draft);
    setAdding(false);
    pushToast(`Reference added · cite with [@${r.key}]`);
  };

  const saveEdit = (draft: NewReference) => {
    if (!editing) return;
    const prevKey = editing.key;
    updateReference(editing.id, draft);
    setEditing(null);
    const newKey = draft.key && draft.key !== prevKey ? draft.key : prevKey;
    pushToast(newKey !== prevKey ? `Reference saved · [@${prevKey}] citations renamed to [@${newKey}]` : 'Reference saved');
  };

  return (
    <div className={`refs-view${compact ? ' refs-compact' : ''}`}>
      <div className="refs-toolbar">
        <div className="glossary-search refs-search">
          <Search size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, author, journal, DOI…" aria-label="Search references" />
          {query && (
            <button type="button" className="icon-btn" onClick={() => setQuery('')} title="Clear search" aria-label="Clear search">
              <X size={13} />
            </button>
          )}
        </div>
        {!compact && (
          <div className="refs-style-row">
            <label className="refs-style-label" htmlFor="refs-style-select">
              Style
            </label>
            <select id="refs-style-select" className="eb-input refs-style-select" value={styleId} onChange={(e) => updateSettings({ citations: { ...citations, style: e.target.value } })} title="Output style used for in-text citations and the bibliography">
              {CITATION_STYLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="spacer" />
        {onInsertCite ? null : (
          <>
            <button type="button" className="btn btn-sm" onClick={() => setImportOpen((v) => !v)} title="Import BibTeX, RIS or CSL-JSON">
              <Upload size={12} /> Import
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setZoteroOpen((v) => !v)} title="Zotero integration">
              <RefreshCw size={12} /> Zotero
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setAdding(true)}>
              <Plus size={13} /> New reference
            </button>
          </>
        )}
      </div>

      {!onInsertCite && (
        <div className="refs-quick-add">
          <div className="refs-doi">
            <label className="refs-mini-label" htmlFor="refs-doi-input">
              Add by DOI
            </label>
            <div className="refs-doi-row">
              <input id="refs-doi-input" className="eb-input" value={doi} onChange={(e) => setDoi(e.target.value)} placeholder="10.1056/NEJMoa2034577 or https://doi.org/…" onKeyDown={(e) => { if (e.key === 'Enter') void runDoi(); }} />
              <button type="button" className="btn btn-sm" onClick={() => void runDoi()} disabled={busy === 'doi'}>
                {busy === 'doi' ? <Loader2 size={12} className="spin" /> : <Search size={12} />} Fetch &amp; add
              </button>
            </div>
          </div>
          <div className="refs-io">
            <span className="refs-mini-label">Export</span>
            <div className="refs-io-row">
              <button type="button" className="btn btn-sm btn-ghost" disabled={!refs.length} onClick={() => exportLibrary('bibtex')} title="Export the library as BibTeX">
                <Download size={12} /> BibTeX
              </button>
              <button type="button" className="btn btn-sm btn-ghost" disabled={!refs.length} onClick={() => exportLibrary('ris')} title="Export the library as RIS">
                <Download size={12} /> RIS
              </button>
              <button type="button" className="btn btn-sm btn-ghost" disabled={!refs.length} onClick={() => copy(toBibTeX(refs), 'library')} title="Copy the whole library as BibTeX">
                {copied === 'library' ? <Check size={12} /> : <ClipboardCopy size={12} />} Copy all
              </button>
            </div>
          </div>
        </div>
      )}

      {importOpen && (
        <div className="refs-panel-box">
          <div className="refs-box-title">
            <Upload size={13} /> Import references
          </div>
          <div className="refs-box-hint">Paste a BibTeX, RIS or CSL-JSON export (Zotero, PubMed, EndNote, Mendeley…), or choose a file.</div>
          <textarea className="eb-textarea refs-import-text" rows={5} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={'@article{smith2023,\n  title = {…},\n  author = {Smith, Jane},\n  year = {2023}\n}'} />
          <div className="eb-pop-actions">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => fileRef.current?.click()}>
              <FilePlus2 size={12} /> Choose file…
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setImportOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => runImport(importText)} disabled={!importText.trim()}>
              Import
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".bib,.bibtex,.ris,.json,.csl,.txt"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.target.value = '';
            }}
          />
        </div>
      )}

      {zoteroOpen && (
        <div className="refs-panel-box refs-zotero-box">
          <div className="refs-box-title">
            <RefreshCw size={13} /> Zotero
          </div>
          <div className="refs-box-hint">
            Pull your Zotero library into Synapse. For the local connection, Zotero 7 must be running with <strong>Settings → Advanced → Miscellaneous → “Allow other applications on this computer to communicate with Zotero”</strong> enabled. Items are matched by their Zotero key, so syncing again only refreshes metadata and keeps your citation keys stable.
          </div>
          <label className="glossary-field">
            <span className="glossary-label">Local API URL</span>
            <input className="eb-input" value={zoteroUrl} onChange={(e) => setZoteroUrl(e.target.value)} placeholder="http://127.0.0.1:23119" aria-label="Zotero local API URL" />
          </label>
          <div className="ref-row-2">
            <label className="glossary-field">
              <span className="glossary-label">Web API key (optional)</span>
              <input className="eb-input" type="password" value={zoteroKey} onChange={(e) => setZoteroKey(e.target.value)} placeholder="From zotero.org/settings/keys" aria-label="Zotero API key" autoComplete="off" />
            </label>
            <label className="glossary-field">
              <span className="glossary-label">Zotero user ID (for Web API)</span>
              <input className="eb-input" value={zoteroUser} onChange={(e) => setZoteroUser(e.target.value)} placeholder="e.g. 1234567" aria-label="Zotero user ID" />
            </label>
          </div>
          <div className="eb-pop-actions">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setZoteroOpen(false)}>
              Close
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void runZotero()} disabled={busy === 'zotero'}>
              {busy === 'zotero' ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />} Sync from Zotero
            </button>
          </div>
        </div>
      )}

      <div className="refs-scroll">
        {refs.length === 0 && (
          <div className="glossary-empty">
            <ClipboardCopy size={26} />
            <h3>No references yet</h3>
            <p>
              Add a reference by DOI, import a BibTeX / RIS / CSL-JSON file, or sync your Zotero library. Then cite it in any note by typing <code>[@key]</code> — try <code>[@smith2023]</code> — and add a <code>:::bibliography</code> block to list the sources.
            </p>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setAdding(true)}>
              <Plus size={13} /> Add your first reference
            </button>
          </div>
        )}
        {refs.length > 0 && filtered.length === 0 && <div className="glossary-empty"><p>No references match your search.</p></div>}
        {ordered.map((r) => {
          const open = expanded === r.id;
          // The active style is listed first and highlighted; the rest follow in a stable order.
          const allFormats: { key: StyleKey; label: string }[] = [
            { key: 'vancouver', label: 'Vancouver' },
            { key: 'ama', label: 'AMA 11' },
            { key: 'apa', label: 'APA 7' },
            { key: 'harvard', label: 'Harvard' },
            { key: 'mla', label: 'MLA 9' },
            { key: 'chicago', label: 'Chicago 17' },
          ];
          const cur = allFormats.find((fmt) => fmt.key === styleId) ?? allFormats[0];
          const formats = [cur, ...allFormats.filter((fmt) => fmt.key !== cur.key)];
          return (
            <article key={r.id} className={`refs-card${open ? ' open' : ''}${citedHere.has(r.key) ? ' cited' : ''}`}>
              <div className="refs-card-main" onClick={() => setExpanded(open ? null : r.id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setExpanded(open ? null : r.id); }} aria-expanded={open}>
                <div className="refs-card-title">{r.title}</div>
                <div className="refs-card-meta">
                  {r.authors?.length ? <span>{r.authors[0].family}{r.authors.length > 1 ? ` et al.` : ''}</span> : null}
                  {r.year ? <span>{r.year}</span> : null}
                  {r.container ? <span className="refs-card-journal">{r.container}</span> : null}
                  {r.pdfPath ? <span className="refs-badge pdf"><FileText size={10} /> PDF</span> : null}
                  {r.zoteroKey ? <span className="refs-badge zotero">Zotero</span> : null}
                  {citedHere.has(r.key) ? <span className="refs-badge cited">Cited here</span> : null}
                </div>
              </div>
              <div className="refs-card-actions">
                <button
                  type="button"
                  className="refs-key-chip"
                  title={`Copy citation marker [@${r.key}]`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onInsertCite) onInsertCite(r.key);
                    else void copy(`[@${r.key}]`, `key-${r.id}`);
                  }}
                >
                  {copied === `key-${r.id}` ? 'Copied!' : `[@${r.key}]`}
                </button>
                <button type="button" className="icon-btn" title="Copy formatted citation" aria-label="Copy formatted citation" onClick={(e) => { e.stopPropagation(); void copy(plainCitation(formatOne(r, styleId)), r.id); }}>
                  {copied === r.id ? <Check size={13} /> : <ClipboardCopy size={13} />}
                </button>
                {!onInsertCite && (
                  <>
                    <button type="button" className="icon-btn" title="Edit reference" aria-label="Edit reference" onClick={(e) => { e.stopPropagation(); setEditing(r); }}>
                      <Pencil size={13} />
                    </button>
                    {confirmId === r.id ? (
                      <button type="button" className="btn btn-sm refs-del-confirm" onClick={(e) => { e.stopPropagation(); deleteReference(r.id); setConfirmId(null); pushToast('Reference deleted'); }} title="Confirm delete">
                        Delete?
                      </button>
                    ) : (
                      <button type="button" className="icon-btn refs-del" title="Delete reference" aria-label="Delete reference" onClick={(e) => { e.stopPropagation(); setConfirmId(r.id); setTimeout(() => setConfirmId((c) => (c === r.id ? null : c)), 3000); }}>
                        <Trash2 size={13} />
                      </button>
                    )}
                  </>
                )}
              </div>
              {open && (
                <div className="refs-card-detail">
                  {formats.map((fmt) => {
                    const out = styledRef(r, fmt.key, styleId);
                    return (
                      <div key={fmt.key} className={`refs-format${fmt.key === styleId ? ' refs-format-active' : ''}`}>
                        <div className="refs-format-head">
                          <span className="refs-format-label">{fmt.label}</span>
                          <button type="button" className="icon-btn refs-format-copy" title={`Copy ${fmt.label} citation`} aria-label={`Copy ${fmt.label} citation`} onClick={() => void copy(out.plain, `${r.id}-${fmt.key}`)}>
                            {copied === `${r.id}-${fmt.key}` ? <Check size={12} /> : <ClipboardCopy size={12} />}
                          </button>
                        </div>
                        <div className="refs-format-text">
                          {citationRuns(out.text).map((run, i) => (run.italic ? <em key={i}>{run.text}</em> : <React.Fragment key={i}>{run.text}</React.Fragment>))}
                        </div>
                      </div>
                    );
                  })}
                  <div className="refs-card-pdf">
                    {r.pdfPath ? (
                      <>
                        <button type="button" className="btn btn-sm" onClick={(e) => { e.stopPropagation(); openPdfPage(r.pdfPath!, { page: 1 }); setExpanded(null); }} title="Open the assigned PDF as its own page">
                          <FileText size={12} /> Open PDF
                        </button>
                        <button type="button" className="btn btn-sm" onClick={(e) => { e.stopPropagation(); openPdfSplit(r.pdfPath!, { page: 1 }); setExpanded(null); }} title="Open the assigned PDF in the split window">
                          <SquareSplitHorizontal size={12} /> Split view
                        </button>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={(e) => { e.stopPropagation(); updateReference(r.id, { pdfPath: undefined }); assignPdfReference(r.pdfPath!, null); pushToast('PDF unassigned from this reference'); }} title="Detach the PDF from this reference">
                          Unassign
                        </button>
                      </>
                    ) : (
                      <PdfPickButton
                        pageId={workspaceActivePage ?? ''}
                        label="Assign a PDF"
                        onPicked={(path) => {
                          assignPdfReference(path, r.id);
                          pushToast(`PDF assigned to [@${r.key}]`);
                        }}
                      />
                    )}
                  </div>
                  <div className="refs-card-links">
                    {r.doi ? (
                      <a href={`https://doi.org/${normalizeDoi(r.doi)}`} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>
                        doi:{normalizeDoi(r.doi)}
                      </a>
                    ) : null}
                    {r.url ? (
                      <a href={r.url} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>
                        {r.url.length > 48 ? `${r.url.slice(0, 48)}…` : r.url}
                      </a>
                    ) : null}
                    {r.tags?.length ? <span className="refs-tags">{r.tags.map((t) => `#${t}`).join(' ')}</span> : null}
                    {r.zoteroKey ? <span className="refs-zotero-key">Zotero key {r.zoteroKey}</span> : null}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {adding && (
        <ReferenceModal
          title="New reference"
          onClose={() => setAdding(false)}
          onSave={(draft) => {
            saveNew(draft);
          }}
        />
      )}
      {editing && (
        <ReferenceModal
          title="Edit reference"
          initial={editing}
          saveLabel="Save changes"
          onClose={() => setEditing(null)}
          onSave={(draft) => saveEdit(draft)}
        />
      )}
    </div>
  );
}
