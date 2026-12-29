import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, GripVertical, Plus, Trash2, X } from 'lucide-react';
import { PROPERTY_SUGGESTIONS, inferType, parseProperties, serializeProperties, type Property, type PropertyType } from '../lib/frontmatter';

interface Props {
  /** Raw frontmatter lines (without the --- fences). */
  value: string | undefined;
  onChange: (raw: string) => void;
  /** Extra key suggestions (e.g. keys already used elsewhere in the workspace). */
  knownKeys?: string[];
  /** Called after the editor closes (e.g. to close a popover). */
  onClose?: () => void;
  autoFocus?: boolean;
}

const TYPE_LABEL: Record<PropertyType, string> = {
  text: 'Aa',
  list: '≡',
  number: '#',
  checkbox: '☑',
  date: '📅',
};

const TYPE_CYCLE: PropertyType[] = ['text', 'list', 'number', 'checkbox', 'date'];

/** Obsidian-style Properties editor: one row per key with type-aware inputs. */
export function FrontmatterEditor({ value, onChange, knownKeys = [], onClose, autoFocus }: Props) {
  const [props, setProps] = useState<Property[]>(() => parseProperties(value));
  const [adding, setAdding] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newType, setNewType] = useState<PropertyType>('text');
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const addRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef(value ?? '');

  // Re-sync when the underlying value changes from outside (e.g. switching tiles).
  useEffect(() => {
    if ((value ?? '') !== lastEmitted.current) {
      setProps(parseProperties(value));
      lastEmitted.current = value ?? '';
    }
  }, [value]);

  useEffect(() => {
    if (adding) addRef.current?.focus();
  }, [adding]);

  useEffect(() => {
    if (!autoFocus) return;
    const t = setTimeout(() => {
      if (props.length === 0) setAdding(true);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus]);

  const emit = (next: Property[]) => {
    setProps(next);
    const raw = serializeProperties(next);
    lastEmitted.current = raw;
    onChange(raw);
  };

  const update = (index: number, patch: Partial<Property>) => emit(props.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  const remove = (index: number) => emit(props.filter((_, i) => i !== index));

  const suggestions = useMemo(() => {
    const used = new Set(props.map((p) => p.key.toLowerCase()));
    const q = newKey.trim().toLowerCase();
    const pool = [...PROPERTY_SUGGESTIONS.map((s) => s.key), ...knownKeys];
    const seen = new Set<string>();
    return pool
      .filter((k) => {
        const lk = k.toLowerCase();
        if (used.has(lk) || seen.has(lk)) return false;
        seen.add(lk);
        return !q || lk.includes(q);
      })
      .slice(0, 8);
  }, [props, newKey, knownKeys]);

  const commitNew = (keyOverride?: string) => {
    const key = (keyOverride ?? newKey).trim().replace(/\s+/g, '-');
    if (!key) {
      setAdding(false);
      return;
    }
    if (props.some((p) => p.key.toLowerCase() === key.toLowerCase())) {
      setNewKey('');
      return;
    }
    const type = keyOverride ? inferType(keyOverride) : newType;
    const prop: Property = { key, type, value: type === 'checkbox' ? 'false' : '' };
    emit([...props, prop]);
    setNewKey('');
    setNewType('text');
    setActiveSuggestion(0);
    // Keep the add row open so several properties can be added in a row.
    requestAnimationFrame(() => addRef.current?.focus());
  };

  const onAddKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestion((a) => Math.min(suggestions.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestion((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (newKey.trim() && suggestions[activeSuggestion] && suggestions[activeSuggestion].toLowerCase().startsWith(newKey.trim().toLowerCase())) {
        commitNew(suggestions[activeSuggestion]);
      } else commitNew();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setAdding(false);
      setNewKey('');
      onClose?.();
    } else if (e.key === 'Tab' && !e.shiftKey && newKey.trim()) {
      e.preventDefault();
      commitNew();
    }
  };

  return (
    <div className="fm-editor" ref={rootRef} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div className="fm-editor-title">Properties</div>
      {props.length === 0 && !adding && <div className="fm-editor-empty">No properties yet.</div>}

      {props.map((p, i) => (
        <div key={`${p.key}-${i}`} className="fm-row">
          <span className="fm-grip" title="Property">
            <GripVertical size={13} />
          </span>
          <span className="fm-key" title={p.key}>
            {p.key}
          </span>
          <span className="fm-value">
            {p.type === 'checkbox' ? (
              <button
                type="button"
                className={`fm-check${p.value === 'true' ? ' on' : ''}`}
                onClick={() => update(i, { value: p.value === 'true' ? 'false' : 'true' })}
                aria-pressed={p.value === 'true'}
                title={p.value === 'true' ? 'True' : 'False'}
              >
                {p.value === 'true' && <Check size={12} strokeWidth={3} />}
              </button>
            ) : p.type === 'list' ? (
              <span className="fm-chips">
                {p.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .map((item, ii) => (
                    <span key={ii} className="fm-chip">
                      {item}
                      <button
                        type="button"
                        title={`Remove ${item}`}
                        onClick={() =>
                          update(i, {
                            value: p.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter((s, si) => s && si !== ii)
                              .join(', '),
                          })
                        }
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                <input
                  className="fm-chip-input"
                  placeholder="Add…"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      const v = (e.target as HTMLInputElement).value.trim();
                      if (v) {
                        const items = p.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean);
                        update(i, { value: [...items, v].join(', ') });
                        (e.target as HTMLInputElement).value = '';
                      }
                    }
                  }}
                />
              </span>
            ) : (
              <input
                className="fm-input"
                type={p.type === 'date' ? 'date' : p.type === 'number' ? 'number' : 'text'}
                value={p.value}
                placeholder="Empty"
                onChange={(e) => update(i, { value: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    onClose?.();
                  }
                }}
              />
            )}
          </span>
          <div className="fm-row-actions">
            <button
              type="button"
              className="fm-type-btn"
              title={`Type: ${p.type} — click to change`}
              onClick={() => {
                const next = TYPE_CYCLE[(TYPE_CYCLE.indexOf(p.type) + 1) % TYPE_CYCLE.length];
                update(i, { type: next, value: next === 'checkbox' ? (p.value === 'true' ? 'true' : 'false') : p.value });
              }}
            >
              {TYPE_LABEL[p.type]}
            </button>
            <button type="button" className="fm-del" title={`Remove ${p.key}`} onClick={() => remove(i)}>
              <Trash2 size={13} />
            </button>
          </div>
        </div>
      ))}

      {adding ? (
        <div className="fm-add-wrap">
          <div className="fm-row fm-row-new">
            <span className="fm-grip">
              <Plus size={13} />
            </span>
            <input
              ref={addRef}
              className="fm-key-input"
              value={newKey}
              placeholder="Empty"
              onChange={(e) => {
                setNewKey(e.target.value);
                setActiveSuggestion(0);
              }}
              onKeyDown={onAddKeyDown}
              onBlur={() => {
                // Delay so a click on a suggestion registers.
                setTimeout(() => {
                  if (!rootRef.current?.contains(document.activeElement)) {
                    setAdding(false);
                    setNewKey('');
                  }
                }, 150);
              }}
              spellCheck={false}
            />
            <span className="fm-value fm-value-hint">
              <button
                type="button"
                className="fm-type-btn"
                title={`Type: ${newType} — click to change`}
                onClick={() => setNewType(TYPE_CYCLE[(TYPE_CYCLE.indexOf(newType) + 1) % TYPE_CYCLE.length])}
              >
                {TYPE_LABEL[newType]}
              </button>
            </span>
          </div>
          {suggestions.length > 0 && (
            <div className="fm-suggest" role="listbox">
              {suggestions.map((s, i) => (
                <button
                  key={s}
                  type="button"
                  role="option"
                  aria-selected={i === activeSuggestion}
                  className={`fm-suggest-item${i === activeSuggestion ? ' active' : ''}`}
                  onMouseEnter={() => setActiveSuggestion(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commitNew(s)}
                >
                  <span className="fm-suggest-icon">{TYPE_LABEL[inferType(s)]}</span>
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <button type="button" className="fm-add-btn" onClick={() => setAdding(true)}>
          <Plus size={14} /> Add property
        </button>
      )}
    </div>
  );
}

