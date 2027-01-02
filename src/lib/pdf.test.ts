import { describe, expect, it } from 'vitest';
import {
  backendByteReader,
  base64ToBytes,
  bookmarkCoversPage,
  bookmarkRangeLabel,
  buildImageExcerpt,
  buildTextExcerpt,
  bytesToBase64,
  dataUrlByteReader,
  filterHighlights,
  flattenOutline,
  formatPdfTarget,
  guessPdfRefType,
  highlightColors,
  highlightMatches,
  highlightTitles,
  isPdfLink,
  isPdfPath,
  normalizePdfText,
  normalizeRect,
  parsePdfAuthors,
  parsePdfDate,
  parsePdfHref,
  parsePdfTarget,
  pdfAnchorLabel,
  pdfDisplayTitle,
  pdfHref,
  repairPdfLink,
  pdfMetadataToReference,
  pdfReference,
  readOutline,
  resolveOutlinePage,
  roundRect,
} from './pdf';
import type { PdfDoc, PdfRect } from './types';

describe('PDF anchors and links', () => {
  it('recognises PDF paths', () => {
    expect(isPdfPath('attachments/Guyton.pdf')).toBe(true);
    expect(isPdfPath('attachments/Guyton.PDF')).toBe(true);
    expect(isPdfPath('attachments/notes.md')).toBe(false);
  });

  it('normalises rectangles into 0..1', () => {
    expect(normalizeRect([-0.2, 0.5, 2, 0.1])).toEqual([0, 0.5, 1, 0.1]);
    expect(normalizeRect([0.9, 0.9, 0.5, 0.5])).toEqual([0.9, 0.9, 0.1, 0.1]);
    expect(normalizeRect([0.1, 0.1, 0, 0])).toEqual([0.1, 0.1, 0.002, 0.002]);
    expect(normalizeRect([Number.NaN, 0.2, 0.3, 0.4])).toEqual([0, 0.2, 0.3, 0.4]);
  });

  it('rounds rects to 4 decimals', () => {
      expect(roundRect([0.123456, 0.2, 0.333333, 0.666667])).toEqual([0.1235, 0.2, 0.3333, 0.6667]);
  });

  it('round-trips an anchor with a rect through href and target parsing', () => {
    const anchor = { path: 'attachments/Harrison p1.pdf', page: 42, rect: [0.1, 0.2, 0.3, 0.15] as PdfRect };
    const href = pdfHref(anchor);
    expect(isPdfLink(href)).toBe(true);
    expect(href.startsWith('synapse-pdf://')).toBe(true);
    expect(parsePdfHref(href)).toEqual(anchor);
  });

  it('round-trips an anchor without a rect', () => {
    const anchor = { path: 'Cardio/Guyton.pdf', page: 3 };
    expect(parsePdfHref(pdfHref(anchor))).toEqual(anchor);
    expect(parsePdfTarget(formatPdfTarget(anchor))).toEqual(anchor);
  });

  it('ignores non-PDF links', () => {
    expect(isPdfLink('https://example.com/x.pdf')).toBe(false);
    expect(parsePdfHref('https://example.com/x.pdf')).toBeNull();
    expect(parsePdfHref('synapse-pdf://attachments/notes.md#page=2')).toBeNull();
    expect(parsePdfHref('synapse-pdf://#page=2')).toBeNull();
  });

  it('tolerates missing or invalid page numbers', () => {
    expect(parsePdfTarget('a.pdf')).toEqual({ path: 'a.pdf', page: 1 });
    expect(parsePdfTarget('a.pdf#page=0')).toEqual({ path: 'a.pdf', page: 1 });
    expect(parsePdfTarget('a.pdf#page=abc&rect=1,2')).toEqual({ path: 'a.pdf', page: 1 });
  });

  it('labels anchors with a page number', () => {
    expect(pdfAnchorLabel({ path: 'a.pdf', page: 12 })).toBe('↗ p. 12');
    expect(pdfAnchorLabel({ path: 'a.pdf', page: 12 }, { icon: false })).toBe('p. 12');
  });

  it('keeps readable paths in hrefs and escapes only characters that break Markdown links', () => {
    const href = pdfHref({ path: 'attachments/Neuroanatomy through Clinical Cases, 3e (Hal Blumenfeld).pdf', page: 57 });
    expect(href).toBe('synapse-pdf://attachments/Neuroanatomy%20through%20Clinical%20Cases,%203e%20%28Hal%20Blumenfeld%29.pdf#page=57');
    expect(parsePdfHref(href)).toEqual({ path: 'attachments/Neuroanatomy through Clinical Cases, 3e (Hal Blumenfeld).pdf', page: 57 });
    expect(pdfHref({ path: 'attachments/Guyton.pdf', page: 42 })).toBe('synapse-pdf://attachments/Guyton.pdf#page=42');
  });

  it('repairs a link cut short by a closing parenthesis in the file name', () => {
    // Legacy href: encodeURIComponent left the parentheses raw, so the link ended at the `)` in "(Hal Blumenfeld)".
    const rest = '.pdf#page=57) and more text';
    const r = repairPdfLink('synapse-pdf://attachments/Neuroanatomy%20through%20Clinical%20Cases,%203e%20(Hal%20Blumenfeld', rest);
    expect(r).toEqual({ anchor: { path: 'attachments/Neuroanatomy through Clinical Cases, 3e (Hal Blumenfeld).pdf', page: 57 }, tail: ' and more text' });
  });

  it('leaves intact or non-PDF links alone when repairing', () => {
    expect(repairPdfLink('synapse-pdf://attachments/a.pdf#page=3', '')).toBeNull();
    expect(repairPdfLink('synapse-pdf://attachments/a.pdf', '')).toBeNull();
    expect(repairPdfLink('https://example.com/a', '.pdf#page=1)')).toBeNull();
    expect(repairPdfLink('synapse-pdf://attachments/a', ' not a pdf')).toBeNull();
  });
});

