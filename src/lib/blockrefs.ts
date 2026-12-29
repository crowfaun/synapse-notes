/**
 * Block references: embed the content of another page, a heading section or a
 * tile inline with `![[…]]` (the same syntax Obsidian uses for transclusion).
 *
 *   ![[Page]]              → the page's main note
 *   ![[Page#Heading]]      → the section under that heading
 *   ![[Page^tile]]         → the content of a tile on that page
 *   ![[^tile]]             → a tile on the current page
 *   ![[Page#Heading|alias]]→ alias is ignored for embeds (kept for compatibility)
 */
import type { Page, Tile } from './types';
import { normalizeTitle, slugify } from './wikilinks';

export interface BlockRef {
  /** Page title part (empty = the current page). */
  page: string;
  /** Heading part (after `#`), if any. */
  heading?: string;
  /** Tile part (after `^`), if any. */
  tile?: string;
}

/** Parse the inside of a `![[…]]` embed into its page, heading and tile parts. */
export function parseBlockRef(inner: string): BlockRef {
  const pipe = inner.indexOf('|');
  const target = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
  const hash = target.indexOf('#');
  const beforeHash = (hash === -1 ? target : target.slice(0, hash)).trim();
  let heading = hash === -1 ? undefined : target.slice(hash + 1).trim();
  let tile: string | undefined;
  const caret = heading !== undefined ? heading.indexOf('^') : beforeHash.indexOf('^');
  if (caret !== -1) {
    if (heading !== undefined) {
      tile = heading.slice(caret + 1).trim();
      heading = heading.slice(0, caret).trim();
    } else {
      tile = beforeHash.slice(caret + 1).trim();
    }
  }
  const page = caret !== -1 && heading === undefined ? beforeHash.slice(0, caret).trim() : beforeHash;
  return { page, heading: heading || undefined, tile: tile || undefined };
}

/** True when the embed target points at a heading or tile (a block reference) rather than a whole page. */
export function isBlockRef(inner: string): boolean {
  const ref = parseBlockRef(inner);
  return !!(ref.heading || ref.tile);
}

/** Find the page a block reference points at. An empty page part means the current page. */
export function resolveBlockRefPage(ref: BlockRef, pages: Page[], currentPageId?: string): Page | null {
  if (!ref.page) return pages.find((p) => p.id === currentPageId) ?? null;
  const key = normalizeTitle(ref.page);
  return pages.find((p) => normalizeTitle(p.title) === key) ?? null;
}

/** Find the tile a block reference points at (by id, then by title). */
export function resolveBlockRefTile(ref: BlockRef, page: Page): Tile | null {
  if (!ref.tile) return null;
  const needle = ref.tile.trim().toLowerCase();
  return page.tiles.find((t) => t.id.toLowerCase() === needle) ?? page.tiles.find((t) => (t.title ?? '').trim().toLowerCase() === needle) ?? null;
}

/**
 * Extract the markdown of the section under `heading` (up to the next heading
 * of the same or a higher level). Returns null when the heading isn't found.
 */
export function extractSection(markdown: string, heading: string): string | null {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const want = slugify(heading);
  let start = -1;
  let level = 0;
  let inCode = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    if (start === -1) {
      if (slugify(m[2]) === want || m[2].trim().toLowerCase() === heading.trim().toLowerCase()) {
        start = i + 1;
        level = m[1].length;
      }
    } else if (m[1].length <= level) {
      return lines.slice(start, i).join('\n').trim();
    }
  }
  if (start === -1) return null;
  return lines.slice(start).join('\n').trim();
}

/** The markdown a tile contributes when embedded. */
export function tileEmbedMarkdown(tile: Tile): string {
  if (tile.type === 'note' || tile.type === 'callout') return tile.content ?? '';
  if (tile.type === 'checklist') return (tile.items ?? []).map((i) => `- [${i.done ? 'x' : ' '}] ${i.text}`).join('\n');
  if (tile.type === 'link') return `[${tile.label ?? tile.url ?? 'Link'}](${tile.url ?? ''})`;
  if (tile.type === 'image' && tile.src) return `![${tile.caption ?? 'Image'}](${tile.src})`;
  return tile.content ?? tile.title ?? '';
}

export interface ResolvedEmbed {
  /** Markdown to render inline. */
  markdown: string;
  /** Title of the page the content came from. */
  pageTitle: string;
  /** Heading or tile title the embed points at, if any. */
  label?: string;
  /** The page the content came from. */
  pageId: string;
}

/**
 * Resolve a block reference to the markdown it should embed. Returns null when
 * the page, heading or tile can't be found.
 */
export function resolveEmbed(ref: BlockRef, pages: Page[], currentPageId?: string): ResolvedEmbed | null {
  const page = resolveBlockRefPage(ref, pages, currentPageId);
  if (!page) return null;
  if (ref.tile) {
    const tile = resolveBlockRefTile(ref, page);
    if (!tile) return null;
    return { markdown: tileEmbedMarkdown(tile), pageTitle: page.title, label: tile.title ?? tile.id, pageId: page.id };
  }
  const main = page.tiles.find((t) => t.id === 'main') ?? page.tiles[0];
  const body = main?.content ?? '';
  if (ref.heading) {
    const section = extractSection(body, ref.heading);
    if (section === null) return null;
    return { markdown: section, pageTitle: page.title, label: ref.heading, pageId: page.id };
  }
  return { markdown: body, pageTitle: page.title, pageId: page.id };
}

/** Every block reference in a markdown string (embeds that point at a heading or tile). */
export function listBlockRefs(markdown: string): BlockRef[] {
  const out: BlockRef[] = [];
  for (const m of markdown.matchAll(/!\[\[([^\[\]\n]+?)\]\]/g)) {
    const ref = parseBlockRef(m[1]);
    if (ref.heading || ref.tile) out.push(ref);
  }
  return out;
}
