import { describe, expect, it } from 'vitest';
import {
  COLUMN_CLOSE,
  COLUMN_OPEN,
  COLUMN_SEP,
  addColumnAt,
  columnsAtPos,
  columnsEditorTemplate,
  columnsTemplate,
  isColumnsBlock,
  normalizeWidths,
  parseColumns,
  parseColumnsBlock,
  removeColumnAt,
  serializeColumns,
  setColumnWidthsAt,
  splitColumnsAt,
  unwrapColumnsAt,
} from './columns';

describe('columns block format', () => {
  it('round-trips column texts', () => {
    const cols = ['Left **bold**', 'Right\nsecond line', ''];
    const md = serializeColumns(cols);
    expect(md).toBe(`${COLUMN_OPEN}\nLeft **bold**\n${COLUMN_SEP}\nRight\nsecond line\n${COLUMN_SEP}\n${COLUMN_CLOSE}`);
    expect(parseColumns(md)).toEqual(cols);
    expect(isColumnsBlock(md)).toBe(true);
  });

  it('rejects ordinary text and incomplete blocks', () => {
    expect(parseColumns('just text')).toBeNull();
    expect(parseColumns(`${COLUMN_OPEN}\nno close`)).toBeNull();
    expect(isColumnsBlock(`${COLUMN_OPEN}\n${COLUMN_CLOSE}`)).toBe(false);
  });
});

describe('splitColumnsAt', () => {
  it('splits a paragraph into two columns at the caret', () => {
    const src = 'Intro\n\nAlpha line\nBeta line\n\nOutro';
    const pos = src.indexOf('Beta');
    const r = splitColumnsAt(src, pos, 2);
    expect(r.value).toBe(`Intro\n\n${COLUMN_OPEN}\nAlpha line\n${COLUMN_SEP}\nBeta line\n${COLUMN_CLOSE}\n\nOutro`);
    expect(parseColumns(r.value.slice(r.value.indexOf(COLUMN_OPEN), r.value.indexOf(COLUMN_CLOSE) + COLUMN_CLOSE.length))).toEqual(['Alpha line', 'Beta line']);
  });

  it('keeps a single-line paragraph in the first column and leaves the second empty', () => {
    const r = splitColumnsAt('Only line', 3, 2);
    expect(parseColumns(r.value)).toEqual(['Only line', '']);
  });

  it('adds a column when the caret is already inside a columns block', () => {
    const src = serializeColumns(['A', 'B']);
    const r = splitColumnsAt(src, src.indexOf('B'), 2);
    expect(parseColumns(r.value)).toEqual(['A', 'B', '']);
  });

  it('inserts an empty block on a blank line', () => {
    const r = splitColumnsAt('Above\n\nBelow', 6, 3);
    expect(parseColumns(r.value.slice(r.value.indexOf(COLUMN_OPEN), r.value.indexOf(COLUMN_CLOSE) + COLUMN_CLOSE.length))).toEqual(['', '', '']);
    expect(r.value).toContain('Above');
    expect(r.value).toContain('Below');
  });
});

describe('column editing helpers', () => {
  it('finds the block around a position', () => {
    const src = `Before\n${serializeColumns(['A', 'B'])}\nAfter`;
    const hit = columnsAtPos(src, src.indexOf('\nB') + 1);
    expect(hit?.cols).toEqual(['A', 'B']);
    expect(columnsAtPos(src, 2)).toBeNull();
  });

  it('adds and removes columns', () => {
    const src = serializeColumns(['A', 'B']);
    const added = addColumnAt(src, 0);
    expect(parseColumns(added.value)).toEqual(['A', 'B', '']);
    const removed = removeColumnAt(added.value, 0, 1);
    expect(parseColumns(removed.value)).toEqual(['A', '']);
    const unwrapped = removeColumnAt(removed.value, 0, 1);
    expect(unwrapped.value).toBe('A');
  });

  it('unwraps back to plain paragraphs', () => {
    const src = `Top\n${serializeColumns(['One', 'Two'])}\nBottom`;
    const r = unwrapColumnsAt(src, src.indexOf('Two'));
    expect(r.value).toBe('Top\nOne\n\nTwo\nBottom');
  });
});

describe('column widths', () => {
  it('round-trips widths in the opening marker', () => {
    const md = serializeColumns(['Left', 'Right'], [30, 70]);
    expect(md.startsWith('<!-- synapse:columns {"widths":[30,70]} -->')).toBe(true);
    const parsed = parseColumnsBlock(md);
    expect(parsed?.cols).toEqual(['Left', 'Right']);
    expect(parsed?.widths).toEqual([30, 70]);
    expect(parseColumns(md)).toEqual(['Left', 'Right']);
  });

  it('omits widths when they do not match the column count', () => {
    const md = serializeColumns(['A', 'B'], [10, 20, 30]);
    expect(md.startsWith('<!-- synapse:columns -->')).toBe(true);
    expect(parseColumnsBlock(md)?.widths).toBeNull();
  });

  it('normalises widths and builds grid templates', () => {
    expect(normalizeWidths([1, 3])).toEqual([25, 75]);
    expect(columnsTemplate(null, 2)).toBe('repeat(2, minmax(0, 1fr))');
    expect(columnsTemplate([25, 75], 2)).toBe('minmax(0, 25.000fr) minmax(0, 75.000fr)');
    expect(columnsEditorTemplate([25, 75], 2)).toBe('minmax(0, 25.000fr) 14px minmax(0, 75.000fr)');
    expect(columnsEditorTemplate(null, 2)).toBe('minmax(0, 1fr) 14px minmax(0, 1fr)');
  });

  it('keeps widths when adding and removing columns', () => {
    const src = serializeColumns(['A', 'B'], [30, 70]);
    const added = addColumnAt(src, 0);
    expect(parseColumnsBlock(added.value)?.widths).toEqual([30, 70, 50]);
    const removed = removeColumnAt(added.value, 0, 2);
    expect(parseColumnsBlock(removed.value)?.widths).toEqual([30, 70]);
  });

  it('sets widths at a position', () => {
    const src = `Intro\n${serializeColumns(['A', 'B'])}\nOutro`;
    const r = setColumnWidthsAt(src, src.indexOf('A'), [40, 60]);
    const start = r.value.indexOf('<!-- synapse:columns');
    const end = r.value.indexOf('<!-- /synapse:columns') + '<!-- /synapse:columns -->'.length;
    expect(parseColumnsBlock(r.value.slice(start, end))?.widths).toEqual([40, 60]);
    expect(r.value).toContain('Intro');
    expect(r.value).toContain('Outro');
  });
});