describe('anchored excerpts', () => {
  it('builds a text excerpt as a blockquote with a jump-back link', () => {
    const md = buildTextExcerpt('  Atrial systole   adds the\n  last 20% ', { path: 'attachments/cardio.pdf', page: 42 }, { cite: 'guyton2021' });
    const href = pdfHref({ path: 'attachments/cardio.pdf', page: 42 });
    expect(md).toBe(`> Atrial systole adds the last 20% — [@guyton2021]\n>\n> [↗ p. 42](${href})`);
  });

  it('omits the citation when none is given', () => {
    const md = buildTextExcerpt('Afterload', { path: 'a.pdf', page: 2 });
    expect(md).toBe(`> Afterload\n>\n> [↗ p. 2](${pdfHref({ path: 'a.pdf', page: 2 })})`);
  });

  it('returns an empty string for blank text', () => {
    expect(buildTextExcerpt('   \n ', { path: 'a.pdf', page: 1 })).toBe('');
  });

  it('builds a picture excerpt with an optional width', () => {
    const anchor = { path: 'a.pdf', page: 7, rect: [0.1, 0.1, 0.4, 0.3] as PdfRect };
    expect(buildImageExcerpt('attachments/snip.png', anchor)).toBe(`![[attachments/snip.png]]\n[↗ p. 7](${pdfHref(anchor)})`);
    expect(buildImageExcerpt('attachments/snip.png', anchor, { width: 260 })).toContain('![[attachments/snip.png|260]]');
  });

  it('produces a link the markdown renderer can recognise as a PDF anchor', () => {
    const md = buildTextExcerpt('Preload', { path: 'Cardio/Frank.pdf', page: 9 });
    const m = /\]\((synapse-pdf:\/\/[^)]+)\)/.exec(md);
    expect(m).not.toBeNull();
    expect(parsePdfHref(m![1])).toEqual({ path: 'Cardio/Frank.pdf', page: 9 });
  });
});

