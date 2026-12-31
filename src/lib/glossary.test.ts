import { describe, expect, it } from 'vitest';
import {
  buildGlossaryPrompt,
  createGlossaryTerm,
  findDuplicateTerm,
  findTermMatches,
  groupTermsByLetter,
  pagesWithTerm,
  parseGlossaryDefinition,
  patchGlossaryTerm,
  removeGlossaryTerm,
  scopeLabel,
  termAppliesToPage,
  termsForPage,
} from './glossary';
import type { Folder, GlossaryTerm, Page } from './types';

const folders: Folder[] = [
  { id: 'f-cardio', name: 'Cardiovascular', parentId: null },
  { id: 'f-found', name: 'Foundations', parentId: null },
  { id: 'f-phys', name: 'Physiology', parentId: 'f-found' },
  { id: 'f-cell', name: 'Cell physiology', parentId: 'f-phys' },
];

function page(id: string, folderId: string | null, content = ''): Page {
  return { id, title: id, folderId, tags: [], tiles: content ? [{ id: 'main', type: 'note', x: 0, y: 0, w: 400, h: 300, content }] : [], viewX: 0, viewY: 0, createdAt: 0, updatedAt: 0 };
}

function term(id: string, name: string, scope: GlossaryTerm['scope'], extra: Partial<GlossaryTerm> = {}): GlossaryTerm {
  return { id, term: name, definition: `${name} definition`, scope, createdAt: 1, updatedAt: 1, ...extra };
}

describe('termAppliesToPage', () => {
  const hf = page('p-hf', 'f-cardio');
  const nephron = page('p-nephron', 'f-cell');
  const loose = page('p-loose', null);

  it('page scope only matches that page', () => {
    const t = term('g1', 'Preload', { kind: 'page', pageId: 'p-hf' });
    expect(termAppliesToPage(t, hf, folders)).toBe(true);
    expect(termAppliesToPage(t, nephron, folders)).toBe(false);
  });

  it('folder scope includes nested subfolders', () => {
    const t = term('g2', 'Osmosis', { kind: 'folders', folderIds: ['f-found'] });
    expect(termAppliesToPage(t, nephron, folders)).toBe(true);
    expect(termAppliesToPage(t, hf, folders)).toBe(false);
    expect(termAppliesToPage(t, loose, folders)).toBe(false);
  });

  it('folder scope accepts any of several folders', () => {
    const t = term('g3', 'Afterload', { kind: 'folders', folderIds: ['f-cardio', 'f-phys'] });
    expect(termAppliesToPage(t, hf, folders)).toBe(true);
    expect(termAppliesToPage(t, nephron, folders)).toBe(true);
  });

  it('vault scope matches every page including unfiled ones', () => {
    const t = term('g4', 'Homeostasis', { kind: 'vault' });
    expect(termAppliesToPage(t, hf, folders)).toBe(true);
    expect(termAppliesToPage(t, loose, folders)).toBe(true);
  });
});

describe('termsForPage', () => {
  it('returns only applicable terms, longest first', () => {
    const terms = [
      term('a', 'HF', { kind: 'vault' }),
      term('b', 'Heart failure', { kind: 'vault' }),
      term('c', 'Preload', { kind: 'page', pageId: 'p-hf' }),
      term('d', 'Osmosis', { kind: 'folders', folderIds: ['f-found'] }),
    ];
    const got = termsForPage(terms, page('p-hf', 'f-cardio'), folders);
    expect(got.map((t) => t.term)).toEqual(['Heart failure', 'Preload', 'HF']);
  });

  it('handles missing glossary', () => {
    expect(termsForPage(undefined, page('p', null), folders)).toEqual([]);
  });
});

describe('findTermMatches', () => {
  const terms = [
    { id: 'a', term: 'HF', definition: 'Heart failure' },
    { id: 'b', term: 'Heart failure', definition: 'A syndrome' },
    { id: 'c', term: 'preload', definition: 'Ventricular stretch', aliases: ['EDV'] },
  ];

  it('matches whole words case-insensitively and prefers the longest term', () => {
    const text = 'Heart failure raises preload; HF is a syndrome.';
    const got = findTermMatches(text, terms);
    expect(got.map((m) => [text.slice(m.start, m.end), m.term])).toEqual([
      ['Heart failure', 'Heart failure'],
      ['preload', 'preload'],
      ['HF', 'HF'],
    ]);
  });

  it('does not match inside other words', () => {
    expect(findTermMatches('The preloaded ventricle and HFD diet', terms)).toEqual([]);
  });

  it('matches aliases', () => {
    const text = 'A high EDV increases stroke volume.';
    const got = findTermMatches(text, terms);
    expect(got).toHaveLength(1);
    expect(text.slice(got[0].start, got[0].end)).toBe('EDV');
    expect(got[0].term).toBe('preload');
  });

  it('can be case-sensitive', () => {
    expect(findTermMatches('hf', terms, { caseSensitive: true })).toEqual([]);
    expect(findTermMatches('HF', terms, { caseSensitive: true })).toHaveLength(1);
  });

  it('carries the term scope and AI flag through to the match (for the hover card)', () => {
    const scoped = [{ id: 'p', term: 'Preload', definition: 'Stretch', scope: { kind: 'vault' as const }, aiGenerated: true }];
    const got = findTermMatches('Preload rises with volume.', scoped);
    expect(got).toHaveLength(1);
    expect(got[0].scope).toEqual({ kind: 'vault' });
    expect(got[0].aiGenerated).toBe(true);
  });

  it('handles terms with regex characters and multiple words', () => {
    const t = [{ term: 'Na+/K+-ATPase', definition: 'Pump' }];
    const text = 'The Na+/K+-ATPase pump moves 3 Na+ out.';
    const got = findTermMatches(text, t);
    expect(got).toHaveLength(1);
    expect(text.slice(got[0].start, got[0].end)).toBe('Na+/K+-ATPase');
  });

  it('returns nothing for empty input', () => {
    expect(findTermMatches('', terms)).toEqual([]);
    expect(findTermMatches('text', [])).toEqual([]);
  });
});

