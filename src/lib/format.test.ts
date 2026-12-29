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

  it('turns bold into italic when italic is applied to bold text', () => {
    const r = toggleInlineFormat('**bold**', 0, 8, '*', '*');
    expect(r.value).toBe('*bold*');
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