describe('PDF metadata → citation', () => {
  it('parses PDF date strings', () => {
    expect(parsePdfDate('D:20240312')).toEqual({ year: 2024, date: '2024-03-12' });
    expect(parsePdfDate('D:2024')).toEqual({ year: 2024, date: '2024-01-01' });
    expect(parsePdfDate('D:20241301')).toEqual({ year: 2024 });
    expect(parsePdfDate('2023-07-04')).toEqual({ year: 2023, date: '2023-07-04' });
    expect(parsePdfDate('Published 1999')).toEqual({ year: 1999 });
    expect(parsePdfDate('')).toEqual({});
    expect(parsePdfDate(undefined)).toEqual({});
  });

  it('parses Vancouver-style and comma-style author lists', () => {
    expect(parsePdfAuthors('Hall JE, Hall ME')).toEqual([
      { family: 'Hall', given: 'J E' },
      { family: 'Hall', given: 'M E' },
    ]);
    expect(parsePdfAuthors('Hall, John E.; Guyton, Arthur C.')).toEqual([
      { family: 'Hall', given: 'John E.' },
      { family: 'Guyton', given: 'Arthur C.' },
    ]);
    expect(parsePdfAuthors('World Health Organization')).toEqual([{ family: 'World Health Organization', literal: true }]);
    expect(parsePdfAuthors('')).toEqual([]);
    expect(parsePdfAuthors(null)).toEqual([]);
  });

  it('guesses the reference type from metadata', () => {
    expect(guessPdfRefType({ Title: 'Lecture 3: Cardiac cycle slides' })).toBe('manuscript');
    expect(guessPdfRefType({ Title: 'A thesis on renal acidosis' })).toBe('thesis');
    expect(guessPdfRefType({ Title: 'Textbook of Physiology, 13th edition' })).toBe('book');
    expect(guessPdfRefType({ Title: 'Mechanisms of septic shock' })).toBe('article-journal');
  });

  it('builds a reference draft from metadata', () => {
    const draft = pdfMetadataToReference(
      { Title: 'Guyton and Hall Textbook of Medical Physiology', Author: 'Hall JE, Hall ME', CreationDate: 'D:20200615', Subject: '1334', Publisher: 'Elsevier' },
      { pdfPath: 'attachments/Guyton.pdf' },
    );
    expect(draft).toMatchObject({
      type: 'book',
      title: 'Guyton and Hall Textbook of Medical Physiology',
      year: 2020,
      date: '2020-06-15',
      pages: '1334',
      publisher: 'Elsevier',
      pdfPath: 'attachments/Guyton.pdf',
    });
    expect(draft!.authors).toHaveLength(2);
  });

  it('falls back to the file name for the title and extracts a DOI from the subject', () => {
    const draft = pdfMetadataToReference({ Subject: 'doi 10.1056/NEJMoa2034577.' }, { fileName: 'NEJM trial.pdf' });
    expect(draft).toMatchObject({ title: 'NEJM trial', type: 'article-journal', doi: '10.1056/NEJMoa2034577' });
  });

  it('returns null when there is nothing to build from', () => {
    expect(pdfMetadataToReference({}, {})).toBeNull();
  });

  it('derives display titles', () => {
    expect(pdfDisplayTitle({ name: 'Guyton.pdf', title: 'Guyton & Hall' })).toBe('Guyton & Hall');
    expect(pdfDisplayTitle({ name: 'Guyton.pdf' })).toBe('Guyton');
  });

  it('finds the reference assigned to a PDF', () => {
    const doc: PdfDoc = { path: 'a.pdf', name: 'a.pdf', addedAt: 1, referenceId: 'ref-1' };
    const refs = [{ id: 'ref-1', key: 'x', title: 'X' } as never];
    expect(pdfReference(doc, refs)).toBe(refs[0]);
    expect(pdfReference(doc, [])).toBeUndefined();
    expect(pdfReference({ ...doc, referenceId: undefined }, refs)).toBeUndefined();
  });
});

