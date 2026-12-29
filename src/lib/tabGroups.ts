import type { Folder, Page } from './types';

export interface TabGroup {
  folder: Folder;
  pages: Page[];
}

export interface TabGroupNode extends TabGroup {
  children: TabGroupNode[];
  /** Pages in this folder plus all of its descendants. */
  total: number;
}

/** Recursive folder tree for the tab groups under `rootId` (null = vault root). */
export function tabGroupTree(folders: Folder[], pages: Page[], rootId: string | null): TabGroupNode[] {
  const build = (parentId: string | null): TabGroupNode[] =>
    folders
      .filter((f) => f.parentId === parentId)
      .map((folder) => {
        const children = build(folder.id);
        const own = pages.filter((p) => p.folderId === folder.id);
        return { folder, pages: own, children, total: own.length + children.reduce((n, c) => n + c.total, 0) };
      });
  return build(rootId);
}

/**
 * Folders shown as tab groups for the current focus: the children of
 * `rootId`, or the top-level folders when `rootId` is null. Each group holds
 * the pages filed directly in that folder.
 */
export function tabGroupsFor(folders: Folder[], pages: Page[], rootId: string | null): TabGroup[] {
  const children = folders.filter((f) => (rootId ? f.parentId === rootId : f.parentId === null));
  return children.map((folder) => ({
    folder,
    pages: pages.filter((p) => p.folderId === folder.id),
  }));
}

/** True when `folderId` is `rootId` or one of its descendants. */
export function isWithinFolder(folders: Folder[], folderId: string | null, rootId: string | null): boolean {
  if (!rootId) return true;
  let cursor = folderId;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor)) {
    if (cursor === rootId) return true;
    seen.add(cursor);
    cursor = folders.find((f) => f.id === cursor)?.parentId ?? null;
  }
  return false;
}
