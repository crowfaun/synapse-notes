/**
 * Tile stacking helpers. Tiles are painted in array order (later = in front);
 * an explicit `layer` overrides that order so tiles can be overlapped on
 * purpose. Higher layer numbers sit in front.
 */
import type { Tile } from './types';

/** Effective layer of a tile: its explicit layer, or its position in the page. */
export function layerOf(tile: Tile, index: number): number {
  return typeof tile.layer === 'number' ? tile.layer : index;
}

/** Sort tiles back-to-front by effective layer (stable for equal layers). */
export function sortByLayer(tiles: Tile[]): Tile[] {
  return tiles
    .map((tile, index) => ({ tile, index, layer: layerOf(tile, index) }))
    .sort((a, b) => a.layer - b.layer || a.index - b.index)
    .map((x) => x.tile);
}

/** The highest layer currently in use on a page. */
export function topLayer(tiles: Tile[]): number {
  return tiles.reduce((max, t, i) => Math.max(max, layerOf(t, i)), 0);
}

/** The lowest layer currently in use on a page. */
export function bottomLayer(tiles: Tile[]): number {
  return tiles.reduce((min, t, i) => Math.min(min, layerOf(t, i)), 0);
}

/**
 * Re-stack the page in the given back-to-front order, writing explicit layers
 * 0..n-1 so the order is stable regardless of array position.
 */
function restack(tiles: Tile[], order: Tile[]): Tile[] {
  const layerById = new Map(order.map((t, i) => [t.id, i]));
  return tiles.map((t) => ({ ...t, layer: layerById.get(t.id) ?? t.layer }));
}

/** Move a tile one step forward (dir = 1) or backward (dir = -1) in the stack. */
export function stepLayer(tiles: Tile[], tileId: string, dir: 1 | -1): Tile[] {
  const sorted = sortByLayer(tiles);
  const i = sorted.findIndex((t) => t.id === tileId);
  if (i === -1) return tiles;
  const j = i + dir;
  if (j < 0 || j >= sorted.length) return tiles;
  const order = [...sorted];
  [order[i], order[j]] = [order[j], order[i]];
  return restack(tiles, order);
}

/** Send a tile to the very front or the very back of the stack. */
export function moveLayerToEdge(tiles: Tile[], tileId: string, edge: 'front' | 'back'): Tile[] {
  const sorted = sortByLayer(tiles);
  const i = sorted.findIndex((t) => t.id === tileId);
  if (i === -1) return tiles;
  if (edge === 'front' && i === sorted.length - 1) return tiles;
  if (edge === 'back' && i === 0) return tiles;
  const order = sorted.filter((t) => t.id !== tileId);
  if (edge === 'front') order.push(sorted[i]);
  else order.unshift(sorted[i]);
  return restack(tiles, order);
}

/** Set an explicit layer on a tile. */
export function setLayer(tiles: Tile[], tileId: string, layer: number): Tile[] {
  return tiles.map((t) => (t.id === tileId ? { ...t, layer } : t));
}