describe('lazy byte readers', () => {
  const payload = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);

  it('reads from a data URL', async () => {
    const url = `data:application/pdf;base64,${bytesToBase64(payload)}`;
    const reader = dataUrlByteReader(url);
    expect(reader.length).toBe(1000);
    expect(reader.bytes).toEqual(payload);
    expect(await reader.read(10, 5)).toEqual(payload.slice(10, 15));
    expect(await reader.read(995, 100)).toEqual(payload.slice(995));
    expect(await reader.read(2000, 10)).toEqual(new Uint8Array(0));
  });

  it('converts base64 both ways', () => {
    expect(bytesToBase64(base64ToBytes('AAECAwQ='))).toBe('AAECAwQ=');
    expect(Array.from(base64ToBytes('AAECAwQ='))).toEqual([0, 1, 2, 3, 4]);
  });

  it('grows the window in forward steps for a backend', async () => {
    const calls: Array<{ offset: number; length: number }> = [];
    const backend = {
      readBinary: async (_path: string, offset: number, length: number) => {
        calls.push({ offset, length });
        return payload.slice(0, Math.min(payload.length, length));
      },
    } as never;
    const reader = backendByteReader(backend, 'a.pdf', payload.length);
    expect(reader.length).toBe(1000);
    expect(await reader.read(0, 100)).toEqual(payload.slice(0, 100));
    // A later read beyond the first window asks for a bigger prefix.
    expect(await reader.read(500, 50)).toEqual(payload.slice(500, 550));
    expect(calls.map((c) => c.length)).toEqual([100, 550]);
    expect(calls.every((c) => c.offset === 0)).toBe(true);
    // Reading past the declared length yields nothing.
    expect(await reader.read(1200, 10)).toEqual(new Uint8Array(0));
    expect(calls).toHaveLength(2);
  });

  it('stops growing once the backend is exhausted', async () => {
    let calls = 0;
    const backend = {
      readBinary: async () => {
        calls++;
        return calls === 1 ? payload.slice(0, 40) : new Uint8Array(0);
      },
    } as never;
    const reader = backendByteReader(backend, 'a.pdf', 5000);
    expect(await reader.read(0, 10)).toHaveLength(10);
    expect((await reader.read(100, 50))?.length ?? 0).toBe(0);
        expect((await reader.read(200, 50))?.length ?? 0).toBe(0);
  });
});
describe('highlights, bookmarks and outline helpers', () => {
  const hl = (over: Partial<import('./types').PdfHighlight> = {}): import('./types').PdfHighlight => ({
    id: 'h1',
    path: 'attachments/a.pdf',
    page: 1,
    text: 'Preload is the end-diastolic volume',
    rects: [[0.1, 0.1, 0.5, 0.02]],
    color: '#ffe066',
    createdAt: 1,
    updatedAt: 1,
    ...over,
  });

  it('normalises whitespace and soft hyphens in highlight text', () => {
    expect(normalizePdfText('  Atrial\u00ad  systole\n adds  the last 20% ')).toBe('Atrial systole adds the last 20%');
  });

  it('matches highlights by text, title, note and tags', () => {
    const h = hl({ title: 'Definition', note: 'High yield for exams', tags: ['cardio', 'hf'] });
    expect(highlightMatches(h, '')).toBe(true);
    expect(highlightMatches(h, 'end-diastolic')).toBe(true);
    expect(highlightMatches(h, 'definition')).toBe(true);
    expect(highlightMatches(h, 'high yield')).toBe(true);
    expect(highlightMatches(h, 'cardio hf')).toBe(true);
    expect(highlightMatches(h, 'renal')).toBe(false);
  });

  it('filters highlights by PDF paths, colour, title and query', () => {
    const list = [
      hl({ id: 'a', path: 'a.pdf', color: '#ffe066', title: 'Definition' }),
      hl({ id: 'b', path: 'b.pdf', color: '#74c0fc', title: 'Exam pearl', text: 'Afterload' }),
      hl({ id: 'c', path: 'b.pdf', color: '#ffe066', title: 'Definition', text: 'Contractility' }),
    ];
    expect(filterHighlights(list, {}).map((h) => h.id)).toEqual(['a', 'b', 'c']);
    expect(filterHighlights(list, { paths: ['b.pdf'] }).map((h) => h.id)).toEqual(['b', 'c']);
    expect(filterHighlights(list, { paths: ['a.pdf', 'b.pdf'], color: '#ffe066' }).map((h) => h.id)).toEqual(['a', 'c']);
    expect(filterHighlights(list, { title: 'definition' }).map((h) => h.id)).toEqual(['a', 'c']);
    expect(filterHighlights(list, { query: 'afterload' }).map((h) => h.id)).toEqual(['b']);
    expect(filterHighlights(undefined, {})).toEqual([]);
  });

  it('lists distinct titles and colours in use', () => {
    const list = [hl({ id: 'a', title: 'Definition', color: '#ffe066' }), hl({ id: 'b', title: 'Exam pearl', color: '#74c0fc' }), hl({ id: 'c', title: 'Definition', color: '#ffe066' }), hl({ id: 'd', color: '#a9e34b' })];
    expect(highlightTitles(list)).toEqual(['Definition', 'Exam pearl']);
    expect(highlightColors(list)).toEqual(['#ffe066', '#74c0fc', '#a9e34b']);
    expect(highlightTitles(undefined)).toEqual([]);
  });

  it('labels and tests bookmark page ranges', () => {
    expect(bookmarkRangeLabel({ page: 4 })).toBe('p. 4');
    expect(bookmarkRangeLabel({ page: 4, endPage: 4 })).toBe('p. 4');
    expect(bookmarkRangeLabel({ page: 4, endPage: 9 })).toBe('pp. 4–9');
    expect(bookmarkCoversPage({ page: 4, endPage: 9 }, 4)).toBe(true);
    expect(bookmarkCoversPage({ page: 4, endPage: 9 }, 9)).toBe(true);
    expect(bookmarkCoversPage({ page: 4, endPage: 9 }, 10)).toBe(false);
    expect(bookmarkCoversPage({ page: 4 }, 5)).toBe(false);
  });

  it('flattens a nested outline with depths', () => {
    const flat = flattenOutline([
      { title: 'Chapter 1', items: [{ title: ' 1.1  Cells ', items: [] }, { title: '1.2 Tissues' }] },
      { title: 'Chapter 2' },
    ]);
    expect(flat).toEqual([
      { title: 'Chapter 1', page: 0, depth: 0 },
      { title: '1.1 Cells', page: 0, depth: 1 },
      { title: '1.2 Tissues', page: 0, depth: 1 },
      { title: 'Chapter 2', page: 0, depth: 0 },
    ]);
    expect(flattenOutline(null)).toEqual([]);
  });

  it('resolves outline destinations to 1-based pages', async () => {
    const doc = {
      getDestination: async (id: string) => (id === 'named' ? [{ num: 5 }, { name: 'XYZ' }] : null),
      getPageIndex: async (ref: unknown) => ((ref as { num: number }).num === 5 ? 4 : -1),
    };
    expect(await resolveOutlinePage(doc, [{ num: 5 }])).toBe(5);
    expect(await resolveOutlinePage(doc, 'named')).toBe(5);
    expect(await resolveOutlinePage(doc, 'missing')).toBe(0);
    expect(await resolveOutlinePage(doc, null)).toBe(0);
  });

  it('reads an outline and resolves each entry page', async () => {
    const doc = {
      getOutline: async () => [
        { title: 'Heart Failure', dest: [{ num: 0 }], items: [{ title: 'Classification', dest: [{ num: 2 }], items: [] }] },
        { title: 'No destination', dest: null },
      ],
      getDestination: async () => null,
      getPageIndex: async (ref: unknown) => (ref as { num: number }).num,
    };
    expect(await readOutline(doc)).toEqual([
      { title: 'Heart Failure', page: 1, depth: 0 },
      { title: 'Classification', page: 3, depth: 1 },
      { title: 'No destination', page: 0, depth: 0 },
    ]);
    expect(await readOutline({ getOutline: async () => null })).toEqual([]);
    expect(await readOutline({ getOutline: async () => { throw new Error('bad'); } })).toEqual([]);
  });
});
