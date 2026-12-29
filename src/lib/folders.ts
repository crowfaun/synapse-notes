import type { Folder } from './types';

/** Ids of a folder and all of its descendant folders. */
export function folderSubtree(folders: Folder[], folderId: string): Set<string> {
  const ids = new Set<string>([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
        ids.add(f.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** Number of pages in a folder, including pages in all nested subfolders. */
export function countFolderPages(folders: Folder[], pages: { folderId: string | null }[], folderId: string): number {
  const ids = folderSubtree(folders, folderId);
  return pages.filter((p) => p.folderId !== null && ids.has(p.folderId)).length;
}
