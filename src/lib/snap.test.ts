import { describe, expect, it } from 'vitest';
import { GRID_SIZE, MIN_TILE_H, MIN_TILE_W, TILE_GAP, snapMove, snapResize } from './snap';

const other = { x: 640, y: 40, w: 360, h: 300 };

describe('snapMove', () => {
  it('snaps the left edge to another tile when close', () => {
    const r = snapMove({ x: 644, y: 500, w: 200, h: 100 }, [other]);
    expect(r.x).toBe(640);
    expect(r.guides.some((g) => g.axis === 'x' && g.pos === 640)).toBe(true);
  });

  it('snaps the right edge to another tile when close', () => {
    // right edge at 1004 is 4px from other's right edge 1000
    const r = snapMove({ x: 804, y: 500, w: 200, h: 100 }, [other]);
    expect(r.x + 200).toBe(1000);
  });

  it('places a tile flush beside another with the tile gap', () => {
    // left edge at 1012 is 4px from other's right edge + gap (1016)
    const r = snapMove({ x: 1012, y: 500, w: 200, h: 100 }, [other]);
    expect(r.x).toBe(640 + 360 + TILE_GAP);
  });

  it('places a tile flush before another with the tile gap', () => {
    // right edge at 628 is 4px from other's left edge - gap (624)
    const r = snapMove({ x: 428, y: 500, w: 200, h: 100 }, [other]);
    expect(r.x + 200).toBe(640 - TILE_GAP);
  });

  it('aligns centres', () => {
    // centre at 822 is 2px from other's centre 820
    const r = snapMove({ x: 722, y: 500, w: 200, h: 100 }, [other]);
    expect(r.x + 100).toBe(820);
  });

  it('snaps top and bottom edges on the y axis', () => {
    const top = snapMove({ x: 0, y: 44, w: 200, h: 100 }, [other]);
    expect(top.y).toBe(40);
    const bottom = snapMove({ x: 0, y: 236, w: 200, h: 100 }, [other]);
    expect(bottom.y + 100).toBe(340);
  });

  it('falls back to the dot grid when nothing is close', () => {
    const r = snapMove({ x: 100, y: 100, w: 200, h: 100 }, [other]);
    expect(r.x % GRID_SIZE).toBe(0);
    expect(r.y % GRID_SIZE).toBe(0);
    expect(r.guides).toHaveLength(0);
  });

  it('prefers the closest candidate', () => {
    const a = { x: 100, y: 0, w: 100, h: 100 };
    const b = { x: 103, y: 0, w: 100, h: 100 };
    const r = snapMove({ x: 102, y: 500, w: 100, h: 100 }, [a, b]);
    expect(r.x).toBe(103);
  });

  it('ignores tiles further than the threshold', () => {
    const r = snapMove({ x: 640 + 20, y: 500, w: 200, h: 100 }, [other]);
    expect(r.x).not.toBe(640);
    expect(r.x % GRID_SIZE).toBe(0);
  });
});

describe('snapResize', () => {
  it('snaps the right edge to another tile', () => {
    // x=100, w=536 -> right edge 636, 4px from other's left 640
    const r = snapResize({ x: 100, y: 500, w: 536, h: 100 }, [other]);
    expect(r.w).toBe(540);
    expect(r.guides.some((g) => g.axis === 'x' && g.pos === 640)).toBe(true);
  });

  it('snaps the bottom edge to another tile', () => {
    // y=100, h=236 -> bottom 336, 4px from other's bottom 340
    const r = snapResize({ x: 0, y: 100, w: 200, h: 236 }, [other]);
    expect(r.h).toBe(240);
  });

  it('falls back to the grid', () => {
    const r = snapResize({ x: 0, y: 0, w: 300, h: 200 }, [other]);
    expect(r.w % GRID_SIZE).toBe(0);
    expect(r.h % GRID_SIZE).toBe(0);
  });

  it('never shrinks below the minimum size', () => {
    const r = snapResize({ x: 0, y: 0, w: 10, h: 10 }, []);
    expect(r.w).toBe(MIN_TILE_W);
    expect(r.h).toBe(MIN_TILE_H);
  });
});
