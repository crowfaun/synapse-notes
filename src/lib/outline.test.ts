import { describe, expect, it } from 'vitest';
import { outlineGroups } from './outline';
import type { Page } from './types';

const page: Page = {
  id: 'p1',
  title: 'Neuro',
  folderId: null,
  tags: [],
  viewX: 0,
  viewY: 0,
  createdAt: 0,
  updatedAt: 0,
  tiles: [
    { id: 'main', type: 'note', x: 0, y: 0, w: 500, h: 300, content: '# Main title\n## First\n### Sub\n## Second' },
    { id: 't-img', type: 'image', x: 0, y: 0, w: 100, h: 100, caption: 'Diagram' },
    { id: 't-note', type: 'note', x: 0, y: 0, w: 300, h: 200, title: 'Embryology', content: '## Divisions of the brain\n- item\n## Neural tube' },
    { id: 't-callout', type: 'callout', x: 0, y: 0, w: 300, h: 100, title: 'Exam pearl', content: 'No headings here' },
    { id: 't-callout2', type: 'callout', x: 0, y: 0, w: 300, h: 100, content: '## Callout heading' },
  ],
};

describe('outlineGroups', () => {
  it('groups headings by tile and skips tiles without headings', () => {
    const groups = outlineGroups(page);
    expect(groups.map((g) => g.tileId)).toEqual(['main', 't-note', 't-callout2']);
    expect(groups[0].headings.map((h) => h.text)).toEqual(['Main title', 'First', 'Sub', 'Second']);
    expect(groups[1].label).toBe('Embryology');
    expect(groups[1].headings.map((h) => h.level)).toEqual([2, 2]);
  });

  it('labels untitled tiles from their first line', () => {
    const groups = outlineGroups(page);
    expect(groups[2].label).toBe('Callout heading');
  });
});
