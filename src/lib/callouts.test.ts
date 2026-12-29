import { describe, expect, it } from 'vitest';
import { BUILTIN_CALLOUTS, calloutIdFromName, calloutStyle, calloutTitleStyle, getCalloutDef, mergeCallouts, removeCallout, setCalloutRegistry, upsertCallout } from './callouts';

describe('callouts', () => {
  it('merges overrides over built-ins and appends new callouts', () => {
    const merged = mergeCallouts([
      { id: 'tip', name: 'High yield', style: { ...BUILTIN_CALLOUTS[1].style, bg: '#000000' } },
      { id: 'pearl', name: 'Key pearl', style: { ...BUILTIN_CALLOUTS[0].style, bg: '#fff7cc' } },
    ]);
    expect(merged.find((c) => c.id === 'tip')).toMatchObject({ name: 'High yield', style: { bg: '#000000', accentColor: '#0f9d8f' } });
    expect(merged.find((c) => c.id === 'pearl')).toMatchObject({ name: 'Key pearl', style: { bg: '#fff7cc' } });
    expect(merged.filter((c) => c.id === 'tip')).toHaveLength(1);
    expect(merged.length).toBe(BUILTIN_CALLOUTS.length + 1);
  });

  it('ignores malformed custom entries', () => {
    expect(mergeCallouts(undefined).length).toBe(BUILTIN_CALLOUTS.length);
    expect(mergeCallouts([{ id: '', name: 'x', style: {} as never }]).length).toBe(BUILTIN_CALLOUTS.length);
  });

  it('generates unique ids from names', () => {
    expect(calloutIdFromName('Key Pearl', [])).toBe('key-pearl');
    expect(calloutIdFromName('Key Pearl', ['key-pearl'])).toBe('key-pearl-2');
    expect(calloutIdFromName('  !!! ', [])).toBe('callout');
  });

  it('upserts and removes custom callouts', () => {
    const a = { id: 'pearl', name: 'Pearl', style: BUILTIN_CALLOUTS[0].style };
    const list = upsertCallout(undefined, a);
    expect(list).toEqual([a]);
    const updated = upsertCallout(list, { ...a, name: 'Pearl 2' });
    expect(updated).toEqual([{ ...a, name: 'Pearl 2' }]);
    expect(removeCallout(updated, 'pearl')).toEqual([]);
  });

  it('resolves callouts from the registry with a note fallback', () => {
    setCalloutRegistry([{ id: 'pearl', name: 'Pearl', style: { ...BUILTIN_CALLOUTS[0].style, bg: '#fff7cc' } }]);
    expect(getCalloutDef('pearl').name).toBe('Pearl');
    expect(getCalloutDef('PEARL').id).toBe('pearl');
    expect(getCalloutDef('unknown').id).toBe('note');
    setCalloutRegistry(undefined);
    expect(getCalloutDef('tip').id).toBe('tip');
  });

  it('builds inline styles for solid and gradient backgrounds', () => {
    const solid = calloutStyle({ bg: '#eef0ff', borderStyle: 'solid', borderColor: '#c7c9f5', borderWidth: 1, accentColor: '#5b5bd6', accentWidth: 4, radius: 9 });
    expect(solid).toMatchObject({ background: '#eef0ff', borderRadius: 9, border: '1px solid #c7c9f5', borderLeft: '4px solid #5b5bd6' });
    const grad = calloutStyle({ bg: '#fff', bg2: '#eef0ff', gradientAngle: 90, borderStyle: 'dashed', borderColor: '#000', borderWidth: 2, accentWidth: 0, radius: 4 });
    expect(grad).toMatchObject({ background: 'linear-gradient(90deg, #fff, #eef0ff)', border: '2px dashed #000', borderRadius: 4 });
    expect(grad.borderLeft).toBeUndefined();
    const none = calloutStyle({ bg: '#fff', borderStyle: 'none', borderColor: '#000', borderWidth: 1, radius: 0 });
    expect(none.border).toBe('none');
  });

  it('builds title styles', () => {
    expect(calloutTitleStyle({ bg: '#fff', borderStyle: 'solid', borderColor: '#000', borderWidth: 1, radius: 0, titleColor: '#f00', uppercaseTitle: true })).toMatchObject({ color: '#f00', textTransform: 'uppercase', fontWeight: 800 });
    expect(calloutTitleStyle({ bg: '#fff', borderStyle: 'solid', borderColor: '#000', borderWidth: 1, radius: 0, boldTitle: false })).toMatchObject({ fontWeight: 600, textTransform: 'none' });
  });
});
