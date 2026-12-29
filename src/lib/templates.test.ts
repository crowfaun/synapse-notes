import { describe, expect, it } from 'vitest';
import { DEFAULT_TEMPLATES, templateTiles } from './templates';

describe('page templates', () => {
  it('ships built-in templates with a main note', () => {
    expect(DEFAULT_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    for (const t of DEFAULT_TEMPLATES) {
      expect(t.tiles.some((x) => x.id === 'main' && x.type === 'note')).toBe(true);
    }
  });

  it('fills the title placeholder and gives non-main tiles fresh ids', () => {
    const tpl = DEFAULT_TEMPLATES.find((t) => t.id === 'tpl-disease')!;
    const tiles = templateTiles(tpl, 'Heart Failure');
    const main = tiles.find((t) => t.id === 'main')!;
    expect(main.content).toContain('# Heart Failure');
    expect(main.content).not.toContain('{{title}}');
    const others = tiles.filter((t) => t.id !== 'main');
    expect(others.length).toBe(tpl.tiles.length - 1);
    expect(new Set(others.map((t) => t.id)).size).toBe(others.length);
    // Fresh ids on every call.
    const again = templateTiles(tpl, 'Heart Failure').filter((t) => t.id !== 'main');
    expect(again.map((t) => t.id)).not.toEqual(others.map((t) => t.id));
  });

  it('gives checklist items fresh ids', () => {
    const tpl = DEFAULT_TEMPLATES.find((t) => t.id === 'tpl-lecture')!;
    const tiles = templateTiles(tpl, 'Lecture 1');
    const check = tiles.find((t) => t.type === 'checklist')!;
    expect(check.items).toHaveLength(3);
    expect(new Set(check.items!.map((i) => i.id)).size).toBe(3);
  });
});
