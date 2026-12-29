import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, RefreshCw, Search } from 'lucide-react';
import type { AiSettings } from '../lib/types';
import { categorizeModels, fetchModels, filterModels, formatContext, type ModelOption } from '../lib/models';

interface Props {
  ai: AiSettings;
  /** Called when the user picks a model. */
  onSelect: (id: string) => void;
}

/**
 * Model chooser for the AI settings.
 * - Ollama: a dropdown of the models downloaded locally (from /api/tags).
 * - Cloud providers: a popover with tabs grouping the provider's models
 *   (Free / Gemini / DeepSeek … for OpenRouter, families for the others).
 */
export function ModelPicker({ ai, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<string>('');
  const rootRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isOllama = ai.provider === 'ollama';
  const tabs = useMemo(() => categorizeModels(ai.provider, models), [ai.provider, models]);
  const activeTab = tabs.find((t) => t.id === tab) ?? tabs[0];
  const visible = useMemo(() => {
    const base = tabs.length ? (activeTab?.models ?? []) : models;
    return filterModels(base, query);
  }, [tabs, activeTab, models, query]);

  const load = async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError(null);
    try {
      const list = await fetchModels(ai, ctrl.signal);
      setModels(list);
      if (!list.length) setError(isOllama ? 'No models downloaded yet — run `ollama pull llama3.1:8b`.' : 'No models returned by this provider.');
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setModels([]);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  // Load when the popover opens, and reset when the provider changes.
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setTab('');
    void load();
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ai.provider, ai.baseUrl, ai.apiKey]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const pick = (id: string) => {
    onSelect(id);
    setOpen(false);
  };

  return (
    <div className="model-picker" ref={rootRef}>
      <button
        type="button"
        className={`model-picker-btn${open ? ' open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Choose a model"
      >
        <span className={`model-picker-value${ai.model ? '' : ' placeholder'}`}>{ai.model || 'Choose a model…'}</span>
        <ChevronDown size={14} className="model-picker-chevron" />
      </button>

      {open && (
        <div className={`model-picker-pop${isOllama ? ' compact' : ''}`} role="listbox" aria-label="Models">
          {!isOllama && (
            <div className="model-picker-search">
              <Search size={13} />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search models…"
                aria-label="Search models"
                spellCheck={false}
              />
              <button type="button" className="icon-btn" onClick={() => void load()} title="Refresh model list" aria-label="Refresh model list" disabled={loading}>
                <RefreshCw size={13} className={loading ? 'spin' : undefined} />
              </button>
            </div>
          )}

          {tabs.length > 0 && (
            <div className="model-picker-tabs" role="tablist" aria-label="Model groups">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab?.id === t.id}
                  className={`model-picker-tab${activeTab?.id === t.id ? ' active' : ''}`}
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                  <span className="model-picker-count">{t.models.length}</span>
                </button>
              ))}
            </div>
          )}

          <div className="model-picker-list">
            {loading && <div className="model-picker-empty">Loading models…</div>}
            {!loading && error && (
              <div className="model-picker-error">
                <span>{error}</span>
                <button type="button" className="btn btn-sm" onClick={() => void load()}>
                  Retry
                </button>
              </div>
            )}
            {!loading && !error && visible.length === 0 && <div className="model-picker-empty">{query ? 'No models match your search.' : 'No models available.'}</div>}
            {!loading &&
              visible.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="option"
                  aria-selected={m.id === ai.model}
                  className={`model-picker-item${m.id === ai.model ? ' active' : ''}`}
                  onClick={() => pick(m.id)}
                  title={m.id}
                >
                  <span className="model-picker-item-main">
                    <span className="model-picker-item-id">{m.id}</span>
                    {m.name && m.name !== m.id && <span className="model-picker-item-name">{m.name}</span>}
                  </span>
                  <span className="model-picker-item-meta">
                    {m.free && <span className="model-picker-badge free">Free</span>}
                    {m.contextLength != null && <span className="model-picker-badge">{formatContext(m.contextLength)}</span>}
                    {m.id === ai.model && <Check size={13} />}
                  </span>
                </button>
              ))}
          </div>

          {isOllama && (
            <div className="model-picker-foot">
              <span>{loading ? 'Detecting local models…' : `${models.length} downloaded model${models.length === 1 ? '' : 's'}`}</span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => void load()} disabled={loading}>
                <RefreshCw size={12} className={loading ? 'spin' : undefined} /> Refresh
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
