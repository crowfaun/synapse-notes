import { describe, expect, it } from 'vitest';
import {
  cellStyle,
  cycleAlign,
  insertColumn,
  insertRow,
  layoutTable,
  mergeRange,
  mergeWith,
  parseTable,
  removeColumn,
  removeRow,
  serializeTable,
  setCellText,
  splitCell,
  splitTableRow,
} from './tables';

const base = () => parseTable('| a | b | c |\n| --- | :---: | ---: |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |')!;

describe('tables', () => {
  it('splits rows and ignores pipes inside wikilinks', () => {
    expect(splitTableRow('| a | [[Heart Failure|HF]] | c |')).toEqual(['a', '[[Heart Failure|HF]]', 'c']);
    expect(splitTableRow('a | b')).toEqual(['a', 'b']);
  });

  it('parses header, rows and alignment', () => {
    const t = base();
    expect(t.header).toEqual(['a', 'b', 'c']);
    expect(t.rows).toEqual([
      ['1', '2', '3'],
      ['4', '5', '6'],
    ]);
    expect(t.align).toEqual(['left', 'center', 'right']);
    expect(t.merges).toEqual([]);
    expect(t.style).toEqual({});
  });

  it('returns null for non-tables', () => {
    expect(parseTable('just text')).toBeNull();
    expect(parseTable('| a | b |\n| not a delimiter |')).toBeNull();
  });

  it('round-trips through serialise', () => {
    const src = '| Drug | Dose |\n| --- | :---: |\n| ACEi | 5mg |';
    expect(serializeTable(parseTable(src)!)).toBe(src);
  });

  it('escapes pipes in cells and pads short rows', () => {
    const t = parseTable('| a | b |\n| --- | --- |\n| x |')!;
    expect(t.rows).toEqual([['x', '']]);
    const out = serializeTable({ header: ['a', 'b'], rows: [['x|y', 'z']], align: ['left', 'left'], merges: [], style: {} });
    expect(out).toBe('| a | b |\n| --- | --- |\n| x\\|y | z |');
    expect(parseTable(out)!.rows).toEqual([['x|y', 'z']]);
  });

  it('keeps pipes inside inline code spans in one cell', () => {
    expect(splitTableRow('| `a|b` | c |')).toEqual(['`a|b`', 'c']);
    const out = serializeTable({ header: ['a', 'b'], rows: [['`x|y`', 'z']], align: ['left', 'left'], merges: [], style: {} });
    expect(out).toBe('| a | b |\n| --- | --- |\n| `x|y` | z |');
    expect(parseTable(out)!.rows).toEqual([['`x|y`', 'z']]);
  });

  it('inserts and removes columns and rows', () => {
    const t = parseTable('| a | b |\n| --- | --- |\n| 1 | 2 |')!;
    const withCol = insertColumn(t, 1);
    expect(withCol.header).toEqual(['a', '', 'b']);
    expect(withCol.rows).toEqual([['1', '', '2']]);
    expect(removeColumn(withCol, 1)).toEqual(t);
    expect(removeColumn(t, 0).header).toEqual(['b']);
    expect(removeColumn({ header: ['only'], rows: [], align: ['left'], merges: [], style: {} }, 0).header).toEqual(['only']);

    const withRow = insertRow(t, 1);
    expect(withRow.rows).toEqual([['1', '2'], ['', '']]);
    expect(removeRow(withRow, 1)).toEqual(t);
  });

  it('cycles alignment', () => {
    const t = parseTable('| a |\n| --- |\n| 1 |')!;
    expect(cycleAlign(t, 0).align).toEqual(['center']);
    expect(cycleAlign(cycleAlign(t, 0), 0).align).toEqual(['right']);
    expect(cycleAlign(cycleAlign(cycleAlign(t, 0), 0), 0).align).toEqual(['left']);
  });
});

