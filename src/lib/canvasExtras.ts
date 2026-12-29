/**
 * Canvas extras: geometry for tile groups (frames), connectors (arrows) and
 * the minimap. Pure functions so they can be unit-tested without a DOM.
 */
import type { ConnectorSide, Tile, TileConnector, TileGroup } from './types';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Padding between a group's tiles and its frame, in world pixels. */
export const GROUP_PAD = 22;
/** Extra space above the tiles for the group's title bar. */
export const GROUP_HEAD = 30;

/** Bounding box of a group's tiles, including padding and the title bar. */
export function groupBounds(tiles: Tile[], group: TileGroup): Box | null {
  const members = tiles.filter((t) => group.tileIds.includes(t.id));
  if (!members.length) return null;
  const minX = Math.min(...members.map((t) => t.x));
  const minY = Math.min(...members.map((t) => t.y));
  const maxX = Math.max(...members.map((t) => t.x + t.w));
  const maxY = Math.max(...members.map((t) => t.y + t.h));
  return {
    x: minX - GROUP_PAD,
    y: minY - GROUP_PAD - GROUP_HEAD,
    w: maxX - minX + GROUP_PAD * 2,
    h: maxY - minY + GROUP_PAD * 2 + GROUP_HEAD,
  };
}

/** Centre point of a side of a box. */
export function sidePoint(box: Box, side: ConnectorSide): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: box.x + box.w / 2, y: box.y };
    case 'bottom':
      return { x: box.x + box.w / 2, y: box.y + box.h };
    case 'left':
      return { x: box.x, y: box.y + box.h / 2 };
    default:
      return { x: box.x + box.w, y: box.y + box.h / 2 };
  }
}

/** Pick the sides two boxes face each other on, based on their centres. */
export function autoSides(from: Box, to: Box): { fromSide: ConnectorSide; toSide: ConnectorSide } {
  const fx = from.x + from.w / 2;
  const fy = from.y + from.h / 2;
  const tx = to.x + to.w / 2;
  const ty = to.y + to.h / 2;
  const dx = tx - fx;
  const dy = ty - fy;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { fromSide: 'right', toSide: 'left' } : { fromSide: 'left', toSide: 'right' };
  }
  return dy >= 0 ? { fromSide: 'bottom', toSide: 'top' } : { fromSide: 'top', toSide: 'bottom' };
}

export interface ConnectorGeometry {
  /** SVG path data for the arrow. */
  d: string;
  /** Start and end points in world coordinates. */
  start: { x: number; y: number };
  end: { x: number; y: number };
  /** Midpoint of the curve, where the label sits. */
  mid: { x: number; y: number };
  fromSide: ConnectorSide;
  toSide: ConnectorSide;
}

/** Cubic bezier arrow between two boxes. */
export function connectorGeometry(from: Box, to: Box, connector: Pick<TileConnector, 'fromSide' | 'toSide'> = {}): ConnectorGeometry {
  const auto = autoSides(from, to);
  const fromSide = connector.fromSide ?? auto.fromSide;
  const toSide = connector.toSide ?? auto.toSide;
  const start = sidePoint(from, fromSide);
  const end = sidePoint(to, toSide);
  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  // Control points pull away from each side so the curve leaves and arrives perpendicular.
  const pull = Math.max(36, Math.min(180, dist * 0.42));
  const c1 = offset(start, fromSide, pull);
  const c2 = offset(end, toSide, pull);
  const d = `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`;
  // Cubic bezier midpoint at t = 0.5.
  const mid = {
    x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
    y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
  };
  return { d, start, end, mid, fromSide, toSide };
}

function offset(p: { x: number; y: number }, side: ConnectorSide, amount: number): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: p.x, y: p.y - amount };
    case 'bottom':
      return { x: p.x, y: p.y + amount };
    case 'left':
      return { x: p.x - amount, y: p.y };
    default:
      return { x: p.x + amount, y: p.y };
  }
}

/** Bounding box of every tile on a page (null when the page is empty). */
export function contentBounds(tiles: Tile[]): Box | null {
  if (!tiles.length) return null;
  const minX = Math.min(...tiles.map((t) => t.x));
  const minY = Math.min(...tiles.map((t) => t.y));
  const maxX = Math.max(...tiles.map((t) => t.x + t.w));
  const maxY = Math.max(...tiles.map((t) => t.y + t.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export interface MinimapView {
  /** Scale factor from world units to minimap pixels. */
  scale: number;
  /** World-space origin shown at the minimap's top-left. */
  originX: number;
  originY: number;
  /** Size of the minimap canvas in pixels. */
  width: number;
  height: number;
}

/**
 * Fit the page content plus the current viewport into a minimap of the given
 * pixel size, with a small margin.
 */
export function minimapView(tiles: Tile[], viewport: Box, width: number, height: number, margin = 8): MinimapView {
  const content = contentBounds(tiles);
  const boxes = content ? [content, viewport] : [viewport];
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.w));
  const maxY = Math.max(...boxes.map((b) => b.y + b.h));
  const worldW = Math.max(1, maxX - minX);
  const worldH = Math.max(1, maxY - minY);
  const scale = Math.min((width - margin * 2) / worldW, (height - margin * 2) / worldH);
  // Centre the content in the minimap.
  const originX = minX - (width / scale - worldW) / 2;
  const originY = minY - (height / scale - worldH) / 2;
  return { scale, originX, originY, width, height };
}

/** Convert a world point to minimap pixels. */
export function worldToMinimap(view: MinimapView, x: number, y: number): { x: number; y: number } {
  return { x: (x - view.originX) * view.scale, y: (y - view.originY) * view.scale };
}

/** Convert a minimap pixel point back to world coordinates. */
export function minimapToWorld(view: MinimapView, x: number, y: number): { x: number; y: number } {
  return { x: x / view.scale + view.originX, y: y / view.scale + view.originY };
}

/** The world-space rectangle currently visible in a canvas viewport. */
export function viewportWorldRect(view: { x: number; y: number }, zoom: number, width: number, height: number): Box {
  return { x: -view.x / zoom, y: -view.y / zoom, w: width / zoom, h: height / zoom };
}
