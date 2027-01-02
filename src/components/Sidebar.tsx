import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Star,
  Tag,
  Trash2,
  X,
  Brain,
  Save,
  RefreshCw,
  HardDrive,
  Network,
  PanelLeftClose,
  Play,
  Layers,
  BookA,
  BookMarked,
  Settings as SettingsIcon,
  LayoutTemplate,
  ChevronDown as ChevronDownIcon,
} from 'lucide-react';
import { useStore, getSettings, type LeftPanel } from '../store/store';
import { desktopApi } from '../lib/vaultDesktop';
import type { Folder as FolderT, Page } from '../lib/types';
import { isDue } from '../lib/srs';
import { buildGraph } from '../lib/graph';
import { countFolderPages } from '../lib/folders';
import { TagsPanel } from './TagsPanel';
import { PdfLibrary } from './PdfLibrary';
import { LEFT_WIDTH_DEFAULT, LEFT_WIDTH_MAX, LEFT_WIDTH_MIN, clampSidebarWidth, getAppearance } from '../lib/themes';
import { DEFAULT_TEMPLATES } from '../lib/templates';

function matchesQuery(page: Page, q: string): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  if (page.title.toLowerCase().includes(needle)) return true;
  if (page.tags.some((t) => t.toLowerCase().includes(needle))) return true;
  for (const t of page.tiles) {
    if (t.tags?.some((tag) => tag.toLowerCase().includes(needle))) return true;
    if (t.content?.toLowerCase().includes(needle)) return true;
    if (t.title?.toLowerCase().includes(needle)) return true;
    if (t.items?.some((i) => i.text.toLowerCase().includes(needle))) return true;
  }
  return false;
}

interface RenameState {
  kind: 'page' | 'folder';
  id: string;
  value: string;
}

const PANEL_TITLES: Record<LeftPanel, string> = {
  files: 'Files',
  search: 'Search',
  tags: 'Tags',
  starred: 'Starred',
  graph: 'Graph',
  review: 'Review',
    pdfs: 'PDFs',
};

