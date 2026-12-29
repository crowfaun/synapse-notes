/**
 * Callout definitions for `> [!type]` blocks.
 *
 * Built-in callouts (note, tip, warning, …) ship with a default style. Users
 * can override any built-in's style or add new callouts; those customisations
 * are stored in `Settings.callouts` and merged over the built-ins here.
 */
import type React from 'react';

export type CalloutBorderStyle = 'solid' | 'dashed' | 'dotted' | 'none';

export interface CalloutStyle {
  /** Background colour (solid), or the first gradient stop when `bg2` is set. */
  bg: string;
  /** Second gradient stop. When set the background is a linear gradient. */
  bg2?: string;
  /** Gradient angle in degrees (default 135). */
  gradientAngle?: number;
  /** Body text colour. */
  textColor?: string;
  /** Title colour. */
  titleColor?: string;
  borderStyle: CalloutBorderStyle;
  borderColor: string;
  /** Border width in px (all sides). */
  borderWidth: number;
  /** Left accent bar colour. */
  accentColor?: string;
  /** Left accent bar width in px (0 hides it). */
  accentWidth?: number;
  /** Corner radius in px. */
  radius: number;
  /** Bold title (default true). */
  boldTitle?: boolean;
  /** Uppercase title. */
  uppercaseTitle?: boolean;
  /** Optional emoji / glyph shown before the title. */
  icon?: string;
}

export interface CalloutDef {
  /** Token used in `> [!id]`. */
  id: string;
  /** Display name. */
  name: string;
  style: CalloutStyle;
}

const base = (bg: string, accent: string, border: string): CalloutStyle => ({
  bg,
  borderStyle: 'solid',
  borderColor: border,
  borderWidth: 1,
  accentColor: accent,
  accentWidth: 4,
  radius: 9,
  boldTitle: true,
});

export const BUILTIN_CALLOUTS: CalloutDef[] = [
  { id: 'note', name: 'Note', style: base('#eef0ff', '#5b5bd6', '#c7c9f5') },
  { id: 'tip', name: 'Tip', style: base('#e6f7f5', '#0f9d8f', '#a7e3dc') },
  { id: 'warning', name: 'Warning', style: base('#fff6e6', '#c47a12', '#f5d9a8') },
  { id: 'danger', name: 'Danger', style: base('#ffeef2', '#d1436a', '#f7bccb') },
  { id: 'info', name: 'Info', style: base('#e8f3ff', '#2f7fd6', '#b3d4f7') },
  { id: 'example', name: 'Example', style: base('#f3e8ff', '#8b4fd8', '#d9bdf7') },
  { id: 'question', name: 'Question', style: base('#fff3e0', '#e07b1a', '#f7d3a3') },
  { id: 'success', name: 'Success', style: base('#e8f8ee', '#1f9d55', '#a9e2bf') },
  { id: 'failure', name: 'Failure', style: base('#ffecec', '#d64545', '#f5b8b8') },
  { id: 'quote', name: 'Quote', style: base('#f1f5f9', '#64748b', '#cbd5e1') },
  { id: 'abstract', name: 'Abstract', style: base('#e6f7f5', '#0f9d8f', '#a7e3dc') },
  { id: 'todo', name: 'Todo', style: base('#e8f3ff', '#2f7fd6', '#b3d4f7') },
];

const BUILTIN_IDS = new Set(BUILTIN_CALLOUTS.map((c) => c.id));

/** Merge user customisations over the built-ins. Overrides keep their position; new callouts are appended. */
export function mergeCallouts(custom: CalloutDef[] | undefined): CalloutDef[] {
  const list = Array.isArray(custom) ? custom.filter((c) => c && typeof c.id === 'string' && c.id.trim()) : [];
  const byId = new Map(list.map((c) => [c.id, c]));
  const out: CalloutDef[] = BUILTIN_CALLOUTS.map((b) => {
    const o = byId.get(b.id);
    return o ? { id: b.id, name: o.name || b.name, style: { ...b.style, ...o.style } } : b;
  });
  for (const c of list) if (!BUILTIN_IDS.has(c.id)) out.push({ id: c.id, name: c.name || c.id, style: { ...c.style } });
  return out;
}

/** True when the callout id is one of the built-ins. */
export function isBuiltinCallout(id: string): boolean {
  return BUILTIN_IDS.has(id);
}

/** Turn a display name into a valid callout token, e.g. "Key Pearl" → "key-pearl". */
export function calloutIdFromName(name: string, existing: string[]): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'callout';
  let id = slug;
  let n = 2;
  while (existing.includes(id)) id = `${slug}-${n++}`;
  return id;
}

/** Add or replace a callout in the custom list. */
export function upsertCallout(custom: CalloutDef[] | undefined, def: CalloutDef): CalloutDef[] {
  const list = Array.isArray(custom) ? [...custom] : [];
  const i = list.findIndex((c) => c.id === def.id);
  if (i >= 0) list[i] = def;
  else list.push(def);
  return list;
}

/** Remove a callout from the custom list (resets a built-in to its default). */
export function removeCallout(custom: CalloutDef[] | undefined, id: string): CalloutDef[] {
  return (Array.isArray(custom) ? custom : []).filter((c) => c.id !== id);
}

// ---------------------------------------------------------------------------
// Registry used by the Markdown renderer
// ---------------------------------------------------------------------------
let registry: CalloutDef[] = BUILTIN_CALLOUTS;

/** Called by the store whenever settings change. */
export function setCalloutRegistry(custom: CalloutDef[] | undefined): void {
  registry = mergeCallouts(custom);
}

/** All callouts currently available (built-ins + custom). */
export function allCallouts(): CalloutDef[] {
  return registry;
}

/** Resolve a `[!type]` token to its definition; unknown types fall back to `note`. */
export function getCalloutDef(id: string): CalloutDef {
  const key = (id || 'note').toLowerCase();
  return registry.find((c) => c.id === key) ?? registry.find((c) => c.id === 'note') ?? BUILTIN_CALLOUTS[0];
}

/** Inline CSS for a callout container. */
export function calloutStyle(style: CalloutStyle): React.CSSProperties {
  const angle = style.gradientAngle ?? 135;
  const background = style.bg2 ? `linear-gradient(${angle}deg, ${style.bg}, ${style.bg2})` : style.bg;
  const out: React.CSSProperties = {
    background,
    borderRadius: style.radius,
    border: style.borderStyle === 'none' ? 'none' : `${style.borderWidth}px ${style.borderStyle} ${style.borderColor}`,
  };
  if (style.textColor) out.color = style.textColor;
  if (style.accentColor && (style.accentWidth ?? 0) > 0) out.borderLeft = `${style.accentWidth}px solid ${style.accentColor}`;
  return out;
}

/** Inline CSS for a callout title. */
export function calloutTitleStyle(style: CalloutStyle): React.CSSProperties {
  const out: React.CSSProperties = {
    fontWeight: style.boldTitle === false ? 600 : 800,
    textTransform: style.uppercaseTitle ? 'uppercase' : 'none',
    letterSpacing: style.uppercaseTitle ? '0.04em' : undefined,
  };
  if (style.titleColor) out.color = style.titleColor;
  return out;
}
