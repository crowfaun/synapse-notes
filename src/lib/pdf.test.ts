import { describe, expect, it } from 'vitest';
import {
  backendByteReader,
  base64ToBytes,
  buildImageExcerpt,
  buildTextExcerpt,
  bytesToBase64,
  dataUrlByteReader,
  formatPdfTarget,
  guessPdfRefType,
  isPdfLink,
  isPdfPath,
  normalizeRect,
  parsePdfAuthors,
  parsePdfDate,
  parsePdfHref,
  parsePdfTarget,
  pdfAnchorLabel,
  pdfDisplayTitle,
  pdfHref,
  pdfMetadataToReference,
  pdfReference,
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