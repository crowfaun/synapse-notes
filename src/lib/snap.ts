/**
 * Tile snapping for the canvas.
 *
 * While dragging, a tile snaps to:
 *  - other tiles: aligned edges (left/right/top/bottom), aligned centres, or
 *    placed flush beside them with a small gap;
 *  - the background dot grid (GRID_SIZE) when no tile is close enough.
 *
 * Resizing snaps the trailing edge the same way.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SnapGuide {
  /** 'x' = vertical guide line at `pos`; 'y' = horizontal guide line at `pos`. */
  axis: 'x' | 'y';
  pos: number;
  from: number;
  to: number;
}

export interface SnapOptions {
  grid?: number;
  threshold?: number;
  gap?: number;
}

export const GRID_SIZE = 22;
export const SNAP_THRESHOLD = 8;
export const TILE_GAP = 16;
export const MIN_TILE_W = 220;
export const MIN_TILE_H = 120;

interface Candidate {
  value: number;
  /** Position of the guide line for this candidate. */
  pos: number;
  other: Rect;
}

function axisCandidates(rawSize: number, others: Rect[], axis: 'x' | 'y', gap: number): Candidate[] {
  const out: Candidate[] = [];
  for (const o of others) {
    const start = axis === 'x' ? o.x : o.y;
    const size = axis === 'x' ? o.w : o.h;
    out.push({ value: start, pos: start, other: o }); // leading edges align
    out.push({ value: start + size - rawSize, pos: start + size, other: o }); // trailing edges align
    out.push({ value: start + size + gap, pos: start + size, other: o }); // flush after the other tile
    out.push({ value: start - rawSize - gap, pos: start, other: o }); // flush before the other tile
    out.push({ value: start + size / 2 - rawSize / 2, pos: start + size / 2, other: o }); // centres align
  }
  return out;
}

function guideFor(axis: 'x' | 'y', pos: number, rect: Rect, other: Rect): SnapGuide {
  if (axis === 'x') {
    return { axis, pos, from: Math.min(rect.y, other.y), to: Math.max(rect.y + rect.h, other.y + other.h) };
  }
  return { axis, pos, from: Math.min(rect.x, other.x), to: Math.max(rect.x + rect.w, other.x + other.w) };
}

/** Snap a tile being dragged. `raw` is its unsnapped rect. */
export function snapMove(raw: Rect, others: Rect[], opts: SnapOptions = {}): { x: number; y: number; guides: SnapGuide[] } {
  const grid = opts.grid ?? GRID_SIZE;
  const threshold = opts.threshold ?? SNAP_THRESHOLD;
  const gap = opts.gap ?? TILE_GAP;

  const bestFor = (axis: 'x' | 'y'): Candidate | null => {
    const rawStart = axis === 'x' ? raw.x : raw.y;
    const rawSize = axis === 'x' ? raw.w : raw.h;
    let best: Candidate | null = null;
    let bestDist = Infinity;
    for (const c of axisCandidates(rawSize, others, axis, gap)) {
      const dist = Math.abs(c.value - rawStart);
      if (dist <= threshold && dist < bestDist) {
        best = c;
        bestDist = dist;
      }
    }
    return best;
  };

  const bx = bestFor('x');
  const by = bestFor('y');
  const x = bx ? bx.value : Math.round(raw.x / grid) * grid;
  const y = by ? by.value : Math.round(raw.y / grid) * grid;

  const placed: Rect = { ...raw, x, y };
  const guides: SnapGuide[] = [];
  if (bx) guides.push(guideFor('x', bx.pos, placed, bx.other));
  if (by) guides.push(guideFor('y', by.pos, placed, by.other));
  return { x, y, guides };
}

/** Snap a tile being resized from its bottom-right corner. `raw` keeps x/y fixed. */
export function snapResize(raw: Rect, others: Rect[], opts: SnapOptions = {}): { w: number; h: number; guides: SnapGuide[] } {
  const grid = opts.grid ?? GRID_SIZE;
  const threshold = opts.threshold ?? SNAP_THRESHOLD;
  const gap = opts.gap ?? TILE_GAP;

  const snapEdge = (axis: 'x' | 'y'): { size: number; guide?: SnapGuide } => {
    const start = axis === 'x' ? raw.x : raw.y;
    const size = axis === 'x' ? raw.w : raw.h;
    const edge = start + size;
    let best: Candidate | null = null;
    let bestDist = Infinity;
    for (const o of others) {
      const os = axis === 'x' ? o.x : o.y;
      const osz = axis === 'x' ? o.w : o.h;
      const cands: Candidate[] = [
        { value: os, pos: os, other: o },
        { value: os + osz, pos: os + osz, other: o },
        { value: os - gap, pos: os, other: o },
        { value: os + osz + gap, pos: os + osz, other: o },
      ];
      for (const c of cands) {
        const dist = Math.abs(c.value - edge);
        if (dist <= threshold && dist < bestDist) {
          best = c;
          bestDist = dist;
        }
      }
    }
    const snapped = best ? best.value : Math.round(edge / grid) * grid;
    const min = axis === 'x' ? MIN_TILE_W : MIN_TILE_H;
    const nextSize = Math.max(min, snapped - start);
    const guide = best ? guideFor(axis, best.pos, { ...raw, [axis === 'x' ? 'w' : 'h']: nextSize }, best.other) : undefined;
    return { size: nextSize, guide };
  };

  const sx = snapEdge('x');
  const sy = snapEdge('y');
  const guides: SnapGuide[] = [];
  if (sx.guide) guides.push(sx.guide);
  if (sy.guide) guides.push(sy.guide);
  return { w: sx.size, h: sy.size, guides };
}
