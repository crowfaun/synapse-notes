import { describe, expect, it } from 'vitest';
import { backlinksFor, buildGraph, outgoingTitles, pageMarkdown, unlinkedMentions } from './graph';
import type { Page } from './types';

function makePage(id: string, title: string, content: string, extra: Partial<Page> = {}): Page {
  return {
    id,
    title,
    folderId: null,
    tags: [],
    tiles: [{ id: 'main', type: 'note', x: 0, y: 0, w: 500, h: 300, content }],
    viewX: 0,
    viewY: 0,
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  };
}

const pages: Page[] = [
  makePage('a', 'Heart Failure', 'See [[Beta Blockers]] and [[Loop Diuretics]].'),
  makePage('b', 'Beta Blockers', 'Used in [[Heart Failure]]. Also see [[Cardiac Cycle]].', {
    tiles: [
      { id: 'main', type: 'note', x: 0, y: 0, w: 500, h: 300, content: 'Used in [[Heart Failure]]. Also see [[Cardiac Cycle]].' },
      { id: 't2', type: 'callout', x: 600, y: 0, w: 300, h: 150, content: 'Compare with [[Beta-1 Receptors]].' },
    ],
  }),
  makePage('c', 'Cardiac Cycle', 'No links here, but mentions Heart Failure in plain text.'),
];

describe('pageMarkdown', () => {
  it('collects note and callout tiles', () => {
    expect(pageMarkdown(pages[1])).toHaveLength(2);
  });
});

describe('outgoingTitles', () => {
  it('includes links from every tile', () => {
    expect(outgoingTitles(pages[1])).toEqual(['Heart Failure', 'Cardiac Cycle', 'Beta-1 Receptors']);
  });
});

describe('backlinksFor', () => {
  it('finds pages linking to the target, including from tiles', () => {
    const back = backlinksFor('a', pages);
    expect(back.map((b) => b.pageId)).toEqual(['b']);
    expect(back[0].snippet).toContain('[[Heart Failure]]');
  });
  it('returns nothing for an unknown page', () => {
    expect(backlinksFor('zzz', pages)).toEqual([]);
  });
});

describe('unlinkedMentions', () => {
  it('finds plain-text mentions without a wikilink', () => {
    const m = unlinkedMentions('a', pages);
    expect(m.map((x) => x.pageId)).toEqual(['c']);
    expect(m[0].snippet).toContain('Heart Failure');
  });
});

describe('buildGraph', () => {
  it('creates nodes for pages and ghost nodes for unresolved links', () => {
    const { nodes, edges } = buildGraph(pages);
    const ids = nodes.map((n) => n.id);
    expect(ids).toContain('a');
    expect(ids).toContain('b');
    expect(ids).toContain('c');
    expect(ids).toContain('missing:loop diuretics');
    expect(ids).toContain('missing:beta-1 receptors');
    const ghost = nodes.find((n) => n.id === 'missing:loop diuretics')!;
    expect(ghost.missing).toBe(true);
    expect(ghost.title).toBe('Loop Diuretics');
    // a→b, a→loop, b→a, b→cardiac, b→beta-1
    expect(edges).toHaveLength(5);
    expect(nodes.find((n) => n.id === 'a')!.degree).toBe(3);
  });

  it('does not create self-loops', () => {
    const self = [makePage('x', 'Self', '[[Self]]')];
    const { edges } = buildGraph(self);
    expect(edges).toHaveLength(0);
  });

  it('collects page and tile tags on each node', () => {
    const tagged = [
      makePage('t1', 'Tagged', 'body', {
        tags: ['Cardiology', 'high-yield'],
        tiles: [
          { id: 'main', type: 'note', x: 0, y: 0, w: 500, h: 300, content: 'body' },
          { id: 't2', type: 'callout', x: 600, y: 0, w: 300, h: 150, content: 'x', tags: ['ecg', 'cardiology'] },
        ],
      }),
    ];
    const { nodes } = buildGraph(tagged);
    expect(nodes.find((n) => n.id === 't1')!.tags).toEqual(['cardiology', 'high-yield', 'ecg']);
  });

  it('adds tag hub nodes only when requested', () => {
    const tagged = [makePage('t1', 'Tagged', 'body', { tags: ['cardiology'] }), makePage('t2', 'Other', 'body', { tags: ['cardiology', 'renal'] })];
    const plain = buildGraph(tagged);
    expect(plain.nodes.some((n) => n.kind === 'tag')).toBe(false);
    const withTags = buildGraph(tagged, { includeTags: true });
    const hub = withTags.nodes.find((n) => n.id === 'tag:cardiology')!;
    expect(hub.kind).toBe('tag');
    expect(hub.title).toBe('#cardiology');
    expect(hub.degree).toBe(2);
    expect(withTags.edges.filter((e) => e.target === 'tag:cardiology')).toHaveLength(2);
    expect(withTags.nodes.some((n) => n.id === 'tag:renal')).toBe(true);
  });
});
