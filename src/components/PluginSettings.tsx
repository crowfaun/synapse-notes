import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Code2, Download, FileUp, FolderOpen, Puzzle, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useStore } from '../store/store';
import { usePlugins } from '../plugins/registry';
import { COMMUNITY_TEMPLATE, idFromName, type CommunityPluginRecord } from '../plugins/community';
import type { PluginDefinition, PluginSettingDef } from '../plugins/api';
import { pluginSettingsOf, resolveAllPluginConfig } from '../plugins/settings';

/** Render one schema-driven setting control. */
function SettingControl({ def, value, onChange }: { def: PluginSettingDef; value: unknown; onChange: (v: unknown) => void }) {
  if (def.type === 'toggle') {
    return (
      <label className="settings-toggle plugin-setting-toggle">
        <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
        <span className="settings-toggle-text">
          <strong>{def.label}</strong>
          {def.description && <small>{def.description}</small>}
        </span>
      </label>
    );
  }
  return (
    <label className="settings-field plugin-setting-field">
      <span>{def.label}</span>
      {def.type === 'select' ? (
        <select className="settings-input" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
          {def.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : def.type === 'number' ? (
        <input
          className="settings-input"
          type="number"
          min={def.min}
          max={def.max}
          step={def.step}
          value={Number(value ?? 0)}
          onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
        />
      ) : (
        <input
          className="settings-input"
          type={def.type === 'password' ? 'password' : 'text'}
          value={String(value ?? '')}
          placeholder={def.placeholder}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {def.description && <small className="plugin-setting-desc">{def.description}</small>}
    </label>
  );
}

/** One plugin's card: enable switch, description, and its settings. */
function PluginCard({ def, record, onUninstall }: { def: PluginDefinition; record?: CommunityPluginRecord; onUninstall?: () => void }) {
  const ws = useStore((s) => s.ws);
  const setPluginEnabled = useStore((s) => s.setPluginEnabled);
  const setPluginConfig = useStore((s) => s.setPluginConfig);
  const plugins = usePlugins();
  const ps = pluginSettingsOf(ws.settings);
  const enabled = plugins.enabled.includes(def.id);
  const [open, setOpen] = useState(false);
  const config = useMemo(() => resolveAllPluginConfig(ps, def), [ps, def]);
  const error = plugins.errors[def.id];
  const hasSettings = (def.settings?.length ?? 0) > 0;

  return (
    <div className={`plugin-card${enabled ? ' enabled' : ''}`}>
      <div className="plugin-card-head">
        <button type="button" className="plugin-card-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={open ? 'Collapse' : 'Expand settings'}>
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        <div className="plugin-card-icon">
          <Puzzle size={16} />
        </div>
        <div className="plugin-card-text">
          <div className="plugin-card-name">
            {def.name} <span className="plugin-card-version">v{def.version}</span>
            {def.author && <span className="plugin-card-author">by {def.author}</span>}
          </div>
          <div className="plugin-card-desc">{def.description || 'No description.'}</div>
        </div>
        <label className="plugin-switch" title={enabled ? 'Disable plugin' : 'Enable plugin'}>
          <input type="checkbox" checked={enabled} onChange={(e) => setPluginEnabled(def.id, e.target.checked)} aria-label={`Enable ${def.name}`} />
          <span className="plugin-switch-track">
            <span className="plugin-switch-thumb" />
          </span>
        </label>
      </div>
      {error && (
        <div className="plugin-card-error" role="alert">
          <AlertTriangle size={13} /> {error}
        </div>
      )}
      {open && (
        <div className="plugin-card-body">
          {hasSettings ? (
            def.settings!.map((s) => <SettingControl key={s.key} def={s} value={config[s.key]} onChange={(v) => setPluginConfig(def.id, s.key, v)} />)
          ) : (
            <div className="plugin-card-nosettings">This plugin has no settings.</div>
          )}
          {record && (
            <div className="plugin-card-meta">
              <span>
                Installed {new Date(record.installedAt).toLocaleDateString()} · {record.origin ?? 'paste'}
              </span>
              {onUninstall && (
                <button type="button" className="btn btn-sm btn-danger" onClick={onUninstall}>
                  <Trash2 size={12} /> Uninstall
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Built-in plugins list. */
export function BuiltinPlugins() {
  const plugins = usePlugins();
  const builtins = plugins.all.filter((p) => p.source !== 'community');
  return (
    <div className="plugin-list">
      {builtins.map((def) => (
        <PluginCard key={def.id} def={def} />
      ))}
    </div>
  );
}

/** Community plugins: installed list + install from paste / file / URL + a template. */
export function CommunityPlugins() {
  const ws = useStore((s) => s.ws);
  const installCommunityPlugin = useStore((s) => s.installCommunityPlugin);
  const uninstallCommunityPlugin = useStore((s) => s.uninstallCommunityPlugin);
  const pushToast = useStore((s) => s.pushToast);
  const plugins = usePlugins();
  const ps = pluginSettingsOf(ws.settings);
  const records = ps.community?.plugins ?? [];
  const communityDefs = plugins.all.filter((p) => p.source === 'community');

  const [mode, setMode] = useState<'none' | 'paste' | 'url'>('none');
  const [source, setSource] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const install = (src: string, origin: CommunityPluginRecord['origin']) => {
    setError(null);
    try {
      const id = installCommunityPlugin(src, origin);
      pushToast(`Installed “${id}” — switch it on to use it`);
      setSource('');
      setUrl('');
      setMode('none');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const installFromUrl = async () => {
    const u = url.trim();
    if (!u) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(u);
      if (!res.ok) throw new Error(`Could not download the plugin (HTTP ${res.status}).`);
      const text = await res.text();
      install(text, 'url');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      install(await file.text(), 'file');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="community-plugins">
      <div className="community-head">
        <div>
          <div className="community-title">Community plugins</div>
          <div className="community-sub">Plugins written by the community. They run with the same API as built-ins — review the source before enabling one you didn’t write.</div>
        </div>
        <div className="community-head-actions">
          <button type="button" className="btn btn-sm btn-primary" onClick={() => { setMode(mode === 'paste' ? 'none' : 'paste'); setError(null); }}>
            <Code2 size={13} /> Paste code
          </button>
          <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()}>
            <FileUp size={13} /> Install from file
          </button>
          <button type="button" className="btn btn-sm" onClick={() => { setMode(mode === 'url' ? 'none' : 'url'); setError(null); }}>
            <Download size={13} /> From URL
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".js,.cjs,.mjs,.txt,text/javascript"
            style={{ display: 'none' }}
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {mode === 'paste' && (
        <div className="community-install">
          <textarea
            className="community-source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="Paste a plugin’s JavaScript here…"
            spellCheck={false}
            rows={8}
            aria-label="Plugin source"
          />
          <div className="community-install-actions">
            <button type="button" className="btn btn-sm btn-primary" onClick={() => install(source, 'paste')} disabled={!source.trim()}>
              <Check size={13} /> Install plugin
            </button>
            <button type="button" className="btn btn-sm" onClick={() => { setSource(COMMUNITY_TEMPLATE); setError(null); }}>
              Load starter template
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMode('none')}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {mode === 'url' && (
        <div className="community-install">
          <div className="community-url-row">
            <input className="settings-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/my-plugin.js" spellCheck={false} aria-label="Plugin URL" />
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void installFromUrl()} disabled={!url.trim() || busy}>
              {busy ? <RefreshCw size={13} className="mmd-spin" /> : <Download size={13} />} {busy ? 'Downloading…' : 'Install'}
            </button>
          </div>
          <div className="community-hint">The URL must allow cross-origin requests (CORS). For local files, use “Install from file”.</div>
        </div>
      )}

      {error && (
        <div className="community-error" role="alert">
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      {records.length === 0 && mode === 'none' && (
        <div className="community-empty">
          <Puzzle size={22} />
          <div>No community plugins installed yet.</div>
          <small>Paste a plugin, install one from a file or URL, or start from the template.</small>
        </div>
      )}

      <div className="plugin-list">
        {records.map((rec) => {
          const def = communityDefs.find((d) => d.id === rec.id);
          if (!def) {
            return (
              <div key={rec.id} className="plugin-card broken">
                <div className="plugin-card-head">
                  <div className="plugin-card-text">
                    <div className="plugin-card-name">{rec.name}</div>
                    <div className="plugin-card-desc">This plugin failed to load. Check its source or uninstall it.</div>
                  </div>
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => uninstallCommunityPlugin(rec.id)}>
                    <Trash2 size={12} /> Uninstall
                  </button>
                </div>
              </div>
            );
          }
          return <PluginCard key={rec.id} def={def} record={rec} onUninstall={() => { uninstallCommunityPlugin(rec.id); pushToast(`Uninstalled “${rec.name}”`); }} />;
        })}
      </div>

      <div className="community-dev">
        <button type="button" className="community-dev-toggle" onClick={() => setShowTemplate((v) => !v)} aria-expanded={showTemplate}>
          {showTemplate ? <ChevronDown size={14} /> : <ChevronRight size={14} />} <Code2 size={14} /> Build your own plugin
        </button>
        {showTemplate && (
          <div className="community-dev-body">
            <p>
              A plugin is one JavaScript file that exports an object with an <code>id</code>, <code>name</code> and <code>activate(ctx)</code>. Use <code>ctx</code> to register tile types, sidebar panels, code-block renderers and top-bar buttons, or to read the vault and call your AI provider.
            </p>
            <pre className="community-template">{COMMUNITY_TEMPLATE}</pre>
            <div className="community-dev-actions">
              <button type="button" className="btn btn-sm" onClick={() => { setMode('paste'); setSource(COMMUNITY_TEMPLATE); setError(null); }}>
                <Code2 size={13} /> Use this template
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const blob = new Blob([COMMUNITY_TEMPLATE], { type: 'text/javascript' });
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(blob);
                  a.download = `${idFromName('hello-synapse')}.js`;
                  a.click();
                  URL.revokeObjectURL(a.href);
                }}
              >
                <Upload size={13} /> Download template
              </button>
            </div>
            <div className="community-hint">
              <FolderOpen size={12} /> Tip: keep plugins in your vault’s <code>.synapse/plugins</code> folder for version control, then install them here.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
