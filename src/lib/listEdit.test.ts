import { describe, expect, it } from 'vitest';
import { backspaceAtListStart, enterInList, indentList, isListLine, listContentStart, parseListLine } from './listEdit';

describe('parseListLine', () => {
  it('parses bullets and numbered items with indentation', () => {
    expect(parseListLine('- item')).toMatchObject({ indent: '', marker: '-', content: 'item', ordered: false });
    expect(parseListLine('  * nested')).toMatchObject({ indent: '  ', marker: '*', content: 'nested' });
    expect(parseListLine('  3. third')).toMatchObject({ indent: '  ', marker: '3.', content: 'third', ordered: true, number: 3 });
    expect(parseListLine('plain')).toBeNull();
    expect(isListLine('- [ ] task')).toBe(true);
  });
});

describe('enterInList', () => {
  it('continues a bullet list with the same marker and indent', () => {
    const r = enterInList('- one', 5)!;
    expect(r.text).toBe('- one\n- ');
    expect(r.caret).toBe(8);
  });

  it('increments numbered items', () => {
    const r = enterInList('1. first', 8)!;
    expect(r.text).toBe('1. first\n2. ');
  });

  it('keeps indentation for nested items', () => {
    const r = enterInList('  - nested', 10)!;
    expect(r.text).toBe('  - nested\n  - ');
  });

  it('splits an item when Enter is pressed mid-text', () => {
    const r = enterInList('- hello world', 7)!;
    expect(r.text).toBe('- hello\n-  world');
    expect(r.caret).toBe(10);
  });

  it('exits the list when Enter is pressed on an empty item', () => {
    expect(enterInList('- ', 2)).toEqual({ text: '', caret: 0 });
    expect(enterInList('  - ', 4)).toEqual({ text: '', caret: 0 });
  });

  it('returns null for non-list lines', () => {
    expect(enterInList('plain text', 3)).toBeNull();
  });
});

describe('indentList', () => {
  it('indents with two spaces on Tab', () => {
    const r = indentList('- item', 2, false)!;
    expect(r.text).toBe('  - item');
    expect(r.caret).toBe(4);
  });

  it('outdents with Shift+Tab', () => {
    const r = indentList('    - item', 6, true)!;
    expect(r.text).toBe('  - item');
    expect(r.caret).toBe(4);
  });

  it('does nothing when outdenting a top-level item', () => {
    const r = indentList('- item', 2, true)!;
    expect(r.text).toBe('- item');
    expect(r.caret).toBe(2);
  });

  it('returns null for non-list lines', () => {
    expect(indentList('plain', 0, false)).toBeNull();
  });
});

describe('backspaceAtListStart', () => {
  it('outdents a nested item first', () => {
    expect(backspaceAtListStart('  - item')).toEqual({ text: '- item', caret: 0 });
  });

  it('removes the marker on a top-level item', () => {
    expect(backspaceAtListStart('- item')).toEqual({ text: 'item', caret: 0 });
    expect(backspaceAtListStart('2. item')).toEqual({ text: 'item', caret: 0 });
  });
});

describe('listContentStart', () => {
  it('finds where the item text begins', () => {
    expect(listContentStart('- item')).toBe(2);
    expect(listContentStart('  10. item')).toBe(6);
    expect(listContentStart('plain')).toBeNull();
  });
});
