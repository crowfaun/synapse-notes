/**
 * Popout tabs: a tile can be collapsed into a slim vertical file tab that
 * expands into a floating panel. A tab is either standalone (sits at its own
 * canvas position) or clipped onto the side of a host tile at a vertical
 * offset, so it can line up with a particular part of a long note.
 *
 * Geometry: the tab is a narrow strip that tucks slightly behind the host's
 * edge, so it reads as a file tab sticking out from behind the tile. When
 * open, the panel sits beside the tab and the tab stays visible on the side
 * as the collapse handle.
 */
import type { Tile } from './types';

export const POPOUT_TAB_W = 30;
export const POPOUT_GAP = 4;
/** How far the tab tucks behind its host so it reads as coming from behind it. */
export const POPOUT_TUCK = 6;

export interface PopoutLayout {
  id: string;
  side: 'right' | 'left';
  /** Host tile id, or null for a standalone tab. */
  hostId: string | null;
  /** Tab rect in world coordinates. */
  tab: { x: number; y: number; w: number; h: number };
  /** Panel rect when the tab is open. */
  panel: { x: number; y: number; w: number; h: number };
  /** True when the tab is clipped onto a host tile. */
  attached: boolean;
}

/** Tab height grows with the label length so short labels stay compact. */
export function popoutTabHeight(label: string): number {
  // ~74px of chrome (open button, grip, close button, padding) plus the vertical label.
  return Math.max(96, Math.min(280, 74 + label.length * 9));
}

function makeLayout(tile: Tile, side: 'right' | 'left', hostId: string | null, x: number, y: number, h: number): PopoutLayout {
  // The open panel includes the tab strip on its outer side, so the tab stays
  // exactly where it was when the panel opens or collapses.
  const w = tile.w + POPOUT_TAB_W;
  const panel = side === 'right' ? { x, y, w, h: tile.h } : { x: x - tile.w, y, w, h: tile.h };
  return { id: tile.id, side, hostId, tab: { x, y, w: POPOUT_TAB_W, h }, panel, attached: hostId !== null };
}

/**
 * Compute tab and panel rects for every popout tile on a page.
 * Tabs attached to the same side of the same host are stacked so they never
 * overlap, even if their offsets collide.
 */
export function layoutPopouts(tiles: Tile[], labelOf: (t: Tile) => string): PopoutLayout[] {
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const out: PopoutLayout[] = [];
  const groups = new Map<string, { tile: Tile; x: number; y: number; h: number; side: 'right' | 'left'; hostId: string }[]>();

  for (const tile of tiles) {
    const p = tile.popout;
    if (!p) continue;
    const h = popoutTabHeight(labelOf(tile));
    const host = p.hostId ? byId.get(p.hostId) : undefined;
    if (host && !host.popout) {
      const side = p.side ?? 'right';
      const x = side === 'right' ? host.x + host.w - POPOUT_TUCK : host.x - POPOUT_TAB_W + POPOUT_TUCK;
      const maxOffset = Math.max(0, host.h - h);
      const y = host.y + Math.max(0, Math.min(maxOffset, p.offset ?? 0));
      const key = `${host.id}:${side}`;
      const list = groups.get(key) ?? [];
      list.push({ tile, x, y, h, side, hostId: host.id });
      groups.set(key, list);
    } else {
      // Standalone, or the host no longer exists: sit at the tile's own position.
      out.push(makeLayout(tile, 'right', null, tile.x, tile.y, h));
    }
  }

  for (const list of groups.values()) {
    list.sort((a, b) => a.y - b.y || a.tile.id.localeCompare(b.tile.id));
    let prevBottom = -Infinity;
    for (const item of list) {
      let y = item.y;
      if (y < prevBottom + POPOUT_GAP) y = prevBottom + POPOUT_GAP;
      prevBottom = y + item.h;
      out.push(makeLayout(item.tile, item.side, item.hostId, item.x, y, item.h));
    }
  }
  return out;
}

/** Clamp a desired offset so the tab stays within the host's height. */
export function clampPopoutOffset(hostHeight: number, tabHeight: number, offset: number): number {
  return Math.max(0, Math.min(Math.max(0, hostHeight - tabHeight), Math.round(offset)));
}
