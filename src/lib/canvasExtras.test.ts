import { describe, expect, it } from 'vitest';
import { autoSides, connectorGeometry, contentBounds, groupBounds, minimapToWorld, minimapView, viewportWorldRect, worldToMinimap } from './canvasExtras';
import type { Tile, TileGroup } from './types';

const tile = (id: string, x: number, y: number, w = 200, h = 100): Tile => ({ id, type: 'note', x, y, w, h });

describe('groupBounds', () => {
  it('wraps the member tiles with padding and a title bar', () => {
    const tiles = [tile('a', 100, 100), tile('b', 400, 250)];
    const group: TileGroup = { id: 'g', title: 'Group', tileIds: ['a', 'b'] };
    const box = groupBounds(tiles, group)!;
    expect(box.x).toBe(100 - 22);
    expect(box.y).toBe(100 - 22 - 30);
    expect(box.w).toBe(600 - 100 + 44);
    expect(box.h).toBe(350 - 100 + 44 + 30);
  });

  it('returns null when no member tiles exist', () => {
    expect(groupBounds([tile('a', 0, 0)], { id: 'g', title: 'G', tileIds: ['missing'] })).toBeNull();
  });
});

describe('connectorGeometry', () => {
  it('picks facing sides automatically', () => {
    expect(autoSides({ x: 0, y: 0, w: 100, h: 100 }, { x: 300, y: 0, w: 100, h: 100 })).toEqual({ fromSide: 'right', toSide: 'left' });
    expect(autoSides({ x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 300, w: 100, h: 100 })).toEqual({ fromSide: 'bottom', toSide: 'top' });
    expect(autoSides({ x: 300, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 100, h: 100 })).toEqual({ fromSide: 'left', toSide: 'right' });
  });

  it('starts and ends on the chosen sides', () => {
    const geo = connectorGeometry({ x: 0, y: 0, w: 100, h: 100 }, { x: 300, y: 0, w: 100, h: 100 });
    expect(geo.start).toEqual({ x: 100, y: 50 });
    expect(geo.end).toEqual({ x: 300, y: 50 });
    expect(geo.d.startsWith('M 100 50 C')).toBe(true);
    expect(geo.mid.x).toBeCloseTo(200, 5);
    expect(geo.mid.y).toBeCloseTo(50, 5);
  });

  it('honours explicit sides', () => {
    const geo = connectorGeometry({ x: 0, y: 0, w: 100, h: 100 }, { x: 300, y: 0, w: 100, h: 100 }, { fromSide: 'bottom', toSide: 'top' });
    expect(geo.start).toEqual({ x: 50, y: 100 });
    expect(geo.end).toEqual({ x: 350, y: 0 });
  });
});

describe('minimap', () => {
  it('fits content and viewport into the minimap and round-trips points', () => {
    const tiles = [tile('a', 0, 0), tile('b', 400, 300)];
    const vp = viewportWorldRect({ x: 0, y: 0 }, 1, 800, 600);
    const view = minimapView(tiles, vp, 188, 132);
    expect(view.scale).toBeGreaterThan(0);
    const p = worldToMinimap(view, 100, 50);
    const back = minimapToWorld(view, p.x, p.y);
    expect(back.x).toBeCloseTo(100, 5);
    expect(back.y).toBeCloseTo(50, 5);
  });

  it('computes the visible world rectangle from pan and zoom', () => {
    expect(viewportWorldRect({ x: -100, y: -50 }, 2, 800, 600)).toEqual({ x: 50, y: 25, w: 400, h: 300 });
  });

  it('bounds all tiles', () => {
    expect(contentBounds([tile('a', 10, 20), tile('b', 100, 200)])).toEqual({ x: 10, y: 20, w: 290, h: 280 });
    expect(contentBounds([])).toBeNull();
  });
});
