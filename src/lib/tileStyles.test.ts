import { describe, expect, it } from 'vitest';
import { applyPresetPatch, describePreset, hasCustomStyle, presetFromTile, removePreset, styleFromTile, upsertPreset } from './tileStyles';
import type { Tile, TileStylePreset } from './types';

const tile: Tile = {
  id: 't1',
  type: 'note',
  x: 0,
  y: 0,
  w: 300,
  h: 200,
  headerStyle: 'tinted',
  bodyStyle: 'paper',
  tint: '#e0e7ff',
  dotColor: '#ff8800',
  borderStyle: 'dashed',
  borderColor: '#d1436a',
  borderWidth: 3,
  borderRadius: 4,
};

describe('styleFromTile', () => {
  it('captures only the appearance fields', () => {
    expect(styleFromTile(tile)).toEqual({
      headerStyle: 'tinted',
      bodyStyle: 'paper',
      tint: '#e0e7ff',
      dotColor: '#ff8800',
      borderStyle: 'dashed',
      borderColor: '#d1436a',
      borderWidth: 3,
      borderRadius: 4,
    });
  });

  it('detects tiles without custom appearance', () => {
    expect(hasCustomStyle(tile)).toBe(true);
    expect(hasCustomStyle({ id: 't2', type: 'note', x: 0, y: 0, w: 100, h: 100 })).toBe(false);
  });
});

describe('presetFromTile / applyPresetPatch', () => {
  it('round-trips a tile look through a preset', () => {
    const preset = presetFromTile(tile, 'Exam pearl', 's1');
    expect(preset.name).toBe('Exam pearl');
    const patch = applyPresetPatch(preset);
    expect(patch).toMatchObject({ headerStyle: 'tinted', bodyStyle: 'paper', tint: '#e0e7ff', dotColor: '#ff8800', borderStyle: 'dashed', borderColor: '#d1436a', borderWidth: 3, borderRadius: 4 });
  });

  it('clears options the preset does not define', () => {
    const plain: TileStylePreset = { id: 's2', name: 'Plain', style: { headerStyle: 'glass' } };
    const patch = applyPresetPatch(plain);
    expect(patch.headerStyle).toBe('glass');
    expect(patch.dotColor).toBeUndefined();
    expect(patch.borderStyle).toBeUndefined();
    expect('dotColor' in patch).toBe(true);
  });
});

describe('upsertPreset / removePreset', () => {
  it('adds, replaces and removes presets', () => {
    const a: TileStylePreset = { id: 'a', name: 'A', style: {} };
    const b: TileStylePreset = { id: 'b', name: 'B', style: {} };
    let list = upsertPreset(undefined, a);
    list = upsertPreset(list, b);
    expect(list.map((p) => p.id)).toEqual(['a', 'b']);
    list = upsertPreset(list, { ...a, name: 'A2' });
    expect(list.find((p) => p.id === 'a')!.name).toBe('A2');
    expect(removePreset(list, 'a').map((p) => p.id)).toEqual(['b']);
  });
});

describe('describePreset', () => {
  it('summarises the stored options', () => {
    expect(describePreset(presetFromTile(tile, 'x', 's'))).toContain('Header tinted');
    expect(describePreset({ id: 'e', name: 'Empty', style: {} })).toBe('Default look');
  });
});
