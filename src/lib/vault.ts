/**
 * Vault file format.
 *
 * A vault is a plain folder on disk (or in the browser's origin-private file
 * system). Every page is one Obsidian-compatible Markdown file:
 *
 *   Cardiovascular/Heart Failure.md
 *
 * The file body is the page's main note, so it reads fine in Obsidian or any
 * text editor. Synapse-specific data (tile layout, flashcards, view position)
 * lives in a single-line JSON value in the YAML frontmatter, which is valid
 * YAML and is ignored by other tools.
 */
import type { Flashcard, McqQuestion, Page, Tile } from './types';
import { MAIN_TILE_ID } from './seed';

export const META_DIR = '.synapse';
export const META_FILE = 'workspace.json';

export interface PageMeta {
  version: 1;
  view: { x: number; y: number };
  main?: { x: number; y: number; w: number; h: number; title?: string; frontmatter?: string };
  banner?: string;
  tiles: Tile[];
  cards: Flashcard[];
  questions?: McqQuestion[];
  reviewedAt?: number[];
  /** Labelled frames grouping tiles on the canvas. */
  groups?: Page['groups'];
  /** Arrows drawn between tiles on the canvas. */
  connectors?: Page['connectors'];
  /** Flowcharts drawn on the page. */
  flowcharts?: Page['flowcharts'];
  /** Present when the page is a full-page PDF reader for this vault-relative PDF. */
  pdfPath?: string;
}

/** Make a title safe to use as a file name on Windows, macOS and Linux. */
export function sanitizeFilename(title: string): string {
  const clean = title
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 120)
    .trim();
  return clean || 'Untitled';
}

/** Serialise a page (plus its flashcards) to a Markdown file. */
export function pageToMarkdown(page: Page, cards: Flashcard[], questions: McqQuestion[] = []): string {
  const main = page.tiles.find((t) => t.id === MAIN_TILE_ID);
  const body = main?.content ?? '';
  const tiles = page.tiles.filter((t) => t.id !== MAIN_TILE_ID);
  const meta: PageMeta = {
    version: 1,
    view: { x: page.viewX, y: page.viewY },
    main: main ? { x: main.x, y: main.y, w: main.w, h: main.h, title: main.title, frontmatter: main.frontmatter } : undefined,
    banner: page.banner,
    tiles,
    cards: cards.filter((c) => c.pageId === page.id),
    questions: questions.filter((q) => q.pageId === page.id),
    reviewedAt: page.reviewedAt,
    ...(page.groups?.length ? { groups: page.groups } : {}),
    ...(page.connectors?.length ? { connectors: page.connectors } : {}),
    ...(page.flowcharts?.length ? { flowcharts: page.flowcharts } : {}),
    ...(page.pdfPath ? { pdfPath: page.pdfPath } : {}),
  };
  const custom = (page.frontmatter ?? '').replace(/\r\n/g, '\n').replace(/^---\n?|\n?---$/g, '').trim();
  const fm = [
    '---',
    `id: ${JSON.stringify(page.id)}`,
    `title: ${JSON.stringify(page.title)}`,
    `tags: ${JSON.stringify(page.tags)}`,
    `created: ${JSON.stringify(new Date(page.createdAt).toISOString())}`,
    `updated: ${JSON.stringify(new Date(page.updatedAt).toISOString())}`,
    ...(custom ? custom.split('\n') : []),
    `synapse: ${JSON.stringify(meta)}`,
    '---',
    '',
  ].join('\n');
  return fm + body.replace(/\r\n/g, '\n');
}

