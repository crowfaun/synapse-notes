import { describe, expect, it } from 'vitest';
import { bottomLayer, layerOf, moveLayerToEdge, setLayer, sortByLayer, stepLayer, topLayer } from './layers';
import type { Tile } from './types';

const tile = (id: string, layer?: number): Tile => ({ id, type: 'note', x: 0, y: 0, w: 100, h: 100, layer });

describe('layerOf / sortByLayer', () => {
  it('uses array order when no explicit layer is set', () => {
    const tiles = [tile('a'), tile('b'), tile('c')];
    expect(tiles.map((t, i) => layerOf(t, i))).toEqual([0, 1, 2]);
    expect(sortByLayer(tiles).map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('sorts by explicit layer, keeping array order for ties', () => {
    const tiles = [tile('a', 5), tile('b'), tile('c', 2), tile('d')];
    // b and d have no explicit layer, so they use their array index (1 and 3).
    expect(sortByLayer(tiles).map((t) => t.id)).toEqual(['b', 'c', 'd', 'a']);
  });

  it('reports the top and bottom layers', () => {
    const tiles = [tile('a', 3), tile('b', -1), tile('c', 7)];
    expect(topLayer(tiles)).toBe(7);
    expect(bottomLayer(tiles)).toBe(-1);
  });
});

describe('stepLayer', () => {
  it('moves a tile one step forward and backward', () => {
    const tiles = [tile('a'), tile('b'), tile('c')];
    const fwd = stepLayer(tiles, 'a', 1);
    expect(sortByLayer(fwd).map((t) => t.id)).toEqual(['b', 'a', 'c']);
    const back = stepLayer(fwd, 'a', -1);
    expect(sortByLayer(back).map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('does nothing at the edges', () => {
    const tiles = [tile('a'), tile('b')];
    expect(stepLayer(tiles, 'b', 1)).toBe(tiles);
    expect(stepLayer(tiles, 'a', -1)).toBe(tiles);
  });
});

describe('moveLayerToEdge', () => {
  it('brings a tile to the front and sends it to the back', () => {
    const tiles = [tile('a'), tile('b'), tile('c')];
    const front = moveLayerToEdge(tiles, 'a', 'front');
    expect(sortByLayer(front).map((t) => t.id)).toEqual(['b', 'c', 'a']);
    const back = moveLayerToEdge(front, 'a', 'back');
    expect(sortByLayer(back).map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('is a no-op when already at the edge', () => {
    const tiles = [tile('a'), tile('b')];
    expect(moveLayerToEdge(tiles, 'b', 'front')).toBe(tiles);
    expect(moveLayerToEdge(tiles, 'a', 'back')).toBe(tiles);
  });
});

describe('setLayer', () => {
  it('sets an explicit layer on one tile', () => {
    const tiles = [tile('a'), tile('b')];
    const next = setLayer(tiles, 'a', 10);
    expect(next.find((t) => t.id === 'a')!.layer).toBe(10);
    expect(sortByLayer(next).map((t) => t.id)).toEqual(['b', 'a']);
  });
});
