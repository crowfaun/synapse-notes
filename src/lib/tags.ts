import type { CSSProperties } from 'react';
import type { Page, Settings, Workspace } from './types';
import { uid } from './id';

/** A named, colour-coded set of tags shown as one section in the Tags panel. */
export interface TagGroup {
  id: string;
  name: string;
  /** Hex colour used by tags in this group that have no colour of their own. */
  color: string;
  /** Normalised tag names that belong to this group (ordered). */
  tags: string[];
  /** Hide the group's tag list in the sidebar. */
  collapsed?: boolean;
}

/** Per-tag preferences. Anything not listed falls back to group colour, then default teal. */
export interface TagMeta {
  /** Overrides the group colour. */
  color?: string;
  /** Short description shown as a tooltip. */
  description?: string;
  /** Don't show this tag in the sidebar's pinned row unless it is used. */
  hidden?: boolean;
}

export interface TagSettings {
  groups: TagGroup[];
  /** One colour per tag name. */
  colors: Record<string, string>;
  /** Free-text notes per tag name. */
  notes: Record<string, string>;
}

export const DEFAULT_TAG_SETTINGS: TagSettings = { groups: [], colors: {}, notes: {} };

export const DEFAULT_TAG_COLOR = '#0f9d8f';

/** A palette that reads well as both a soft pill background and a strong accent. */
export const TAG_COLOR_PRESETS = [
  '#0f9d8f',
  '#2f7fd6',
  '#5b5bd6',
  '#8b4fd8',
  '#d1436a',
  '#c2410c',
  '#c47a12',
  '#b58900',
  '#1f9d55',
  '#0e7490',
  '#64748b',
  '#475569',
];

/** Normalise a tag the way the editors store it: lower-case, no leading '#', trimmed. */
export function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#+/, '').toLowerCase();
}

/** Fill defaults for older workspaces that predate tag settings. */
export function getTagSettings(raw: TagSettings | undefined): TagSettings {
  return {
    groups: raw?.groups ?? [],
    colors: raw?.colors ?? {},
    notes: raw?.notes ?? {},
  };
}

export function tagSettingsOf(settings: Settings | undefined): TagSettings {
  return getTagSettings(settings?.tags);
}

/** The group that owns a tag, if any. First match wins. */
export function groupForTag(tags: TagSettings, tag: string): TagGroup | undefined {
  return tags.groups.find((g) => g.tags.includes(tag));
}

/** Resolve the colour for a tag: own colour → group colour → default. */
export function tagColor(tags: TagSettings, tag: string): string {
  return tags.colors[tag] ?? groupForTag(tags, tag)?.color ?? DEFAULT_TAG_COLOR;
}

/** Whether the colour was chosen explicitly for this tag (rather than inherited). */
export function hasOwnColor(tags: TagSettings, tag: string): boolean {
  return !!tags.colors[tag];
}

/** Inline style providing `--tag` for `color-mix()`-based pills. */
export function tagStyle(color: string): CSSProperties {
  return { ['--tag' as string]: color } as CSSProperties;
}

export interface TagUse {
  tag: string;
  /** Pages carrying the tag (page tag or on any tile) — counted once per page. */
  count: number;
}

