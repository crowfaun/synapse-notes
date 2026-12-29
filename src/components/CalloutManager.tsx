import { useEffect, useMemo, useState } from 'react';
import { MessageSquareQuote, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useStore, getSettings } from '../store/store';
import {
  BUILTIN_CALLOUTS,
  calloutIdFromName,
  calloutStyle,
  calloutTitleStyle,
  isBuiltinCallout,
  mergeCallouts,
  type CalloutBorderStyle,
  type CalloutDef,
  type CalloutStyle,
} from '../lib/callouts';

const BG_SWATCHES = ['#eef0ff', '#e6f7f5', '#fff6e6', '#ffeef2', '#e8f3ff', '#f3e8ff', '#e8f8ee', '#f1f5f9', '#ffffff', '#1c2033'];
const ACCENT_SWATCHES = ['#5b5bd6', '#0f9d8f', '#c47a12', '#d1436a', '#2f7fd6', '#8b4fd8', '#1f9d55', '#64748b'];
const BORDER_STYLES: { id: CalloutBorderStyle; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'dashed', label: 'Dashed' },
  { id: 'dotted', label: 'Dotted' },
  { id: 'none', label: 'None' },
];

function CalloutPreview({ def }: { def: CalloutDef }) {
  const s = def.style;
  return (
    <div className="md-callout cm-preview" style={calloutStyle(s)}>
      <div className="md-callout-title" style={calloutTitleStyle(s)}>
        {s.icon ? `${s.icon} ` : ''}
        {def.name}
      </div>
      <div className="md-callout-body">Callout preview text with a [[wikilink]] and **bold**.</div>
    </div>
  );
}

