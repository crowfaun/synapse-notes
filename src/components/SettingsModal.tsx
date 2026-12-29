import { useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, Bot, Brain, DatabaseBackup, Download, Eraser, Eye, Layers, LibraryBig, MessageSquareQuote, Palette, Paperclip, Plus, Puzzle, RotateCcw, Settings as SettingsIcon, Tags, Upload, X } from 'lucide-react';
import { useStore, getSettings } from '../store/store';
import { AI_PROVIDERS, providerInfo, testConnection } from '../lib/ai';
import { ankiNotesToCards, parseAnkiText, parseApkg } from '../lib/anki';
import { CalloutManager } from './CalloutManager';
import { TagManager } from './TagManager';
import { BuiltinPlugins, CommunityPlugins } from './PluginSettings';
import { UpdateSettings } from './UpdateSettings';
import { ModelPicker } from './ModelPicker';
import { COLOR_ASPECTS, FONT_SIZE_MAX, FONT_SIZE_MIN, MONO_FONTS, NOTE_FONTS, RADIUS_MAX, RADIUS_MIN, THEMES, UI_FONTS, clampFontSize, clampRadius, getAppearance, normalizeHex, themeDef } from '../lib/themes';
import type { AppearanceSettings, StudySettings, ThemeColorOverrides, ThemeId } from '../lib/types';
import { DEFAULT_STUDY_SETTINGS } from '../lib/types';
import { getStudySettings } from '../lib/srs';

type SettingsTab = 'editor' | 'appearance' | 'callouts' | 'tags' | 'canvas' | 'study' | 'ai' | 'anki' | 'attachments' | 'plugins' | 'updates' | 'workspace';

const TABS: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
  { id: 'editor', label: 'Editor', icon: <Eye size={15} /> },
  { id: 'appearance', label: 'Appearance', icon: <Palette size={15} /> },
  { id: 'callouts', label: 'Callouts', icon: <MessageSquareQuote size={15} /> },
  { id: 'tags', label: 'Tags', icon: <Tags size={15} /> },
  { id: 'canvas', label: 'Canvas', icon: <Layers size={15} /> },
  { id: 'study', label: 'Study', icon: <Brain size={15} /> },
  { id: 'ai', label: 'AI', icon: <Bot size={15} /> },
  { id: 'anki', label: 'Anki', icon: <LibraryBig size={15} /> },
  { id: 'attachments', label: 'Attachments', icon: <Paperclip size={15} /> },
  { id: 'plugins', label: 'Plugins', icon: <Puzzle size={15} /> },
  { id: 'updates', label: 'Updates', icon: <ArrowUpCircle size={15} /> },
  { id: 'workspace', label: 'Workspace', icon: <DatabaseBackup size={15} /> },
];

const ACCENT_PRESETS = ['#5b5bd6', '#3b6ea5', '#0f9d8f', '#c47a12', '#d1436a', '#8b4fd8', '#1f9d55', '#5b6478'];

