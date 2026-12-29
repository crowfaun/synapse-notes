import React, { useEffect, useMemo, useState } from 'react';
import { Check, Folder as FolderIcon, Loader2, Sparkles, X } from 'lucide-react';
import { useStore } from '../store/store';
import type { Folder, GlossaryScope } from '../lib/types';
import { findDuplicateTerm, normalizeTerm, type NewGlossaryTerm } from '../lib/glossary';

type ScopeKind = GlossaryScope['kind'];

interface Props {
  /** Prefilled term name (e.g. the selected text). */
  initialTerm?: string;
  initialDefinition?: string;
  initialScope?: GlossaryScope;
  initialAliases?: string[];
  /** Page the term is being created from. */
  sourcePageId?: string;
  /** Title of the page, sent to the AI as context. */
  pageTitle?: string;
  /** Surrounding note text, sent to the AI as context. */
  snippet?: string;
  saveLabel?: string;
  onSave: (input: NewGlossaryTerm) => void;
  onCancel: () => void;
}

/** Depth-first list of folders with their nesting depth. */
function flattenFolders(folders: Folder[]): { folder: Folder; depth: number }[] {
  const out: { folder: Folder; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    for (const f of folders) {
      if (f.parentId !== parentId || seen.has(f.id)) continue;
      seen.add(f.id);
      out.push({ folder: f, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  // Orphans (parent missing) still show up at the root.
  for (const f of folders) if (!seen.has(f.id)) out.push({ folder: f, depth: 0 });
  return out;
}

/** Shared form for creating or editing a glossary term, with optional AI definition. */
export function GlossaryForm({ initialTerm = '', initialDefinition = '', initialScope, initialAliases, sourcePageId, pageTitle, snippet, saveLabel = 'Save term', onSave, onCancel }: Props) {
  const folders = useStore((s) => s.ws.folders);
  const pages = useStore((s) => s.ws.pages);
  const generate = useStore((s) => s.generateGlossaryDefinition);
  const page = pages.find((p) => p.id === sourcePageId);

  const [term, setTerm] = useState(initialTerm);
  const [aliases, setAliases] = useState((initialAliases ?? []).join(', '));
  const [definition, setDefinition] = useState(initialDefinition);
  const [kind, setKind] = useState<ScopeKind>(initialScope?.kind ?? 'page');
  const [folderIds, setFolderIds] = useState<string[]>(() => {
    if (initialScope?.kind === 'folders') return initialScope.folderIds;
    return page?.folderId ? [page.folderId] : [];
  });
  const [aiGenerated, setAiGenerated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dup, setDup] = useState<string | null>(null);
  const existing = useStore((s) => s.ws.glossary);
  // Captured once on mount: the modal is keyed by term id, so this stays the term being edited.
  const [editingId] = useState(() => useStore.getState().glossaryEditingId);
  const setGlossaryEditingId = useStore((s) => s.setGlossaryEditingId);
  useEffect(() => () => setGlossaryEditingId(null), [setGlossaryEditingId]);

  const flat = useMemo(() => flattenFolders(folders), [folders]);
  const cleanTerm = normalizeTerm(term);
  const canSave = cleanTerm.length > 0 && (kind !== 'folders' || folderIds.length > 0);

  const scope = (): GlossaryScope => {
    if (kind === 'vault') return { kind: 'vault' };
    if (kind === 'folders') return { kind: 'folders', folderIds };
    return { kind: 'page', pageId: sourcePageId ?? page?.id ?? '' };
  };

  const toggleFolder = (id: string) =>
    setFolderIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const runAi = async () => {
    if (!cleanTerm || busy) return;
    setBusy(true);
    setError(null);
    try {
      const text = await generate(cleanTerm, { pageTitle: pageTitle ?? page?.title, snippet });
      setDefinition(text);
      setAiGenerated(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSave) return;
    const clash = findDuplicateTerm((existing ?? []).filter((t) => t.id !== editingId), cleanTerm, scope());
    if (clash) {
      setDup(`“${clash.term}” already exists with this scope. Change the scope, or edit the existing term from the glossary list.`);
      return;
    }
    setDup(null);
    const aliasList = aliases
      .split(',')
      .map((a) => normalizeTerm(a))
      .filter((a) => a && a.toLowerCase() !== cleanTerm.toLowerCase());
    onSave({
      term: cleanTerm,
      definition: definition.trim(),
      scope: scope(),
      ...(aliasList.length ? { aliases: aliasList } : {}),
      sourcePageId: sourcePageId ?? page?.id,
      aiGenerated: aiGenerated || undefined,
    });
  };

  return (
    <form className="glossary-form" onSubmit={submit}>
      <label className="glossary-field">
        <span className="glossary-label">Term</span>
        <input className="eb-input" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="e.g. Frank-Starling law" autoFocus aria-label="Glossary term" />
      </label>

      <label className="glossary-field">
        <span className="glossary-label">Also matches (optional, comma separated)</span>
        <input className="eb-input" value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="e.g. Starling curve, FSL" aria-label="Glossary aliases" />
      </label>

      <div className="glossary-field">
        <span className="glossary-label">Show this term on</span>
        <div className="glossary-scope-tabs" role="group" aria-label="Glossary scope">
          <button type="button" className={`eb-chip${kind === 'page' ? ' active' : ''}`} onClick={() => setKind('page')} title="Only on this page">
            This page
          </button>
          <button type="button" className={`eb-chip${kind === 'folders' ? ' active' : ''}`} onClick={() => setKind('folders')} disabled={folders.length === 0} title="On pages in the chosen folders and their subfolders">
            Folders…
          </button>
          <button type="button" className={`eb-chip${kind === 'vault' ? ' active' : ''}`} onClick={() => setKind('vault')} title="On every page in the vault">
            Entire vault
          </button>
        </div>
        {kind === 'page' && <div className="glossary-hint">Only appears on {page ? `“${page.title}”` : 'this page'}.</div>}
        {kind === 'vault' && <div className="glossary-hint">Appears on every page in the vault.</div>}
        {kind === 'folders' && (
          <div className="glossary-folder-list" role="group" aria-label="Folders">
            {flat.map(({ folder, depth }) => {
              const on = folderIds.includes(folder.id);
              return (
                <button
                  key={folder.id}
                  type="button"
                  className={`glossary-folder${on ? ' on' : ''}`}
                  style={{ paddingLeft: 8 + depth * 14 }}
                  onClick={() => toggleFolder(folder.id)}
                  aria-pressed={on}
                >
                  <span className="glossary-folder-check">{on ? <Check size={11} /> : null}</span>
                  <FolderIcon size={13} />
                  <span>{folder.name}</span>
                </button>
              );
            })}
            {folderIds.length === 0 && <div className="glossary-hint">Pick at least one folder. Subfolders are included automatically.</div>}
          </div>
        )}
      </div>

      <label className="glossary-field">
        <span className="glossary-label">
          Definition
          <button type="button" className="btn btn-sm btn-ghost glossary-ai-btn" onClick={runAi} disabled={!cleanTerm || busy} title="Ask the configured AI provider to draft a definition">
            {busy ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />}
            {busy ? 'Generating…' : definition.trim() ? 'Regenerate with AI' : 'Generate with AI'}
          </button>
        </span>
        <textarea
          className="eb-textarea glossary-def"
          value={definition}
          onChange={(e) => {
            setDefinition(e.target.value);
            setAiGenerated(false);
          }}
          placeholder="Write a short definition, or let AI draft one you can edit."
          rows={4}
          aria-label="Glossary definition"
        />
      </label>
      {error && (
        <div className="glossary-error" role="alert">
          AI couldn’t generate a definition: {error}
        </div>
      )}
      {dup && (
        <div className="glossary-error" role="alert">
          {dup}
        </div>
      )}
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

interface ModalProps {
  title: string;
  initialTerm?: string;
  initialDefinition?: string;
  initialScope?: GlossaryScope;
  initialAliases?: string[];
  sourcePageId?: string;
  pageTitle?: string;
  snippet?: string;
  saveLabel?: string;
  onSave: (input: NewGlossaryTerm) => void;
  onClose: () => void;
}

/** Centered modal wrapping the glossary form (used by the right panel and full glossary view). */
export function GlossaryTermModal({ title, onClose, ...form }: ModalProps) {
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
      <div className="glossary-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="glossary-modal-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} title="Close" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <GlossaryForm {...form} onCancel={onClose} />
      </div>
    </div>
  );
}
