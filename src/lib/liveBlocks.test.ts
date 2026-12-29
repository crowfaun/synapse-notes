import { describe, expect, it } from 'vitest';
import { splitBlocks } from './liveBlocks';

describe('splitBlocks', () => {
  it('splits one block per line and keeps offsets exact', () => {
    const src = '## Header\nsome text\n- item';
    const blocks = splitBlocks(src);
    expect(blocks.map((b) => b.text)).toEqual(['## Header', 'some text', '- item']);
    for (const b of blocks) expect(src.slice(b.start, b.end)).toBe(b.text);
  });

  it('keeps fenced code together', () => {
    const blocks = splitBlocks('a\n```js\nconst x = 1;\n```\nb');
    expect(blocks.map((b) => b.text)).toEqual(['a', '```js\nconst x = 1;\n```', 'b']);
  });

  it('keeps quotes and callouts together', () => {
    const blocks = splitBlocks('> [!tip] Title\n> line one\n> line two\nnext');
    expect(blocks.map((b) => b.text)).toEqual(['> [!tip] Title\n> line one\n> line two', 'next']);
  });

  it('keeps tables together', () => {
    const blocks = splitBlocks('| a | b |\n| --- | --- |\n| 1 | 2 |\nafter');
    expect(blocks.map((b) => b.text)).toEqual(['| a | b |\n| --- | --- |\n| 1 | 2 |', 'after']);
  });

  it('keeps a table together with its synapse metadata comment', () => {
    const src = '| a | b |\n| --- | --- |\n| 1 | 2 |\n<!-- synapse:table {"merges":[{"r":0,"c":0,"rs":1,"cs":2}]} -->\nafter';
    const blocks = splitBlocks(src);
    expect(blocks.map((b) => b.text)).toEqual(['| a | b |\n| --- | --- |\n| 1 | 2 |\n<!-- synapse:table {"merges":[{"r":0,"c":0,"rs":1,"cs":2}]} -->', 'after']);
    for (const b of blocks) expect(src.slice(b.start, b.end)).toBe(b.text);
  });

  it('preserves empty lines as empty blocks', () => {
    const blocks = splitBlocks('a\n\nb');
    expect(blocks.map((b) => b.text)).toEqual(['a', '', 'b']);
    expect(blocks[2].start).toBe(3);
  });
});
