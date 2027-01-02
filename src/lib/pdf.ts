/**
 * PDF helpers: anchored excerpts, link-back tokens, document metadata and
 * lazily-read PDF byte sources for the in-app reader.
 *
 * Anchored excerpts are ordinary Markdown (a quote or an embed) followed by a
 * `[↗ p. 42](synapse-pdf://…)` link. The link carries the vault path, the page
 * and — for picture snips — the normalised crop rectangle, so it keeps working
 * in the vault files and in any Markdown renderer (as a plain link). Inside
 * Synapse the link is rendered as a button that jumps the reader to the page.
 */
import type { PdfAnchor, PdfBookmark, PdfDoc, PdfHighlight, PdfOutlineItem, PdfRect, Reference, RefType } from './types';
import type { VaultBackend } from './vaultFs';

export const PDF_LINK_SCHEME = 'synapse-pdf://';

// ---------------------------------------------------------------------------
// Highlights, bookmarks and outline helpers
// ---------------------------------------------------------------------------

/** Default highlight palette (pastel, readable under the text layer). */
export const PDF_HIGHLIGHT_COLORS: { id: string; label: string; color: string }[] = [
  { id: 'yellow', label: 'Yellow', color: '#ffe066' },
  { id: 'green', label: 'Green', color: '#a9e34b' },
  { id: 'blue', label: 'Blue', color: '#74c0fc' },
  { id: 'pink', label: 'Pink', color: '#faa2c1' },
  { id: 'purple', label: 'Purple', color: '#d0bfff' },
  { id: 'orange', label: 'Orange', color: '#ffc078' },
];

export const DEFAULT_PDF_HIGHLIGHT_COLOR = PDF_HIGHLIGHT_COLORS[0].color;

/** Collapse whitespace in a snippet of text (for storage and search). */
export function normalizePdfText(text: string): string {
  return text.replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim();
}

/** True when a highlight matches a free-text query (text, title, note or tags). */
export function highlightMatches(h: Pick<PdfHighlight, 'text' | 'title' | 'note' | 'tags'>, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [h.text, h.title ?? '', h.note ?? '', ...(h.tags ?? [])].join(' ').toLowerCase();
  return q.split(/\s+/).every((part) => hay.includes(part));
}

/** Filter highlights by PDF paths (empty = all), colour, title and free text. */
export function filterHighlights(
  highlights: PdfHighlight[] | undefined,
  filter: { paths?: string[]; color?: string | null; title?: string | null; query?: string },
): PdfHighlight[] {
  const paths = filter.paths && filter.paths.length ? new Set(filter.paths) : null;
  const title = filter.title?.trim().toLowerCase() || null;
  return (highlights ?? []).filter((h) => {
    if (paths && !paths.has(h.path)) return false;
    if (filter.color && h.color.toLowerCase() !== filter.color.toLowerCase()) return false;
    if (title && (h.title ?? '').trim().toLowerCase() !== title) return false;
    return highlightMatches(h, filter.query ?? '');
  });
}

