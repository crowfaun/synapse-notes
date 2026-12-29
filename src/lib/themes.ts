import type { AppearanceSettings, ThemeColorOverrides, ThemeId } from './types';

export interface ThemeDef {
  id: ThemeId;
  name: string;
  description: string;
  /** Accent used when the user has not picked a custom one. */
  accent: string;
  /** Preview swatches: [canvas, surface, accent, text]. */
  preview: [string, string, string, string];
}

export const THEMES: ThemeDef[] = [
  {
    id: 'default',
    name: 'Current',
    description: 'Clean, modern and airy. Soft glass tiles on a cool canvas.',
    accent: '#5b5bd6',
    preview: ['#eef0f6', '#ffffff', '#5b5bd6', '#1c2033'],
  },
  {
    id: 'retro',
    name: 'Retro',
    description: 'Pastel old-school desktop. Beveled windows, title-bar gradients and squared corners.',
    accent: '#3b6ea5',
    preview: ['#d9e4e8', '#f4f1e4', '#3b6ea5', '#2b2b3a'],
  },
];

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'default',
  accent: '',
  fontSize: 14,
  radius: null,
  density: 'comfortable',
  canvasDots: true,
};

/** Font stacks offered in the appearance settings. `value` is the CSS stack; '' means theme default. */
export interface FontOption {
  id: string;
  label: string;
  value: string;
  /** Short sample rendered in the picker. */
  sample: string;
}

