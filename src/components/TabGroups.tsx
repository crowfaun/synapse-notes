import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FileText, FolderOpen, FolderPlus, Layers, Plus } from 'lucide-react';
import { useStore, getSettings } from '../store/store';
import { tabGroupTree, type TabGroupNode } from '../lib/tabGroups';
import type { Page } from '../lib/types';

interface Props {
  page: Page;
}

/**
 * Folder tab groups shown above the canvas as a single row of dropdown tabs.
 * Each child folder of the current focus is a tab; clicking it opens a menu
 * listing its pages and its subfolders (recursively). The row scrolls
 * horizontally when it gets too long.
 */
export function TabGroups({ page }: Props) {
  const ws = useStore((s) => s.ws);
  const settings = getSettings(ws.settings);
  const openPage = useStore((s) => s.openPage);
  const createPage = useStore((s) => s.createPage);
  const createFolder = useStore((s) => s.createFolder);
  const updateSettings = useStore((s) => s.updateSettings);
  const [openId, setOpenId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);

  const toggle = (folderId: string, e: React.MouseEvent<HTMLButtonElement>) => {
    if (openId === folderId) {
      setOpenId(null);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    setMenuPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 312)), top: r.bottom + 6 });
    setOpenId(folderId);
  };

  const tree = useMemo(() => tabGroupTree(ws.folders, ws.pages, settings.tabGroupRoot), [ws.folders, ws.pages, settings.tabGroupRoot]);
  const rootFolder = settings.tabGroupRoot ? ws.folders.find((f) => f.id === settings.tabGroupRoot) : null;

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Close the dropdown on outside click or Escape.
  useEffect(() => {
    if (!openId) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenId(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openId]);

  if (!settings.tabGroups) return null;

  const renderNode = (node: TabGroupNode, depth: number): React.ReactNode => {
    const { folder, pages, children, total } = node;
    const isOpen = expanded.has(folder.id);
    const expandable = children.length > 0 || pages.length > 0;
    return (
      <React.Fragment key={folder.id}>
        <div className="tab-group-row" style={{ paddingLeft: depth * 14 }}>
          {expandable ? (
            <button
              className="tab-group-caret"
              onClick={() => toggleExpanded(folder.id)}
              aria-label={isOpen ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
              aria-expanded={isOpen}
              title={isOpen ? 'Collapse folder' : 'Show pages and subfolders'}
            >
              {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
          ) : (
            <span className="tab-group-caret-spacer" />
          )}
          <button
            role="menuitem"
            className={`tab-group-page tab-group-folder${page.folderId === folder.id ? ' active' : ''}`}
            onClick={() => {
              if (expandable) toggleExpanded(folder.id);
            }}
            title={`${folder.name} — ${total} page${total === 1 ? '' : 's'}`}
          >
            <FolderOpen size={12} />
            <span>{folder.name}</span>
            <span className="tab-group-folder-count">{total}</span>
          </button>
        </div>
        {isOpen && (
          <>
            {children.map((c) => renderNode(c, depth + 1))}
            {pages.map((p) => (
              <button
                key={p.id}
                role="menuitem"
                className={`tab-group-page tab-group-subpage${p.id === page.id ? ' active' : ''}`}
                style={{ paddingLeft: 8 + (depth + 1) * 14 + 18 }}
                onClick={() => {
                  openPage(p.id);
                  setOpenId(null);
                }}
                title={p.title}
              >
                <FileText size={12} />
                <span>{p.title}</span>
              </button>
            ))}
          </>
        )}
      </React.Fragment>
    );
  };

  return (
    <div className="tab-groups" aria-label="Folder tab groups" ref={rootRef}>
      <div className="tab-groups-scope">
        <Layers size={13} />
        {rootFolder ? rootFolder.name : 'Vault'}
      </div>
      <div className="tab-groups-list">
        {tree.length === 0 && <div className="tab-groups-empty">No subfolders here yet.</div>}
        {tree.map(({ folder, pages, total, children }) => {
          const open = openId === folder.id;
          const active = page.folderId === folder.id;
          return (
            <div key={folder.id} className={`tab-group${active ? ' active' : ''}${open ? ' open' : ''}`}>
              <button
                className="tab-group-tab"
                onClick={(e) => toggle(folder.id, e)}
                aria-haspopup="menu"
                aria-expanded={open}
                title={`${folder.name} — ${total} page${total === 1 ? '' : 's'}`}
              >
                <FolderOpen size={13} />
                <span className="tab-group-name">{folder.name}</span>
                <span className="tab-group-count">{total}</span>
                <ChevronDown size={12} className="tab-group-chevron" />
              </button>
              {open && menuPos && (
                <div className="tab-group-menu" role="menu" style={{ position: 'fixed', left: menuPos.left, top: menuPos.top }}>
                  {total === 0 && <div className="tab-group-menu-empty">No pages in this folder yet.</div>}
                  {children.map((c) => renderNode(c, 0))}
                  {pages.map((p) => (
                    <button
                      key={p.id}
                      role="menuitem"
                      className={`tab-group-page${p.id === page.id ? ' active' : ''}`}
                      onClick={() => {
                        openPage(p.id);
                        setOpenId(null);
                      }}
                      title={p.title}
                    >
                      <FileText size={12} />
                      <span>{p.title}</span>
                    </button>
                  ))}
                  <div className="tab-group-actions">
                    <button
                      className="tab-group-add"
                      onClick={() => {
                        createPage(folder.id);
                        setOpenId(null);
                      }}
                    >
                      <Plus size={12} /> New page
                    </button>
                    <button
                      className="tab-group-add"
                      onClick={() => {
                        createFolder(folder.id);
                        setExpanded((prev) => new Set(prev).add(folder.id));
                        setOpenId(null);
                      }}
                    >
                      <FolderPlus size={12} /> New folder
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {rootFolder && (
        <button className="tab-groups-reset" onClick={() => updateSettings({ tabGroupRoot: null })} title="Show top-level folders again">
          Back to vault
        </button>
      )}
    </div>
  );
}
