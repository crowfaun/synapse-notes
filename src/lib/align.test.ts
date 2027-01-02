import { describe, expect, it } from 'vitest';
import { imageAlignments, imageTokens, isAlignDirective, parseAlignDirective, setBlockAlign, setImageAlign, stripAlignDirective, toggleAlignAtPos, toggleBlockAlign } from './align';

describe('parseAlignDirective', () => {
  it('parses all four alignments and the British spelling', () => {
    expect(parseAlignDirective('<!-- align:left -->')).toBe('left');
    expect(parseAlignDirective('<!-- align:center -->')).toBe('center');
    expect(parseAlignDirective('<!-- align:centre -->')).toBe('center');
    expect(parseAlignDirective('<!-- align:right -->')).toBe('right');
    expect(parseAlignDirective('<!-- align:justify -->')).toBe('justify');
  });
  it('tolerates spacing and case', () => {
    expect(parseAlignDirective('  <!--  ALIGN : Center  -->  ')).toBe('center');
  });
  it('ignores other comments and text', () => {
    expect(parseAlignDirective('<!-- synapse:table {} -->')).toBeNull();
    expect(parseAlignDirective('align:center')).toBeNull();
    expect(isAlignDirective('<!-- align:center -->')).toBe(true);
    expect(isAlignDirective('hello')).toBe(false);
  });
});

describe('stripAlignDirective / setBlockAlign', () => {
  it('splits the directive from the block body', () => {
    expect(stripAlignDirective('<!-- align:center -->\nHello world')).toEqual({ align: 'center', body: 'Hello world' });
  });
  it('skips blank lines between the directive and the block', () => {
    expect(stripAlignDirective('<!-- align:right -->\n\n![x](a.png)')).toEqual({ align: 'right', body: '![x](a.png)' });
  });
  it('returns a null alignment when there is no directive', () => {
    expect(stripAlignDirective('Just text')).toEqual({ align: null, body: 'Just text' });
  });
  it('sets, replaces and clears the directive', () => {
    expect(setBlockAlign('Hello', 'center')).toBe('<!-- align:center -->\nHello');
    expect(setBlockAlign('<!-- align:center -->\nHello', 'right')).toBe('<!-- align:right -->\nHello');
    expect(setBlockAlign('<!-- align:center -->\nHello', null)).toBe('Hello');
  });
  it('toggles off when the same alignment is chosen again', () => {
    expect(toggleBlockAlign('Hello', 'center')).toBe('<!-- align:center -->\nHello');
    expect(toggleBlockAlign('<!-- align:center -->\nHello', 'center')).toBe('Hello');
    expect(toggleBlockAlign('<!-- align:center -->\nHello', 'right')).toBe('<!-- align:right -->\nHello');
  });
});

describe('toggleAlignAtPos', () => {
  const note = 'First paragraph.\n\nSecond paragraph.\n\n![img](a.png)';

  it('inserts a directive above the block at the caret', () => {
    const pos = note.indexOf('Second');
    const r = toggleAlignAtPos(note, pos, 'center');
    expect(r.value).toBe('First paragraph.\n\n<!-- align:center -->\nSecond paragraph.\n\n![img](a.png)');
    expect(r.value.slice(r.caret, r.caret + 6)).toBe('Second');
  });

  it('inserts above the first block when the caret is on line one', () => {
    const r = toggleAlignAtPos(note, 3, 'right');
    expect(r.value.startsWith('<!-- align:right -->\nFirst paragraph.')).toBe(true);
    // The caret keeps its offset inside the block (after "Fir").
    expect(r.value.slice(r.caret - 3, r.caret + 2)).toBe('First');
  });

  it('replaces an existing directive with a different alignment', () => {
    const withDir = '<!-- align:center -->\nSecond paragraph.';
    const r = toggleAlignAtPos(withDir, withDir.indexOf('Second'), 'right');
    expect(r.value).toBe('<!-- align:right -->\nSecond paragraph.');
    expect(r.value.slice(r.caret, r.caret + 6)).toBe('Second');
  });

  it('removes the directive when the same alignment is toggled again', () => {
    const withDir = '<!-- align:center -->\nSecond paragraph.';
    const r = toggleAlignAtPos(withDir, withDir.indexOf('Second'), 'center');
    expect(r.value).toBe('Second paragraph.');
    expect(r.value.slice(r.caret, r.caret + 6)).toBe('Second');
  });

  it('works on an image line', () => {
    const pos = note.indexOf('![img]');
    const r = toggleAlignAtPos(note, pos, 'center');
    expect(r.value).toContain('<!-- align:center -->\n![img](a.png)');
  });
});

describe('image alignment inside notes', () => {
  const note = 'Intro.\n\n![[attachments/a.png]]\n\nText.\n\n![b](attachments/b.png)\n\n![[Heart Failure#Definition]]';

  it('finds image embeds only, skipping block references and code fences', () => {
    expect(imageTokens(note).map((t) => t.line)).toEqual([2, 6]);
    const fenced = '```\n![[a.png]]\n```\n![[b.png|300]]';
    expect(imageTokens(fenced).map((t) => t.line)).toEqual([3]);
  });

  it('defaults every image to centred', () => {
    expect(imageAlignments(note)).toEqual(['center', 'center']);
  });

  it('reads a directive above an image and ignores one that belongs to another block', () => {
    const src = '<!-- align:right -->\nSome text.\n\n![[a.png]]\n\n<!-- align:left -->\n\n![[b.png]]';
    expect(imageAlignments(src)).toEqual(['center', 'left']);
  });

  it('writes left/right above the chosen image and removes it for centre', () => {
    const right = setImageAlign(note, 1, 'right');
    expect(right).toBe('Intro.\n\n![[attachments/a.png]]\n\nText.\n\n<!-- align:right -->\n![b](attachments/b.png)\n\n![[Heart Failure#Definition]]');
    expect(imageAlignments(right)).toEqual(['center', 'right']);
    expect(setImageAlign(right, 1, 'center')).toBe(note);
  });

  it('replaces an existing directive and leaves other images alone', () => {
    const left = setImageAlign(note, 0, 'left');
    expect(imageAlignments(left)).toEqual(['left', 'center']);
    const right = setImageAlign(left, 0, 'right');
    expect(imageAlignments(right)).toEqual(['right', 'center']);
    expect(right.match(/align:/g)?.length).toBe(1);
  });

  it('keeps the quote prefix when the image sits inside a callout', () => {
    const src = '> [!note] Title\n> ![[a.png]]';
    const out = setImageAlign(src, 0, 'right');
    expect(out).toBe('> [!note] Title\n> <!-- align:right -->\n> ![[a.png]]');
    expect(imageAlignments(out)).toEqual(['right']);
    expect(setImageAlign(out, 0, 'center')).toBe(src);
  });

  it('is a no-op for a missing image or an unchanged alignment', () => {
    expect(setImageAlign(note, 9, 'left')).toBe(note);
    expect(setImageAlign(note, 0, 'center')).toBe(note);
  });
});
