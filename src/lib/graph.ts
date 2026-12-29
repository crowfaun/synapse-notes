import type { Backlink, GraphEdge, GraphNode, Page, Tile } from './types';
import { linkSnippet, linkedTitles, normalizeTitle, parseWikiLinks, renameWikiLinks, resolveLink } from './wikilinks';

/** All markdown that belongs to a page: every note and callout tile. */
export function pageMarkdown(page: Page): string[] {
  const parts: string[] = [];
  for (const t of page.tiles) {
    if ((t.type === 'note' || t.type === 'callout') && t.content) parts.push(t.content);
  }
  return parts;
}

/** Titles linked from anywhere on a page (deduplicated, original casing). */
export function outgoingTitles(page: Page): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const md of pageMarkdown(page)) {
    for (const title of linkedTitles(md)) {
      const key = normalizeTitle(title);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(title);
    }
  }
  return out;
}

/** Pages that link to `pageId`, with a snippet of context. */
export function backlinksFor(pageId: string, pages: Page[]): Backlink[] {
  const target = pages.find((p) => p.id === pageId);
  if (!target) return [];
  const key = normalizeTitle(target.title);
  const out: Backlink[] = [];
  for (const p of pages) {
    if (p.id === pageId) continue;
    for (const md of pageMarkdown(p)) {
      const links = parseWikiLinks(md);
      const idx = links.findIndex((l) => normalizeTitle(l.page) === key);
      if (idx !== -1) {
        out.push({ pageId: p.id, raw: links[idx].target, snippet: linkSnippet(md, 48, idx) });
        break;
      }
    }
  }
  return out;
}

/** Unlinked mentions: pages that contain the title as plain text but don't link it. */
export function unlinkedMentions(pageId: string, pages: Page[]): { pageId: string; snippet: string }[] {
  const target = pages.find((p) => p.id === pageId);
  if (!target || target.title.length < 4) return [];
  const key = normalizeTitle(target.title);
  const out: { pageId: string; snippet: string }[] = [];
  for (const p of pages) {
    if (p.id === pageId) continue;
    for (const md of pageMarkdown(p)) {
      const stripped = md.replace(/\[\[[^\]]+\]\]/g, ' ');
      const idx = stripped.toLowerCase().indexOf(key);
      if (idx !== -1) {
        const start = Math.max(0, idx - 40);
        const end = Math.min(stripped.length, idx + key.length + 40);
        const snippet = `${start > 0 ? '…' : ''}${stripped.slice(start, end).replace(/\s+/g, ' ').trim()}${end < stripped.length ? '…' : ''}`;
        out.push({ pageId: p.id, snippet });
        break;
      }
    }
  }
  return out;
}

/** Every tag on a page: page-level tags plus tags attached to its tiles. */
export function pageTags(page: Page): string[] {
  const set = new Set<string>();
  for (const t of page.tags ?? []) {
    const tag = t.trim().toLowerCase();
    if (tag) set.add(tag);
  }
  for (const tile of page.tiles) {
    for (const t of tile.tags ?? []) {
      const tag = t.trim().toLowerCase();
      if (tag) set.add(tag);
    }
  }
  return [...set];
}

export interface GraphOptions {
  /** Add a hub node per tag, linked to every page that carries it. */
  includeTags?: boolean;
}

/** Build the link graph. Unresolved links become "missing" ghost nodes. */
export function buildGraph(pages: Page[], options: GraphOptions = {}): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes = new Map<string, GraphNode>();
  for (const p of pages) {
    nodes.set(p.id, { id: p.id, title: p.title, folderId: p.folderId, degree: 0, missing: false, tags: pageTags(p), kind: 'page' });
  }
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  for (const p of pages) {
    for (const title of outgoingTitles(p)) {
      const targetId = resolveLink({ page: title }, pages);
      const targetKey = targetId ?? `missing:${normalizeTitle(title)}`;
      if (targetKey === p.id) continue;
      const edgeKey = `${p.id}->${targetKey}`;
      if (seen.has(edgeKey)) continue;
      seen.add(edgeKey);
      if (!nodes.has(targetKey)) {
        nodes.set(targetKey, { id: targetKey, title, folderId: null, degree: 0, missing: true, kind: 'missing' });
      }
      edges.push({ source: p.id, target: targetKey });
      nodes.get(p.id)!.degree += 1;
      nodes.get(targetKey)!.degree += 1;
    }
  }
  if (options.includeTags) {
    for (const p of pages) {
      for (const tag of pageTags(p)) {
        const id = `tag:${tag}`;
        if (!nodes.has(id)) nodes.set(id, { id, title: `#${tag}`, folderId: null, degree: 0, missing: false, kind: 'tag' });
        edges.push({ source: p.id, target: id });
        nodes.get(p.id)!.degree += 1;
        nodes.get(id)!.degree += 1;
      }
    }
  }
  return { nodes: [...nodes.values()], edges };
}

/** Find a tile by id across all pages. */
export function findTile(pages: Page[], tileId: string): { page: Page; tile: Tile } | null {
  for (const page of pages) {
    const tile = page.tiles.find((t) => t.id === tileId);
    if (tile) return { page, tile };
  }
  return null;
}

/** Short human label for a tile, used in wikilink suggestions and chips. */
export function tileLabel(tile: Tile): string {
  if (tile.title?.trim()) return tile.title.trim();
  if (tile.type === 'note' || tile.type === 'callout') {
    const first = (tile.content ?? '').split('\n').find((l) => l.trim());
    if (first) return first.replace(/^[#>\-*\s]+/, '').slice(0, 40) || 'Note';
  }
  if (tile.type === 'checklist') return tile.items?.[0]?.text ?? 'Checklist';
  if (tile.type === 'link') return tile.label ?? 'Link';
  if (tile.type === 'image') return tile.caption ?? 'Image';
  if (tile.type === 'flashcards') return 'Flashcards';
  return 'Tile';
}

/** Resolve a tile reference (id or label, case-insensitive) within a page. */
export function resolveTile(page: Page, ref: string): Tile | null {
  const key = ref.trim().toLowerCase();
  if (!key) return null;
  return (
    page.tiles.find((t) => t.id.toLowerCase() === key) ??
    page.tiles.find((t) => tileLabel(t).toLowerCase() === key) ??
    null
  );
}

/** Rewrite every wikilink that points at `oldTitle` so it points at `newTitle`. */
export function renameLinksInPages(pages: Page[], oldTitle: string, newTitle: string): Page[] {
  let changed = false;
  const next = pages.map((p) => {
    let pageChanged = false;
    const tiles = p.tiles.map((t) => {
      if ((t.type !== 'note' && t.type !== 'callout') || !t.content) return t;
      const content = renameWikiLinks(t.content, oldTitle, newTitle);
      if (content === t.content) return t;
      pageChanged = true;
      return { ...t, content };
    });
    if (!pageChanged) return p;
    changed = true;
    return { ...p, tiles };
  });
  return changed ? next : pages;
}