export const UI_FONTS: FontOption[] = [
  { id: 'theme', label: 'Theme default', value: '', sample: 'Aa' },
  { id: 'inter', label: 'Inter', value: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif", sample: 'Aa' },
  { id: 'system', label: 'System UI', value: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", sample: 'Aa' },
  { id: 'humanist', label: 'Segoe UI', value: "'Segoe UI', 'Helvetica Neue', Arial, sans-serif", sample: 'Aa' },
  { id: 'georgia', label: 'Georgia', value: "Georgia, 'Times New Roman', serif", sample: 'Aa' },
  { id: 'palatino', label: 'Palatino', value: "'Palatino Linotype', 'Book Antiqua', Palatino, serif", sample: 'Aa' },
  { id: 'mono', label: 'Monospace', value: "'Cascadia Code', Consolas, 'Courier New', monospace", sample: 'Aa' },
];

export const NOTE_FONTS: FontOption[] = [
  { id: 'ui', label: 'Follow interface', value: '', sample: 'Aa' },
  { id: 'inter', label: 'Inter', value: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif", sample: 'Aa' },
  { id: 'georgia', label: 'Georgia', value: "Georgia, 'Times New Roman', serif", sample: 'Aa' },
  { id: 'palatino', label: 'Palatino', value: "'Palatino Linotype', 'Book Antiqua', Palatino, serif", sample: 'Aa' },
  { id: 'cambria', label: 'Cambria', value: "Cambria, 'Times New Roman', serif", sample: 'Aa' },
  { id: 'segoe', label: 'Segoe UI', value: "'Segoe UI', 'Helvetica Neue', Arial, sans-serif", sample: 'Aa' },
  { id: 'verdana', label: 'Verdana', value: "Verdana, Geneva, sans-serif", sample: 'Aa' },
  { id: 'comic', label: 'Comic Sans', value: "'Comic Sans MS', 'Segoe Print', cursive", sample: 'Aa' },
  { id: 'mono', label: 'Monospace', value: "'Cascadia Code', Consolas, 'Courier New', monospace", sample: 'Aa' },
];

export const MONO_FONTS: FontOption[] = [
  { id: 'theme', label: 'Theme default', value: '', sample: 'Aa' },
  { id: 'cascadia', label: 'Cascadia Code', value: "'Cascadia Code', Consolas, monospace", sample: 'Aa' },
  { id: 'consolas', label: 'Consolas', value: "Consolas, 'Courier New', monospace", sample: 'Aa' },
  { id: 'courier', label: 'Courier New', value: "'Courier New', Courier, monospace", sample: 'Aa' },
  { id: 'lucida', label: 'Lucida Console', value: "'Lucida Console', Monaco, monospace", sample: 'Aa' },
];

/** Colour aspects exposed in the appearance settings. */
export interface ColorAspect {
  key: keyof ThemeColorOverrides;
  label: string;
  /** CSS variable the override drives. */
  cssVar: string;
  /** Default value for the built-in themes, used for the picker's starting colour. */
  defaults: Record<ThemeId, string>;
}

export const COLOR_ASPECTS: ColorAspect[] = [
  { key: 'bg', label: 'App background', cssVar: '--bg', defaults: { default: '#f4f5f9', retro: '#d9e4e8' } },
  { key: 'canvas', label: 'Canvas', cssVar: '--canvas', defaults: { default: '#eef0f6', retro: '#c3d6dc' } },
  { key: 'surface', label: 'Tiles & panels', cssVar: '--bg-elev', defaults: { default: '#ffffff', retro: '#f4f1e4' } },
  { key: 'text', label: 'Text', cssVar: '--text', defaults: { default: '#1c2033', retro: '#2b2b3a' } },
  { key: 'border', label: 'Borders', cssVar: '--border', defaults: { default: '#e2e5ef', retro: '#8fa3ad' } },
  { key: 'teal', label: 'Teal tone', cssVar: '--teal', defaults: { default: '#0f9d8f', retro: '#2f8f86' } },
  { key: 'amber', label: 'Amber tone', cssVar: '--amber', defaults: { default: '#c47a12', retro: '#b07a1e' } },
  { key: 'rose', label: 'Rose tone', cssVar: '--rose', defaults: { default: '#d1436a', retro: '#b84a6a' } },
  { key: 'violet', label: 'Violet tone', cssVar: '--violet', defaults: { default: '#8b4fd8', retro: '#7a5aa8' } },
  { key: 'slate', label: 'Slate tone', cssVar: '--slate', defaults: { default: '#5b6478', retro: '#5b6478' } },
  { key: 'green', label: 'Green (success)', cssVar: '--green', defaults: { default: '#1f9d55', retro: '#2f8f55' } },
];

/** Look up a font option by its CSS stack; returns the theme-default option when unknown. */
export function fontOption(options: FontOption[], value: string | undefined): FontOption {
  return options.find((o) => o.value === (value ?? '')) ?? options[0];
}

export const FONT_SIZE_MIN = 12;
export const FONT_SIZE_MAX = 20;
export const RADIUS_MIN = 0;
export const RADIUS_MAX = 24;

/** Default and allowed widths (px) for the resizable sidebars. */
export const LEFT_WIDTH_DEFAULT = 248;
export const LEFT_WIDTH_MIN = 180;
export const LEFT_WIDTH_MAX = 520;
export const RIGHT_WIDTH_DEFAULT = 300;
export const RIGHT_WIDTH_MIN = 220;
export const RIGHT_WIDTH_MAX = 640;

/** Clamp a sidebar width to its allowed range; non-numeric input falls back to the default. */
export function clampSidebarWidth(n: number | undefined, min: number, max: number, fallback: number): number {
  if (n === undefined || n === null || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function getAppearance(raw: Partial<AppearanceSettings> | undefined): AppearanceSettings {
  return { ...DEFAULT_APPEARANCE, ...(raw ?? {}) };
}

export function themeDef(id: ThemeId | string | undefined): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export function clampFontSize(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_APPEARANCE.fontSize;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(n)));
}

export function clampRadius(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, Math.round(n)));
}

/** Normalise a hex colour to #rrggbb, or return null when invalid. */
export function normalizeHex(input: string): string | null {
  const s = input.trim();
  const m = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(s);
  if (!m) return null;
  let hex = m[1].toLowerCase();
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  return `#${hex}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex) ?? '#000000';
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Mix two hex colours. `weight` is the share of `a` (0..1). */
export function mixHex(a: string, b: string, weight: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return rgbToHex(ar * weight + br * (1 - weight), ag * weight + bg * (1 - weight), ab * weight + bb * (1 - weight));
}

/** Relative luminance (0 = black, 1 = white). */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastText(bg: string): string {
  return luminance(bg) > 0.55 ? '#1c2033' : '#ffffff';
}

export interface AppearanceVars {
  /** CSS custom properties to set on the root element. */
  vars: Record<string, string>;
  theme: ThemeId;
  density: AppearanceSettings['density'];
  canvasDots: boolean;
}

/**
 * Compute the CSS variables for the chosen appearance. Theme-specific defaults
 * live in CSS; this only emits the user's overrides.
 */
export function appearanceVars(raw: Partial<AppearanceSettings> | undefined): AppearanceVars {
  const a = getAppearance(raw);
  const theme = themeDef(a.theme);
  const vars: Record<string, string> = {};
  const accent = normalizeHex(a.accent);
  if (accent) {
    vars['--accent'] = accent;
    vars['--accent-strong'] = mixHex(accent, '#000000', 0.78);
    vars['--accent-soft'] = mixHex(accent, '#ffffff', 0.14);
    vars['--accent-contrast'] = contrastText(accent);
  } else {
    vars['--accent-contrast'] = contrastText(theme.accent);
  }
  vars['--note-font-size'] = `${clampFontSize(a.fontSize)}px`;
  if (a.radius !== null && a.radius !== undefined) {
    const r = clampRadius(a.radius);
    vars['--radius'] = `${r}px`;
    vars['--radius-sm'] = `${Math.max(0, r - 4)}px`;
    vars['--tile-radius'] = `${r}px`;
  }
  if (a.leftWidth !== undefined) {
    vars['--left-panel-w'] = `${clampSidebarWidth(a.leftWidth, LEFT_WIDTH_MIN, LEFT_WIDTH_MAX, LEFT_WIDTH_DEFAULT)}px`;
  }
  if (a.rightWidth !== undefined) {
    vars['--right-panel-w'] = `${clampSidebarWidth(a.rightWidth, RIGHT_WIDTH_MIN, RIGHT_WIDTH_MAX, RIGHT_WIDTH_DEFAULT)}px`;
  }
  if (a.uiFont) vars['--font'] = a.uiFont;
  if (a.noteFont) vars['--note-font'] = a.noteFont;
  if (a.monoFont) vars['--mono'] = a.monoFont;
  for (const aspect of COLOR_ASPECTS) {
    const hex = normalizeHex(a.colors?.[aspect.key] ?? '');
    if (!hex) continue;
    vars[aspect.cssVar] = hex;
    // Keep the matching soft tint in step with the overridden tone colour.
    if (aspect.key === 'teal' || aspect.key === 'amber' || aspect.key === 'rose' || aspect.key === 'violet' || aspect.key === 'slate') {
      vars[`${aspect.cssVar}-soft`] = mixHex(hex, '#ffffff', 0.14);
    }
  }
  return { vars, theme: theme.id, density: a.density, canvasDots: a.canvasDots };
}

/** Apply the appearance to a document root (browser only). */
export function applyAppearance(raw: Partial<AppearanceSettings> | undefined, root: HTMLElement): void {
  const { vars, theme, density, canvasDots } = appearanceVars(raw);
  root.dataset.theme = theme;
  root.dataset.density = density;
  root.dataset.canvasDots = canvasDots ? 'on' : 'off';
  // Sidebar widths are also set directly on the root while dragging; clear
  // them when the user resets to the default so the CSS fallback applies.
  for (const k of ['--left-panel-w', '--right-panel-w']) {
    if (!(k in vars)) root.style.removeProperty(k);
  }
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}
