import { describe, expect, it } from 'vitest';
import { applyFormat, formatShortcut, toggleInlineFormat, toggleLineFormat } from './format';

describe('toggleInlineFormat', () => {
  it('wraps a selection', () => {
    const r = toggleInlineFormat('hello world', 6, 11, '**', '**');
    expect(r.value).toBe('hello **world**');
    expect(r.value.slice(r.start, r.end)).toBe('world');
  });

  it('unwraps when the markers surround the selection', () => {
    const r = toggleInlineFormat('hello **world**', 8, 13, '**', '**');
    expect(r.value).toBe('hello world');
    expect(r.value.slice(r.start, r.end)).toBe('world');
  });

  it('unwraps when the selection includes the markers', () => {
    const r = toggleInlineFormat('hello **world**', 6, 15, '**', '**');
    expect(r.value).toBe('hello world');
    expect(r.value.slice(r.start, r.end)).toBe('world');
  });

  it('inserts empty markers with the caret between them when nothing is selected', () => {
    const r = toggleInlineFormat('hello ', 6, 6, '**', '**');
    expect(r.value).toBe('hello ****');
    expect(r.start).toBe(8);
    expect(r.end).toBe(8);
  });

  it('removes empty markers when the shortcut is pressed again', () => {
    const r = toggleInlineFormat('hello ****', 8, 8, '**', '**');
    expect(r.value).toBe('hello ');
    expect(r.start).toBe(6);
  });

  it('adds italic on top of bold when italic is applied to bold text', () => {
    const r = toggleInlineFormat('**bold**', 0, 8, '*', '*');
    expect(r.value).toBe('***bold***');
  });
});

describe('toggleLineFormat', () => {
  it('adds and removes bullet markers on every selected line', () => {
    const src = 'one\ntwo\nthree';
    const added = toggleLineFormat(src, 0, src.length, 'bullet');
    expect(added.value).toBe('- one\n- two\n- three');
    const removed = toggleLineFormat(added.value, added.start, added.end, 'bullet');
    expect(removed.value).toBe(src);
  });

  it('numbers selected lines', () => {
    const r = toggleLineFormat('alpha\nbeta', 0, 10, 'ordered');
    expect(r.value).toBe('1. alpha\n2. beta');
  });

  it('applies headings and replaces existing heading levels', () => {
    const r = toggleLineFormat('# Title', 0, 7, 'h2');
    expect(r.value).toBe('## Title');
    const off = toggleLineFormat('## Title', 0, 8, 'h2');
    expect(off.value).toBe('Title');
  });

  it('does not touch the line after a trailing newline selection', () => {
    const r = toggleLineFormat('one\ntwo', 0, 4, 'bullet');
    expect(r.value).toBe('- one\ntwo');
  });
});

describe('formatShortcut', () => {
  const ev = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
    key,
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });

  it('maps the common shortcuts', () => {
    expect(formatShortcut(ev('b'))).toBe('bold');
    expect(formatShortcut(ev('i'))).toBe('italic');
    expect(formatShortcut(ev('u'))).toBe('underline');
    expect(formatShortcut(ev('X', { shiftKey: true }))).toBe('strike');
    expect(formatShortcut(ev('H', { shiftKey: true }))).toBe('highlight');
    expect(formatShortcut(ev('&', { shiftKey: true }))).toBe('ordered');
    expect(formatShortcut(ev('*', { shiftKey: true }))).toBe('bullet');
    expect(formatShortcut(ev('1', { altKey: true }))).toBe('h1');
    expect(formatShortcut(ev('b', { ctrlKey: false }))).toBeNull();
  });
});

describe('applyFormat', () => {
  it('applies bold to a multi-line selection', () => {
    const r = applyFormat('line one\nline two', 0, 17, 'bold');
    expect(r.value).toBe('**line one\nline two**');
  });
});

describe('bold + italic together', () => {
  it('adds italic on top of bold: **x** → ***x***', () => {
    const r = toggleInlineFormat('**bold**', 2, 6, '*', '*');
    expect(r.value).toBe('***bold***');
    expect(r.value.slice(r.start, r.end)).toBe('bold');
  });

  it('adds bold on top of italic: *x* → ***x***', () => {
    const r = toggleInlineFormat('*italic*', 1, 7, '*', '*');
    expect(r.value).toBe('***italic***');
    expect(r.value.slice(r.start, r.end)).toBe('italic');
  });

  it('removes italic from bold+italic, keeping bold: ***x*** → **x**', () => {
    const r = toggleInlineFormat('***both***', 3, 7, '*', '*');
    expect(r.value).toBe('**both**');
    expect(r.value.slice(r.start, r.end)).toBe('both');
  });

  it('removes bold from bold+italic, keeping italic: ***x*** → *x*', () => {
    const r = toggleInlineFormat('***both***', 3, 7, '**', '**');
    expect(r.value).toBe('*both*');
    expect(r.value.slice(r.start, r.end)).toBe('both');
  });

  it('removes one format when the selection includes the markers', () => {
    expect(toggleInlineFormat('***both***', 0, 10, '*', '*').value).toBe('**both**');
    expect(toggleInlineFormat('***both***', 0, 10, '**', '**').value).toBe('*both*');
  });

  it('applies bold then italic through applyFormat', () => {
    const bold = applyFormat('Atrial systole', 0, 14, 'bold');
    expect(bold.value).toBe('**Atrial systole**');
    const both = applyFormat(bold.value, bold.start, bold.end, 'italic');
    expect(both.value).toBe('***Atrial systole***');
    const italicOnly = applyFormat(both.value, both.start, both.end, 'bold');
    expect(italicOnly.value).toBe('*Atrial systole*');
  });

  it('works with underscores too', () => {
    expect(toggleInlineFormat('__bold__', 2, 6, '_', '_').value).toBe('___bold___');
    expect(toggleInlineFormat('___both___', 3, 7, '_', '_').value).toBe('__both__');
  });
});