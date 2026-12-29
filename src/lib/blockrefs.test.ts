import { describe, expect, it } from 'vitest';
import { extractSection, isBlockRef, listBlockRefs, parseBlockRef, resolveEmbed, resolveBlockRefPage, resolveBlockRefTile, tileEmbedMarkdown } from './blockrefs';
import type { Page } from './types';

const page = (id: string, title: string, content: string, extra: Partial<Page> = {}): Page => ({
  id,
  title,
  folderId: null,
  tags: [],
  tiles: [{ id: 'main', type: 'note', x: 0, y: 0, w: 560, h: 320, content }, ...(extra.tiles ?? [])],
  viewX: 0,
  viewY: 0,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const pages: Page[] = [
  page('p-hf', 'Heart Failure', '# Heart Failure\n\n## Definition\n\nA syndrome of **reduced** output.\n\n## Management\n\n- Diuretics\n- ACE inhibitors\n\n### Monitoring\n\nCheck potassium.', {
    tiles: [
      { id: 'main', type: 'note', x: 0, y: 0, w: 560, h: 320, content: '# Heart Failure\n\n## Definition\n\nA syndrome of **reduced** output.\n\n## Management\n\n- Diuretics\n- ACE inhibitors\n\n### Monitoring\n\nCheck potassium.' },
      { id: 't-pearl', type: 'callout', x: 600, y: 0, w: 320, h: 160, title: 'Pearl', content: 'ACEi reduce mortality.' },
      { id: 't-check', type: 'checklist', x: 600, y: 200, w: 320, h: 160, items: [{ id: 'i1', text: 'Review', done: true }, { id: 'i2', text: 'Quiz', done: false }] },
    ],
  }),
  page('p-bb', 'Beta Blockers', '# Beta Blockers\n\nUsed in [[Heart Failure]].'),
];

describe('parseBlockRef', () => {
  it('parses page, heading and tile parts', () => {
    expect(parseBlockRef('Heart Failure')).toEqual({ page: 'Heart Failure', heading: undefined, tile: undefined });
    expect(parseBlockRef('Heart Failure#Definition')).toEqual({ page: 'Heart Failure', heading: 'Definition', tile: undefined });
    expect(parseBlockRef('Heart Failure^t-pearl')).toEqual({ page: 'Heart Failure', heading: undefined, tile: 't-pearl' });
    expect(parseBlockRef('Heart Failure#Management^t-pearl')).toEqual({ page: 'Heart Failure', heading: 'Management', tile: 't-pearl' });
    expect(parseBlockRef('^t-pearl')).toEqual({ page: '', heading: undefined, tile: 't-pearl' });
    expect(parseBlockRef('Heart Failure#Definition|alias')).toEqual({ page: 'Heart Failure', heading: 'Definition', tile: undefined });
  });

  it('detects block references vs whole-page embeds', () => {
    expect(isBlockRef('Heart Failure#Definition')).toBe(true);
    expect(isBlockRef('Heart Failure^t-pearl')).toBe(true);
    expect(isBlockRef('Heart Failure')).toBe(false);
  });
});

describe('resolveEmbed', () => {
  it('embeds a heading section up to the next heading of the same or higher level', () => {
    const r = resolveEmbed({ page: 'Heart Failure', heading: 'Management' }, pages)!;
    expect(r.pageTitle).toBe('Heart Failure');
    expect(r.label).toBe('Management');
    expect(r.markdown).toContain('- Diuretics');
    expect(r.markdown).toContain('### Monitoring');
    expect(r.markdown).not.toContain('## Definition');
  });

  it('embeds a tile by id or title', () => {
    const byId = resolveEmbed({ page: 'Heart Failure', tile: 't-pearl' }, pages)!;
    expect(byId.markdown).toBe('ACEi reduce mortality.');
    expect(byId.label).toBe('Pearl');
    const byTitle = resolveEmbed({ page: 'Heart Failure', tile: 'pearl' }, pages)!;
    expect(byTitle.markdown).toBe('ACEi reduce mortality.');
  });

  it('embeds a whole page main note', () => {
    const r = resolveEmbed({ page: 'Beta Blockers' }, pages)!;
    expect(r.markdown).toContain('Used in [[Heart Failure]]');
  });

  it('resolves an empty page part to the current page', () => {
    const r = resolveEmbed({ page: '', tile: 't-pearl' }, pages, 'p-hf')!;
    expect(r.markdown).toBe('ACEi reduce mortality.');
  });

  it('returns null for missing pages, headings or tiles', () => {
    expect(resolveEmbed({ page: 'Nope' }, pages)).toBeNull();
    expect(resolveEmbed({ page: 'Heart Failure', heading: 'Missing' }, pages)).toBeNull();
    expect(resolveEmbed({ page: 'Heart Failure', tile: 'missing' }, pages)).toBeNull();
  });
});

describe('helpers', () => {
  it('extracts sections case-insensitively and by slug', () => {
    const md = '# Title\n\n## Beta Blockers\n\nContent here.\n\n## Next\n\nOther.';
    expect(extractSection(md, 'beta blockers')).toBe('Content here.');
    expect(extractSection(md, 'Beta Blockers')).toBe('Content here.');
    expect(extractSection(md, 'Missing')).toBeNull();
  });

  it('renders checklist tiles as task lists', () => {
    const tile = pages[0].tiles.find((t) => t.id === 't-check')!;
    expect(tileEmbedMarkdown(tile)).toBe('- [x] Review\n- [ ] Quiz');
  });

  it('lists block references in markdown', () => {
    const refs = listBlockRefs('See ![[Heart Failure#Definition]] and ![[Heart Failure^t-pearl]] and ![[Beta Blockers]].');
    expect(refs).toHaveLength(2);
    expect(refs[0].heading).toBe('Definition');
    expect(refs[1].tile).toBe('t-pearl');
  });

  it('resolves pages and tiles', () => {
    expect(resolveBlockRefPage({ page: 'heart failure' }, pages)?.id).toBe('p-hf');
    expect(resolveBlockRefTile({ page: '', tile: 't-pearl' }, pages[0])?.id).toBe('t-pearl');
  });
});
