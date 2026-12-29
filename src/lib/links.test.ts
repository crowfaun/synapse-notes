import { describe, expect, it } from 'vitest';
import { convertFirstFakeLink, findFakeLinks, parseWikiLinks, renameWikiLinks } from './wikilinks';
import { renameLinksInPages, resolveTile, tileLabel } from './graph';
import type { Page } from './types';

describe('tile wikilinks', () => {
  it('parses [[Page^tile]] and [[^tile]]', () => {
    const links = parseWikiLinks('See [[Heart Failure^t-1]] and [[^t-2|the pearl]] and [[Beta Blockers#Dose^t-3]].');
    expect(links[0]).toMatchObject({ page: 'Heart Failure', tile: 't-1', label: 'Heart Failure^t-1' });
    expect(links[1]).toMatchObject({ page: '', tile: 't-2', label: 'the pearl' });
    expect(links[2]).toMatchObject({ page: 'Beta Blockers', heading: 'Dose', tile: 't-3' });
  });

  it('resolves tiles by id or label', () => {
    const page: Page = {
      id: 'p',
      title: 'HF',
      folderId: null,
      tags: [],
      viewX: 0,
      viewY: 0,
      createdAt: 0,
      updatedAt: 0,
      tiles: [
        { id: 'main', type: 'note', x: 0, y: 0, w: 1, h: 1, content: '# HF' },
        { id: 't-1', type: 'callout', x: 0, y: 0, w: 1, h: 1, title: 'Key Pearl', content: 'x' },
        { id: 't-2', type: 'note', x: 0, y: 0, w: 1, h: 1, content: '## Pathophysiology\nmore' },
      ],
    };
    expect(resolveTile(page, 't-1')?.id).toBe('t-1');
    expect(resolveTile(page, 'key pearl')?.id).toBe('t-1');
    expect(resolveTile(page, 'pathophysiology')?.id).toBe('t-2');
    expect(resolveTile(page, 'nope')).toBeNull();
    expect(tileLabel(page.tiles[1])).toBe('Key Pearl');
  });
});

describe('renameWikiLinks', () => {
  it('updates plain, aliased, heading and tile links', () => {
    const md = '[[Heart Failure]] [[heart failure|HF]] [[Heart Failure#Causes]] [[Heart Failure^t-1|pearl]] [[Beta Blockers]]';
    expect(renameWikiLinks(md, 'Heart Failure', 'Congestive Heart Failure')).toBe(
      '[[Congestive Heart Failure]] [[Congestive Heart Failure|HF]] [[Congestive Heart Failure#Causes]] [[Congestive Heart Failure^t-1|pearl]] [[Beta Blockers]]',
    );
  });

  it('leaves other links and plain text alone', () => {
    const md = 'Heart Failure is not linked; [[Heart Failure Research]] stays.';
    expect(renameWikiLinks(md, 'Heart Failure', 'CHF')).toBe(md);
  });

  it('rewrites links across every page and tile', () => {
    const pages: Page[] = [
      { id: 'a', title: 'Heart Failure', folderId: null, tags: [], viewX: 0, viewY: 0, createdAt: 0, updatedAt: 0, tiles: [] },
      {
        id: 'b',
        title: 'Beta Blockers',
        folderId: null,
        tags: [],
        viewX: 0,
        viewY: 0,
        createdAt: 0,
        updatedAt: 0,
        tiles: [
          { id: 'main', type: 'note', x: 0, y: 0, w: 1, h: 1, content: 'Used in [[Heart Failure]].' },
          { id: 't-1', type: 'callout', x: 0, y: 0, w: 1, h: 1, content: 'See [[Heart Failure^t-2]]' },
        ],
      },
    ];
    const next = renameLinksInPages(pages, 'Heart Failure', 'CHF');
    expect(next[1].tiles[0].content).toBe('Used in [[CHF]].');
    expect(next[1].tiles[1].content).toBe('See [[CHF^t-2]]');
    expect(next[0]).toBe(pages[0]);
  });
});

describe('fake links', () => {
  const titles = ['Heart Failure', 'Beta Blockers', 'HF'];

  it('finds whole-word mentions case-insensitively, longest first', () => {
    const text = 'In heart failure, beta blockers help. HFpEF is not HF.';
    const hits = findFakeLinks(text, titles);
    expect(hits.map((h) => [h.title, text.slice(h.start, h.end)])).toEqual([
      ['Heart Failure', 'heart failure'],
      ['Beta Blockers', 'beta blockers'],
      ['HF', 'HF'],
    ]);
  });

  it('converts the first mention outside existing links and code', () => {
    const src = '`Heart Failure` and [[Heart Failure]] then Heart Failure again';
    expect(convertFirstFakeLink(src, 'Heart Failure')).toBe('`Heart Failure` and [[Heart Failure]] then [[Heart Failure]] again');
  });

  it('returns the source unchanged when there is no mention', () => {
    expect(convertFirstFakeLink('nothing here', 'Heart Failure')).toBe('nothing here');
  });
});
