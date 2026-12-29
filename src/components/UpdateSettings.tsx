import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowUpCircle, CheckCircle2, Download, ExternalLink, Loader2, RefreshCw, Rocket, RotateCcw, X } from 'lucide-react';
import { getSettings, useStore } from '../store/store';
import { desktopApi } from '../lib/vaultDesktop';
import { APP_VERSION, describeCheckedAt, formatBytes } from '../lib/updates';

/** Settings → Updates: version info, update feed, check/download/install controls. */
export function UpdateSettings() {
  const ws = useStore((s) => s.ws);
  const updateSettings = useStore((s) => s.updateSettings);
  const status = useStore((s) => s.updateStatus);
  const info = useStore((s) => s.updateInfo);
  const error = useStore((s) => s.updateError);
  const progress = useStore((s) => s.updateProgress);
  const bytes = useStore((s) => s.updateBytes);
  const checkForUpdate = useStore((s) => s.checkForUpdate);
  const downloadUpdate = useStore((s) => s.downloadUpdate);
  const cancelUpdate = useStore((s) => s.cancelUpdate);
  const installUpdate = useStore((s) => s.installUpdate);

  const settings = getSettings(ws.settings);
  const updates = settings.updates ?? { feedUrl: '', autoCheck: true };
  const desktop = desktopApi();
  const [feedDraft, setFeedDraft] = useState(updates.feedUrl);
  const [version, setVersion] = useState(APP_VERSION);

  useEffect(() => {
    setFeedDraft(updates.feedUrl);
  }, [updates.feedUrl]);

  // Prefer the version reported by the desktop shell (it is the installed app's version).
  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    desktop
      .getAppVersion()
      .then((v) => {
        if (alive && v) setVersion(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [desktop]);

  const patch = (p: Partial<typeof updates>) => updateSettings({ updates: { ...updates, ...p } });

  const commitFeed = () => {
    const next = feedDraft.trim();
    if (next !== updates.feedUrl) patch({ feedUrl: next });
  };

  const busy = status === 'checking' || status === 'downloading' || status === 'installing';
  const pct = progress !== null ? Math.round(progress * 100) : null;

  return (
    <div className="upd">
      <div className="upd-hero">
        <div className="upd-hero-icon">
          <ArrowUpCircle size={22} />
        </div>
        <div className="upd-hero-text">
          <div className="upd-hero-title">Synapse v{version}</div>
          <div className="upd-hero-sub">
            {desktop ? `Desktop app · ${desktop.platform}` : 'Browser workspace'} · Last checked {describeCheckedAt(updates.lastChecked)}
          </div>
        </div>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => void checkForUpdate()} disabled={busy || !desktop} title={desktop ? 'Check the update feed for a newer version' : 'Updates are only available in the desktop app'}>
          {status === 'checking' ? <Loader2 size={13} className="mmd-spin" /> : <RefreshCw size={13} />} {status === 'checking' ? 'Checking…' : 'Check for updates'}
        </button>
      </div>

      {!desktop && (
        <div className="upd-note">
          <AlertTriangle size={14} /> You’re running Synapse in the browser. Automatic updates apply to the installed desktop app; in the browser you can still check the feed and download the installer.
        </div>
      )}

      {status === 'up-to-date' && (
        <div className="upd-status ok" role="status">
          <CheckCircle2 size={15} /> You’re on the latest version.
        </div>
      )}

      {status === 'error' && error && (
        <div className="upd-status err" role="alert">
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      {info && (status === 'available' || status === 'downloading' || status === 'ready' || status === 'installing') && (
        <div className="upd-card">
          <div className="upd-card-head">
            <div>
              <div className="upd-card-title">Version {info.version} is available</div>
              <div className="upd-card-sub">
                You have v{version}
                {info.publishedAt ? ` · released ${new Date(info.publishedAt).toLocaleDateString()}` : ''}
              </div>
            </div>
            <span className="upd-badge">New</span>
          </div>
          {info.notes && <div className="upd-notes">{info.notes}</div>}

          {status === 'downloading' && (
            <div className="upd-progress-wrap">
              <div className="upd-progress">
                <div className="upd-progress-bar" style={{ width: `${pct ?? 15}%` }} />
              </div>
              <div className="upd-progress-text">
                {pct !== null ? `Downloading… ${pct}%` : 'Downloading…'}
                {bytes && bytes.total > 0 ? ` · ${formatBytes(bytes.received)} of ${formatBytes(bytes.total)}` : bytes && bytes.received > 0 ? ` · ${formatBytes(bytes.received)}` : ''}
              </div>
            </div>
          )}

          {status === 'ready' && (
            <div className="upd-ready">
              <CheckCircle2 size={14} /> Downloaded and verified. Restart to finish updating.
            </div>
          )}

          {status === 'installing' && (
            <div className="upd-ready">
              <Loader2 size={14} className="mmd-spin" /> Installing… Synapse will restart automatically.
            </div>
          )}

          <div className="upd-actions">
            {status === 'available' && (
              <>
                {desktop && info.url && (
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => void downloadUpdate()}>
                    <Download size={13} /> Download update
                  </button>
                )}
                {info.url && (
                  <button type="button" className="btn btn-sm" onClick={() => (desktop ? void desktop.openDownload(info.url!) : window.open(info.url, '_blank', 'noreferrer'))}>
                    <ExternalLink size={13} /> Open download page
                  </button>
                )}
                {!info.url && <span className="upd-hint">The feed didn’t include a download link.</span>}
              </>
            )}
            {status === 'downloading' && (
              <button type="button" className="btn btn-sm" onClick={cancelUpdate}>
                <X size={13} /> Cancel
              </button>
            )}
            {status === 'ready' && desktop && (
              <>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void installUpdate()}>
                  <Rocket size={13} /> Restart &amp; install
                </button>
                <button type="button" className="btn btn-sm" onClick={() => void desktop.revealInstaller()} title="Show the downloaded installer in Explorer">
                  Show installer
                </button>
              </>
            )}
            {status === 'ready' && !desktop && info.url && (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => window.open(info.url, '_blank', 'noreferrer')}>
                <ExternalLink size={13} /> Open download page
              </button>
            )}
          </div>
        </div>
      )}

      <div className="settings-section-label">Update feed</div>
      <label className="settings-field upd-feed">
        <span>Manifest URL</span>
        <div className="upd-feed-row">
          <input
            className="settings-input"
            value={feedDraft}
            onChange={(e) => setFeedDraft(e.target.value)}
            onBlur={commitFeed}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            placeholder="https://example.com/synapse/latest.json"
            spellCheck={false}
            aria-label="Update feed URL"
          />
          <button type="button" className="btn btn-sm" onClick={() => { commitFeed(); void checkForUpdate(); }} disabled={busy || !feedDraft.trim()} title="Save and check this feed">
            <RefreshCw size={13} /> Check
          </button>
        </div>
        <small className="plugin-setting-desc">
          A small JSON file describing the latest release: <code>{'{ "version": "0.2.0", "url": "Synapse-Setup-0.2.0.exe", "notes": "…" }'}</code>. Relative download URLs are resolved against this address.
        </small>
      </label>

      <label className="settings-toggle upd-autocheck">
        <input type="checkbox" checked={updates.autoCheck} onChange={(e) => patch({ autoCheck: e.target.checked })} />
        <span className="settings-toggle-text">
          <strong>Check for updates on startup</strong>
          <small>Quietly checks the feed when Synapse opens and shows a banner if a newer version is available.</small>
        </span>
      </label>

      <div className="upd-foot">
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => void checkForUpdate()} disabled={busy || !updates.feedUrl}>
          <RotateCcw size={13} /> Re-check saved feed
        </button>
        <span className="upd-hint">Updates are downloaded from your feed and verified with SHA-256 when the manifest provides it.</span>
      </div>
    </div>
  );
}
