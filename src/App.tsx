import { useEffect, useRef } from 'react';
import { ArrowUpCircle, BookOpen, FilePlus, FolderOpen, FolderPlus, Network, Plus, X } from 'lucide-react';
import { useStore } from './store/store';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { Canvas } from './components/Canvas';
import { RightPanel } from './components/RightPanel';
import { GraphView } from './components/GraphView';
import { ReviewOverlay } from './components/ReviewOverlay';
import { QuizOverlay } from './components/QuizOverlay';
import { TabGroups } from './components/TabGroups';
import { SettingsModal } from './components/SettingsModal';
import { StudyView } from './components/StudyView';
import { PdfSplitPane, PdfOwnPage } from './components/PdfPanes';
import { PdfHighlightsBrowser } from './components/PdfHighlights';
import { GlossaryHoverCard } from './components/GlossaryHoverCard';
import { useGlossaryHover } from './store/glossaryHover';
import { applyAppearance } from './lib/themes';
import { getSettings } from './store/store';
import { desktopApi } from './lib/vaultDesktop';
import { APP_VERSION } from './lib/updates';

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.message}
          {t.actionLabel && (
            <button
              onClick={() => {
                t.onAction?.();
                dismiss(t.id);
              }}
            >
              {t.actionLabel}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** Slim banner shown when a newer version is available from the update feed. */
function UpdateBanner() {
  const status = useStore((s) => s.updateStatus);
  const info = useStore((s) => s.updateInfo);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const setSettingsTab = useStore((s) => s.setSettingsTab);
  const dismissUpdate = useStore((s) => s.dismissUpdate);
  if (status !== 'available' || !info) return null;
  return (
    <div className="update-banner" role="status">
      <ArrowUpCircle size={15} />
      <span>
        <strong>Synapse v{info.version}</strong> is available — you have v{APP_VERSION}.
      </span>
      <button
        type="button"
        className="btn btn-sm btn-primary"
        onClick={() => {
          setSettingsTab('updates');
          setSettingsOpen(true);
        }}
      >
        Update now
      </button>
      <button type="button" className="icon-btn" onClick={dismissUpdate} title="Dismiss" aria-label="Dismiss update notice">
        <X size={14} />
      </button>
    </div>
  );
}

function EmptyWorkspace() {
  const createPage = useStore((s) => s.createPage);
  const createFolder = useStore((s) => s.createFolder);
  const resetWorkspace = useStore((s) => s.resetWorkspace);
  return (
    <div className="empty-state">
      <div className="brand-mark" style={{ width: 48, height: 48, borderRadius: 14 }}>
        <BookOpen size={24} />
      </div>
      <h2>Welcome to Synapse</h2>
      <p>Your workspace is empty. Create a page to start building your study notes, or restore the sample medical school workspace to explore.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <button className="btn btn-primary" onClick={() => createPage(null, 'My first note')}>
          <FilePlus size={15} /> New page
        </button>
        <button className="btn" onClick={() => createFolder(null)}>
          <FolderPlus size={15} /> New folder
        </button>
        <button className="btn" onClick={resetWorkspace}>
          <Network size={15} /> Restore sample workspace
        </button>
      </div>
    </div>
  );
}

/** Renders the styled glossary hover card above everything else. */
function GlossaryHoverCardHost() {
  const info = useGlossaryHover((s) => s.info);
  const anchor = useGlossaryHover((s) => s.anchor);
  const keep = useGlossaryHover((s) => s.keep);
  const hide = useGlossaryHover((s) => s.hide);
  const ws = useStore((s) => s.ws);
  return <GlossaryHoverCard info={info} anchor={anchor} folders={ws.folders} pages={ws.pages} onEnter={keep} onLeave={hide} />;
}

export default function App() {
  const ws = useStore((s) => s.ws);
  const activePageId = useStore((s) => s.activePageId);
  const graphOpen = useStore((s) => s.graphOpen);
  const studyOpen = useStore((s) => s.studyOpen);
  const setStudyOpen = useStore((s) => s.setStudyOpen);
  const reviewOpen = useStore((s) => s.reviewOpen);
  const pendingHeading = useStore((s) => s.pendingHeading);
  const setPendingHeading = useStore((s) => s.setPendingHeading);
  const pendingTile = useStore((s) => s.pendingTile);
  const setPendingTile = useStore((s) => s.setPendingTile);
  const pdfSplit = useStore((s) => s.pdfSplit);
  const closePdfSplit = useStore((s) => s.closePdfSplit);
  const vault = useStore((s) => s.vault);
  const reconnectVault = useStore((s) => s.reconnectVault);
  const grantVaultPermission = useStore((s) => s.grantVaultPermission);
  const flushVault = useStore((s) => s.flushVault);
  const page = ws.pages.find((p) => p.id === activePageId) ?? null;
  const canvasRef = useRef<HTMLDivElement>(null);
  const appearance = getSettings(ws.settings).appearance;

  // Apply the chosen theme and appearance overrides to the document root.
  useEffect(() => {
    applyAppearance(appearance, document.documentElement);
  }, [appearance]);

  // Re-open the last vault on startup.
  useEffect(() => {
    void reconnectVault();
  }, [reconnectVault]);

  // Quietly check the update feed on startup when enabled (desktop app only).
  useEffect(() => {
    if (!desktopApi()) return;
    const updates = getSettings(useStore.getState().ws.settings).updates;
    if (!updates?.autoCheck || !updates.feedUrl.trim()) return;
    const timer = setTimeout(() => {
      void useStore.getState().checkForUpdate({ silent: true });
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  // Flush pending writes when the tab is hidden or closed.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flushVault();
    };
    const onBeforeUnload = () => {
      void flushVault();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [flushVault]);

  // Scroll the canvas to a heading when a [[Page#Heading]] link is followed.
  useEffect(() => {
    if (!pendingHeading || !page || pendingHeading.pageId !== page.id) return;
    const slug = pendingHeading.heading
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/\s+/g, '-');
    const timer = setTimeout(() => {
      const el = canvasRef.current?.querySelector(`[id="${CSS.escape(slug)}"]`) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.animate([{ background: '#fff1a8' }, { background: 'transparent' }], { duration: 1600 });
      }
      setPendingHeading(null);
    }, 60);
    return () => clearTimeout(timer);
  }, [pendingHeading, page, setPendingHeading]);

  // Flash the tile a [[Page^tile]] link points at.
  useEffect(() => {
    if (!pendingTile || !page || pendingTile.pageId !== page.id) return;
    const timer = setTimeout(() => {
      const el = canvasRef.current?.querySelector(`[data-tile-id="${CSS.escape(pendingTile.tileId)}"]`) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        el.animate(
          [
            { boxShadow: '0 0 0 0 rgba(91, 91, 214, 0.55)', borderColor: 'var(--accent)' },
            { boxShadow: '0 0 0 10px rgba(91, 91, 214, 0)', borderColor: 'var(--accent)' },
          ],
          { duration: 1400, easing: 'ease-out' },
        );
      }
      setPendingTile(null);
    }, 80);
    return () => clearTimeout(timer);
  }, [pendingTile, page, setPendingTile]);

  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        {page ? (
          <>
            <TopBar page={page} />
            <TabGroups page={page} />
            <div ref={canvasRef} style={{ flex: 1, minHeight: 0, display: 'flex', position: 'relative' }}>
                          {page.pdfPath ? <PdfOwnPage page={page} /> : <Canvas page={page} />}
            </div>
          </>
        ) : (
          <EmptyWorkspace />
        )}
      </main>
      {page && <RightPanel page={page} />}
      {pdfSplit && pdfSplit.side !== 'right' && <PdfSplitPane split={pdfSplit} onClose={closePdfSplit} />}
      {graphOpen && <GraphView />}
      {studyOpen && <StudyView onClose={() => setStudyOpen(false)} />}
      {reviewOpen && <ReviewOverlay />}
      <QuizOverlay />
      <SettingsModal />
      {vault?.needsPermission && (
        <div className="overlay">
          <div className="vault-reconnect">
            <FolderOpen size={30} color="var(--accent)" />
            <h2>Reconnect “{vault.name}”</h2>
            <p>Your browser needs your permission again before Synapse can read and save notes in this folder.</p>
            <button className="btn btn-primary" onClick={() => void grantVaultPermission()}>
              <FolderOpen size={15} /> Reconnect folder
            </button>
          </div>
        </div>
      )}
      <GlossaryHoverCardHost />
      <PdfHighlightsBrowser />
      <UpdateBanner />
      <Toasts />
    </div>
  );
}

export { Plus };