function AppearanceTab() {
  const ws = useStore((s) => s.ws);
  const updateSettings = useStore((s) => s.updateSettings);
  const appearance = getAppearance(getSettings(ws.settings).appearance);
  const theme = themeDef(appearance.theme);
  const [accentDraft, setAccentDraft] = useState(appearance.accent || theme.accent);

  useEffect(() => {
    setAccentDraft(appearance.accent || theme.accent);
  }, [appearance.accent, theme.accent]);

  const patch = (p: Partial<AppearanceSettings>) => updateSettings({ appearance: { ...appearance, ...p } });

  const setAccent = (value: string) => {
    setAccentDraft(value);
    const hex = normalizeHex(value);
    if (hex) patch({ accent: hex });
  };

  const commitAccentDraft = () => {
    const hex = normalizeHex(accentDraft);
    if (hex) patch({ accent: hex });
    else setAccentDraft(appearance.accent || theme.accent);
  };

  const radiusValue = appearance.radius ?? (appearance.theme === 'retro' ? 0 : 16);

  const setColor = (key: keyof ThemeColorOverrides, value: string | undefined) => {
    const next = { ...(appearance.colors ?? {}) };
    if (value) next[key] = value;
    else delete next[key];
    patch({ colors: Object.keys(next).length ? next : undefined });
  };

  const fontRow = (label: string, options: typeof UI_FONTS, value: string | undefined, onPick: (v: string) => void) => (
    <div className="appearance-font-row">
      <span className="appearance-slider-label">{label}</span>
      <div className="appearance-font-options" role="radiogroup" aria-label={label}>
        {options.map((o) => {
          const active = (value ?? '') === o.value;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`appearance-font-btn${active ? ' active' : ''}`}
              style={{ fontFamily: o.value || undefined }}
              title={o.label}
              onClick={() => onPick(o.value)}
            >
              <span className="appearance-font-sample">{o.sample}</span>
              <span className="appearance-font-name">{o.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      <div className="settings-section-label">Theme</div>
      <div className="theme-grid" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => {
          const active = appearance.theme === t.id;
          return (
            <button
              key={t.id}
              role="radio"
              aria-checked={active}
              className={`theme-card${active ? ' active' : ''}`}
              onClick={() => patch({ theme: t.id as ThemeId })}
            >
              <span className={`theme-preview theme-preview-${t.id}`} style={{ background: t.preview[0] }}>
                <span className="theme-preview-bar" style={{ background: t.preview[2] }}>
                  <i style={{ background: t.preview[1] }} />
                  <i style={{ background: t.preview[1] }} />
                </span>
                <span className="theme-preview-body">
                  <span className="theme-preview-side" style={{ background: t.preview[1] }}>
                    <i style={{ background: t.preview[3], opacity: 0.35 }} />
                    <i style={{ background: t.preview[3], opacity: 0.2 }} />
                    <i style={{ background: t.preview[2] }} />
                  </span>
                  <span className="theme-preview-canvas">
                    <span className="theme-preview-tile" style={{ background: t.preview[1], borderColor: t.preview[3] }}>
                      <i style={{ background: t.preview[2] }} />
                      <i style={{ background: t.preview[3], opacity: 0.3 }} />
                      <i style={{ background: t.preview[3], opacity: 0.18 }} />
                    </span>
                    <span className="theme-preview-tile small" style={{ background: t.preview[1], borderColor: t.preview[3] }}>
                      <i style={{ background: t.preview[3], opacity: 0.3 }} />
                      <i style={{ background: t.preview[3], opacity: 0.18 }} />
                    </span>
                  </span>
                </span>
              </span>
              <span className="theme-card-text">
                <strong>
                  {t.name}
                  {active && <span className="theme-card-check">Active</span>}
                </strong>
                <small>{t.description}</small>
              </span>
            </button>
          );
        })}
      </div>

      <div className="settings-section-label">Accent colour</div>
      <div className="appearance-swatches">
        {ACCENT_PRESETS.map((c) => (
          <button
            key={c}
            className={`appearance-swatch${normalizeHex(appearance.accent) === c ? ' active' : ''}`}
            style={{ background: c }}
            title={c}
            aria-label={`Accent ${c}`}
            onClick={() => patch({ accent: c })}
          />
        ))}
        <button
          className={`appearance-swatch appearance-swatch-auto${appearance.accent ? '' : ' active'}`}
          title="Theme default"
          onClick={() => patch({ accent: '' })}
        >
          Auto
        </button>
      </div>
      <div className="settings-row">
        <input
          type="color"
          value={normalizeHex(accentDraft) ?? theme.accent}
          onChange={(e) => setAccent(e.target.value)}
          title="Pick a custom accent colour"
          aria-label="Custom accent colour"
        />
        <input
          className="settings-input appearance-hex"
          value={accentDraft}
          onChange={(e) => setAccent(e.target.value)}
          onBlur={commitAccentDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          spellCheck={false}
          aria-label="Accent hex colour"
        />
        <button className="btn btn-sm" onClick={() => patch({ accent: '' })} disabled={!appearance.accent}>
          Reset to theme
        </button>
      </div>

      <div className="settings-section-label">Fonts</div>
      {fontRow('Interface', UI_FONTS, appearance.uiFont, (v) => patch({ uiFont: v || undefined }))}
      {fontRow('Notes', NOTE_FONTS, appearance.noteFont, (v) => patch({ noteFont: v || undefined }))}
      {fontRow('Code', MONO_FONTS, appearance.monoFont, (v) => patch({ monoFont: v || undefined }))}

      <div className="settings-section-label">Colours</div>
      <div className="settings-hint" style={{ marginTop: -4, marginBottom: 6 }}>
        Override individual parts of the theme. Unset aspects keep the theme defaults.
      </div>
      <div className="appearance-color-grid">
        {COLOR_ASPECTS.map((aspect) => {
          const override = normalizeHex(appearance.colors?.[aspect.key] ?? '');
          const fallback = aspect.defaults[appearance.theme] ?? aspect.defaults.default;
          return (
            <div key={aspect.key} className={`appearance-color-row${override ? ' overridden' : ''}`}>
              <input
                type="color"
                value={override ?? fallback}
                onChange={(e) => setColor(aspect.key, e.target.value)}
                title={`Pick ${aspect.label.toLowerCase()} colour`}
                aria-label={`${aspect.label} colour`}
              />
              <span className="appearance-color-label">{aspect.label}</span>
              <span className="appearance-color-hex">{override ?? 'theme'}</span>
              <button
                type="button"
                className="appearance-color-reset"
                title="Reset to theme default"
                aria-label={`Reset ${aspect.label} to theme default`}
                disabled={!override}
                onClick={() => setColor(aspect.key, undefined)}
              >
                <RotateCcw size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="settings-row">
        <button className="btn btn-sm" onClick={() => patch({ colors: undefined })} disabled={!appearance.colors || Object.keys(appearance.colors).length === 0}>
          Reset all colours to theme
        </button>
      </div>

      <div className="settings-section-label">Typography &amp; shape</div>
      <div className="appearance-slider-row">
        <span className="appearance-slider-label">Note text size</span>
        <input
          type="range"
          min={FONT_SIZE_MIN}
          max={FONT_SIZE_MAX}
          step={1}
          value={clampFontSize(appearance.fontSize)}
          onChange={(e) => patch({ fontSize: clampFontSize(Number(e.target.value)) })}
          aria-label="Note text size"
        />
        <span className="appearance-slider-value">{clampFontSize(appearance.fontSize)}px</span>
      </div>
      <div className="appearance-slider-row">
        <span className="appearance-slider-label">Corner radius</span>
        <input
          type="range"
          min={RADIUS_MIN}
          max={RADIUS_MAX}
          step={1}
          value={clampRadius(radiusValue)}
          onChange={(e) => patch({ radius: clampRadius(Number(e.target.value)) })}
          aria-label="Corner radius"
        />
        <span className="appearance-slider-value">{clampRadius(radiusValue)}px</span>
      </div>
      <div className="settings-row">
        <button className="btn btn-sm" onClick={() => patch({ radius: null })} disabled={appearance.radius === null}>
          Use theme default radius
        </button>
      </div>

      <div className="settings-section-label">Layout</div>
      <div className="appearance-seg" role="radiogroup" aria-label="Density">
        {(['comfortable', 'compact'] as const).map((d) => (
          <button
            key={d}
            role="radio"
            aria-checked={appearance.density === d}
            className={`appearance-seg-btn${appearance.density === d ? ' active' : ''}`}
            onClick={() => patch({ density: d })}
          >
            {d === 'comfortable' ? 'Comfortable' : 'Compact'}
          </button>
        ))}
      </div>
      <label className="settings-toggle">
        <input type="checkbox" checked={appearance.canvasDots} onChange={(e) => patch({ canvasDots: e.target.checked })} />
        <span className="settings-toggle-text">
          <strong>Canvas dot grid</strong>
          <small>Show the dotted grid behind tiles on the canvas.</small>
        </span>
      </label>
      <div className="settings-hint">Appearance is saved with your workspace settings and applies instantly.</div>
    </>
  );
}

function EditorTab() {
  const ws = useStore((s) => s.ws);
  const updateSettings = useStore((s) => s.updateSettings);
  const settings = getSettings(ws.settings);
  const [newColor, setNewColor] = useState('#ffd6a5');

  const addColor = () => {
    const c = newColor.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(c) || settings.highlightColors.includes(c)) return;
    updateSettings({ highlightColors: [...settings.highlightColors, c] });
  };

  return (
    <>
      <div className="settings-section-label">Writing</div>
      <label className="settings-toggle">
        <input type="checkbox" checked={settings.livePreview} onChange={(e) => updateSettings({ livePreview: e.target.checked })} />
        <span className="settings-toggle-text">
          <strong>Live preview</strong>
          <small>Show the rendered note beside the editor while you write.</small>
        </span>
      </label>

      <div className="settings-section-label">Highlight colours</div>
      <div className="settings-swatches">
        {settings.highlightColors.map((c) => (
          <span key={c} className="settings-swatch" style={{ background: c }} title={c}>
            {settings.highlightColors.length > 1 && (
              <button
                onClick={() => updateSettings({ highlightColors: settings.highlightColors.filter((x) => x !== c) })}
                title={`Remove ${c}`}
                aria-label={`Remove highlight colour ${c}`}
              >
                <X size={10} />
              </button>
            )}
          </span>
        ))}
      </div>
      <div className="settings-row">
        <input type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} title="Pick a new highlight colour" />
        <button className="btn btn-sm" onClick={addColor}>
          <Plus size={12} /> Add colour
        </button>
      </div>
      <div className="settings-hint">These pastel colours appear in the editor toolbar’s highlight menu.</div>
    </>
  );
}

function CanvasTab() {
  const ws = useStore((s) => s.ws);
  const updateSettings = useStore((s) => s.updateSettings);
  const settings = getSettings(ws.settings);
  const canvas = settings.canvas ?? {};
  const setCanvas = (patch: Partial<NonNullable<typeof settings.canvas>>) => updateSettings({ canvas: { ...canvas, ...patch } });

  return (
    <>
      <div className="settings-section-label">Canvas extras</div>
      <label className="settings-toggle">
        <input type="checkbox" checked={canvas.minimap !== false} onChange={(e) => setCanvas({ minimap: e.target.checked })} />
        <span className="settings-toggle-text">
          <strong>Minimap</strong>
          <small>Show a small overview of the page in the corner of the canvas. Click it to jump to that spot.</small>
        </span>
      </label>
      <label className="settings-toggle">
        <input type="checkbox" checked={canvas.connectors !== false} onChange={(e) => setCanvas({ connectors: e.target.checked })} />
        <span className="settings-toggle-text">
          <strong>Arrows between tiles</strong>
          <small>Show arrows drawn between tiles (use “Draw arrow from this tile” in a tile’s ⋯ menu).</small>
        </span>
      </label>
      <label className="settings-toggle">
        <input type="checkbox" checked={canvas.groups !== false} onChange={(e) => setCanvas({ groups: e.target.checked })} />
        <span className="settings-toggle-text">
          <strong>Tile groups</strong>
          <small>Show labelled frames around groups of tiles.</small>
        </span>
      </label>

      <div className="settings-section-label">Folder tab groups</div>
      <label className="settings-toggle">
        <input type="checkbox" checked={settings.tabGroups} onChange={(e) => updateSettings({ tabGroups: e.target.checked })} />
        <span className="settings-toggle-text">
          <strong>Show folders as tab groups</strong>
          <small>Show folders as tab groups above the canvas. Click a folder in the file tree to focus its subfolders.</small>
        </span>
      </label>
      {settings.tabGroups && (
        <div className="settings-row" style={{ marginTop: 10 }}>
          <span style={{ fontSize: 12.5, color: 'var(--text-2)', flex: 1 }}>Starting from</span>
          <select
            className="settings-input"
            style={{ width: 'auto', flex: 'none', maxWidth: 220 }}
            value={settings.tabGroupRoot ?? ''}
            onChange={(e) => updateSettings({ tabGroupRoot: e.target.value || null })}
            aria-label="Tab groups starting folder"
          >
            <option value="">Vault (top-level folders)</option>
            {ws.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  );
}

function StudyTab() {
  const ws = useStore((s) => s.ws);
  const updateSettings = useStore((s) => s.updateSettings);
  const study = getStudySettings(getSettings(ws.settings).study);
  const patch = (p: Partial<StudySettings>) => updateSettings({ study: { ...study, ...p } });

  const num = (key: keyof StudySettings, label: string, hint: string, min: number, max: number, step = 1, suffix = '') => (
    <label className="settings-field study-field">
      <span>{label}</span>
      <div className="study-input-row">
        <input
          className="settings-input"
          type="number"
          min={min}
          max={max}
          step={step}
          value={study[key] as number}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) patch({ [key]: Math.min(max, Math.max(min, v)) } as Partial<StudySettings>);
          }}
        />
        {suffix && <span className="study-suffix">{suffix}</span>}
      </div>
      <small className="study-hint">{hint}</small>
    </label>
  );

  return (
    <>
      <div className="settings-section-label">Daily limits</div>
      <div className="study-grid">
        {num('newPerDay', 'New cards per day', 'How many unseen cards are introduced each day.', 0, 999)}
        {num('reviewsPerDay', 'Reviews per day', 'Maximum reviews per day (0 = unlimited).', 0, 9999)}
        {num('newPerSession', 'New cards per session', 'Cap new cards in a single session (0 = no extra cap).', 0, 999)}
        {num('mcqNewPerDay', 'New MCQs per day', 'How many unseen MCQs are introduced each day.', 0, 999)}
      </div>

      <div className="settings-section-label">Learning steps</div>
      <div className="study-grid">
        {num('againMinutes', 'Again', 'Minutes until a card graded Again comes back in the same session.', 1, 120, 1, 'min')}
        {num('hardInterval', 'Hard (new card)', 'Days until a new card graded Hard is next due.', 1, 30, 1, 'days')}
        {num('goodInterval', 'Good (new card)', 'Days until a new card graded Good is next due.', 1, 30, 1, 'days')}
        {num('easyInterval', 'Easy (new card)', 'Days until a new card graded Easy is next due.', 1, 60, 1, 'days')}
      </div>

      <div className="settings-section-label">Ease &amp; intervals</div>
      <div className="study-grid">
        {num('easyBonus', 'Easy bonus', 'Ease added when a card is graded Easy.', 0, 0.5, 0.05)}
        {num('hardPenalty', 'Hard penalty', 'Ease removed when a card is graded Hard.', 0, 0.5, 0.05)}
        {num('lapsePenalty', 'Lapse penalty', 'Ease removed when a card is graded Again.', 0, 0.5, 0.05)}
        {num('minEase', 'Minimum ease', 'Ease never drops below this value.', 1.1, 2.5, 0.05)}
        {num('maxInterval', 'Maximum interval', 'Longest interval in days (0 = unlimited).', 0, 3650, 1, 'days')}
        {num('intervalModifier', 'Interval modifier', 'Multiplies every interval (1 = normal).', 0.5, 2, 0.05, '×')}
      </div>

      <div className="settings-section-label">Session</div>
      <label className="settings-toggle">
        <input type="checkbox" checked={study.showPreviews} onChange={(e) => patch({ showPreviews: e.target.checked })} />
        <span className="settings-toggle-text">
          <strong>Show next-interval previews</strong>
          <small>Display the interval each grade button will schedule.</small>
        </span>
      </label>
      <label className="settings-toggle">
        <input type="checkbox" checked={study.shuffle} onChange={(e) => patch({ shuffle: e.target.checked })} />
        <span className="settings-toggle-text">
          <strong>Shuffle cards</strong>
          <small>Randomise the order of cards in each session.</small>
        </span>
      </label>
      <label className="settings-toggle">
        <input type="checkbox" checked={study.includeMcqs} onChange={(e) => patch({ includeMcqs: e.target.checked })} />
        <span className="settings-toggle-text">
          <strong>Include MCQs in mixed review</strong>
          <small>Mix multiple-choice questions into flashcard sessions.</small>
        </span>
      </label>
      <div className="settings-row" style={{ marginTop: 8 }}>
        <button className="btn btn-sm" onClick={() => updateSettings({ study: { ...DEFAULT_STUDY_SETTINGS } })}>
          Reset study settings
        </button>
      </div>
      <div className="settings-hint">These settings drive the spaced-repetition scheduler and the study dashboard.</div>
    </>
  );
}

function AiTab() {
  const ws = useStore((s) => s.ws);
  const updateSettings = useStore((s) => s.updateSettings);
  const pushToast = useStore((s) => s.pushToast);
  const ai = getSettings(ws.settings).ai;
  const info = providerInfo(ai.provider);
  const [testing, setTesting] = useState(false);

  const patch = (p: Partial<typeof ai>) => updateSettings({ ai: { ...ai, ...p } });

  const test = async () => {
    setTesting(true);
    try {
      const reply = await testConnection(ai);
      pushToast(`AI connected — model replied “${reply}”`);
    } catch (e) {
      pushToast(`AI connection failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <div className="settings-section-label">Provider</div>
      <div className="ai-settings">
        <label className="settings-field">
          <span>Provider</span>
          <select
            className="settings-input"
            value={ai.provider}
            onChange={(e) => {
              const next = AI_PROVIDERS.find((p) => p.id === e.target.value)!;
              patch({ provider: next.id, baseUrl: next.defaultBaseUrl, model: next.defaultModel });
            }}
          >
            {AI_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <div className="ai-hint">{info.hint}</div>
        {(ai.provider === 'ollama' || ai.provider === 'custom') && (
          <label className="settings-field">
            <span>Base URL</span>
            <input className="settings-input" value={ai.baseUrl} onChange={(e) => patch({ baseUrl: e.target.value })} placeholder={info.defaultBaseUrl} spellCheck={false} />
          </label>
        )}
        <div className="settings-field">
          <span>Model</span>
          <ModelPicker ai={ai} onSelect={(id) => patch({ model: id })} />
        </div>
        {info.needsKey && (
          <label className="settings-field">
            <span>API key</span>
            <input className="settings-input" type="password" value={ai.apiKey} onChange={(e) => patch({ apiKey: e.target.value })} placeholder="sk-…" spellCheck={false} autoComplete="off" />
          </label>
        )}
        <div className="settings-row" style={{ marginTop: 4 }}>
          <button className="btn btn-sm" onClick={() => void test()} disabled={testing}>
            {testing ? 'Testing…' : 'Test connection'}
          </button>
        </div>
        <div className="settings-hint">Keys are stored locally in your workspace settings and never leave this device except in requests to the provider you choose.</div>
      </div>
    </>
  );
}

function AnkiTab() {
  const ws = useStore((s) => s.ws);
  const activePageId = useStore((s) => s.activePageId);
  const importCards = useStore((s) => s.importCards);
  const pushToast = useStore((s) => s.pushToast);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const page = ws.pages.find((p) => p.id === activePageId);

  const onFile = async (file: File | undefined) => {
    if (!file || !page) return;
    setBusy(true);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const result = file.name.toLowerCase().endsWith('.apkg') ? await parseApkg(buf) : parseAnkiText(new TextDecoder().decode(buf), file.name.replace(/\.[^.]+$/, ''));
      const cards = ankiNotesToCards(result.notes, page.id);
      if (!cards.length) {
        pushToast('No cards found in that Anki file');
        return;
      }
      importCards(page.id, cards);
      pushToast(`Imported ${cards.length} card${cards.length === 1 ? '' : 's'} into “${page.title}”${result.decks.length ? ` (${result.decks.join(', ')})` : ''}`);
    } catch (e) {
      pushToast(`Anki import failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="settings-section-label">Import from Anki</div>
      <div className="ai-settings">
        <div className="ai-hint">Import an Anki deck (.apkg) or a tab-separated .txt export into the current page’s flashcards.</div>
        <div className="settings-row" style={{ marginTop: 4 }}>
          <button className="btn btn-sm" onClick={() => inputRef.current?.click()} disabled={busy || !page}>
            {busy ? 'Importing…' : 'Import Anki deck…'}
          </button>
        </div>
        {!page && <div className="settings-hint">Open a page first — imported cards are added to the active page.</div>}
        <input
          ref={inputRef}
          type="file"
          accept=".apkg,.txt,.tsv"
          style={{ display: 'none' }}
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
    </>
  );
}

function AttachmentsTab() {
  const ws = useStore((s) => s.ws);
  const updateSettings = useStore((s) => s.updateSettings);
  const settings = getSettings(ws.settings);
  const [folderDraft, setFolderDraft] = useState(settings.attachmentsFolder);

  useEffect(() => {
    setFolderDraft(settings.attachmentsFolder);
  }, [settings.attachmentsFolder]);

  const commitFolder = () => {
    const clean = folderDraft.trim().replace(/^\/+|\/+$/g, '') || 'attachments';
    setFolderDraft(clean);
    if (clean !== settings.attachmentsFolder) updateSettings({ attachmentsFolder: clean });
  };

  const modes: { id: typeof settings.attachmentsMode; label: string; hint: string }[] = [
    { id: 'top', label: 'One top-level folder', hint: `${settings.attachmentsFolder}/` },
    { id: 'perFolder', label: 'Per folder group', hint: `Cardiovascular/${settings.attachmentsFolder}/` },
    { id: 'perSubfolder', label: 'Per subfolder group', hint: `Foundations/Physiology/${settings.attachmentsFolder}/` },
  ];

  return (
    <>
      <div className="settings-section-label">Storage</div>
      <label className="settings-field">
        <span>Attachments folder name</span>
        <input
          className="settings-input"
          value={folderDraft}
          onChange={(e) => setFolderDraft(e.target.value)}
          onBlur={commitFolder}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          spellCheck={false}
        />
      </label>
      <div className="settings-section-label">Where attachments are saved</div>
      <div className="settings-modes">
        {modes.map((m) => (
          <label key={m.id} className={`settings-mode${settings.attachmentsMode === m.id ? ' active' : ''}`}>
            <input type="radio" name="attachments-mode" checked={settings.attachmentsMode === m.id} onChange={() => updateSettings({ attachmentsMode: m.id })} />
            <span>
              <strong>{m.label}</strong>
              <small>{m.hint}</small>
            </span>
          </label>
        ))}
      </div>
      <div className="settings-hint">
        Inserted pictures and files are saved to the attachments folder in your vault and embedded with <code>![[path]]</code>.
      </div>
    </>
  );
}

function WorkspaceTab() {
  const ws = useStore((s) => s.ws);
  const resetWorkspace = useStore((s) => s.resetWorkspace);
  const clearWorkspace = useStore((s) => s.clearWorkspace);
  const exportWorkspace = useStore((s) => s.exportWorkspace);
  const importWorkspace = useStore((s) => s.importWorkspace);
  const pushToast = useStore((s) => s.pushToast);
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const handleExport = () => {
    const blob = new Blob([exportWorkspace()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `synapse-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Workspace exported as JSON');
  };

  const handleImportFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const ok = importWorkspace(String(reader.result));
      if (!ok) pushToast('That file isn’t a valid Synapse backup');
    };
    reader.readAsText(file);
  };

  return (
    <>
      <div className="settings-section-label">Backup</div>
      <div className="ws-summary">
        <div className="ws-summary-stat">
          <strong>{ws.pages.length}</strong>
          <span>page{ws.pages.length === 1 ? '' : 's'}</span>
        </div>
        <div className="ws-summary-stat">
          <strong>{ws.folders.length}</strong>
          <span>folder{ws.folders.length === 1 ? '' : 's'}</span>
        </div>
        <div className="ws-summary-stat">
          <strong>{ws.cards.length}</strong>
          <span>flashcard{ws.cards.length === 1 ? '' : 's'}</span>
        </div>
      </div>
      <div className="settings-row ws-actions">
        <button type="button" className="btn btn-sm" onClick={handleExport} title="Export workspace as JSON">
          <Download size={13} /> Export workspace
        </button>
        <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()} title="Import workspace JSON">
          <Upload size={13} /> Import workspace
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleImportFile(f);
            e.target.value = '';
          }}
        />
      </div>
      <div className="settings-hint">Export saves the whole workspace — pages, folders, flashcards and settings — as a single JSON backup. Import replaces the current workspace with a backup file.</div>

      <div className="settings-section-label">Reset</div>
      <div className="ws-danger-row">
        <div className="ws-danger-text">
          <strong>Restore sample workspace</strong>
          <small>Replace the current workspace with the sample medical school notes.</small>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => resetWorkspace()}>
          <RotateCcw size={13} /> Restore sample
        </button>
      </div>
      <div className="ws-danger-row">
        <div className="ws-danger-text">
          <strong>Clear workspace</strong>
          <small>Remove every page, folder and flashcard. This can’t be undone.</small>
        </div>
        {confirmClear ? (
          <div className="ws-confirm">
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                clearWorkspace();
                setConfirmClear(false);
              }}
            >
              <Eraser size={13} /> Clear everything
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setConfirmClear(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmClear(true)}>
            <Eraser size={13} /> Clear workspace
          </button>
        )}
      </div>
    </>
  );
}

export function SettingsModal() {
  const open = useStore((s) => s.settingsOpen);
  const setOpen = useStore((s) => s.setSettingsOpen);
  const [tab, setTab] = useState<SettingsTab>('editor');
  const requestedTab = useStore((s) => s.settingsTab);
  const setSettingsTab = useStore((s) => s.setSettingsTab);

  useEffect(() => {
    if (!open || !requestedTab) return;
    if (TABS.some((t) => t.id === requestedTab)) setTab(requestedTab as SettingsTab);
    setSettingsTab(null);
  }, [open, requestedTab, setSettingsTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  // Plugins can ask the host to open the Plugins settings page (e.g. the Calendar "Setup" button).
  useEffect(() => {
    const onOpenPlugin = () => {
      setTab('plugins');
      setOpen(true);
    };
    window.addEventListener('synapse:open-plugin-settings', onOpenPlugin);
    return () => window.removeEventListener('synapse:open-plugin-settings', onOpenPlugin);
  }, [setOpen]);

  if (!open) return null;

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="settings-modal" role="dialog" aria-label="Settings">
        <div className="settings-modal-head">
          <SettingsIcon size={18} color="var(--accent)" />
          <h2>Settings</h2>
          <div className="spacer" />
          <button className="icon-btn" onClick={() => setOpen(false)} title="Close settings (Esc)" aria-label="Close settings">
            <X size={18} />
          </button>
        </div>
        <div className="settings-modal-body">
          <nav className="settings-tabs" role="tablist" aria-label="Settings categories">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                className={`settings-tab${tab === t.id ? ' active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </nav>
          <div className="settings-content" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>
            {tab === 'editor' && <EditorTab />}
            {tab === 'appearance' && <AppearanceTab />}
            {tab === 'callouts' && <CalloutManager />}
            {tab === 'tags' && <TagManager />}
            {tab === 'canvas' && <CanvasTab />}
            {tab === 'study' && <StudyTab />}
            {tab === 'ai' && <AiTab />}
            {tab === 'anki' && <AnkiTab />}
            {tab === 'attachments' && <AttachmentsTab />}
            {tab === 'updates' && <UpdateSettings />}
            {tab === 'workspace' && <WorkspaceTab />}
            {tab === 'plugins' && (
              <>
                <div className="settings-section-label">Built-in plugins</div>
                <BuiltinPlugins />
                <div className="settings-section-label" style={{ marginTop: 18 }}>
                  Community plugins
                </div>
                <CommunityPlugins />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
