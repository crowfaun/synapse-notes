import { describe, expect, it } from 'vitest';
import { buildIndex, searchIndex, splitPassages, stem, stripMarkdown, tokenize } from './kb';
import type { Page } from './types';

function page(id: string, title: string, content: string): Page {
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
  };
}

describe('tokenize / stem', () => {
  it('drops stop words and short tokens', () => {
    expect(tokenize('What is the role of beta blockers in heart failure?')).toEqual(['role', 'beta', 'blockers', 'heart', 'failure']);
  });
  it('stems plurals lightly', () => {
    expect(stem('blockers')).toBe('blocker');
    expect(stem('diuretics')).toBe('diuretic');
    expect(stem('studies')).toBe('study');
    expect(stem('class')).toBe('class');
  });
});

describe('stripMarkdown', () => {
  it('removes syntax but keeps the words', () => {
    const out = stripMarkdown('## Beta Blockers\n\n- **Bisoprolol** is ==cardio-selective==\n- See [[Heart Failure|HF]]');
    expect(out).toContain('Beta Blockers');
    expect(out).toContain('Bisoprolol is cardio-selective');
    expect(out).toContain('See HF');
    expect(out).not.toContain('##');
    expect(out).not.toContain('[[');
  });
});

describe('splitPassages', () => {
  it('splits at headings and keeps the heading', () => {
    const parts = splitPassages('# A\n\nAlpha text.\n\n## B\n\nBeta text.');
    expect(parts.map((p) => p.heading)).toEqual(['A', 'B']);
    expect(parts[1].text).toBe('Beta text.');
  });
  it('hard-wraps very long paragraphs', () => {
    const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
    const parts = splitPassages(long, 200);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.text.length <= 260)).toBe(true);
  });
});

describe('buildIndex / searchIndex', () => {
  const pages = [
    page('hf', 'Heart Failure', '# Heart Failure\n\nA syndrome of impaired cardiac output. Treated with [[Beta Blockers]] and loop diuretics.\n\n## Management\n\nACE inhibitors reduce mortality.'),
    page('bb', 'Beta Blockers', '# Beta Blockers\n\nBisoprolol and carvedilol block beta-1 receptors. Used in heart failure and hypertension.'),
    page('diu', 'Loop Diuretics', '# Loop Diuretics\n\nFurosemide relieves congestion in heart failure.'),
  ];
  const chunks = buildIndex(pages);

  it('indexes every page into passages', () => {
    expect(new Set(chunks.map((c) => c.pageId))).toEqual(new Set(['hf', 'bb', 'diu']));
    expect(chunks.length).toBeGreaterThanOrEqual(4);
  });

  it('ranks the most relevant note first', () => {
    const hits = searchIndex(chunks, 'beta blockers mechanism', 3);
    expect(hits[0].chunk.pageId).toBe('bb');
  });

  it('finds passages by content, not just title', () => {
    const hits = searchIndex(chunks, 'furosemide congestion', 3);
    expect(hits[0].chunk.pageId).toBe('diu');
  });

  it('returns nothing for an empty or stop-word-only query', () => {
    expect(searchIndex(chunks, 'the of and', 3)).toEqual([]);
    expect(searchIndex(chunks, '', 3)).toEqual([]);
  });

  it('respects topK', () => {
    expect(searchIndex(chunks, 'heart failure', 1).length).toBe(1);
  });
});
