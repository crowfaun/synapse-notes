import { describe, expect, it } from 'vitest';
import { countFolderPages, folderSubtree } from './folders';
import type { Folder } from './types';

const folders: Folder[] = [
  { id: 'f-found', name: 'Foundations', parentId: null },
  { id: 'f-anat', name: 'Anatomy', parentId: 'f-found' },
  { id: 'f-phys', name: 'Physiology', parentId: 'f-found' },
  { id: 'f-cardio', name: 'Cardiovascular', parentId: null },
];

const pages = [
  { folderId: 'f-found' },
  { folderId: 'f-anat' },
  { folderId: 'f-anat' },
  { folderId: 'f-phys' },
  { folderId: 'f-cardio' },
  { folderId: null },
];

describe('folder page counts', () => {
  it('collects the folder and all descendants', () => {
    expect([...folderSubtree(folders, 'f-found')].sort()).toEqual(['f-anat', 'f-found', 'f-phys']);
    expect([...folderSubtree(folders, 'f-cardio')]).toEqual(['f-cardio']);
  });

  it('counts pages in nested subfolders', () => {
    expect(countFolderPages(folders, pages, 'f-found')).toBe(4);
    expect(countFolderPages(folders, pages, 'f-anat')).toBe(2);
    expect(countFolderPages(folders, pages, 'f-phys')).toBe(1);
    expect(countFolderPages(folders, pages, 'f-cardio')).toBe(1);
  });

  it('ignores unfiled pages', () => {
    expect(countFolderPages(folders, pages, 'f-missing')).toBe(0);
  });
});