function parseScalar(raw: string): unknown {
  const v = raw.trim();
  if (!v) return '';
  try {
    return JSON.parse(v);
  } catch {
    // Unquoted YAML written by another editor: [a, b] flow lists or plain scalars.
    if (v.startsWith('[') && v.endsWith(']')) {
      return v
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
    }
    return v.replace(/^['"]|['"]$/g, '');
  }
}

function parseFrontmatter(text: string): { data: Record<string, unknown>; body: string } {
  const normalized = text.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return { data: {}, body: normalized };
  const end = normalized.indexOf('\n---', 4);
  if (end === -1) return { data: {}, body: normalized };
  const block = normalized.slice(4, end);
  const data: Record<string, unknown> = {};
  for (const line of block.split('\n')) {
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (m) data[m[1]] = parseScalar(m[2]);
  }
  let body = normalized.slice(end + 4);
  if (body.startsWith('\n')) body = body.slice(1);
  return { data, body };
}

const RESERVED_KEYS = new Set(['id', 'title', 'tags', 'created', 'updated', 'synapse']);

/** Custom frontmatter lines (everything that isn't a Synapse-managed key). */
function customFrontmatter(text: string): string | undefined {
  const normalized = text.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return undefined;
  const end = normalized.indexOf('\n---', 4);
  if (end === -1) return undefined;
  const lines = normalized.slice(4, end).split('\n');
  const out: string[] = [];
  let keep = false;
  for (const line of lines) {
    const m = /^([A-Za-z_][\w-]*):/.exec(line);
    if (m) keep = !RESERVED_KEYS.has(m[1]);
    if (keep) out.push(line);
  }
  const text2 = out.join('\n').trim();
  return text2 || undefined;
}

function toTime(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const t = Date.parse(value);
    if (!Number.isNaN(t)) return t;
  }
  return fallback;
}

/**
 * Parse a Markdown file back into a page. Files without Synapse frontmatter
 * (e.g. notes created in Obsidian) become plain pages whose main note is the
 * file body.
 */
export function markdownToPage(text: string, fallbackTitle: string, fallbackId: string, now = Date.now()): Page {
  const { data, body } = parseFrontmatter(text);
  const meta = (data.synapse && typeof data.synapse === 'object' ? data.synapse : {}) as Partial<PageMeta>;
  const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : fallbackTitle;
  const id = typeof data.id === 'string' && data.id ? data.id : fallbackId;
  const tags = Array.isArray(data.tags) ? data.tags.filter((t): t is string => typeof t === 'string') : [];
  const createdAt = toTime(data.created, now);
  const updatedAt = toTime(data.updated, now);
  const mainMeta = meta.main ?? { x: 0, y: 0, w: 560, h: 320 };
  const main: Tile = {
    id: MAIN_TILE_ID,
    type: 'note',
    x: mainMeta.x ?? 0,
    y: mainMeta.y ?? 0,
    w: mainMeta.w ?? 560,
    h: mainMeta.h ?? 320,
    title: mainMeta.title,
    content: body,
    frontmatter: mainMeta.frontmatter,
  };
  const tiles = Array.isArray(meta.tiles) ? meta.tiles.filter((t) => t && t.id !== MAIN_TILE_ID) : [];
  return {
    id,
    title,
    folderId: null,
    tags,
    tiles: [main, ...tiles],
    viewX: meta.view?.x ?? 0,
    viewY: meta.view?.y ?? 0,
    createdAt,
    updatedAt,
    reviewedAt: Array.isArray(meta.reviewedAt) ? meta.reviewedAt : undefined,
    frontmatter: customFrontmatter(text),
    banner: typeof meta.banner === 'string' ? meta.banner : undefined,
    ...(Array.isArray(meta.groups) && meta.groups.length ? { groups: meta.groups } : {}),
    ...(Array.isArray(meta.connectors) && meta.connectors.length ? { connectors: meta.connectors } : {}),
    ...(Array.isArray(meta.flowcharts) && meta.flowcharts.length ? { flowcharts: meta.flowcharts } : {}),
    ...(typeof meta.pdfPath === 'string' && meta.pdfPath ? { pdfPath: meta.pdfPath } : {}),
  };
}

/** Flashcards stored inside a page file. */
export function cardsFromMarkdown(text: string): Flashcard[] {
  const { data } = parseFrontmatter(text);
  const meta = (data.synapse && typeof data.synapse === 'object' ? data.synapse : {}) as Partial<PageMeta>;
  return Array.isArray(meta.cards) ? meta.cards : [];
}

/** MCQs stored inside a page file. */
export function questionsFromMarkdown(text: string): McqQuestion[] {
  const { data } = parseFrontmatter(text);
  const meta = (data.synapse && typeof data.synapse === 'object' ? data.synapse : {}) as Partial<PageMeta>;
  return Array.isArray(meta.questions) ? meta.questions : [];
}

/** Split a vault-relative path into directory and file name. */
export function splitPath(path: string): { dir: string; name: string } {
  const i = path.lastIndexOf('/');
  return i === -1 ? { dir: '', name: path } : { dir: path.slice(0, i), name: path.slice(i + 1) };
}

/** Join path segments, ignoring empty ones. */
export function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join('/');
}
