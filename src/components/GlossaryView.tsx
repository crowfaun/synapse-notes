import { useMemo, useState } from 'react';
import { BookA, Folder as FolderIcon, Globe, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { useStore } from '../store/store';
import type { GlossaryTerm } from '../lib/types';
import { groupTermsByLetter, pagesWithTerm, scopeLabel } from '../lib/glossary';
import { GlossaryTermModal } from './GlossaryForm';

type ScopeFilter = 'all' | 'vault' | 'folders' | 'page';

/** Full-page glossary: search, A–Z list, scope filter, add/edit/delete and AI definitions. */
export function GlossaryView() {
  const ws = useStore((s) => s.ws);
  const openPage = useStore((s) => s.openPage);
  const addGlossaryTerm = useStore((s) => s.addGlossaryTerm);
  const updateGlossaryTerm = useStore((s) => s.updateGlossaryTerm);
  const deleteGlossaryTerm = useStore((s) => s.deleteGlossaryTerm);
  const pushToast = useStore((s) => s.pushToast);
  const setStudyOpen = useStore((s) => s.setStudyOpen);
  const setGlossaryEditingId = useStore((s) => s.setGlossaryEditingId);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ScopeFilter>('all');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<GlossaryTerm | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const terms = ws.glossary ?? [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return terms.filter((t) => {
      if (filter !== 'all' && t.scope.kind !== filter) return false;
      if (!q) return true;
      return (
        t.term.toLowerCase().includes(q) ||
        t.definition.toLowerCase().includes(q) ||
        (t.aliases ?? []).some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [terms, query, filter]);

  const groups = useMemo(() => groupTermsByLetter(filtered), [filtered]);
  const counts = useMemo(
    () => ({
      all: terms.length,
      vault: terms.filter((t) => t.scope.kind === 'vault').length,
      folders: terms.filter((t) => t.scope.kind === 'folders').length,
      page: terms.filter((t) => t.scope.kind === 'page').length,
    }),
    [terms],
  );

  const scopeIcon = (t: GlossaryTerm) => {
    if (t.scope.kind === 'vault') return <Globe size={12} />;
    if (t.scope.kind === 'folders') return <FolderIcon size={12} />;
    return <BookA size={12} />;
  };

  return (
    <div className="glossary-view">
      <div className="glossary-toolbar">
        <div className="glossary-search">
          <Search size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search terms, aliases or definitions…" aria-label="Search glossary" />
          {query && (
            <button type="button" className="icon-btn" onClick={() => setQuery('')} title="Clear search" aria-label="Clear search">
              <X size={13} />
            </button>
          )}
        </div>
        <div className="glossary-filters" role="group" aria-label="Filter by scope">
          {(['all', 'vault', 'folders', 'page'] as ScopeFilter[]).map((f) => (
            <button key={f} type="button" className={`eb-chip${filter === f ? ' active' : ''}`} onClick={() => setFilter(f)}>
              {f === 'all' ? 'All' : f === 'vault' ? 'Vault' : f === 'folders' ? 'Folders' : 'Pages'} <span className="glossary-chip-count">{counts[f]}</span>
            </button>
          ))}
        </div>
        <div className="spacer" />
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setAdding(true)}>
          <Plus size={13} /> New term
        </button>
      </div>

      <div className="glossary-scroll">
        {terms.length === 0 && (
          <div className="glossary-empty">
            <BookA size={26} />
            <h3>No glossary terms yet</h3>
            <p>
              Select text in any note and click the <BookA size={13} /> glossary button in the editing bar to turn it into a term. Terms can live on one page, in chosen folders, or across the whole vault.
            </p>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setAdding(true)}>
              <Plus size={13} /> Add your first term
            </button>
          </div>
        )}
        {terms.length > 0 && filtered.length === 0 && <div className="glossary-empty"><p>No terms match your search.</p></div>}
        {groups.map((g) => (
          <section key={g.letter} className="glossary-letter-group">
            <div className="glossary-letter">{g.letter}</div>
            <div className="glossary-entries">
              {g.terms.map((t) => {
                const usedOn = pagesWithTerm(t, ws.pages);
                return (
                  <article key={t.id} className="glossary-entry">
                    <div className="glossary-entry-main">
                      <div className="glossary-entry-head">
                        <h4>{t.term}</h4>
                        {t.aliases?.length ? <span className="glossary-entry-aliases">also {t.aliases.join(', ')}</span> : null}
                        <span className={`glossary-scope-badge scope-${t.scope.kind}`} title={scopeLabel(t.scope, ws.folders, ws.pages)}>
                          {scopeIcon(t)} {scopeLabel(t.scope, ws.folders, ws.pages)}
                        </span>
                        {t.aiGenerated ? (
                          <span className="glossary-ai-badge" title="Definition drafted by AI">
                            <Sparkles size={10} /> AI
                          </span>
                        ) : null}
                      </div>
                      <p className="glossary-entry-def">{t.definition || <em>No definition yet.</em>}</p>
                      {usedOn.length > 0 && (
                        <div className="glossary-entry-pages">
                          <span>Appears on</span>
                          {usedOn.slice(0, 6).map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              className="glossary-page-chip"
                              onClick={() => {
                                openPage(p.id);
                                setStudyOpen(false);
                              }}
                              title={`Open ${p.title}`}
                            >
                              {p.title}
                            </button>
                          ))}
                          {usedOn.length > 6 && <span className="glossary-more">+{usedOn.length - 6} more</span>}
                        </div>
                      )}
                    </div>
                    <div className="glossary-entry-actions">
                      <button type="button" className="icon-btn" onClick={() => { setGlossaryEditingId(t.id); setEditing(t); }} title="Edit term" aria-label={`Edit ${t.term}`}>
                        <Pencil size={14} />
                      </button>
                      {confirmId === t.id ? (
                        <span className="glossary-confirm">
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => { deleteGlossaryTerm(t.id); setConfirmId(null); pushToast(`Deleted “${t.term}”`); }}>
                            Delete
                          </button>
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId(null)}>
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button type="button" className="icon-btn glossary-del" onClick={() => setConfirmId(t.id)} title="Delete term" aria-label={`Delete ${t.term}`}>
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {adding && (
        <GlossaryTermModal
          title="New glossary term"
          sourcePageId={ws.activePageId ?? undefined}
          pageTitle={ws.pages.find((p) => p.id === ws.activePageId)?.title}
          onClose={() => setAdding(false)}
          onSave={(input) => {
            addGlossaryTerm(input);
            setAdding(false);
            pushToast(`Glossary term “${input.term}” added`);
          }}
        />
      )}
      {editing && (
        <GlossaryTermModal
          title="Edit glossary term"
          initialTerm={editing.term}
          initialDefinition={editing.definition}
          initialScope={editing.scope}
          initialAliases={editing.aliases}
          sourcePageId={editing.sourcePageId ?? ws.activePageId ?? undefined}
          pageTitle={ws.pages.find((p) => p.id === (editing.sourcePageId ?? ws.activePageId))?.title}
          saveLabel="Save changes"
          onClose={() => { setEditing(null); setGlossaryEditingId(null); }}
          onSave={(input) => {
            updateGlossaryTerm(editing.id, { term: input.term, definition: input.definition, scope: input.scope, aliases: input.aliases, aiGenerated: input.aiGenerated });
            setEditing(null);
            setGlossaryEditingId(null);
            pushToast(`Glossary term “${input.term}” updated`);
          }}
        />
      )}
    </div>
  );
}

