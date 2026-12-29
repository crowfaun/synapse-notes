/**
 * Saved tile appearance presets. A preset captures the appearance fields of a
 * tile (header/body style, tint, dot colour, border) so the same look can be
 * applied to other tiles with one click.
 */
import type { Tile, TileStyleOptions, TileStylePreset } from './types';

const STYLE_KEYS: (keyof TileStyleOptions)[] = ['headerStyle', 'bodyStyle', 'tint', 'accent', 'dotColor', 'borderStyle', 'borderColor', 'borderWidth', 'borderRadius'];

/** Extract the appearance options currently set on a tile. */
export function styleFromTile(tile: Tile): TileStyleOptions {
  const out: TileStyleOptions = {};
  for (const key of STYLE_KEYS) {
    const value = (tile as unknown as Record<string, unknown>)[key];
    if (value !== undefined) (out as Record<string, unknown>)[key] = value;
  }
  return out;
}

/** True when the tile has any custom appearance worth saving. */
export function hasCustomStyle(tile: Tile): boolean {
  return STYLE_KEYS.some((key) => (tile as unknown as Record<string, unknown>)[key] !== undefined);
}

/** Build a new preset from a tile's current appearance. */
export function presetFromTile(tile: Tile, name: string, id: string): TileStylePreset {
  return { id, name: name.trim() || 'Untitled style', style: styleFromTile(tile) };
}

/** The patch that applies a preset to a tile, clearing any options the preset doesn't set. */
export function applyPresetPatch(preset: TileStylePreset): Partial<Tile> {
  const patch: Record<string, unknown> = {};
  for (const key of STYLE_KEYS) patch[key] = preset.style[key];
  return patch as Partial<Tile>;
}

/** Add or replace a preset by id. */
export function upsertPreset(list: TileStylePreset[] | undefined, preset: TileStylePreset): TileStylePreset[] {
  const arr = Array.isArray(list) ? [...list] : [];
  const i = arr.findIndex((p) => p.id === preset.id);
  if (i >= 0) arr[i] = preset;
  else arr.push(preset);
  return arr;
}

/** Remove a preset by id. */
export function removePreset(list: TileStylePreset[] | undefined, id: string): TileStylePreset[] {
  return (Array.isArray(list) ? list : []).filter((p) => p.id !== id);
}

/** Short human summary of what a preset contains, e.g. "Glass · Tinted · dashed border". */
export function describePreset(preset: TileStylePreset): string {
  const s = preset.style;
  const parts: string[] = [];
  if (s.headerStyle) parts.push(`Header ${s.headerStyle}`);
  if (s.bodyStyle) parts.push(`Body ${s.bodyStyle}`);
  if (s.tint) parts.push('Tint');
  if (s.dotColor || s.accent) parts.push('Dot');
  if (s.borderStyle || s.borderColor || s.borderWidth !== undefined) parts.push(`${s.borderStyle ?? 'solid'} border`);
  if (s.borderRadius !== undefined) parts.push(`${s.borderRadius}px radius`);
  return parts.join(' · ') || 'Default look';
}