/** Distinct highlight titles in use, sorted alphabetically. */
export function highlightTitles(highlights: PdfHighlight[] | undefined): string[] {
  const set = new Set<string>();
  for (const h of highlights ?? []) {
    const t = h.title?.trim();
    if (t) set.add(t);
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** Distinct highlight colours in use (hex), most-used first. */
export function highlightColors(highlights: PdfHighlight[] | undefined): string[] {
  const counts = new Map<string, number>();
  for (const h of highlights ?? []) counts.set(h.color, (counts.get(h.color) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

/** Human label for a bookmark's page or page span. */
export function bookmarkRangeLabel(b: Pick<PdfBookmark, 'page' | 'endPage'>): string {
  if (b.endPage && b.endPage > b.page) return `pp. ${b.page}–${b.endPage}`;
  return `p. ${b.page}`;
}

/** True when a bookmark covers a page (single page or span). */
export function bookmarkCoversPage(b: Pick<PdfBookmark, 'page' | 'endPage'>, page: number): boolean {
  return page >= b.page && page <= (b.endPage ?? b.page);
}

/** Flatten a nested pdf.js outline into a depth-tagged list (pages resolved separately). */
export function flattenOutline(items: unknown, depth = 0, out: PdfOutlineItem[] = []): PdfOutlineItem[] {
  if (!Array.isArray(items)) return out;
  for (const raw of items) {
    const it = raw as { title?: unknown; items?: unknown };
    const title = typeof it.title === 'string' ? it.title.replace(/\s+/g, ' ').trim() : '';
    if (title) out.push({ title, page: 0, depth });
    flattenOutline(it.items, depth + 1, out);
  }
  return out;
}

/** Flatten a pdf.js outline and resolve every entry's destination to a 1-based page. */
export async function readOutline(
  doc: {
    getOutline?: () => Promise<unknown>;
    getDestination?: (id: string) => Promise<unknown[] | null>;
    getPageIndex?: (ref: unknown) => Promise<number>;
  },
): Promise<PdfOutlineItem[]> {
  let raw: unknown;
  try {
    raw = await doc.getOutline?.();
  } catch {
    return [];
  }
  if (!Array.isArray(raw) || !raw.length) return [];
  const out: PdfOutlineItem[] = [];
  const walk = async (items: unknown, depth: number): Promise<void> => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      const it = item as { title?: unknown; dest?: unknown; items?: unknown };
      const title = typeof it.title === 'string' ? it.title.replace(/\s+/g, ' ').trim() : '';
      if (title) out.push({ title, page: await resolveOutlinePage(doc, it.dest), depth });
      await walk(it.items, depth + 1);
    }
  };
  await walk(raw, 0);
  return out;
}

/** Resolve a pdf.js outline destination to a 1-based page number (0 when unknown). */
export async function resolveOutlinePage(
  doc: {
    getDestination?: (id: string) => Promise<unknown[] | null>;
    getPageIndex?: (ref: unknown) => Promise<number>;
  },
  dest: unknown,
): Promise<number> {
  try {
    let target = dest;
    if (typeof target === 'string' && doc.getDestination) target = await doc.getDestination(target);
    if (!Array.isArray(target) || !target.length) return 0;
    const first = target[0];
    if (typeof first === 'number') return Math.max(1, Math.floor(first) + 1);
    if (first && typeof first === 'object' && doc.getPageIndex) {
      const idx = await doc.getPageIndex(first);
      return Number.isFinite(idx) ? idx + 1 : 0;
    }
  } catch {
    // Unresolvable destination — leave the page at 0.
  }
  return 0;
}

export function isPdfPath(path: string): boolean {
  return /\.pdf$/i.test(path);
}

/** Normalise an anchor rectangle: clamped to 0..1 with positive width/height. */
export function normalizeRect(rect: PdfRect): PdfRect {
  let [x, y, w, h] = rect.map((n) => (Number.isFinite(n) ? n : 0)) as PdfRect;
  const r = (v: number) => Math.round(v * 1e6) / 1e6;
  x = Math.min(0.999, Math.max(0, x));
  y = Math.min(0.999, Math.max(0, y));
  w = Math.min(1 - x, Math.max(0.002, w));
  h = Math.min(1 - y, Math.max(0.002, h));
  return [r(x), r(y), r(w), r(h)];
}

/** Round a rect to 4 decimals — plenty for pixel-accurate highlighting. */
export function roundRect(rect: PdfRect): PdfRect {
  const n = (v: number) => Math.round(v * 10000) / 10000;
  const [x, y, w, h] = normalizeRect(rect);
  return [n(x), n(y), n(w), n(h)];
}

/** Serialise the target part of a PDF link (`path#page=42&rect=x,y,w,h`). */
export function formatPdfTarget(anchor: PdfAnchor): string {
  const page = Math.max(1, Math.round(anchor.page || 1));
  const rect = anchor.rect ? `&rect=${roundRect(anchor.rect).join(',')}` : '';
  return `${anchor.path}#page=${page}${rect}`;
}

/** Parse the target part of a `synapse-pdf://` link. */
export function parsePdfTarget(target: string): PdfAnchor | null {
  if (!target) return null;
  const hash = target.indexOf('#');
  const path = (hash === -1 ? target : target.slice(0, hash)).trim();
  if (!path) return null;
  const params = new URLSearchParams(hash === -1 ? '' : target.slice(hash + 1));
  const pageRaw = Number(params.get('page'));
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
  let rect: PdfRect | undefined;
  const r = params.get('rect');
  if (r) {
    const parts = r.split(',').map(Number);
    if (parts.length === 4 && parts.every((v) => Number.isFinite(v))) rect = roundRect(parts as PdfRect);
  }
  return { path, page, ...(rect ? { rect } : {}) };
}

/** Characters that would end or break a Markdown link destination `(…)`. */
const MD_DEST_ESCAPE: Record<string, string> = { '%': '%25', ' ': '%20', '(': '%28', ')': '%29', '<': '%3C', '>': '%3E' };

/** Escape a vault path for use inside a Markdown link destination. */
function encodeMdPath(path: string): string {
  return path.replace(/[% ()<>]/g, (c) => MD_DEST_ESCAPE[c] ?? c);
}

/** Decode a Markdown link destination path back to a vault path. */
function decodeMdPath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/**
 * `synapse-pdf://` href for an anchor. Only characters that would break a
 * Markdown link destination are escaped, so the href stays readable in the
 * vault files (e.g. `synapse-pdf://attachments/Guyton.pdf#page=42`).
 */
export function pdfHref(anchor: PdfAnchor): string {
  return `${PDF_LINK_SCHEME}${formatPdfTarget({ ...anchor, path: encodeMdPath(anchor.path) })}`;
}

/** True when a link destination addresses a PDF inside the vault. */
export function isPdfLink(href: string): boolean {
  return href.toLowerCase().startsWith(PDF_LINK_SCHEME);
}

/** Resolve a `synapse-pdf://` href back to an anchor. */
export function parsePdfHref(href: string): PdfAnchor | null {
  if (!isPdfLink(href)) return null;
  const rest = href.slice(PDF_LINK_SCHEME.length);
  const hash = rest.indexOf('#');
  const rawPath = hash === -1 ? rest : rest.slice(0, hash);
  const anchor = parsePdfTarget(decodeMdPath(rawPath) + (hash === -1 ? '' : rest.slice(hash)));
  return anchor && isPdfPath(anchor.path) ? anchor : null;
}

/**
 * Repair a PDF link whose destination was cut short by a `)` in the file name
 * (older excerpts wrote `[↗ p. 57](synapse-pdf://…(Hal Blumenfeld.pdf#page=57)`,
 * which Markdown reads as a link ending at the first `)` followed by stray
 * text). `rest` is the text that follows the link on the same line. The `)`
 * that ended the link was part of the path, so it is put back before the
 * leftover `.pdf#page=…` part. Returns the full anchor and the text left over
 * after the repaired link, or null when the link is not truncated.
 */
export function repairPdfLink(href: string, rest: string): { anchor: PdfAnchor; tail: string } | null {
  if (!isPdfLink(href) || !rest) return null;
  // The link must have been cut inside the path, before any `#page=` part.
  if (href.includes('#')) return null;
  const m = /^([^\n]*?\.pdf)(#page=\d+(?:&rect=[\d.,-]+)?)\)/.exec(rest);
  if (!m) return null;
  const anchor = parsePdfHref(`${href})${m[1]}${m[2]}`);
  if (!anchor) return null;
  return { anchor, tail: rest.slice(m[0].length) };
}

/** Human label for a jump-back link: `↗ p. 42`. */
export function pdfAnchorLabel(anchor: PdfAnchor, opts: { icon?: boolean } = {}): string {
  return `${opts.icon === false ? '' : '↗ '}p. ${anchor.page}`;
}

/** Collapse whitespace in an excerpt so it stays one readable blockquote. */
function quoteText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Build Markdown for a text excerpt taken from a PDF: a blockquote with an
 * optional `[@cite]` attribution, then the jump-back link on its own line.
 */
export function buildTextExcerpt(text: string, anchor: PdfAnchor, opts: { cite?: string } = {}): string {
  const clean = quoteText(text);
  if (!clean) return '';
  const link = `[${pdfAnchorLabel(anchor)}](${pdfHref(anchor)})`;
  return `> ${clean}${opts.cite ? ` — [@${opts.cite}]` : ''}\n>\n> ${link}`;
}

/**
 * Build Markdown for a picture snip: the attachment embed (with a width that
 * fits a tile) followed by the jump-back link.
 */
export function buildImageExcerpt(attachmentPath: string, anchor: PdfAnchor, opts: { width?: number } = {}): string {
  const w = opts.width ? `|${opts.width}` : '';
  return `![[${attachmentPath}${w}]]\n[${pdfAnchorLabel(anchor)}](${pdfHref(anchor)})`;
}

// ---------------------------------------------------------------------------
// PDF document metadata → citation draft
// ---------------------------------------------------------------------------

/** Parse a PDF date string such as `D:20240312` or a plain ISO date. */
export function parsePdfDate(raw: unknown): { date?: string; year?: number } {
  if (typeof raw !== 'string') return {};
  const s = raw.trim();
  if (!s) return {};
  const d = /^D:(\d{4})(\d{2})?(\d{2})?/.exec(s);
  if (d) {
    const year = Number(d[1]);
    const month = Number(d[2] ?? 1);
    const day = Number(d[3] ?? 1);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return { year, date: `${d[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` };
    return { year };
  }
  const iso = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(s);
  if (iso) {
    const year = Number(iso[1]);
    if (iso[2] && iso[3]) return { year, date: `${iso[1]}-${iso[2]}-${iso[3]}` };
    return { year };
  }
  const y = /\b(1[5-9]\d{2}|20\d{2})\b/.exec(s);
  return y ? { year: Number(y[1]) } : {};
}

/** A name parsed from a PDF author string. */
export interface PdfAuthorName {
  family: string;
  given?: string;
  literal?: boolean;
}

/** Split an author string ("Smith J, Jones A." / "Smith, John; Jones, Ann") into name parts. */
export function parsePdfAuthors(raw: unknown): PdfAuthorName[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const text = raw.trim();
  // Semicolon-separated lists are the most explicit: each part is one name.
  const chunks = text.includes(';')
    ? text.split(/\s*;\s*/)
    : (() => {
        const parts = text.split(/\s*,\s*/).filter(Boolean);
        // "Hall JE, Hall ME" — every comma-separated part is "Surname Initials" (Vancouver).
        if (parts.length > 1 && parts.every((p) => /^[^,]+?\s+[A-Z]{1,4}\.?$/.test(p))) return parts;
        // "Hall, John E. and Guyton, Arthur C." — commas join surname and given name.
        return text.split(/\s+and\s+|\s*&\s*/i).map((s) => s.trim()).filter(Boolean);
      })();
  const out: PdfAuthorName[] = [];
  for (const chunk of chunks) {
    // "Surname AB" (Vancouver style initials).
    const v = /^([^,]+?)\s+([A-Z]{1,4}\.?)$/.exec(chunk);
    if (v) {
      out.push({ family: v[1].trim(), given: v[2].replace(/\./g, '').split('').join(' ') });
      continue;
    }
    // "Surname, Given".
    const comma = /^([^,]+),\s*(.+)$/.exec(chunk);
    if (comma) {
      out.push({ family: comma[1].trim(), given: comma[2].trim() });
      continue;
    }
    out.push({ family: chunk, literal: true });
  }
  return out;
}

/** Guess the CSL reference type from PDF metadata keywords / title. */
export function guessPdfRefType(info: Record<string, unknown>): RefType {
  const hay = `${String(info.Title ?? info.title ?? '')} ${String(info.Subject ?? info.subject ?? '')} ${String(info.Keywords ?? info.keywords ?? '')}`.toLowerCase();
  if (/\b(lecture|slides|presentation|handout|practice questions|revision notes|study notes|summary)\b/.test(hay)) return 'manuscript';
  if (/\b(thesis|dissertation)\b/.test(hay)) return 'thesis';
  if (/\b(book|textbook|edition|isbn)\b/.test(hay)) return 'book';
  return 'article-journal';
}

/** Draft reference built from PDF metadata. */
export interface PdfRefDraft {
  title: string;
  authors: PdfAuthorName[];
  year?: number;
  date?: string;
  pages?: string;
  publisher?: string;
  type: RefType;
  doi?: string;
  pdfPath?: string;
}

/**
 * Turn pdf.js metadata info into a draft reference for the citation library.
 * Returns null when there isn't enough to make a reference (no title/author).
 */
export function pdfMetadataToReference(info: Record<string, unknown>, opts: { fileName?: string; pdfPath?: string } = {}): PdfRefDraft | null {
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = info[k];
      if (v !== undefined && v !== null && String(v).trim()) return String(v).trim();
    }
    return '';
  };
  const title = pick('Title', 'title').replace(/\s+/g, ' ') || (opts.fileName ? opts.fileName.replace(/\.pdf$/i, '') : '');
  const authors = parsePdfAuthors(pick('Author', 'author'));
  const { year, date } = parsePdfDate(pick('CreationDate', 'creationDate', 'ModDate', 'modDate'));
  if (!title && !authors.length) return null;
  const subject = pick('Subject', 'subject');
  const publisher = pick('Publisher', 'publisher', 'Company', 'company');
  const doiMatch = /\b(10\.\d{4,9}\/[^\s,;)]+)/.exec(`${subject} ${String(info.Keywords ?? '')}`);
  const pages = /^\d+$/.test(subject) && Number(subject) > 2 ? subject : '';
  return {
    type: guessPdfRefType(info),
    title: title || 'Untitled document',
    authors,
    ...(year ? { year } : {}),
    ...(date ? { date } : {}),
    ...(pages ? { pages } : {}),
    ...(publisher ? { publisher } : {}),
    ...(doiMatch ? { doi: doiMatch[1].replace(/\.$/, '') } : {}),
    ...(opts.pdfPath ? { pdfPath: opts.pdfPath } : {}),
  };
}

/** Plain document title from a metadata Title or the file name. */
export function pdfDisplayTitle(doc: Pick<PdfDoc, 'name' | 'title'>): string {
  if (doc.title?.trim()) return doc.title.trim();
  return doc.name.replace(/\.pdf$/i, '');
}

/** Reference assigned to a PDF, if any. */
export function pdfReference(doc: PdfDoc | undefined, references: Reference[] | undefined): Reference | undefined {
  if (!doc?.referenceId || !references?.length) return undefined;
  return references.find((r) => r.id === doc.referenceId);
}

// ---------------------------------------------------------------------------
// Lazy byte sources
// ---------------------------------------------------------------------------

/** Byte reader for pdf.js range requests: `offset`, `length` → bytes (empty when past the end). */
export type ByteReader = (offset: number, length: number) => Promise<Uint8Array | null>;

/** Split a data URL into its base64 payload. */
export function dataUrlToBase64(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
}

/** Decode base64 into bytes. */
export function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Encode bytes as base64 (chunked so large files don't overflow the argument list). */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

/** In-memory byte reader for a PDF already held as a data URL. */
export function dataUrlByteReader(dataUrl: string): { length: number; read: ByteReader; bytes: Uint8Array } {
  const bytes = base64ToBytes(dataUrlToBase64(dataUrl));
  return {
    length: bytes.length,
    bytes,
    read: async (offset, length) => {
      const start = Math.max(0, Math.min(bytes.length, offset));
      const end = Math.max(start, Math.min(bytes.length, offset + length));
      return start === end ? new Uint8Array(0) : bytes.slice(start, end);
    },
  };
}

/**
 * A byte reader backed by a vault backend, for PDFs too large to keep in the
 * workspace's attachment map as a data URL. The backend returns a prefix of a
 * file (`readBinary(path, offset, length)` → bytes, or null/empty past EOF);
 * reads are served from that prefix and grown in forward steps as pdf.js asks
 * for more. A backend that returns the whole file also works — the reader
 * simply stops growing.
 */
export function backendByteReader(backend: VaultBackend, path: string, length: number): { length: number; read: ByteReader } {
  const readBinary = backend.readBinary!.bind(backend);
  const state: { bytes: Uint8Array | null; busy: Promise<void> | null; exhausted: boolean } = { bytes: null, busy: null, exhausted: false };
  const ensure = (wantEnd: number): Promise<void> => {
    if (state.exhausted) return Promise.resolve();
    if (state.bytes && state.bytes.length >= wantEnd) return Promise.resolve();
    if (state.busy) {
      return state.busy.then(() => {
        if (state.exhausted) return undefined;
        if (state.bytes && state.bytes.length >= wantEnd) return undefined;
        return ensure(wantEnd);
      });
    }
    const target = Math.min(length, wantEnd);
    state.busy = (async () => {
      const chunk = await readBinary(path, 0, target);
      if (!chunk || chunk.length === 0) {
        state.exhausted = true;
        return;
      }
      state.bytes = chunk;
      if (chunk.length >= length) state.exhausted = true;
    })().finally(() => {
      state.busy = null;
    });
    return state.busy;
  };
  return {
    length,
    read: async (offset, len) => {
      if (offset < 0 || len <= 0 || offset >= length) return new Uint8Array(0);
      const end = Math.min(length, offset + len);
      await ensure(end);
      const bytes = state.bytes;
      if (!bytes) return new Uint8Array(0);
      if (offset >= bytes.length) return new Uint8Array(0);
      return bytes.slice(offset, Math.min(bytes.length, end));
    },
  };
}