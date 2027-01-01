/**
 * Image tile sizing helpers. An image tile shows its picture fitted to the
 * tile at 100%; `imageScale` zooms the picture in or out from there, and the
 * alignment decides which side stays anchored while it grows.
 */
import type { Tile } from './types';

export const MIN_IMAGE_SCALE = 0.15;
export const MAX_IMAGE_SCALE = 4;
/** Size of the drag knob on the picture corner, in world px. */
export const IMAGE_HANDLE_SIZE = 18;

export type ImageAlign = 'left' | 'center' | 'right';

/** Images default to centred; `justify` has no meaning for a picture. */
export function imageAlignOf(textAlign: Tile['textAlign']): ImageAlign {
  return textAlign === 'left' || textAlign === 'right' ? textAlign : 'center';
}

/** Clamp a scale to the allowed range; 100% is stored as `undefined` (the default). */
export function normalizeImageScale(value: number): number | undefined {
  if (!Number.isFinite(value)) return undefined;
  const clamped = Math.max(MIN_IMAGE_SCALE, Math.min(MAX_IMAGE_SCALE, Math.round(value * 100) / 100));
  return clamped === 1 ? undefined : clamped;
}

/** Step the scale by a delta (e.g. the popover's −/+ buttons). */
export function stepImageScale(current: number | undefined, delta: number): number | undefined {
  return normalizeImageScale((current ?? 1) + delta);
}

/**
 * Where the resize knob sits inside the picture area. It hugs the corner that
 * moves outward as the picture grows: bottom-right for left/centre alignment,
 * bottom-left for right alignment (whose right edge is anchored). When the
 * picture is zoomed past the area the knob stays pinned to the visible edge.
 */
export function imageHandlePoint(stageW: number, stageH: number, picW: number, picH: number, align: ImageAlign, handleSize = IMAGE_HANDLE_SIZE, inset = 0): { x: number; y: number } {
  const left = align === 'left' ? 0 : align === 'right' ? stageW - picW : (stageW - picW) / 2;
  const top = (stageH - picH) / 2;
  const cornerX = align === 'right' ? Math.max(left, 0) : Math.min(left + picW, stageW);
  const cornerY = Math.min(top + picH, stageH);
  const maxX = Math.max(0, stageW - handleSize - inset);
  const maxY = Math.max(0, stageH - handleSize - inset);
  return {
    x: Math.max(0, Math.min(cornerX - handleSize / 2, maxX)),
    y: Math.max(0, Math.min(cornerY - handleSize / 2, maxY)),
  };
}

/**
 * Convert a pointer drag (world px) on the resize knob into a new scale.
 * `baseW`/`baseH` are the picture's fitted size at 100%.
 */
export function scaleFromDrag(startScale: number, dx: number, dy: number, baseW: number, baseH: number, align: ImageAlign): number | undefined {
  const vx = align === 'left' ? baseW : align === 'right' ? -baseW : baseW / 2;
  const vy = baseH / 2;
  const denom = vx * vx + vy * vy;
  if (!denom) return normalizeImageScale(startScale);
  return normalizeImageScale(startScale + (dx * vx + dy * vy) / denom);
}
