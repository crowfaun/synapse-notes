/**
 * Wikilink parsing and resolution.
 *
 * Supported syntax:
 *   [[Page title]]            → link to a page
 *   [[Page title|alias]]      → link with display text
 *   [[Page title#Heading]]    → link to a heading inside a page
 *   [[Page title#Heading|alias]]
 *
 * Links are resolved case-insensitively against page titles. Unresolved links
 * are kept as-is and can be clicked to create the target page.
 */

export interface WikiLink {
  /** Raw text between the brackets, without the alias. */
  target: string;
  /** Page part of the target (before "#"). */
  page: string;
  /** Heading part of the target (after "#"), if any. */
  heading?: string;
  /** Tile part of the target (after "^"), if any. */
  tile?: string;
  /** Display text (alias or target). */
  label: string;
  /** Start/end offsets of the whole [[...]] token in the source. */
  start: number;
  end: number;
}

const WIKILINK_RE = /\[\[([^\[\]\n]+?)\]\]/g;

/**
 * Supported syntax:
 *   [[Page]]            [[Page|alias]]        [[Page#Heading]]
 *   [[Page^tile]]       [[Page^tile|alias]]   [[^tile]]  (tile on the same page)
 */
export function parseWikiLinks(markdown: string): WikiLink[] {
  const links: WikiLink[] = [];
  for (const m of markdown.matchAll(WIKILINK_RE)) {
    const inner = m[1];
    const pipe = inner.indexOf('|');
    const target = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
    const alias = pipe === -1 ? undefined : inner.slice(pipe + 1).trim();
    const hash = target.indexOf('#');
    const beforeHash = (hash === -1 ? target : target.slice(0, hash)).trim();
    let heading = hash === -1 ? undefined : target.slice(hash + 1).trim();
    let tile: string | undefined;
    // `^tile` may follow the page (`[[Page^tile]]`) or the heading (`[[Page#Heading^tile]]`).
    const caret = heading !== undefined ? heading.indexOf('^') : beforeHash.indexOf('^');
    if (caret !== -1) {
      if (heading !== undefined) {
        tile = heading.slice(caret + 1).trim();
        heading = heading.slice(0, caret).trim();
      } else {
        tile = beforeHash.slice(caret + 1).trim();
      }
    }
    const pageName = caret !== -1 && heading === undefined ? beforeHash.slice(0, caret).trim() : beforeHash;
    if (!pageName && !heading && !tile) continue;
    links.push({
      target,
      page: pageName,
      heading: heading || undefined,
      tile: tile || undefined,
      label: alias || target,
      start: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
    });
  }
  return links;
}

/** Rewrite every wikilink that points at `oldTitle` so it points at `newTitle`. */
export function renameWikiLinks(markdown: string, oldTitle: string, newTitle: string): string {
  const key = normalizeTitle(oldTitle);
  if (!key || normalizeTitle(newTitle) === key) return markdown;
  let out = '';
  let cursor = 0;
  for (const link of parseWikiLinks(markdown)) {
    if (normalizeTitle(link.page) !== key) continue;
    const inner = markdown.slice(link.start + 2, link.end - 2);
    const pipe = inner.indexOf('|');
    const alias = pipe === -1 ? undefined : inner.slice(pipe + 1);
    const suffix = `${link.heading ? `#${link.heading}` : ''}${link.tile ? `^${link.tile}` : ''}`;
    const replacement = `[[${newTitle}${suffix}${alias !== undefined ? `|${alias}` : ''}]]`;
    out += markdown.slice(cursor, link.start) + replacement;
    cursor = link.end;
  }
  return out + markdown.slice(cursor);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface FakeLinkMatch {
  /** Canonical page title. */
  title: string;
  start: number;
  end: number;
}

/**
 * Find plain-text mentions of existing page titles ("fake links") in a chunk
 * of text. Longest titles win, matching is case-insensitive and respects
 * word boundaries.
 */
export function findFakeLinks(text: string, titles: string[]): FakeLinkMatch[] {
  const unique = [...new Set(titles.map((t) => t.trim()).filter((t) => t.length >= 2))];
  if (!unique.length || !text) return [];
  const sorted = unique.sort((a, b) => b.length - a.length);
  const canonical = new Map(unique.map((t) => [t.toLowerCase(), t]));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${sorted.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  const out: FakeLinkMatch[] = [];
  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    out.push({ title: canonical.get(m[0].toLowerCase()) ?? m[0], start, end: start + m[0].length });
  }
  return out;
}

/**
 * Turn the first plain-text mention of `title` in `source` into a real
 * [[wikilink]]. Mentions already inside wikilinks or inline code are skipped.
 */
export function convertFirstFakeLink(source: string, title: string): string {
  const protectedRanges: [number, number][] = [];
  for (const m of source.matchAll(/\[\[[^\[\]\n]*\]\]|`[^`\n]*`/g)) {
    const start = m.index ?? 0;
    protectedRanges.push([start, start + m[0].length]);
  }
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(title)}(?![\\p{L}\\p{N}])`, 'giu');
  for (const m of source.matchAll(re)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (protectedRanges.some(([a, b]) => start < b && end > a)) continue;
    return source.slice(0, start) + `[[${title}]]` + source.slice(end);
  }
  return source;
}

export function normalizeTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Resolve a link's page part to a page id (or null when unresolved). */
export function resolveLink(
  link: Pick<WikiLink, 'page'>,
  pages: { id: string; title: string }[],
): string | null {
  const key = normalizeTitle(link.page);
  if (!key) return null;
  const hit = pages.find((p) => normalizeTitle(p.title) === key);
  return hit ? hit.id : null;
}

/** All distinct page titles referenced by a markdown string. */
export function linkedTitles(markdown: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const l of parseWikiLinks(markdown)) {
    const key = normalizeTitle(l.page);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(l.page);
  }
  return out;
}

/** A short excerpt around a link in the markdown (the first by default). */
export function linkSnippet(markdown: string, radius = 48, linkIndex = 0): string {
  const link = parseWikiLinks(markdown)[linkIndex];
  if (!link) return '';
  // Cut on whitespace so a neighbouring [[link]] is never sliced in half.
  const cutBefore = (s: string) => {
    const ws = s.search(/\s/);
    return ws === -1 ? '' : s.slice(ws);
  };
  const cutAfter = (s: string) => {
    const ws = s.search(/\s/);
    return ws === -1 ? '' : s.slice(0, ws);
  };
  const before = cutBefore(markdown.slice(Math.max(0, link.start - radius), link.start));
  const after = cutAfter(markdown.slice(link.end, link.end + radius));
  const clean = (s: string) =>
    s
      .replace(/[#>*_`~\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const b = clean(before);
  const a = clean(after);
  return `${b ? '…' + b + ' ' : ''}[[${link.target}]]${a ? ' ' + a + '…' : ''}`;
}

/** Turn a heading into a GitHub-style anchor slug. */
export function slugify(heading: string): string {
  return heading
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-');
}

/** Extract headings (## and deeper) from markdown. */
export function extractHeadings(markdown: string): { level: number; text: string; slug: string }[] {
  const out: { level: number; text: string; slug: string }[] = [];
  let inCode = false;
  for (const line of markdown.split('\n')) {
    if (line.trim().startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) out.push({ level: m[1].length, text: m[2], slug: slugify(m[2]) });
  }
  return out;
}

/** Plain-text preview of markdown for cards and lists. */
export function plainText(markdown: string, max = 160): string {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/[#>*_`~\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}