/** Callout Manager: edit built-in callout styles and create new callouts. */
export function CalloutManager() {
  const ws = useStore((s) => s.ws);
  const saveCallout = useStore((s) => s.saveCallout);
  const deleteCallout = useStore((s) => s.deleteCallout);
  const pushToast = useStore((s) => s.pushToast);
  const settings = getSettings(ws.settings);
  const callouts = useMemo(() => mergeCallouts(settings.callouts), [settings.callouts]);

  const [selectedId, setSelectedId] = useState<string>(callouts[0]?.id ?? 'note');
  const [draft, setDraft] = useState<CalloutDef | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');

  const selected = callouts.find((c) => c.id === selectedId) ?? callouts[0];

  // Load the selected callout into the draft editor.
  useEffect(() => {
    if (selected) setDraft({ ...selected, style: { ...selected.style } });
  }, [selectedId, selected?.name, JSON.stringify(selected?.style)]);

  const patchStyle = (p: Partial<CalloutStyle>) => setDraft((d) => (d ? { ...d, style: { ...d.style, ...p } } : d));

  const save = () => {
    if (!draft) return;
    const name = draft.name.trim() || draft.id;
    saveCallout({ ...draft, name });
    pushToast(`Saved callout “${name}”`);
  };

  const reset = () => {
    if (!draft) return;
    if (isBuiltinCallout(draft.id)) {
      deleteCallout(draft.id);
      const builtin = BUILTIN_CALLOUTS.find((b) => b.id === draft.id);
      if (builtin) setDraft({ ...builtin, style: { ...builtin.style } });
      pushToast(`Reset “${draft.name}” to its default style`);
    } else {
      deleteCallout(draft.id);
      pushToast(`Deleted callout “${draft.name}”`);
      setSelectedId(callouts[0]?.id ?? 'note');
    }
  };

  const create = () => {
    const name = newName.trim();
    if (!name) return;
    const id = calloutIdFromName(name, callouts.map((c) => c.id));
    const def: CalloutDef = { id, name, style: { ...BUILTIN_CALLOUTS[0].style } };
    saveCallout(def);
    setSelectedId(id);
    setCreating(false);
    setNewName('');
    pushToast(`Created callout “${name}” — use it with > [!${id}]`);
  };

  const isCustomised = (id: string) => (settings.callouts ?? []).some((c) => c.id === id);
  const s = draft?.style;

  return (
    <div className="cm">
      <div className="cm-list">
        <div className="cm-list-head">
          <span>Callouts</span>
          <button type="button" className="btn btn-sm" onClick={() => setCreating((v) => !v)} title="Create a new callout">
            <Plus size={12} /> New
          </button>
        </div>
        {creating && (
          <div className="cm-new">
            <input
              className="settings-input"
              autoFocus
              placeholder="Callout name, e.g. Key Pearl"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') create();
                if (e.key === 'Escape') setCreating(false);
              }}
            />
            <button type="button" className="btn btn-sm btn-primary" onClick={create} disabled={!newName.trim()}>
              Create
            </button>
          </div>
        )}
        <div className="cm-items">
          {callouts.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`cm-item${c.id === selectedId ? ' active' : ''}`}
              onClick={() => setSelectedId(c.id)}
              title={`> [!${c.id}]`}
            >
              <span className="cm-item-swatch" style={{ background: c.style.bg2 ? `linear-gradient(135deg, ${c.style.bg}, ${c.style.bg2})` : c.style.bg, borderColor: c.style.accentColor ?? c.style.borderColor }} />
              <span className="cm-item-name">
                {c.style.icon ? `${c.style.icon} ` : ''}
                {c.name}
              </span>
              {isCustomised(c.id) && <span className="cm-item-dot" title="Customised" />}
            </button>
          ))}
        </div>
      </div>

      {draft && s && (
        <div className="cm-editor">
          <div className="cm-editor-head">
            <MessageSquareQuote size={15} color="var(--accent)" />
            <input
              className="settings-input cm-name-input"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              aria-label="Callout name"
            />
            <code className="cm-token">&gt; [!{draft.id}]</code>
          </div>

          <CalloutPreview def={draft} />

          <div className="cm-section">Background</div>
          <div className="cm-row">
            <label className="cm-color">
              <span>Colour</span>
              <input type="color" value={s.bg} onChange={(e) => patchStyle({ bg: e.target.value })} aria-label="Background colour" />
            </label>
            <label className="cm-color">
              <span>Gradient to</span>
              <input type="color" value={s.bg2 ?? s.bg} onChange={(e) => patchStyle({ bg2: e.target.value })} aria-label="Gradient end colour" />
            </label>
            {s.bg2 && (
              <>
                <label className="cm-slider">
                  Angle {s.gradientAngle ?? 135}°
                  <input type="range" min={0} max={360} step={5} value={s.gradientAngle ?? 135} onChange={(e) => patchStyle({ gradientAngle: Number(e.target.value) })} />
                </label>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => patchStyle({ bg2: undefined })}>
                  Solid
                </button>
              </>
            )}
          </div>
          <div className="cm-swatches">
            {BG_SWATCHES.map((c) => (
              <button key={c} type="button" className={`cm-swatch${s.bg === c ? ' active' : ''}`} style={{ background: c }} title={c} onClick={() => patchStyle({ bg: c })} />
            ))}
          </div>

          <div className="cm-section">Accent bar</div>
          <div className="cm-row">
            <label className="cm-color">
              <span>Colour</span>
              <input type="color" value={s.accentColor ?? '#5b5bd6'} onChange={(e) => patchStyle({ accentColor: e.target.value })} aria-label="Accent bar colour" />
            </label>
            <label className="cm-slider">
              Width {s.accentWidth ?? 4}px
              <input type="range" min={0} max={12} value={s.accentWidth ?? 4} onChange={(e) => patchStyle({ accentWidth: Number(e.target.value) })} />
            </label>
          </div>
          <div className="cm-swatches">
            {ACCENT_SWATCHES.map((c) => (
              <button key={c} type="button" className={`cm-swatch${s.accentColor === c ? ' active' : ''}`} style={{ background: c }} title={c} onClick={() => patchStyle({ accentColor: c })} />
            ))}
          </div>

          <div className="cm-section">Border</div>
          <div className="cm-row cm-wrap">
            {BORDER_STYLES.map((b) => (
              <button key={b.id} type="button" className={`te-toggle${s.borderStyle === b.id ? ' active' : ''}`} onClick={() => patchStyle({ borderStyle: b.id })}>
                {b.label}
              </button>
            ))}
            <label className="cm-color">
              <span>Colour</span>
              <input type="color" value={s.borderColor} onChange={(e) => patchStyle({ borderColor: e.target.value })} aria-label="Border colour" />
            </label>
            <label className="cm-slider">
              Width {s.borderWidth}px
              <input type="range" min={0} max={6} value={s.borderWidth} onChange={(e) => patchStyle({ borderWidth: Number(e.target.value) })} />
            </label>
            <label className="cm-slider">
              Radius {s.radius}px
              <input type="range" min={0} max={20} value={s.radius} onChange={(e) => patchStyle({ radius: Number(e.target.value) })} />
            </label>
          </div>

          <div className="cm-section">Text</div>
          <div className="cm-row cm-wrap">
            <label className="cm-color">
              <span>Title colour</span>
              <input type="color" value={s.titleColor ?? '#1c2033'} onChange={(e) => patchStyle({ titleColor: e.target.value })} aria-label="Title colour" />
            </label>
            <label className="cm-color">
              <span>Body colour</span>
              <input type="color" value={s.textColor ?? '#1c2033'} onChange={(e) => patchStyle({ textColor: e.target.value })} aria-label="Body text colour" />
            </label>
            <label className="cm-icon">
              <span>Icon</span>
              <input className="settings-input" value={s.icon ?? ''} maxLength={4} placeholder="e.g. ⚠️" onChange={(e) => patchStyle({ icon: e.target.value || undefined })} aria-label="Callout icon" />
            </label>
            <button type="button" className={`te-toggle${s.boldTitle !== false ? ' active' : ''}`} onClick={() => patchStyle({ boldTitle: s.boldTitle === false ? undefined : false })}>
              Bold title
            </button>
            <button type="button" className={`te-toggle${s.uppercaseTitle ? ' active' : ''}`} onClick={() => patchStyle({ uppercaseTitle: s.uppercaseTitle ? undefined : true })}>
              Uppercase title
            </button>
          </div>

          <div className="cm-actions">
            <button type="button" className="btn btn-sm btn-primary" onClick={save}>
              Save callout
            </button>
            <button type="button" className="btn btn-sm" onClick={reset}>
              {isBuiltinCallout(draft.id) ? (
                <>
                  <RotateCcw size={12} /> Reset to default
                </>
              ) : (
                <>
                  <Trash2 size={12} /> Delete callout
                </>
              )}
            </button>
            <span className="cm-hint">Use it in a note with <code>&gt; [!{draft.id}] Title</code></span>
          </div>
        </div>
      )}
    </div>
  );
}
