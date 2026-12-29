import { describe, expect, it } from 'vitest';
import { COLOR_ASPECTS, MONO_FONTS, NOTE_FONTS, UI_FONTS, appearanceVars, clampFontSize, clampRadius, clampSidebarWidth, contrastText, fontOption, getAppearance, mixHex, normalizeHex, themeDef } from './themes';

describe('themes', () => {
  it('normalises hex colours', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc');
    expect(normalizeHex('5b5bd6')).toBe('#5b5bd6');
    expect(normalizeHex('nope')).toBeNull();
  });

  it('mixes and contrasts colours', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(contrastText('#ffffff')).toBe('#1c2033');
    expect(contrastText('#111111')).toBe('#ffffff');
  });

  it('clamps font size and radius', () => {
    expect(clampFontSize(2)).toBe(12);
    expect(clampFontSize(99)).toBe(20);
    expect(clampRadius(-4)).toBe(0);
    expect(clampRadius(100)).toBe(24);
  });

  it('falls back to the default theme', () => {
    expect(themeDef('retro').id).toBe('retro');
    expect(themeDef('missing').id).toBe('default');
    expect(getAppearance(undefined).theme).toBe('default');
  });

  it('emits overrides only when set', () => {
    const plain = appearanceVars(undefined);
    expect(plain.theme).toBe('default');
    expect(plain.vars['--accent']).toBeUndefined();
    expect(plain.vars['--note-font-size']).toBe('14px');
    expect(plain.vars['--radius']).toBeUndefined();

    const custom = appearanceVars({ theme: 'retro', accent: '#d1436a', fontSize: 18, radius: 4, density: 'compact', canvasDots: false });
    expect(custom.theme).toBe('retro');
    expect(custom.density).toBe('compact');
    expect(custom.canvasDots).toBe(false);
    expect(custom.vars['--accent']).toBe('#d1436a');
    expect(custom.vars['--note-font-size']).toBe('18px');
    expect(custom.vars['--radius']).toBe('4px');
    expect(custom.vars['--tile-radius']).toBe('4px');
  });

  it('clamps sidebar widths and emits them as CSS variables', () => {
    expect(clampSidebarWidth(undefined, 180, 520, 248)).toBe(248);
    expect(clampSidebarWidth(100, 180, 520, 248)).toBe(180);
    expect(clampSidebarWidth(9999, 180, 520, 248)).toBe(520);
    expect(clampSidebarWidth(300.6, 180, 520, 248)).toBe(301);

    const plain = appearanceVars(undefined);
    expect(plain.vars['--left-panel-w']).toBeUndefined();
    expect(plain.vars['--right-panel-w']).toBeUndefined();

    const sized = appearanceVars({ leftWidth: 320, rightWidth: 420 });
    expect(sized.vars['--left-panel-w']).toBe('320px');
    expect(sized.vars['--right-panel-w']).toBe('420px');

    const clamped = appearanceVars({ leftWidth: 10, rightWidth: 5000 });
    expect(clamped.vars['--left-panel-w']).toBe('180px');
    expect(clamped.vars['--right-panel-w']).toBe('640px');
  });

  it('emits font overrides only when set', () => {
    const plain = appearanceVars(undefined);
    expect(plain.vars['--font']).toBeUndefined();
    expect(plain.vars['--note-font']).toBeUndefined();
    expect(plain.vars['--mono']).toBeUndefined();

    const georgia = NOTE_FONTS.find((f) => f.id === 'georgia')!;
    const custom = appearanceVars({ uiFont: UI_FONTS[2].value, noteFont: georgia.value, monoFont: MONO_FONTS[2].value });
    expect(custom.vars['--font']).toBe(UI_FONTS[2].value);
    expect(custom.vars['--note-font']).toBe(georgia.value);
    expect(custom.vars['--mono']).toBe(MONO_FONTS[2].value);
  });

  it('resolves font options by stack with a fallback', () => {
    expect(fontOption(NOTE_FONTS, undefined).id).toBe('ui');
    expect(fontOption(NOTE_FONTS, NOTE_FONTS[3].value).id).toBe('palatino');
    expect(fontOption(NOTE_FONTS, 'not-a-font').id).toBe('ui');
  });

  it('emits colour aspect overrides and matching soft tints', () => {
    const plain = appearanceVars(undefined);
    for (const aspect of COLOR_ASPECTS) expect(plain.vars[aspect.cssVar]).toBeUndefined();

    const custom = appearanceVars({ colors: { bg: '#101018', canvas: '#0c0c12', surface: '#1a1a24', text: '#f0f0f5', border: '#333344', teal: '#22c1a8', green: '#33cc66' } });
    expect(custom.vars['--bg']).toBe('#101018');
    expect(custom.vars['--canvas']).toBe('#0c0c12');
    expect(custom.vars['--bg-elev']).toBe('#1a1a24');
    expect(custom.vars['--text']).toBe('#f0f0f5');
    expect(custom.vars['--border']).toBe('#333344');
    expect(custom.vars['--teal']).toBe('#22c1a8');
    expect(custom.vars['--teal-soft']).toBe(mixHex('#22c1a8', '#ffffff', 0.14));
    expect(custom.vars['--green']).toBe('#33cc66');
    expect(custom.vars['--green-soft']).toBeUndefined();
    expect(custom.vars['--bg-soft']).toBeUndefined();
  });

  it('ignores invalid colour overrides', () => {
    const custom = appearanceVars({ colors: { bg: 'nope', teal: '#abc' } });
    expect(custom.vars['--bg']).toBeUndefined();
    expect(custom.vars['--teal']).toBe('#aabbcc');
  });
});
