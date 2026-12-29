import { describe, expect, it } from 'vitest';
import { isWithinFolder, tabGroupTree, tabGroupsFor } from './tabGroups';
import type { Folder, Page } from './types';

const folders: Folder[] = [
  { id: 'f-found', name: 'Foundations', parentId: null },
  { id: 'f-anat', name: 'Anatomy', parentId: 'f-found' },
  { id: 'f-phys', name: 'Physiology', parentId: 'f-found' },
  { id: 'f-cardio', name: 'Cardiovascular', parentId: null },
];

const page = (id: string, folderId: string | null): Page => ({
  id,
  title: id,
  folderId,
  tags: [],
  tiles: [],
  viewX: 0,
  viewY: 0,
  createdAt: 0,
  updatedAt: 0,
});

const pages = [page('a', 'f-anat'), page('b', 'f-anat'), page('c', 'f-phys'), page('d', 'f-cardio'), page('e', null)];

describe('tab groups', () => {
  it('groups top-level folders from the vault root', () => {
    const groups = tabGroupsFor(folders, pages, null);
    expect(groups.map((g) => [g.folder.name, g.pages.map((p) => p.id)])).toEqual([
      ['Foundations', []],
      ['Cardiovascular', ['d']],
    ]);
  });

  it('groups subfolders when focused on a folder', () => {
    const groups = tabGroupsFor(folders, pages, 'f-found');
    expect(groups.map((g) => [g.folder.name, g.pages.map((p) => p.id)])).toEqual([
      ['Anatomy', ['a', 'b']],
      ['Physiology', ['c']],
    ]);
  });

  it('returns no groups for a leaf folder', () => {
    expect(tabGroupsFor(folders, pages, 'f-anat')).toEqual([]);
  });

  it('builds a recursive tree with rolled-up page totals', () => {
    const tree = tabGroupTree(folders, pages, null);
    expect(tree.map((n) => [n.folder.name, n.total, n.children.map((c) => [c.folder.name, c.total])])).toEqual([
      ['Foundations', 3, [['Anatomy', 2], ['Physiology', 1]]],
      ['Cardiovascular', 1, []],
    ]);
    const focused = tabGroupTree(folders, pages, 'f-found');
    expect(focused.map((n) => [n.folder.name, n.total, n.children.length])).toEqual([
      ['Anatomy', 2, 0],
      ['Physiology', 1, 0],
    ]);
  });

  it('checks whether a folder is inside the focus', () => {
    expect(isWithinFolder(folders, 'f-anat', 'f-found')).toBe(true);
    expect(isWithinFolder(folders, 'f-found', 'f-found')).toBe(true);
    expect(isWithinFolder(folders, 'f-cardio', 'f-found')).toBe(false);
    expect(isWithinFolder(folders, null, 'f-found')).toBe(false);
    expect(isWithinFolder(folders, null, null)).toBe(true);
  });
});