describe('merged cells', () => {
  it('merges a rectangle and concatenates text into the anchor', () => {
    const t = mergeRange(base(), 0, 1, 0, 2);
    expect(t.merges).toEqual([{ r: 0, c: 1, rs: 1, cs: 2 }]);
    expect(t.header).toEqual(['a', 'b c', '']);
    const layout = layoutTable(t);
    expect(layout[0][1]).toMatchObject({ r: 0, c: 1, rs: 1, cs: 2, text: 'b c' });
    expect(layout[0][2]).toBeNull();
  });

  it('merges vertically and across rows', () => {
    const t = mergeRange(base(), 1, 0, 2, 0);
    expect(t.merges).toEqual([{ r: 1, c: 0, rs: 2, cs: 1 }]);
    expect(t.rows[0][0]).toBe('1 4');
    expect(t.rows[1][0]).toBe('');
    const layout = layoutTable(t);
    expect(layout[1][0]).toMatchObject({ rs: 2, cs: 1 });
    expect(layout[2][0]).toBeNull();
  });

  it('expands a selection that partially overlaps an existing merge', () => {
    let t = mergeRange(base(), 1, 0, 2, 0); // rows 1-2, col 0
    t = mergeRange(t, 2, 0, 2, 1); // touches the bottom of the vertical merge
    expect(t.merges).toEqual([{ r: 1, c: 0, rs: 2, cs: 2 }]);
  });

  it('splits a merged cell back into individual cells', () => {
    const t = mergeRange(base(), 0, 0, 1, 1);
    const split = splitCell(t, 1, 1);
    expect(split.merges).toEqual([]);
    expect(split.header[0]).toBe('a b 1 2');
  });

  it('merges with the neighbour to the right or below', () => {
    const right = mergeWith(base(), 1, 0, 'right');
    expect(right.merges).toEqual([{ r: 1, c: 0, rs: 1, cs: 2 }]);
    const down = mergeWith(base(), 0, 2, 'down');
    expect(down.merges).toEqual([{ r: 0, c: 2, rs: 2, cs: 1 }]);
    // No neighbour past the edge: unchanged.
    expect(mergeWith(base(), 1, 2, 'right').merges).toEqual([]);
    expect(mergeWith(base(), 2, 0, 'down').merges).toEqual([]);
  });

  it('keeps merges consistent when rows and columns are inserted or removed', () => {
    let t = mergeRange(base(), 1, 0, 2, 1); // body rows 1-2, cols 0-1
    // Insert a row inside the merge -> it grows.
    const grown = insertRow(t, 1);
    expect(grown.merges).toEqual([{ r: 1, c: 0, rs: 3, cs: 2 }]);
    // Insert a row above the merge -> it shifts down.
    expect(insertRow(t, 0).merges).toEqual([{ r: 2, c: 0, rs: 2, cs: 2 }]);
    // Insert a column inside the merge -> it grows.
    expect(insertColumn(t, 1).merges).toEqual([{ r: 1, c: 0, rs: 2, cs: 3 }]);
    // Insert a column before the merge -> it shifts right.
    expect(insertColumn(t, 0).merges).toEqual([{ r: 1, c: 1, rs: 2, cs: 2 }]);
    // Removing a row inside the merge shrinks it.
    expect(removeRow(t, 1).merges).toEqual([{ r: 1, c: 0, rs: 1, cs: 2 }]);
    // Removing a column inside the merge shrinks it.
    expect(removeColumn(t, 0).merges).toEqual([{ r: 1, c: 0, rs: 2, cs: 1 }]);
    // Removing the only covered column drops the merge.
    t = mergeRange(base(), 1, 0, 1, 0);
    expect(removeColumn(t, 0).merges).toEqual([]);
  });

  it('writes cell text to the anchor of a merged cell', () => {
    const t = mergeRange(base(), 1, 0, 2, 0);
    const next = setCellText(t, 2, 0, 'updated');
    expect(next.rows[0][0]).toBe('updated');
    expect(next.rows[1][0]).toBe('');
  });
});

describe('table styles', () => {
  it('round-trips merges and style through the metadata comment', () => {
    let t = mergeRange(base(), 0, 1, 0, 2);
    t = { ...t, style: { headerBg: '#e0e7ff', headerBold: true, firstColBold: true, stripe: true, border: 'rows', borderColor: '#94a3b8', radius: 12, fontSize: 14 } };
    const md = serializeTable(t);
    expect(md).toContain('<!-- synapse:table ');
    const back = parseTable(md)!;
    expect(back.merges).toEqual(t.merges);
    expect(back.style).toEqual(t.style);
    expect(back.header).toEqual(t.header);
    expect(back.rows).toEqual(t.rows);
  });

  it('drops the metadata comment when there is nothing to store', () => {
    expect(serializeTable(base())).not.toContain('synapse:table');
  });

  it('ignores invalid merges and style values', () => {
    const md = '| a | b |\n| --- | --- |\n| 1 | 2 |\n<!-- synapse:table {"merges":[{"r":0,"c":0,"rs":9,"cs":9},{"r":5,"c":0,"rs":1,"cs":2},{"r":0,"c":0,"rs":1,"cs":1}],"style":{"border":"zigzag","radius":999,"headerBg":"#fff"}} -->';
    const t = parseTable(md)!;
    expect(t.merges).toEqual([{ r: 0, c: 0, rs: 2, cs: 2 }]);
    expect(t.style).toEqual({ border: undefined, radius: 24, headerBg: '#fff' });
  });

  it('computes cell styles for header, first column, body and stripes', () => {
    const t = { ...base(), style: { headerBg: '#111', headerColor: '#222', firstColBg: '#333', firstColBold: true, bodyBg: '#444', stripe: true } };
    expect(cellStyle(t, 0, 1)).toEqual({ background: '#111', color: '#222' });
    expect(cellStyle(t, 1, 0)).toEqual({ background: '#333', fontWeight: 650 });
    expect(cellStyle(t, 1, 1)).toEqual({ background: '#444' });
    expect(cellStyle(t, 2, 1)).toEqual({ background: 'rgba(91, 91, 214, 0.055)' });
    expect(cellStyle(t, 2, 0)).toEqual({ background: '#333', fontWeight: 650 });
  });
});
