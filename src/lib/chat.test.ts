import { describe, expect, it } from 'vitest';
import { buildChatPrompt, citedNumbers, sessionTitle, usedCitations, webQuery } from './chat';
import { buildIndex } from './kb';
import { DEFAULT_CHAT_SETTINGS, type Page } from './types';

const pages: Page[] = [
  {
    id: 'hf',
    title: 'Heart Failure',
    folderId: null,
    tags: [],
    tiles: [{ id: 'main', type: 'note', x: 0, y: 0, w: 500, h: 300, content: '# Heart Failure\n\nImpaired cardiac output. Treated with beta blockers.' }],
    viewX: 0,
    viewY: 0,
    createdAt: 0,
    updatedAt: 0,
  },
];
const chunks = buildIndex(pages);
const web = [{ title: 'HF review', url: 'https://pubmed.ncbi.nlm.nih.gov/1/', snippet: 'A review.', source: 'PubMed' }];

describe('buildChatPrompt', () => {
  it('sends only the base prompt when grounding is off', () => {
    const { messages, citations } = buildChatPrompt('What is heart failure?', [], DEFAULT_CHAT_SETTINGS, { chunks, web });
    expect(citations).toEqual([]);
    expect(messages[0].content).not.toContain('Notes from the student');
    expect(messages[messages.length - 1]).toEqual({ role: 'user', content: 'What is heart failure?' });
  });

  it('numbers note passages first, then web results', () => {
    const { messages, citations } = buildChatPrompt('heart failure beta blockers', [], { ...DEFAULT_CHAT_SETTINGS, useNotes: true, useWeb: true }, { chunks, web });
    expect(citations[0]).toMatchObject({ n: 1, kind: 'note', title: 'Heart Failure', ref: 'hf' });
    expect(citations[1]).toMatchObject({ n: 2, kind: 'web', title: 'HF review', ref: 'https://pubmed.ncbi.nlm.nih.gov/1/' });
    expect(messages[0].content).toContain('[1] Heart Failure');
    expect(messages[0].content).toContain('[2] HF review');
  });

  it('mentions the active page and keeps history order', () => {
    const history = [
      { role: 'user' as const, content: 'hi' },
      { role: 'assistant' as const, content: 'hello' },
    ];
    const { messages } = buildChatPrompt('next', history, DEFAULT_CHAT_SETTINGS, { chunks, web, activePage: { id: 'hf', title: 'Heart Failure' } });
    expect(messages[0].content).toContain('currently viewing the note "Heart Failure"');
    expect(messages.slice(1, 3)).toEqual(history);
  });
});

describe('citations', () => {
  it('extracts unique numbers in order of first use', () => {
    expect(citedNumbers('See [2] and [1], again [2].')).toEqual([2, 1]);
  });
  it('keeps only referenced citations, or all when none are referenced', () => {
    const cites = [
      { n: 1, kind: 'note' as const, title: 'A', ref: 'a' },
      { n: 2, kind: 'web' as const, title: 'B', ref: 'b' },
    ];
    expect(usedCitations('Answer [2].', cites).map((c) => c.n)).toEqual([2]);
    expect(usedCitations('Answer without markers.', cites).map((c) => c.n)).toEqual([1, 2]);
  });
});

describe('webQuery / sessionTitle', () => {
  it('strips filler words and wikilink syntax', () => {
    expect(webQuery('What is the mechanism of [[Beta Blockers]]?')).toBe('mechanism Beta Blockers');
  });
  it('truncates long questions for the session title', () => {
    expect(sessionTitle('Short question')).toBe('Short question');
    expect(sessionTitle('x'.repeat(80), 20)).toBe(`${'x'.repeat(19)}…`);
  });
});