describe('term helpers', () => {
  it('creates, patches and removes terms', () => {
    const t = createGlossaryTerm({ term: '  Frank-Starling   law ', definition: ' More stretch, more force. ', scope: { kind: 'vault' }, aliases: ['FSL', ' '], aiGenerated: true }, 'g1', 100);
    expect(t).toMatchObject({ id: 'g1', term: 'Frank-Starling law', definition: 'More stretch, more force.', aliases: ['FSL'], aiGenerated: true, createdAt: 100, updatedAt: 100 });

    const patched = patchGlossaryTerm([t], 'g1', { definition: 'Updated', aliases: [] }, 200);
    expect(patched[0].definition).toBe('Updated');
    expect(patched[0].aliases).toBeUndefined();
    expect(patched[0].updatedAt).toBe(200);
    expect(patched[0].createdAt).toBe(100);

    expect(removeGlossaryTerm(patched, 'g1')).toEqual([]);
  });

  it('detects duplicates only within the same scope', () => {
    const terms = [term('g1', 'Preload', { kind: 'vault' })];
    expect(findDuplicateTerm(terms, 'preload', { kind: 'vault' })?.id).toBe('g1');
    expect(findDuplicateTerm(terms, 'Preload', { kind: 'page', pageId: 'p' })).toBeUndefined();
    expect(findDuplicateTerm(terms, 'Preload', { kind: 'folders', folderIds: ['f-cardio'] })).toBeUndefined();
  });

  it('labels scopes', () => {
    expect(scopeLabel({ kind: 'vault' }, folders)).toBe('Entire vault');
    expect(scopeLabel({ kind: 'page', pageId: 'p-hf' }, folders, [{ id: 'p-hf', title: 'Heart Failure' }])).toBe('Page · Heart Failure');
    expect(scopeLabel({ kind: 'folders', folderIds: ['f-cardio'] }, folders)).toBe('Folders · Cardiovascular');
    expect(scopeLabel({ kind: 'folders', folderIds: ['f-cardio', 'f-found', 'f-phys'] }, folders)).toBe('Folders · Cardiovascular +2');
  });

  it('groups terms alphabetically', () => {
    const groups = groupTermsByLetter([term('1', 'preload', { kind: 'vault' }), term('2', 'Afterload', { kind: 'vault' }), term('3', '2,3-DPG', { kind: 'vault' })]);
    expect(groups.map((g) => g.letter)).toEqual(['A', 'P', '#']);
    expect(groups[0].terms[0].term).toBe('Afterload');
  });

  it('finds pages that mention a term', () => {
    const pages = [page('p1', null, 'Preload is increased by EDV.'), page('p2', null, 'Afterload is the resistance.')];
    expect(pagesWithTerm({ term: 'preload', aliases: ['EDV'] }, pages).map((p) => p.id)).toEqual(['p1']);
  });
});

describe('AI prompt helpers', () => {
  it('builds a prompt with term, page and context', () => {
    const msgs = buildGlossaryPrompt('  Preload ', { pageTitle: 'Heart Failure', snippet: 'Preload is the stretch of the ventricle.' });
    expect(msgs[0].role).toBe('system');
    expect(msgs[0].content).toContain('medical school');
    expect(msgs[1].content).toContain('Term: Preload');
    expect(msgs[1].content).toContain('From the note: Heart Failure');
    expect(msgs[1].content).toContain('stretch of the ventricle');
  });

  it('cleans up model replies', () => {
    expect(parseGlossaryDefinition('  "Preload is the stretch of ventricular muscle before contraction."  ')).toBe('Preload is the stretch of ventricular muscle before contraction.');
    expect(parseGlossaryDefinition('Definition: Afterload is the resistance the ventricle pumps against.')).toBe('Afterload is the resistance the ventricle pumps against.');
    expect(parseGlossaryDefinition('```\nOsmosis is water movement across a membrane.\n```')).toBe('Osmosis is water movement across a membrane.');
  });
});