export function Sidebar() {
  const ws = useStore((s) => s.ws);
  const activePageId = useStore((s) => s.activePageId);
  const query = useStore((s) => s.query);
  const setQuery = useStore((s) => s.setQuery);
  const leftPanel = useStore((s) => s.leftPanel);
  const toggleLeftPanel = useStore((s) => s.toggleLeftPanel);
  const openPage = useStore((s) => s.openPage);
  const createPage = useStore((s) => s.createPage);
  const createFolder = useStore((s) => s.createFolder);
  const renamePage = useStore((s) => s.renamePage);
  const renameFolder = useStore((s) => s.renameFolder);
  const deletePage = useStore((s) => s.deletePage);
  const deleteFolder = useStore((s) => s.deleteFolder);
  const toggleFolder = useStore((s) => s.toggleFolder);
  const movePage = useStore((s) => s.movePage);
  const moveFolder = useStore((s) => s.moveFolder);
  const togglePin = useStore((s) => s.togglePin);
  const startQuiz = useStore((s) => s.startQuiz);
  const setGraphOpen = useStore((s) => s.setGraphOpen);
  const setStudyOpen = useStore((s) => s.setStudyOpen);
  const openStudy = useStore((s) => s.openStudy);
  const studyOpen = useStore((s) => s.studyOpen);
  const studyTab = useStore((s) => s.studyTab);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const updateSettings = useStore((s) => s.updateSettings);

  const appearance = getAppearance(getSettings(ws.settings).appearance);
  const leftWidth = clampSidebarWidth(appearance.leftWidth, LEFT_WIDTH_MIN, LEFT_WIDTH_MAX, LEFT_WIDTH_DEFAULT);
  const [resizing, setResizing] = useState(false);
  const resizeRef = useRef<{ startX: number; startW: number } | null>(null);
  const lastResizeDown = useRef<{ t: number; x: number; y: number } | null>(null);

  const beginResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // Double-click the handle to reset to the default width. Pointer events
    // don't carry a click count, so detect the second press ourselves.
    const now = Date.now();
    const last = lastResizeDown.current;
    lastResizeDown.current = { t: now, x: e.clientX, y: e.clientY };
    if (last && now - last.t < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 6) {
      lastResizeDown.current = null;
      updateSettings({ appearance: { ...appearance, leftWidth: undefined } });
      return;
    }
    resizeRef.current = { startX: e.clientX, startW: leftWidth };
    setResizing(true);
    document.body.classList.add('resizing-sidebar');
    const onMove = (ev: PointerEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      const next = clampSidebarWidth(r.startW + (ev.clientX - r.startX), LEFT_WIDTH_MIN, LEFT_WIDTH_MAX, LEFT_WIDTH_DEFAULT);
      document.documentElement.style.setProperty('--left-panel-w', `${next}px`);
    };
    const onUp = (ev: PointerEvent) => {
      const r = resizeRef.current;
      resizeRef.current = null;
      setResizing(false);
      document.body.classList.remove('resizing-sidebar');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!r) return;
      const next = clampSidebarWidth(r.startW + (ev.clientX - r.startX), LEFT_WIDTH_MIN, LEFT_WIDTH_MAX, LEFT_WIDTH_DEFAULT);
      if (next !== r.startW) updateSettings({ appearance: { ...appearance, leftWidth: next } });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const [renaming, setRenaming] = useState<RenameState | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const tplRef = useRef<HTMLDivElement>(null);
  const createPageFromTemplate = useStore((s) => s.createPageFromTemplate);
  const deleteTemplate = useStore((s) => s.deleteTemplate);
  const allTemplates = [...DEFAULT_TEMPLATES, ...(ws.templates ?? [])];
  useEffect(() => {
    if (!tplOpen) return;
    const onDown = (e: MouseEvent) => {
      if (tplRef.current && !tplRef.current.contains(e.target as Node)) setTplOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [tplOpen]);
  const searchRef = useRef<HTMLInputElement>(null);
  const vaultRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const vault = useStore((s) => s.vault);
  const desktop = !!desktopApi();
  const openFolderVault = useStore((s) => s.openFolderVault);
  const openBrowserVault = useStore((s) => s.openBrowserVault);
  const grantVaultPermission = useStore((s) => s.grantVaultPermission);
  const closeVault = useStore((s) => s.closeVault);
  const flushVault = useStore((s) => s.flushVault);
  const reloadVault = useStore((s) => s.reloadVault);
  const revealVault = useStore((s) => s.revealVault);

  // Close the vault menu on outside click. When the sidebar is collapsed the
  // menu is a fixed popover beside the rail, outside `.vault-box`, so the rail
  // menu and its button count as inside.
  useEffect(() => {
    if (!vaultOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (vaultRef.current?.contains(t) || t.closest('.vault-menu-rail') || t.closest('.rail-vault-btn')) return;
      setVaultOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [vaultOpen]);

  // Select the suggested name when a rename starts so typing replaces it.
  useEffect(() => {
    if (renaming) {
      const t = setTimeout(() => renameInputRef.current?.select(), 0);
      return () => clearTimeout(t);
    }
  }, [renaming?.id, renaming?.kind]);

  const now = Date.now();
  const questions = ws.questions ?? [];
  const dueCount = useMemo(() => ws.cards.filter((c) => c.reps > 0 && isDue(c, now)).length + questions.filter((q) => q.reps > 0 && q.due <= now).length, [ws.cards, questions, now]);
  const newCount = useMemo(() => ws.cards.filter((c) => c.reps === 0).length + questions.filter((q) => q.reps === 0).length, [ws.cards, questions]);
  const reviewCount = dueCount + Math.min(newCount, ws.dailyNewLimit);

  const graphStats = useMemo(() => {
    const g = buildGraph(ws.pages);
    return { pages: g.nodes.filter((n) => !n.missing).length, links: g.edges.length, unresolved: g.nodes.filter((n) => n.missing).length };
  }, [ws.pages]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        // Ctrl+K jumps to the search view and focuses its input.
        if (useStore.getState().leftPanel !== 'search') toggleLeftPanel('search');
        setTimeout(() => {
          searchRef.current?.focus();
          searchRef.current?.select();
        }, 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleLeftPanel]);

  const filtered = useMemo(() => ws.pages.filter((p) => matchesQuery(p, query.trim())), [ws.pages, query]);
  const searching = query.trim().length > 0;

  const commitRename = () => {
    if (!renaming) return;
    const value = renaming.value.trim();
    if (value) {
      if (renaming.kind === 'page') renamePage(renaming.id, value);
      else renameFolder(renaming.id, value);
    }
    setRenaming(null);
  };

  const renderPageRow = (p: Page, depth: number) => {
    const active = p.id === activePageId;
    const isRenaming = renaming?.kind === 'page' && renaming.id === p.id;
    return (
      <div
        key={p.id}
        className={`tree-row${active ? ' active' : ''}${dragOver === `page:${p.id}` ? ' drop-target' : ''}`}
        style={{ paddingLeft: 6 + depth * 14 }}
        onClick={() => !isRenaming && openPage(p.id)}
        draggable={!isRenaming}
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-synapse', JSON.stringify({ kind: 'page', id: p.id }));
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('application/x-synapse')) {
            e.preventDefault();
            setDragOver(`page:${p.id}`);
          }
        }}
        onDragLeave={() => setDragOver((d) => (d === `page:${p.id}` ? null : d))}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(null);
          try {
            const data = JSON.parse(e.dataTransfer.getData('application/x-synapse')) as { kind: string; id: string };
            if (data.kind === 'page' && data.id !== p.id) movePage(data.id, p.folderId);
          } catch {
            /* ignore */
          }
        }}
        title={p.title}
      >
        <span className="tree-chevron-spacer" />
        <span className="tree-folder-icon" style={{ color: active ? 'var(--accent)' : 'var(--text-3)' }}>
          <FileText size={15} />
        </span>
        {isRenaming ? (
          <input
            ref={renameInputRef}
            className="tree-rename-input"
            autoFocus
            value={renaming.value}
            onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') setRenaming(null);
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <>
            <span className="tree-title">{p.title}</span>
            {ws.starred.includes(p.id) && <Star size={12} fill="currentColor" style={{ color: 'var(--amber)', flex: 'none' }} />}
            <span className="tree-row-actions" onClick={(e) => e.stopPropagation()}>
              <button className="icon-btn" title={ws.pinned.includes(p.id) ? 'Unpin' : 'Pin to top'} onClick={() => togglePin(p.id)}>
                {ws.pinned.includes(p.id) ? <PinOff size={13} /> : <Pin size={13} />}
              </button>
              <button className="icon-btn" title="Rename" onClick={() => setRenaming({ kind: 'page', id: p.id, value: p.title })}>
                <Pencil size={13} />
              </button>
              <button className="icon-btn" title="Delete page" onClick={() => deletePage(p.id)}>
                <Trash2 size={13} />
              </button>
            </span>
          </>
        )}
      </div>
    );
  };

  const renderFolder = (f: FolderT, depth: number) => {
    const children = ws.folders.filter((c) => c.parentId === f.id);
    const pages = filtered.filter((p) => p.folderId === f.id);
    const totalPages = countFolderPages(ws.folders, ws.pages, f.id);
    const collapsed = !!f.collapsed && !searching;
    const isRenaming = renaming?.kind === 'folder' && renaming.id === f.id;
    const color = f.color ? `var(--${f.color})` : 'var(--text-3)';
    return (
      <div key={f.id}>
        <div
          className={`tree-row${dragOver === `folder:${f.id}` ? ' drop-target' : ''}`}
          style={{ paddingLeft: 4 + depth * 14 }}
          onClick={() => {
            toggleFolder(f.id);
            // With tab groups on, clicking a folder focuses its subfolders.
            if (getSettings(ws.settings).tabGroups) updateSettings({ tabGroupRoot: f.id });
          }}
          draggable={!isRenaming}
          onDragStart={(e) => {
            e.dataTransfer.setData('application/x-synapse', JSON.stringify({ kind: 'folder', id: f.id }));
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('application/x-synapse')) {
              e.preventDefault();
              setDragOver(`folder:${f.id}`);
            }
          }}
          onDragLeave={() => setDragOver((d) => (d === `folder:${f.id}` ? null : d))}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(null);
            try {
              const data = JSON.parse(e.dataTransfer.getData('application/x-synapse')) as { kind: string; id: string };
              if (data.id === f.id) return;
              if (data.kind === 'page') movePage(data.id, f.id);
              else if (data.kind === 'folder') moveFolder(data.id, f.id);
            } catch {
              /* ignore */
            }
          }}
        >
          <span className="tree-chevron">{collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</span>
          <span className="tree-folder-icon" style={{ color }}>
            {collapsed ? <Folder size={15} /> : <FolderOpen size={15} />}
          </span>
          {isRenaming ? (
            <input
              ref={renameInputRef}
              className="tree-rename-input"
              autoFocus
              value={renaming.value}
              onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') setRenaming(null);
              }}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <>
              <span className="tree-title" style={{ fontWeight: 600 }}>
                {f.name}
              </span>
              <span className="tree-count">{totalPages}</span>
              <span className="tree-row-actions" onClick={(e) => e.stopPropagation()}>
                <button
                  className="icon-btn"
                  title="New page in folder"
                  onClick={() => {
                    const id = createPage(f.id);
                    setRenaming({ kind: 'page', id, value: 'Untitled' });
                  }}
                >
                  <FilePlus size={13} />
                </button>
                <button className="icon-btn" title="New subfolder" onClick={() => createFolder(f.id)}>
                  <FolderPlus size={13} />
                </button>
                <button className="icon-btn" title="Rename folder" onClick={() => setRenaming({ kind: 'folder', id: f.id, value: f.name })}>
                  <Pencil size={13} />
                </button>
                <button className="icon-btn" title="Delete folder" onClick={() => deleteFolder(f.id)}>
                  <Trash2 size={13} />
                </button>
              </span>
            </>
          )}
        </div>
        {!collapsed && (
          <div className="tree-children">
            {children.map((c) => renderFolder(c, depth + 1))}
            {pages.map((p) => renderPageRow(p, depth + 1))}
            {children.length === 0 && pages.length === 0 && <div className="tree-empty">Empty folder</div>}
          </div>
        )}
      </div>
    );
  };

  const rootFolders = ws.folders.filter((f) => f.parentId === null);
  const unfiled = filtered.filter((p) => p.folderId === null || !ws.folders.some((f) => f.id === p.folderId));
  const pinnedPages = ws.pinned.map((id) => ws.pages.find((p) => p.id === id)).filter((p): p is Page => !!p && matchesQuery(p, query.trim()));
  const starredPages = ws.starred
    .map((id) => ws.pages.find((p) => p.id === id))
    .filter((p): p is Page => !!p && matchesQuery(p, query.trim()) && !ws.pinned.includes(p.id));

  // ---- rail ----
  const railItems: { id: LeftPanel; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'files', label: 'Files', icon: <FolderTree size={18} /> },
    { id: 'search', label: 'Search', icon: <Search size={18} /> },
    { id: 'tags', label: 'Tags', icon: <Tag size={18} /> },
    { id: 'starred', label: 'Starred', icon: <Star size={18} /> },
    { id: 'graph', label: 'Graph', icon: <Network size={18} /> },
    { id: 'review', label: 'Review', icon: <Brain size={18} />, badge: reviewCount },
        { id: 'pdfs', label: 'PDFs', icon: <FileText size={18} /> },
  ];

  // Vault menu: sits in the sidebar footer when the panel is open, and as a
  // fixed popover beside the rail when the sidebar is collapsed (the footer is
  // hidden then, so the rail's vault button would otherwise do nothing).
  const vaultMenu = vaultOpen ? (
    <div className={`vault-menu${leftPanel ? '' : ' vault-menu-rail'}`} role="menu" aria-label="Vault options">
      {vault ? (
        <>
          {vault.needsPermission && (
            <button className="wl-option" onClick={() => { setVaultOpen(false); void grantVaultPermission(); }}>
              <FolderOpen size={14} /> Reconnect folder
            </button>
          )}
          <button className="wl-option" onClick={() => { setVaultOpen(false); void flushVault(); }}>
            <Save size={14} /> Save now
          </button>
          <button className="wl-option" onClick={() => { setVaultOpen(false); void reloadVault(); }}>
            <RefreshCw size={14} /> Reload from disk
          </button>
          {desktop && (
            <button className="wl-option" onClick={() => { setVaultOpen(false); void revealVault(); }}>
              <FolderOpen size={14} /> Show in Explorer
            </button>
          )}
          <button className="wl-option" onClick={() => { setVaultOpen(false); void closeVault(); }}>
            <X size={14} /> Close vault
          </button>
        </>
      ) : (
        <>
          <button className="wl-option" onClick={() => { setVaultOpen(false); void openFolderVault(); }}>
            <FolderOpen size={14} /> Open folder as vault…
          </button>
          {!desktop && (
            <button className="wl-option" onClick={() => { setVaultOpen(false); void openBrowserVault(); }}>
              <HardDrive size={14} /> Use browser vault
            </button>
          )}
        </>
      )}
    </div>
  ) : null;

  const rail = (
    <nav className="sidebar-rail" aria-label="Sidebar views">
      <div className="rail-brand" title="Synapse">
        <Brain size={18} />
      </div>
      <div className="rail-items">
        {railItems.map((item) => (
          <button
            key={item.id}
            className={`rail-btn${leftPanel === item.id ? ' active' : ''}`}
            onClick={() => toggleLeftPanel(item.id)}
            title={leftPanel === item.id ? `Hide ${item.label}` : item.label}
            aria-label={item.label}
            aria-pressed={leftPanel === item.id}
          >
            {item.icon}
            {item.badge ? <span className="rail-badge">{item.badge > 99 ? '99+' : item.badge}</span> : null}
          </button>
        ))}
      </div>
      <div className="rail-spacer" />
      <button className={`rail-btn${studyOpen && studyTab === 'study' ? ' active' : ''}`} onClick={() => openStudy('study')} title="Study dashboard" aria-label="Study dashboard">
        <Layers size={18} />
      </button>
      <button className={`rail-btn${studyOpen && studyTab === 'glossary' ? ' active' : ''}`} onClick={() => openStudy('glossary')} title="Glossary" aria-label="Glossary">
        <BookA size={18} />
      </button>
      <button className={`rail-btn${studyOpen && studyTab === 'references' ? ' active' : ''}`} onClick={() => openStudy('references')} title="References &amp; citations" aria-label="References and citations">
        <BookMarked size={18} />
      </button>
      <button
        className={`rail-btn${settingsOpen ? ' active' : ''}`}
        onClick={() => setSettingsOpen(true)}
        title="Settings"
        aria-label="Settings"
        aria-pressed={settingsOpen}
      >
        <SettingsIcon size={18} />
      </button>
      <button
        className={`rail-btn rail-vault-btn${vaultOpen ? ' active' : ''}`}
        onClick={() => setVaultOpen((o) => !o)}
        title={vault ? `Vault: ${vault.name}` : 'Local workspace'}
        aria-label="Vault status"
        aria-expanded={vaultOpen}
      >
        <span className={`vault-dot${vault?.needsPermission ? ' warn' : vault?.error ? ' err' : vault?.saving ? ' saving' : vault ? '' : ' off'}`} />
      </button>
      {!leftPanel && vaultMenu}
    </nav>
  );

  // ---- panel content per view ----
  let panelBody: React.ReactNode = null;

  if (leftPanel === 'pdfs') {
    panelBody = <PdfLibrary />;
  } else if (leftPanel === 'files') {
    panelBody = (
      <>
        <div className="sidebar-search">
          <Search size={14} />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes, tags, cards…"
            aria-label="Search notes"
          />
          {query ? (
            <button className="icon-btn" style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)', width: 24, height: 24 }} onClick={() => setQuery('')} title="Clear search">
              <X size={13} />
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </div>

        <div className="sidebar-actions">
          <button className="btn btn-primary btn-block" onClick={() => { const id = createPage(null); setRenaming({ kind: 'page', id, value: 'Untitled' }); }}>
            <Plus size={14} /> New page
          </button>
          <div className="sidebar-actions-row">
            <div className="sidebar-template-anchor" ref={tplRef}>
              <button className={`btn btn-block${tplOpen ? ' active' : ''}`} onClick={() => setTplOpen((o) => !o)} title="New page from a template" aria-expanded={tplOpen}>
                <LayoutTemplate size={14} /> Template <ChevronDownIcon size={12} />
              </button>
              {tplOpen && (
                <div className="sidebar-template-menu" role="menu" aria-label="Page templates">
                  <div className="sidebar-template-menu-title">New page from template</div>
                  {allTemplates.map((t) => (
                    <div key={t.id} className="sidebar-template-item">
                      <button
                        type="button"
                        className="sidebar-template-pick"
                        onClick={() => {
                          setTplOpen(false);
                          const id = createPageFromTemplate(t.id, null);
                          if (id) setRenaming({ kind: 'page', id, value: t.name });
                        }}
                      >
                        <span className="sidebar-template-name">{t.name}</span>
                        {t.description && <span className="sidebar-template-desc">{t.description}</span>}
                      </button>
                      {!DEFAULT_TEMPLATES.some((d) => d.id === t.id) && (
                        <button type="button" className="icon-btn" title="Delete template" aria-label={`Delete template ${t.name}`} onClick={() => deleteTemplate(t.id)}>
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button className="btn" onClick={() => createFolder(null)} title="New folder">
              <FolderPlus size={14} /> Folder
            </button>
          </div>
        </div>

        <div className="sidebar-scroll">
          {searching && (
            <>
              <div className="side-section-label">Results · {filtered.length}</div>
              {filtered.length === 0 && <div className="tree-empty">No notes match “{query}”.</div>}
              {filtered.map((p) => (
                <div key={p.id} className={`tree-row${p.id === activePageId ? ' active' : ''}`} onClick={() => openPage(p.id)}>
                  <span className="tree-chevron-spacer" />
                  <span className="tree-folder-icon" style={{ color: 'var(--text-3)' }}>
                    <FileText size={15} />
                  </span>
                  <span className="tree-title">{p.title}</span>
                </div>
              ))}
            </>
          )}

          {!searching && pinnedPages.length > 0 && (
            <>
              <div className="side-section-label">Pinned</div>
              {pinnedPages.map((p) => renderPageRow(p, 0))}
            </>
          )}

          {!searching && starredPages.length > 0 && (
            <>
              <div className="side-section-label">Starred</div>
              {starredPages.map((p) => renderPageRow(p, 0))}
            </>
          )}

          {!searching && (
            <>
              <div className="side-section-label">Library</div>
              {rootFolders.map((f) => renderFolder(f, 0))}
              {unfiled.map((p) => renderPageRow(p, 0))}
              {ws.pages.length === 0 && <div className="tree-empty">No pages yet — create your first note.</div>}
            </>
          )}
        </div>
      </>
    );
  } else if (leftPanel === 'search') {
    panelBody = (
      <>
        <div className="sidebar-search">
          <Search size={14} />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes, tags, cards…"
            aria-label="Search notes"
            autoFocus
          />
          {query ? (
            <button className="icon-btn" style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)', width: 24, height: 24 }} onClick={() => setQuery('')} title="Clear search">
              <X size={13} />
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </div>
        <div className="sidebar-scroll">
          {!searching && <div className="panel-empty" style={{ padding: '10px 10px' }}>Type to search titles, tags, note text and checklist items.</div>}
          {searching && (
            <>
              <div className="side-section-label">Results · {filtered.length}</div>
              {filtered.length === 0 && <div className="tree-empty">No notes match “{query}”.</div>}
              {filtered.map((p) => (
                <div key={p.id} className={`tree-row${p.id === activePageId ? ' active' : ''}`} onClick={() => openPage(p.id)}>
                  <span className="tree-chevron-spacer" />
                  <span className="tree-folder-icon" style={{ color: 'var(--text-3)' }}>
                    <FileText size={15} />
                  </span>
                  <span className="tree-title">{p.title}</span>
                </div>
              ))}
            </>
          )}
        </div>
      </>
    );
  } else if (leftPanel === 'tags') {
    panelBody = <TagsPanel onOpenPage={openPage} activePageId={activePageId} />;
  } else if (leftPanel === 'starred') {
    const starred = ws.starred.map((id) => ws.pages.find((p) => p.id === id)).filter((p): p is Page => !!p);
    panelBody = (
      <div className="sidebar-scroll">
        <div className="side-section-label">Starred · {starred.length}</div>
        {starred.length === 0 && <div className="tree-empty">No starred pages yet. Click the star in the top bar to add one.</div>}
        {starred.map((p) => (
          <div key={p.id} className={`tree-row${p.id === activePageId ? ' active' : ''}`} onClick={() => openPage(p.id)}>
            <span className="tree-chevron-spacer" />
            <span className="tree-folder-icon" style={{ color: 'var(--amber)' }}>
              <Star size={14} fill="currentColor" />
            </span>
            <span className="tree-title">{p.title}</span>
          </div>
        ))}
      </div>
    );
  } else if (leftPanel === 'graph') {
    panelBody = (
      <div className="sidebar-scroll">
        <div className="side-section-label">Link graph</div>
        <div className="rail-info-card">
          <div className="rail-info-row"><span>Pages</span><strong>{graphStats.pages}</strong></div>
          <div className="rail-info-row"><span>Links</span><strong>{graphStats.links}</strong></div>
          <div className="rail-info-row"><span>Unresolved</span><strong>{graphStats.unresolved}</strong></div>
        </div>
        <button className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={() => setGraphOpen(true)}>
          <Network size={14} /> Open graph view
        </button>
        <div className="panel-empty" style={{ padding: '10px 2px' }}>
          The graph shows every page as a node and every [[wikilink]] as an edge. Unresolved links appear as dashed ghost nodes you can click to create.
        </div>
      </div>
    );
  } else if (leftPanel === 'review') {
    panelBody = (
      <div className="sidebar-scroll">
        <div className="side-section-label">Flashcard review</div>
        <div className="rail-info-card">
          <div className="rail-info-row"><span>Due today</span><strong>{dueCount}</strong></div>
          <div className="rail-info-row"><span>New cards</span><strong>{newCount}</strong></div>
          <div className="rail-info-row"><span>Daily new limit</span><strong>{ws.dailyNewLimit}</strong></div>
        </div>
        <button className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={() => startQuiz(null, 'all')} disabled={reviewCount === 0}>
          <Play size={14} /> Start review {reviewCount > 0 ? `(${reviewCount})` : ''}
        </button>
        <button className="btn btn-block" style={{ marginTop: 6 }} onClick={() => setStudyOpen(true)}>
          <Layers size={14} /> Open study dashboard
        </button>
        <div className="panel-empty" style={{ padding: '10px 2px' }}>
          Cards are scheduled with spaced repetition (SM-2). Grade each card Again, Hard, Good or Easy and it will come back when it is due.
        </div>
      </div>
    );
  }

  return (
    <aside className={`sidebar${leftPanel ? '' : ' collapsed'}`}>
      {rail}
      {leftPanel && (
        <div className="sidebar-panel">
          <div
            className={`sidebar-resize left${resizing ? ' dragging' : ''}`}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize left sidebar"
            aria-valuemin={LEFT_WIDTH_MIN}
            aria-valuemax={LEFT_WIDTH_MAX}
            aria-valuenow={leftWidth}
            title="Drag to resize sidebar"
            onPointerDown={beginResize}
          />
          <div className="sidebar-panel-head">
            <span className="sidebar-panel-title">{PANEL_TITLES[leftPanel]}</span>
            <button className="icon-btn" onClick={() => toggleLeftPanel(leftPanel)} title="Collapse sidebar">
              <PanelLeftClose size={16} />
            </button>
          </div>

          {panelBody}

          <div className="sidebar-footer">
            <button className="review-cta" onClick={() => startQuiz(null, 'all')} title="Review due flashcards and MCQs">
              <Brain size={18} />
              <span className="review-cta-text">
                <div className="review-cta-title">Review flashcards</div>
                <div className="review-cta-sub">
                  {dueCount} due · {newCount} new
                </div>
              </span>
              <span className="review-cta-badge">{reviewCount}</span>
            </button>

            <div className="vault-box" ref={vaultRef}>
              {vault ? (
                <>
                  <button className="vault-status" onClick={() => setVaultOpen((o) => !o)} title="Vault options">
                    <span className={`vault-dot${vault.needsPermission ? ' warn' : vault.error ? ' err' : vault.saving ? ' saving' : ''}`} />
                    <span className="vault-status-text">
                      <span className="vault-name">{vault.name}</span>
                      <span className="vault-sub">
                        {vault.needsPermission
                          ? 'Click to reconnect'
                          : vault.error
                            ? 'Save failed — click for options'
                            : vault.saving
                              ? 'Saving…'
                              : vault.lastSaved
                                ? `Saved ${new Date(vault.lastSaved).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                                : 'Vault connected'}
                      </span>
                    </span>
                    <ChevronDown size={14} style={{ color: 'var(--text-3)', flex: 'none' }} />
                  </button>
                  {vaultMenu}
                </>
              ) : (
                <button className="vault-status" onClick={() => setVaultOpen((o) => !o)} title="Open a vault">
                  <span className="vault-dot off" />
                  <span className="vault-status-text">
                    <span className="vault-name">Local workspace</span>
                    <span className="vault-sub">Browser storage only — open a vault</span>
                  </span>
                  <ChevronDown size={14} style={{ color: 'var(--text-3)', flex: 'none' }} />
                </button>
              )}
              {!vault && vaultMenu}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
