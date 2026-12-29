import { describe, expect, it } from 'vitest';
import { extractHeadings, linkSnippet, linkedTitles, normalizeTitle, parseWikiLinks, plainText, resolveLink, slugify } from './wikilinks';

describe('parseWikiLinks', () => {
  it('parses plain, aliased and heading links', () => {
    const links = parseWikiLinks('See [[Heart Failure]] and [[Beta Blockers|BB]] plus [[Cardiac Cycle#Phases]].');
    expect(links.map((l) => l.page)).toEqual(['Heart Failure', 'Beta Blockers', 'Cardiac Cycle']);
    expect(links[1].label).toBe('BB');
    expect(links[2].heading).toBe('Phases');
    expect(links[2].label).toBe('Cardiac Cycle#Phases');
  });

  it('parses tile links, including heading + tile and same-page links', () => {
    const links = parseWikiLinks('[[Heart Failure^t-1]] [[Cardiac Cycle#Phases^t-2|phases]] [[#Core pathophysiology]] [[^t-3]]');
    expect(links.map((l) => [l.page, l.heading, l.tile, l.label])).toEqual([
      ['Heart Failure', undefined, 't-1', 'Heart Failure^t-1'],
      ['Cardiac Cycle', 'Phases', 't-2', 'phases'],
      ['', 'Core pathophysiology', undefined, '#Core pathophysiology'],
      ['', undefined, 't-3', '^t-3'],
    ]);
  });

  it('ignores empty brackets and newlines', () => {
    expect(parseWikiLinks('[[]] and [[a\nb]]')).toEqual([]);
  });

  it('records offsets that slice back to the original token', () => {
    const src = 'x [[A]] y';
    const [l] = parseWikiLinks(src);
    expect(src.slice(l.start, l.end)).toBe('[[A]]');
  });
});

describe('resolveLink', () => {
  const pages = [
    { id: '1', title: 'Heart Failure' },
    { id: '2', title: 'Beta Blockers' },
  ];
  it('resolves case-insensitively and trims whitespace', () => {
    expect(resolveLink({ page: '  heart   failure ' }, pages)).toBe('1');
    expect(resolveLink({ page: 'BETA BLOCKERS' }, pages)).toBe('2');
  });
  it('returns null for unknown pages', () => {
    expect(resolveLink({ page: 'Nope' }, pages)).toBeNull();
  });
});

describe('linkedTitles', () => {
  it('deduplicates titles case-insensitively', () => {
    expect(linkedTitles('[[Heart Failure]] [[heart failure]] [[Beta Blockers]]')).toEqual(['Heart Failure', 'Beta Blockers']);
  });
});

describe('linkSnippet', () => {
  it('includes the link and surrounding text', () => {
    const s = linkSnippet('A drop in output triggers [[Renin-Angiotensin-Aldosterone System]] which retains sodium.');
    expect(s).toContain('[[Renin-Angiotensin-Aldosterone System]]');
    expect(s).toContain('triggers');
  });
});

describe('headings', () => {
  it('extracts headings outside code fences', () => {
    const md = '# Title\n## First Part\n```\n## not a heading\n```\n### Sub *part*\n';
    const hs = extractHeadings(md);
    expect(hs.map((h) => h.text)).toEqual(['Title', 'First Part', 'Sub *part*']);
  });
  it('slugifies headings', () => {
    expect(slugify('Core pathophysiology')).toBe('core-pathophysiology');
    expect(slugify('K⁺ & Na⁺ balance!')).toBe('k-na-balance');
  });
});

describe('plainText', () => {
  it('strips markdown and wikilink syntax', () => {
    expect(plainText('## **Bold** [[Page|alias]] and [[Other]] `code`')).toBe('Bold alias and Other code');
  });
  it('truncates long text', () => {
    expect(plainText('a'.repeat(300), 20)).toHaveLength(20);
  });
});

describe('normalizeTitle', () => {
  it('collapses whitespace and lowercases', () => {
    expect(normalizeTitle('  Heart   Failure ')).toBe('heart failure');
  });
});