/** Every tag in use with a count of pages carrying it, most-used first. */
export function collectTags(pages: Page[]): TagUse[] {
  const counts = new Map<string, number>();
  for (const p of pages) {
    const tags = new Set<string>();
    for (const t of p.tags ?? []) {
      const n = normalizeTag(t);
      if (n) tags.add(n);
    }
    for (const tile of p.tiles) for (const t of tile.tags ?? []) {
      const n = normalizeTag(t);
      if (n) tags.add(n);
    }
    for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export interface GroupedTags {
  /** Groups in order, each with the tags that are both assigned and in use. */
  groups: { group: TagGroup; tags: TagUse[] }[];
  /** In-use tags that are not in any group. */
  ungrouped: TagUse[];
}

/** Split the in-use tags into configured groups and the leftovers. */
export function groupTags(tags: TagSettings, used: TagUse[]): GroupedTags {
  const byTag = new Map(used.map((u) => [u.tag, u]));
  const seen = new Set<string>();
  const groups = tags.groups.map((group) => {
    const members: TagUse[] = [];
    for (const t of group.tags) {
      const use = byTag.get(t);
      if (use && !seen.has(t)) {
        seen.add(t);
        members.push(use);
      }
    }
    members.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
    return { group, tags: members };
  });
  const ungrouped = used.filter((u) => !seen.has(u.tag));
  return { groups, ungrouped };
}

/** Pages that carry a tag (on the page itself or on any tile). */
export function pagesWithTag(pages: Page[], tag: string): Page[] {
  return pages.filter((p) => p.tags.includes(tag) || p.tiles.some((t) => t.tags?.includes(tag)));
}

/** Pages where the tag is only on tiles and not on the page itself. */
export function tileOnlyPages(pages: Page[], tag: string): Page[] {
  return pages.filter((p) => !p.tags.includes(tag) && p.tiles.some((t) => t.tags?.includes(tag)));
}

export function createTagGroup(name: string, existing: TagGroup[], color = '#2f7fd6'): TagGroup {
  const base = name.trim() || 'New group';
  const id = uid('tg');
  return { id: existing.some((g) => g.id === id) ? `${id}-${existing.length}` : id, name: base, color, tags: [] };
}

/** Most-used colour not yet assigned to a group, so new groups look distinct. */
export function nextGroupColor(groups: TagGroup[]): string {
  const used = new Set(groups.map((g) => g.color.toLowerCase()));
  return TAG_COLOR_PRESETS.find((c) => !used.has(c)) ?? TAG_COLOR_PRESETS[groups.length % TAG_COLOR_PRESETS.length];
}

/** Add a tag to a group, removing it from any other group first. */
export function addTagToGroup(tags: TagSettings, groupId: string, rawTag: string): TagSettings {
  const tag = normalizeTag(rawTag);
  if (!tag) return tags;
  return {
    ...tags,
    groups: tags.groups.map((g) => {
      const without = g.tags.filter((t) => t !== tag);
      return g.id === groupId ? { ...g, tags: [...without, tag] } : without.length === g.tags.length ? g : { ...g, tags: without };
    }),
  };
}

/** Remove a tag from whichever group holds it. */
export function removeTagFromGroups(tags: TagSettings, rawTag: string): TagSettings {
  const tag = normalizeTag(rawTag);
  const has = tags.groups.some((g) => g.tags.includes(tag));
  if (!has) return tags;
  return { ...tags, groups: tags.groups.map((g) => (g.tags.includes(tag) ? { ...g, tags: g.tags.filter((t) => t !== tag) } : g)) };
}

/** Set or clear a tag's own colour. Clearing falls back to group/default. */
export function setTagColor(tags: TagSettings, rawTag: string, color: string | null): TagSettings {
  const tag = normalizeTag(rawTag);
  if (!tag) return tags;
  const colors = { ...tags.colors };
  if (color) colors[tag] = color;
  else delete colors[tag];
  return { ...tags, colors };
}

export function setTagNote(tags: TagSettings, rawTag: string, note: string): TagSettings {
  const tag = normalizeTag(rawTag);
  if (!tag) return tags;
  const notes = { ...tags.notes };
  if (note.trim()) notes[tag] = note.trim();
  else delete notes[tag];
  return { ...tags, notes };
}

/** Drop all metadata for a tag when it is renamed away or deleted. */
export function forgetTag(tags: TagSettings, rawTag: string): TagSettings {
  const tag = normalizeTag(rawTag);
  const colors = { ...tags.colors };
  const notes = { ...tags.notes };
  delete colors[tag];
  delete notes[tag];
  return {
    groups: tags.groups.map((g) => (g.tags.includes(tag) ? { ...g, tags: g.tags.filter((t) => t !== tag) } : g)),
    colors,
    notes,
  };
}

export interface RenameResult {
  ws: Workspace;
  /** Tags that were changed or merged, for reporting. */
  changed: number;
  settings: TagSettings;
}

/**
 * Rename a tag everywhere: page tags, tile tags, colours, notes and group membership.
 * Renaming onto an existing tag merges the two (duplicates collapse).
 */
export function renameTagInWorkspace(ws: Workspace, fromRaw: string, toRaw: string): RenameResult {
  const from = normalizeTag(fromRaw);
  const to = normalizeTag(toRaw);
  const current = tagSettingsOf(ws.settings);
  if (!from || !to || from === to) return { ws, changed: 0, settings: current };

  let changed = 0;
  const swap = (list: string[]): string[] => {
    if (!list.includes(from)) return list;
    changed++;
    const out: string[] = [];
    for (const t of list) {
      const next = t === from ? to : t;
      if (!out.includes(next)) out.push(next);
    }
    return out;
  };

  const pages = ws.pages.map((p) => {
    const tags = swap(p.tags ?? []);
    let tiles = p.tiles;
    let tilesChanged = false;
    for (const t of p.tiles) {
      if (t.tags?.includes(from)) {
        tilesChanged = true;
        break;
      }
    }
    if (tilesChanged) {
      tiles = p.tiles.map((t) => {
        if (!t.tags?.includes(from)) return t;
        changed++;
        const out: string[] = [];
        for (const x of t.tags) {
          const next = x === from ? to : x;
          if (!out.includes(next)) out.push(next);
        }
        return { ...t, tags: out };
      });
    }
    if (tags === (p.tags ?? []) && !tilesChanged) return p;
    return { ...p, tags, tiles };
  });

  let settings = current;
  // Merge metadata from the old name onto the new one (new name wins on conflict).
  const colors = { ...current.colors };
  if (colors[from] && !colors[to]) colors[to] = colors[from];
  delete colors[from];
  const notes = { ...current.notes };
  if (notes[from] && !notes[to]) notes[to] = notes[from];
  delete notes[from];
  // If the target name already lives in a group, it stays there; otherwise the old name's slot is taken over.
  let targetPlaced = current.groups.some((g) => g.tags.includes(to));
  const groups = current.groups.map((g) => {
    if (!g.tags.includes(from)) return g;
    if (targetPlaced) return { ...g, tags: g.tags.filter((t) => t !== from) };
    targetPlaced = true;
    return { ...g, tags: g.tags.map((t) => (t === from ? to : t)) };
  });
  settings = { groups, colors, notes };

  const nextWs: Workspace = { ...ws, pages, settings: { ...(ws.settings ?? ({} as Settings)), tags: settings } };
  return { ws: nextWs, changed, settings };
}

/** Delete a tag everywhere in the workspace and forget its metadata. */
export function deleteTagInWorkspace(ws: Workspace, rawTag: string): Workspace {
  const tag = normalizeTag(rawTag);
  if (!tag) return ws;
  const pages = ws.pages.map((p) => {
    const hadPage = p.tags.includes(tag);
    let tilesChanged = false;
    for (const t of p.tiles) {
      if (t.tags?.includes(tag)) {
        tilesChanged = true;
        break;
      }
    }
    if (!hadPage && !tilesChanged) return p;
    return {
      ...p,
      tags: hadPage ? p.tags.filter((t) => t !== tag) : p.tags,
      tiles: tilesChanged ? p.tiles.map((t) => (t.tags?.includes(tag) ? { ...t, tags: t.tags.filter((x) => x !== tag) } : t)) : p.tiles,
    };
  });
  const settings = forgetTag(tagSettingsOf(ws.settings), tag);
  return { ...ws, pages, settings: { ...(ws.settings ?? ({} as Settings)), tags: settings } };
}

/** Candidate tags for autocomplete: in-use tags + any configured ones, minus what's already applied. */
export function tagSuggestions(used: TagUse[], tags: TagSettings, exclude: string[], draft: string, limit = 6): string[] {
  const excludeSet = new Set(exclude);
  const q = normalizeTag(draft);
  const pool = new Set<string>(used.map((u) => u.tag));
  for (const g of tags.groups) for (const t of g.tags) pool.add(t);
  const ranked = [...pool]
    .filter((t) => !excludeSet.has(t))
    .map((t) => {
      const use = used.find((u) => u.tag === t);
      return { t, count: use?.count ?? 0 };
    })
    .filter(({ t }) => !q || t.includes(q))
    .sort((a, b) => {
      // Prefix matches first, then most-used, then alphabetical.
      const ap = a.t.startsWith(q) ? 0 : 1;
      const bp = b.t.startsWith(q) ? 0 : 1;
      return ap - bp || b.count - a.count || a.t.localeCompare(b.t);
    });
  return ranked.slice(0, limit).map((r) => r.t);
}

/** "cardiology" → "Cardiology", "high-yield" → "High-yield"; for default group names. */
export function titleCaseTag(tag: string): string {
  return tag.charAt(0).toUpperCase() + tag.slice(1);
}
