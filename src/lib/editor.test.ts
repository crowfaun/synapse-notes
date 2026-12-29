import { describe, expect, it } from 'vitest';
import { attachmentDir, findAttachment, uniqueAttachmentPath } from './attachments';
import { markdownToPage, pageToMarkdown } from './vault';
import { DEFAULT_SETTINGS, type Folder, type Page } from './types';

const folders: Folder[] = [
  { id: 'f-cardio', name: 'Cardiovascular', parentId: null },
  { id: 'f-found', name: 'Foundations', parentId: null },
  { id: 'f-phys', name: 'Physiology', parentId: 'f-found' },
];

describe('attachment paths', () => {
  it('uses one top-level folder by default', () => {
    expect(attachmentDir(DEFAULT_SETTINGS, folders, 'f-phys')).toBe('attachments');
    expect(attachmentDir(DEFAULT_SETTINGS, folders, null)).toBe('attachments');
  });

  it('uses the top-level folder group in perFolder mode', () => {
    const s = { ...DEFAULT_SETTINGS, attachmentsMode: 'perFolder' as const };
    expect(attachmentDir(s, folders, 'f-phys')).toBe('Foundations/attachments');
    expect(attachmentDir(s, folders, 'f-cardio')).toBe('Cardiovascular/attachments');
    expect(attachmentDir(s, folders, null)).toBe('attachments');
  });

  it('uses the full subfolder path in perSubfolder mode', () => {
    const s = { ...DEFAULT_SETTINGS, attachmentsMode: 'perSubfolder' as const };
    expect(attachmentDir(s, folders, 'f-phys')).toBe('Foundations/Physiology/attachments');
    expect(attachmentDir(s, folders, 'f-cardio')).toBe('Cardiovascular/attachments');
  });

  it('honours a custom folder name', () => {
    const s = { ...DEFAULT_SETTINGS, attachmentsFolder: 'media' };
    expect(attachmentDir(s, folders, 'f-cardio')).toBe('media');
  });

  it('avoids name collisions case-insensitively', () => {
    const existing = ['attachments/ECG.png'];
    expect(uniqueAttachmentPath('attachments', 'ECG.png', existing)).toBe('attachments/ECG 2.png');
    expect(uniqueAttachmentPath('attachments', 'ecg.png', existing)).toBe('attachments/ecg 2.png');
    expect(uniqueAttachmentPath('attachments', 'new.png', existing)).toBe('attachments/new.png');
  });

  it('finds attachments by exact path or unique suffix', () => {
    const map = { 'Foundations/attachments/ECG.png': 'data:image/png;base64,AAA' };
    expect(findAttachment(map, 'Foundations/attachments/ECG.png')).toBe('data:image/png;base64,AAA');
    expect(findAttachment(map, 'ECG.png')).toBe('data:image/png;base64,AAA');
    expect(findAttachment(map, 'missing.png')).toBeUndefined();
  });
});

describe('frontmatter round-trip', () => {
  const page: Page = {
    id: 'p-1',
    title: 'Heart Failure',
    folderId: null,
    tags: ['cardiology'],
    tiles: [
      { id: 'main', type: 'note', x: 0, y: 0, w: 560, h: 320, content: '# HF', frontmatter: 'high-yield: true' },
      { id: 't-1', type: 'note', x: 600, y: 0, w: 300, h: 200, content: 'x', frontmatter: 'source: Guyton' },
    ],
    viewX: 0,
    viewY: 0,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_100_000,
    frontmatter: 'exam: cardiology\nlecture: 4',
  };

  it('writes custom page and tile frontmatter and reads it back', () => {
    const md = pageToMarkdown(page, []);
    expect(md).toContain('exam: cardiology');
    expect(md).toContain('lecture: 4');
    const back = markdownToPage(md, 'fallback', 'fallback-id');
    expect(back.frontmatter).toBe('exam: cardiology\nlecture: 4');
    expect(back.tiles[0].frontmatter).toBe('high-yield: true');
    expect(back.tiles[1].frontmatter).toBe('source: Guyton');
    expect(back.title).toBe('Heart Failure');
    expect(back.tags).toEqual(['cardiology']);
  });

  it('keeps plain Obsidian frontmatter as page frontmatter', () => {
    const md = '---\ntitle: "Beta Blockers"\ntags: [pharm]\ncourse: "Year 2"\n---\n\n# Beta Blockers\n';
    const back = markdownToPage(md, 'fallback', 'id');
    expect(back.frontmatter).toBe('course: "Year 2"');
    expect(back.title).toBe('Beta Blockers');
  });
});
