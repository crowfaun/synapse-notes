/**
 * Citation library helpers: citation-key parsing, numbering, bibliography
 * generation, import/export (CSL-JSON, BibTeX, RIS), DOI lookup (Crossref)
 * and the Zotero local API client.
 *
 * Notes cite references with `[@key]`, `[@key1; @key2]`, `[@key, p. 12]` or
 * `[-@key]` (suppress author in author–date styles). A block containing only
 * `:::bibliography` is replaced by the formatted reference list for every
 * citation on the page (or the whole library when given as `:::bibliography all`).
 */
import type { Page, RefName, Reference, RefType, Workspace } from './types';
import { REF_TYPES } from './types';
import {
  formatReference,
  formatInText,
  getCitationStyle,
  orderBibliography,
  type CitationLookup,
  type CitationStyleKind,
  type CitationToken,
  type InTextForm,
} from './citationStyles';

// ---------------------------------------------------------------------------
// Citation keys and parsing
// ---------------------------------------------------------------------------

/** Normalise a reference key to a citation-friendly slug. */
export function normalizeKey(raw: string): string {
  const base = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '');
  return base || 'ref';
}

/** Generate a citation key like `smith2023` from a reference's authors, year and title. */
export function makeCitationKey(ref: Pick<Reference, 'authors' | 'year' | 'date' | 'title'>, existing?: Iterable<string>): string {
  const used = new Set<string>(existing ?? []);
  const fam = normalizeKey(ref.authors?.[0]?.family || '');
  const first = ref.authors?.[0];
  const author = fam || (first?.literal ? normalizeKey(first.family).slice(0, 12) : '') || 'ref';
  const m = ref.year ?? /(\d{4})/.exec(ref.date ?? '')?.[1];
  const year = m ? String(m) : 'nd';
  let key = `${author}${year}`;
  if (used.has(key)) {
    // Disambiguate with the first meaningful title word (APA style: smith2023effect).
    const stop = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'and', 'for', 'to', 'with', 'from']);
    const word = (ref.title || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .find((w) => w && !stop.has(w));
    if (word) key = `${author}${year}${word}`;
    let n = 2;
    const stem = key;
    while (used.has(key)) key = `${stem}${n++}`;
  }
  return key;
}

const KEY_PART = /^([A-Za-z0-9_][\w:.-]*)/;
const LOCATOR_RE = /^\s*(?:,\s*)?((?:p|pp|page|pages)\.?\s*[\w–-]+(?:\s*[–-]\s*[\w]+)?|chap\.?\s*[\w]+|chapter\s+[\w]+|sec\.?\s*[\w.]+|section\s+[\w.]+|para\.?\s*[\w.]+|paragraph\s+[\w.]+|fig\.?\s*[\w.]+|table\s+[\w.]+|[\w]+(?:[–-][\w]+)?|[ivxlcdm]+)$/i;

/**
 * Parse the inside of a citation marker (`@key1; @key2, p. 4; see @key3`).
 * Returns null when the text contains nothing that looks like a citation key.
 */
export function parseCitationInner(inner: string): CitationToken[] | null {
  const parts = inner
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  const tokens: CitationToken[] = [];
  for (const part of parts) {
    let rest = part;
    let suppressAuthor = false;
    let prefix: string | undefined;
    const at = rest.indexOf('@');
    if (at === -1) return null;
    if (at > 0) {
      const lead = rest.slice(0, at).trim().replace(/[,\s]+$/, '');
      // `-@key` directly after the start means "suppress author", not a prefix.
      if (lead.endsWith('-')) {
        suppressAuthor = true;
        const real = lead.slice(0, -1).trim();
        if (real) prefix = real;
      } else {
        prefix = lead;
      }
      rest = rest.slice(at);
    }
    if (rest.startsWith('-@')) {
      suppressAuthor = true;
      rest = rest.slice(1);
    }
    if (!rest.startsWith('@')) return null;
    const km = KEY_PART.exec(rest.slice(1));
    if (!km) return null;
    const key = km[1].replace(/\.+$/, '');
    let after = rest.slice(1 + km[1].length);
    if (after.startsWith('.')) after = after.slice(1);
    let locator: string | undefined;
    const lm = LOCATOR_RE.exec(after);
    if (lm) locator = lm[1].trim();
    tokens.push({ key, ...(prefix ? { prefix } : {}), ...(locator ? { locator } : {}), ...(suppressAuthor ? { suppressAuthor: true } : {}) });
  }
  return tokens.length ? tokens : null;
}

/** Find every `[@…]` citation cluster in markdown (outside fenced code). */
const CLUSTER_RE = /\[(-?@[^\]\n]+?)\]/g;
export function parseCitationClusters(text: string): { index: number; length: number; tokens: CitationToken[]; inner: string }[] {
  const out: { index: number; length: number; tokens: CitationToken[]; inner: string }[] = [];
  for (const m of text.matchAll(CLUSTER_RE)) {
    const tokens = parseCitationInner(m[1]);
    if (!tokens) continue;
    // Every key must look like a real key (starts with @ or -@) to avoid `[see @…]` prose false positives.
    out.push({ index: m.index ?? 0, length: m[0].length, tokens, inner: m[1] });
  }
  return out;
}

export interface CitationSpan {
  tokens: CitationToken[];
  inner: string;
}

/** All citation sequences across a page's note/callout tiles, in document order. */
export function pageCitationSpans(page: Page): CitationSpan[] {
  const out: CitationSpan[] = [];
  for (const t of page.tiles) {
    if (t.type !== 'note' && t.type !== 'callout') continue;
    out.push(...parseCitationClusters(t.content ?? ''));
  }
  return out;
}

/** True when a markdown block is the bibliography placeholder. */
export const BIBLIOGRAPHY_DIRECTIVE = ':::bibliography';
export function parseBibliographyDirective(line: string): { all: boolean } | null {
  const t = line.trim();
  if (!t.startsWith(BIBLIOGRAPHY_DIRECTIVE)) return null;
  const rest = t.slice(BIBLIOGRAPHY_DIRECTIVE.length).trim();
  if (!rest || rest === 'all' || rest === 'page') return { all: rest === 'all' };
  return null;
}

/** Keys cited on a page (first-appearance order). */
export function citedKeysOnPage(page: Page): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const span of pageCitationSpans(page)) {
    for (const t of span.tokens) {
      if (!seen.has(t.key)) {
        seen.add(t.key);
        out.push(t.key);
      }
    }
  }
  return out;
}

/** Numeric style: assign numbers to cited keys in order of first appearance. */
export function numberCitations(page: Page, refs: Record<string, Reference>): Record<string, number> {
  const numbers: Record<string, number> = {};
  let n = 1;
  for (const key of citedKeysOnPage(page)) {
    if (!refs[key]) continue;
    if (numbers[key] === undefined) numbers[key] = n++;
  }
  return numbers;
}

/** Build the lookup object used by the markdown renderer for a page. */
export function citationLookupForPage(page: Page, references: Reference[] | undefined, styleId: string | undefined): CitationLookup | null {
  if (!references?.length) return null;
  const refs: Record<string, Reference> = {};
  for (const r of references) refs[r.key] = r;
  const style = getCitationStyle(styleId);
  return { refs, numbers: style.kind === 'numeric' ? numberCitations(page, refs) : undefined };
}

export interface RenderedCitation {
  text: string;
  form: InTextForm;
  kind: CitationStyleKind;
  /** Citation key is not in the library. */
  missing: boolean;
}

/** Format a citation cluster for the renderer. */
export function renderCitation(tokens: CitationToken[], lookup: CitationLookup, styleId: string | undefined): RenderedCitation {
  const res = formatInText(tokens, lookup, styleId);
  const missing = tokens.some((t) => !lookup.refs[t.key]);
  return { ...res, missing };
}

export interface BibliographyEntry {
  number?: number;
  key: string;
  /** Formatted citation with `*italic*` markers. */
  formatted: string;
}

/**
 * Build the reference list for a page. Numeric styles use the same numbers as
 * the in-text citations; author–date styles are alphabetised.
 */
export function buildBibliography(page: Page | null, references: Reference[] | undefined, styleId: string | undefined, opts: { all?: boolean } = {}): BibliographyEntry[] {
  if (!references?.length) return [];
  const style = getCitationStyle(styleId);
  const byKey: Record<string, Reference> = {};
  for (const r of references) byKey[r.key] = r;
  let list: Reference[];
  let numbers: Record<string, number> | undefined;
  if (opts.all || !page) {
    list = [...references];
    if (style.kind === 'numeric') {
      numbers = {};
      orderAlphabetically(list).forEach((r, i) => (numbers![r.key] = i + 1));
    }
  } else {
    const keys = citedKeysOnPage(page).filter((k) => byKey[k]);
    list = keys.map((k) => byKey[k]);
    numbers = style.kind === 'numeric' ? numberCitations(page, byKey) : undefined;
  }
  const ordered = orderBibliography(list, styleId, numbers);
  return ordered.map((r) => ({
    key: r.key,
    number: style.kind === 'numeric' ? numbers?.[r.key] : undefined,
    formatted: formatReference(r, styleId),
  }));
}

/** Plain-text bibliography for copying/exporting. */
export function bibliographyText(page: Page | null, references: Reference[] | undefined, styleId: string | undefined, opts: { all?: boolean } = {}): string {
  const entries = buildBibliography(page, references, styleId, opts);
  const style = getCitationStyle(styleId);
  return entries
    .map((e) => {
      const body = e.formatted.replace(/\*/g, '');
      return style.kind === 'numeric' ? `${e.number ?? ''}. ${body}` : body;
    })
    .join('\n');
}

function orderAlphabetically(refs: Reference[]): Reference[] {
  return [...refs].sort((a, b) => {
    const fa = (a.authors?.[0]?.family ?? a.title ?? '').toLowerCase();
    const fb = (b.authors?.[0]?.family ?? b.title ?? '').toLowerCase();
    return fa.localeCompare(fb) || (a.year ?? 0) - (b.year ?? 0) || (a.title ?? '').localeCompare(b.title ?? '');
  });
}

// ---------------------------------------------------------------------------
// Reference construction / editing
// ---------------------------------------------------------------------------

export type NewReference = Omit<Reference, 'id' | 'createdAt' | 'updatedAt' | 'key'> & { key?: string };

/** Create a reference with a unique key and timestamps. */
export function createReference(input: NewReference, id: string, existingKeys?: Iterable<string>, now = Date.now()): Reference {
  const key = input.key?.trim() ? normalizeKey(input.key) : makeCitationKey(input, existingKeys ?? []);
  return {
    ...input,
    id,
    key: avoidKeyCollision(key, existingKeys),
    createdAt: now,
    updatedAt: now,
  };
}

function avoidKeyCollision(key: string, existing?: Iterable<string>): string {
  const used = new Set<string>(existing ?? []);
  if (!used.has(key)) return key;
  let n = 2;
  while (used.has(`${key}${n}`)) n++;
  return `${key}${n}`;
}

/** Apply edits to a reference, keeping its key unique when renamed. */
export function patchReference(ref: Reference, patch: Partial<Reference>, otherKeys?: Iterable<string>, now = Date.now()): Reference {
  const next = { ...ref, ...patch, updatedAt: now };
  if (patch.key !== undefined && patch.key.trim()) {
    const used = new Set<string>(otherKeys ?? []);
    used.delete(ref.key);
    next.key = avoidKeyCollision(normalizeKey(patch.key), used);
  }
  return next;
}

/** Rename every `[@old]` citation in the workspace's notes when a key changes. */
export function renameCitationKey(pages: Page[], from: string, to: string): { pages: Page[]; changed: boolean } {
  let changed = false;
  const re = new RegExp(`\\[(-?)@${escapeRegExp(from)}(?![\\w:.-])`, 'g');
  const next = pages.map((p) => {
    let pageChanged = false;
    const tiles = p.tiles.map((t) => {
      if (t.type !== 'note' && t.type !== 'callout') return t;
      const content = t.content ?? '';
      if (!content.includes('@')) return t;
      const replaced = content.replace(re, (_m, dash: string) => `[${dash}@${to}`);
      if (replaced === content) return t;
      pageChanged = true;
      return { ...t, content: replaced };
    });
    if (!pageChanged) return p;
    changed = true;
    return { ...p, tiles };
  });
  return { pages: changed ? next : pages, changed };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Pages that cite a given reference key. */
export function pagesCitingKey(pages: Page[], key: string): Page[] {
  return pages.filter((p) => citedKeysOnPage(p).includes(key));
}

/** Every citation key used anywhere in the workspace. */
export function usedCitationKeys(pages: Page[]): Set<string> {
  const out = new Set<string>();
  for (const p of pages) for (const k of citedKeysOnPage(p)) out.add(k);
  return out;
}

// ---------------------------------------------------------------------------
// CSL-JSON conversion
// ---------------------------------------------------------------------------

interface CslName {
  family?: string;
  given?: string;
  literal?: string;
  name?: string;
}

interface CslItem {
  id?: string | number;
  type?: string;
  title?: string;
  author?: CslName[];
  editor?: CslName[];
  issued?: { 'date-parts'?: (number | string)[][] } | string;
  container_title?: string;
  'container-title'?: string;
  collection_title?: string;
  volume?: string | number;
  issue?: string | number;
  page?: string | number;
  publisher?: string;
  ['publisher-place']?: string;
  DOI?: string;
  doi?: string;
  URL?: string;
  url?: string;
  accessed?: { 'date-parts'?: (number | string)[][] };
  abstract?: string;
  keyword?: string;
  note?: string;
  edition?: string | number;
  key?: string;
  citationKey?: string;
  [k: string]: unknown;
}

function cslNameToRefName(n: CslName): RefName | null {
  if (n.literal) return { family: String(n.literal), literal: true };
  if (n.name) return { family: String(n.name), literal: true };
  const family = n.family ? String(n.family).trim() : '';
  const given = n.given ? String(n.given).trim() : '';
  if (!family && !given) return null;
  return family ? { family, ...(given ? { given } : {}) } : { family: given, literal: true };
}

function cslType(t: string | undefined): RefType {
  switch ((t ?? '').toLowerCase()) {
    case 'article-journal':
    case 'journal-article':
    case 'article':
      return 'article-journal';
    case 'book-chapter':
      return 'chapter';
    case 'proceedings-article':
      return 'article-journal';
    case 'posted-content':
    case 'preprint':
      return 'manuscript';
    case 'dissertation':
      return 'thesis';
    case 'book-section':
      return 'chapter';
    case 'article-magazine':
      return 'article-magazine';
    case 'article-newspaper':
      return 'article-newspaper';
    case 'book':
      return 'book';
    case 'chapter':
      return 'chapter';
    case 'report':
      return 'report';
    case 'thesis':
      return 'thesis';
    case 'webpage':
    case 'post-weblog':
      return 'webpage';
    case 'dataset':
      return 'dataset';
    case 'software':
    case 'program':
      return 'software';
    case 'manuscript':
      return 'manuscript';
    default:
      return 'other';
  }
}

function datePartsFromCsl(issued: CslItem['issued']): { year?: number; date?: string } {
  if (!issued) return {};
  if (typeof issued === 'string') {
    const m = /^(\d{4})(?:[-/](\d{1,2}))?(?:[-/](\d{1,2}))?/.exec(issued.trim());
    if (!m) return {};
    return { year: Number(m[1]), date: m[2] ? `${m[1]}-${m[2].padStart(2, '0')}${m[3] ? `-${m[3].padStart(2, '0')}` : ''}` : m[1] };
  }
  const parts = issued['date-parts']?.[0];
  if (!parts || !parts.length) return {};
  const year = Number(parts[0]);
  if (!Number.isFinite(year)) return {};
  if (parts.length >= 3) return { year, date: `${year}-${String(parts[1]).padStart(2, '0')}-${String(parts[2]).padStart(2, '0')}` };
  if (parts.length === 2) return { year, date: `${year}-${String(parts[1]).padStart(2, '0')}` };
  return { year, date: String(year) };
}

function str(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  return s || undefined;
}

/** Convert one CSL-JSON item (Zotero export, Crossref, …) into a Reference draft. */
export function referenceFromCsl(item: CslItem, source: Reference['source'] = 'import'): NewReference {
  const authors = (item.author ?? []).map(cslNameToRefName).filter((n): n is RefName => !!n);
  const editors = (item.editor ?? []).map(cslNameToRefName).filter((n): n is RefName => !!n);
  const { year, date } = datePartsFromCsl(item.issued);
  const access = item.accessed ? datePartsFromCsl({ 'date-parts': item.accessed['date-parts'] }) : undefined;
  const pages = str(item.page);
  const tags = str(item.keyword)
    ?.split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const keyHint = str(item.citationKey) || str(item.key);
  return {
    type: cslType(item.type),
    title: str(item.title) ?? 'Untitled',
    ...(authors.length ? { authors } : {}),
    ...(editors.length ? { editors } : {}),
    ...(year ? { year } : {}),
    ...(date && date.length > 4 ? { date } : {}),
    ...(str(item['container-title']) || str(item.container_title) || str(item.collection_title)
      ? { container: str(item['container-title']) || str(item.container_title) || str(item.collection_title) }
      : {}),
    ...(str(item.volume) ? { volume: str(item.volume) } : {}),
    ...(str(item.issue) ? { issue: str(item.issue) } : {}),
    ...(pages ? { pages } : {}),
    ...(str(item.publisher) ? { publisher: str(item.publisher) } : {}),
    ...(str(item['publisher-place']) ? { place: str(item['publisher-place']) } : {}),
    ...(str(item.DOI) || str(item.doi) ? { doi: str(item.DOI) || str(item.doi) } : {}),
    ...(str(item.URL) || str(item.url) ? { url: str(item.URL) || str(item.url) } : {}),
    ...(access?.date ? { accessed: access.date } : {}),
    ...(str(item.abstract) ? { abstract: str(item.abstract) } : {}),
    ...(str(item.edition) ? { edition: str(item.edition) } : {}),
    ...(tags?.length ? { tags } : {}),
    ...(str(item.note) ? { notes: str(item.note) } : {}),
    ...(keyHint ? { key: keyHint } : {}),
    source,
  };
}

/** Serialise a Reference to CSL-JSON (for export and Zotero-compatible tools). */
export function referenceToCsl(ref: Reference): Record<string, unknown> {
  const names = (list: RefName[] | undefined) =>
    list?.map((n) => (n.literal || !n.given ? { literal: n.family } : { family: n.family, given: n.given }));
  const out: Record<string, unknown> = {
    id: ref.key,
    type: ref.type,
    title: ref.title,
  };
  if (ref.authors?.length) out.author = names(ref.authors);
  if (ref.editors?.length) out.editor = names(ref.editors);
  if (ref.year || ref.date) {
    const m = /^(\d{4})(?:[-/](\d{1,2}))?(?:[-/](\d{1,2}))?/.exec(ref.date ?? '');
    const year = ref.year ?? (m ? Number(m[1]) : undefined);
    if (year) {
      const parts: number[] = [year];
      if (m?.[2]) parts.push(Number(m[2]));
      if (m?.[3]) parts.push(Number(m[3]));
      out.issued = { 'date-parts': [parts] };
    }
  }
  if (ref.container) out['container-title'] = ref.container;
  if (ref.volume) out.volume = ref.volume;
  if (ref.issue) out.issue = ref.issue;
  if (ref.pages) out.page = ref.pages;
  if (ref.publisher) out.publisher = ref.publisher;
  if (ref.place) out['publisher-place'] = ref.place;
  if (ref.edition) out.edition = ref.edition;
  if (ref.doi) out.DOI = ref.doi;
  if (ref.url) out.URL = ref.url;
  if (ref.accessed) {
    const m = /^(\d{4})(?:[-/](\d{1,2}))?(?:[-/](\d{1,2}))?/.exec(ref.accessed);
    if (m) {
      const parts: number[] = [Number(m[1])];
      if (m[2]) parts.push(Number(m[2]));
      if (m[3]) parts.push(Number(m[3]));
      out.accessed = { 'date-parts': [parts] };
    }
  }
  if (ref.abstract) out.abstract = ref.abstract;
  if (ref.tags?.length) out.keyword = ref.tags.join(', ');
  if (ref.notes) out.note = ref.notes;
  return out;
}

/** Parse CSL-JSON (single item, array, or `{ items: [...] }`). */
export function parseCslJson(text: string): NewReference[] {
  const data = JSON.parse(text) as unknown;
  const items: CslItem[] = Array.isArray(data)
    ? (data as CslItem[])
    : data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)
      ? ((data as { items: CslItem[] }).items)
      : data && typeof data === 'object'
        ? [data as CslItem]
        : [];
  return items.filter((i) => i && typeof i === 'object').map((i) => referenceFromCsl(i, 'import'));
}

// ---------------------------------------------------------------------------
// BibTeX
// ---------------------------------------------------------------------------

function stripTexBraces(s: string): string {
  return s
    .replace(/[{}]/g, '')
    .replace(/\\(?:textit|textbf|emph|mathrm|textrm|textsc)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\_/g, '_')
    .replace(/---?/g, '–')
    .replace(/~/g, ' ')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function bibType(t: string): RefType {
  switch (t.toLowerCase()) {
    case 'article':
      return 'article-journal';
    case 'book':
    case 'booklet':
      return 'book';
    case 'inbook':
    case 'incollection':
    case 'inproceedings':
      return 'chapter';
    case 'phdthesis':
    case 'mastersthesis':
    case 'thesis':
      return 'thesis';
    case 'techreport':
    case 'report':
      return 'report';
    case 'electronic':
    case 'online':
    case 'webpage':
    case 'misc':
      return 'webpage';
    case 'dataset':
      return 'dataset';
    case 'software':
      return 'software';
    case 'unpublished':
      return 'manuscript';
    default:
      return 'other';
  }
}

/** Split BibTeX author lists on top-level ` and `. */
function splitBibAuthors(value: string): RefName[] {
  const out: RefName[] = [];
  let depth = 0;
  let buf = '';
  const flush = () => {
    const v = buf.trim();
    buf = '';
    if (!v) return;
    if (/^\{.*\}$/.test(v)) {
      out.push({ family: stripTexBraces(v), literal: true });
      return;
    }
    const parts = v.split(/\s*,\s*/);
    if (parts.length >= 2) {
      out.push({ family: stripTexBraces(parts[0]), ...(parts[1] ? { given: stripTexBraces(parts[1]) } : {}) });
    } else {
      const words = v.split(/\s+/);
      if (words.length === 1) out.push({ family: stripTexBraces(words[0]), literal: true });
      else out.push({ family: stripTexBraces(words[words.length - 1]), given: stripTexBraces(words.slice(0, -1).join(' ')) });
    }
  };
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (depth === 0 && /\s/.test(ch) && /^\s+and\s+/i.test(value.slice(i))) {
      flush();
      i += /^\s+and/i.exec(value.slice(i))![0].length - 1;
      continue;
    }
    buf += ch;
  }
  flush();
  return out;
}

/** Parse a BibTeX file into reference drafts. */
export function parseBibTeX(text: string): NewReference[] {
  const out: NewReference[] = [];
  const re = /@(\w+)\s*\{\s*([^,\s]+)\s*,/g;
  const entries: { type: string; bibkey: string; start: number; bodyStart: number }[] = [];
  for (const m of text.matchAll(re)) {
    entries.push({ type: m[1], bibkey: m[2], start: m.index ?? 0, bodyStart: (m.index ?? 0) + m[0].length });
  }
  for (let e = 0; e < entries.length; e++) {
    const entry = entries[e];
    if (/^(comment|preamble|string)$/i.test(entry.type)) continue;
    const next = entries[e + 1]?.start ?? text.length;
    const body = text.slice(entry.bodyStart, next);
    const fields: Record<string, string> = {};
    const fieldRe = /(\w+)\s*=\s*(\{(?:[^{}]|\{[^{}]*\})*\}|"[^"]*"|[^,\n}]+)\s*,?/g;
    for (const fm of body.matchAll(fieldRe)) {
      let v = fm[2].trim();
      if ((v.startsWith('{') && v.endsWith('}')) || (v.startsWith('"') && v.endsWith('"'))) v = v.slice(1, -1);
      fields[fm[1].toLowerCase()] = v;
    }
    const authors = fields.author ? splitBibAuthors(fields.author) : undefined;
    const editors = fields.editor ? splitBibAuthors(fields.editor) : undefined;
    const yearMatch = /(\d{4})/.exec(fields.year ?? fields.date ?? '');
    const pages = fields.pages ? fields.pages.replace(/--/g, '–') : undefined;
    const type = bibType(entry.type);
    out.push({
      key: entry.bibkey,
      type,
      title: stripTexBraces(fields.title ?? 'Untitled'),
      ...(authors?.length ? { authors } : {}),
      ...(editors?.length ? { editors } : {}),
      ...(yearMatch ? { year: Number(yearMatch[1]) } : {}),
      ...(fields.journal || fields.booktitle || fields.journaltitle
        ? { container: stripTexBraces(fields.journal || fields.booktitle || fields.journaltitle) }
        : {}),
      ...(fields.volume ? { volume: fields.volume } : {}),
      ...(fields.number || fields.issue ? { issue: fields.number || fields.issue } : {}),
      ...(pages ? { pages } : {}),
      ...(fields.publisher ? { publisher: stripTexBraces(fields.publisher) } : {}),
      ...(fields.address || fields.location ? { place: stripTexBraces(fields.address || fields.location) } : {}),
      ...(fields.doi ? { doi: fields.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '') } : {}),
      ...(fields.url ? { url: fields.url } : {}),
      ...(fields.urldate ? { accessed: fields.urldate } : {}),
      ...(fields.edition ? { edition: fields.edition } : {}),
      ...(fields.abstract ? { abstract: stripTexBraces(fields.abstract) } : {}),
      ...(fields.keywords ? { tags: fields.keywords.split(/[,;]/).map((s) => s.trim()).filter(Boolean) } : {}),
      ...(fields.note ? { notes: stripTexBraces(fields.note) } : {}),
      source: 'import',
    });
  }
  return out;
}

/** Export references as a BibTeX file. */
export function toBibTeX(refs: Reference[]): string {
  const esc = (s: string) => s.replace(/([&%$#_])/g, '\\$1');
  return refs
    .map((r) => {
      const type = r.type === 'article-journal' || r.type === 'article-magazine' || r.type === 'article-newspaper' ? 'article' : r.type === 'chapter' ? 'incollection' : r.type === 'webpage' ? 'misc' : r.type === 'thesis' ? 'phdthesis' : r.type === 'report' ? 'techreport' : r.type === 'book' ? 'book' : 'misc';
      const fields: [string, string | undefined][] = [
        ['author', r.authors?.map((a) => (a.given ? `${a.family}, ${a.given}` : a.literal ? `{${a.family}}` : a.family)).join(' and ')],
        ['title', r.title],
        ['journal', isArticle(r) ? r.container : undefined],
        ['booktitle', r.type === 'chapter' ? r.container : undefined],
        ['year', r.year ? String(r.year) : undefined],
        ['volume', r.volume],
        ['number', r.issue],
        ['pages', r.pages?.replace(/–/g, '--')],
        ['publisher', r.publisher],
        ['address', r.place],
        ['edition', r.edition],
        ['doi', r.doi],
        ['url', r.url],
        ['urldate', r.accessed],
        ['keywords', r.tags?.join(', ')],
      ];
      const body = fields
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => `  ${k} = {${esc(v as string)}},`)
        .join('\n');
      return `@${type}{${r.key},\n${body}\n}`;
    })
    .join('\n\n');
}

function isArticle(r: Reference): boolean {
  return r.type === 'article-journal' || r.type === 'article-magazine' || r.type === 'article-newspaper';
}

// ---------------------------------------------------------------------------
// RIS
// ---------------------------------------------------------------------------

function risType(t: string | undefined): RefType {
  const tag = (t ?? '').toUpperCase();
  if (tag.startsWith('JOUR') || tag.startsWith('EJOUR') || tag.startsWith('MGZN') || tag.startsWith('NEWS')) return 'article-journal';
  if (tag.startsWith('CHAP')) return 'chapter';
  if (tag.startsWith('BOOK') || tag.startsWith('EBOOK')) return 'book';
  if (tag.startsWith('THES')) return 'thesis';
  if (tag.startsWith('RPRT')) return 'report';
  if (tag.startsWith('ELEC') || tag.startsWith('WEB')) return 'webpage';
  if (tag.startsWith('DATA')) return 'dataset';
  if (tag.startsWith('COMP')) return 'software';
  if (tag.startsWith('UNPB')) return 'manuscript';
  return 'other';
}

/** Parse an RIS file (Zotero, PubMed, EndNote, Mendeley exports). */
export function parseRis(text: string): NewReference[] {
  const out: NewReference[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let cur: Record<string, string[]> | null = null;
  const flush = () => {
    if (!cur) return;
    const get = (k: string) => cur![k]?.[0]?.trim();
    const authors: RefName[] = [];
    for (const a of cur.AU ?? cur.A1 ?? []) {
      const v = a.trim();
      if (!v) continue;
      const m = /^([^,]+),\s*(.+)$/.exec(v);
      if (m) authors.push({ family: m[1].trim(), given: m[2].trim() });
      else {
        const words = v.split(/\s+/);
        if (words.length === 1) authors.push({ family: words[0], literal: true });
        else authors.push({ family: words[words.length - 1], given: words.slice(0, -1).join(' ') });
      }
    }
    const yearStr = get('PY') ?? get('Y1') ?? get('DA');
    const ym = /(\d{4})/.exec(yearStr ?? '');
    const dateStr = get('DA') ?? yearStr;
    const dm = dateStr ? /^(\d{4})(?:[-/](\d{1,2}))?(?:[-/](\d{1,2}))?/.exec(dateStr.trim()) : null;
    out.push({
      ...(get('ID') ? { key: get('ID') } : {}),
      type: risType(get('TY')),
      title: (get('TI') ?? get('T1') ?? 'Untitled').replace(/<[^>]+>/g, ''),
      ...(authors.length ? { authors } : {}),
      ...(ym ? { year: Number(ym[1]) } : {}),
      ...(dm && (dm[2] || dm[3]) ? { date: dm[3] ? `${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}` : `${dm[1]}-${dm[2].padStart(2, '0')}` } : {}),
      ...(get('JO') || get('JF') || get('T2') || get('JA') ? { container: (get('JO') ?? get('JF') ?? get('T2') ?? get('JA'))!.trim() } : {}),
      ...(get('VL') ? { volume: get('VL') } : {}),
      ...(get('IS') ? { issue: get('IS') } : {}),
      ...(get('SP') || get('EP') ? { pages: [get('SP'), get('EP')].filter(Boolean).join('–') } : {}),
      ...(get('PB') ? { publisher: get('PB') } : {}),
      ...(get('CY') || get('PP') ? { place: get('CY') ?? get('PP') } : {}),
      ...(get('ET') ? { edition: get('ET') } : {}),
      ...(get('DO') ? { doi: get('DO')!.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '') } : {}),
      ...(get('UR') || get('L2') ? { url: get('UR') ?? get('L2') } : {}),
      ...(get('Y2') || get('Y1') ? { accessed: (get('Y2') ?? '').replace(/\//g, '-') || undefined } : {}),
      ...(get('AB') ? { abstract: get('AB')!.trim() } : {}),
      ...(cur.KW?.length ? { tags: cur.KW.map((k) => k.trim()).filter(Boolean) } : {}),
      ...(get('N1') ? { notes: get('N1')!.trim() } : {}),
      source: 'import',
    });
    cur = null;
  };
  for (const line of lines) {
    const m = /^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/.exec(line.trimEnd());
    if (!m) {
      if (line.trim() === 'ER') {
        flush();
        cur = null;
      }
      continue;
    }
    const [, tag, value] = m;
    if (tag === 'TY') {
      if (cur) flush();
      cur = {};
    }
    if (!cur) continue;
    (cur[tag] ??= []).push(value);
    if (tag === 'ER') flush();
  }
  flush();
  return out;
}

/** Export references in RIS format. */
export function toRis(refs: Reference[]): string {
  return refs
    .map((r) => {
      const ty = r.type === 'chapter' ? 'CHAP' : r.type === 'book' ? 'BOOK' : r.type === 'thesis' ? 'THES' : r.type === 'report' ? 'RPRT' : r.type === 'webpage' ? 'ELEC' : isArticle(r) ? 'JOUR' : 'GEN';
      const lines = [`TY  - ${ty}`, `ID  - ${r.key}`, `TI  - ${r.title}`];
      for (const a of r.authors ?? []) lines.push(`AU  - ${a.given ? `${a.family}, ${a.given}` : a.family}`);
      if (r.year) lines.push(`PY  - ${r.year}`);
      if (r.container) lines.push(`${r.type === 'chapter' ? 'BT' : 'JO'}  - ${r.container}`);
      if (r.volume) lines.push(`VL  - ${r.volume}`);
      if (r.issue) lines.push(`IS  - ${r.issue}`);
      if (r.pages) {
        const [sp, ep] = r.pages.split(/[-–—]/);
        lines.push(`SP  - ${sp}`);
        if (ep) lines.push(`EP  - ${ep}`);
      }
      if (r.publisher) lines.push(`PB  - ${r.publisher}`);
      if (r.place) lines.push(`CY  - ${r.place}`);
      if (r.doi) lines.push(`DO  - ${r.doi}`);
      if (r.url) lines.push(`UR  - ${r.url}`);
      if (r.abstract) lines.push(`AB  - ${r.abstract}`);
      lines.push('ER  - ');
      return lines.join('\n');
    })
    .join('\n\n');
}

/** Auto-detect the format of pasted/imported bibliographic text and parse it. */
export function parseReferencesImport(text: string, format: 'auto' | 'csl' | 'bibtex' | 'ris' = 'auto'): { format: 'csl' | 'bibtex' | 'ris'; refs: NewReference[] } {
  const t = text.trim();
  if (!t) return { format: 'csl', refs: [] };
  const isRis = /^\s*TY\s{1,2}-\s/m.test(t);
  const isBib = /@\w+\s*\{\s*[^,\s]+\s*,/.test(t);
  const fmt = format !== 'auto' ? format : isRis ? 'ris' : isBib ? 'bibtex' : 'csl';
  if (fmt === 'ris') return { format: 'ris', refs: parseRis(t) };
  if (fmt === 'bibtex') return { format: 'bibtex', refs: parseBibTeX(t) };
  return { format: 'csl', refs: parseCslJson(t) };
}

// ---------------------------------------------------------------------------
// DOI lookup (Crossref) — browser friendly, no API key needed
// ---------------------------------------------------------------------------

export const CROSSREF_API = 'https://api.crossref.org/works/';

/** Normalise free text like "https://doi.org/10.1056/NEJMoa…" to a bare DOI. */
export function normalizeDoi(input: string): string {
  return input
    .trim()
    .replace(/^doi:\s*/i, '')
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^https?:\/\/www\.doi\.org\//i, '');
}

/** Convert a Crossref `message` object into a reference draft. */
export function referenceFromCrossref(msg: Record<string, unknown>): NewReference {
  const authors = ((msg.author as { family?: string; given?: string; name?: string }[] | undefined) ?? [])
    .map((a): RefName | null => (a.family ? { family: a.family, ...(a.given ? { given: a.given } : {}) } : a.name ? { family: a.name, literal: true } : null))
    .filter((n): n is RefName => !!n);
  const editors = ((msg.editor as { family?: string; given?: string }[] | undefined) ?? [])
    .map((a): RefName | null => (a.family ? { family: a.family, ...(a.given ? { given: a.given } : {}) } : null))
    .filter((n): n is RefName => !!n);
  const dateParts = ((msg.issued as { 'date-parts'?: number[][] } | undefined)?.['date-parts']?.[0]) ?? ((msg['published-print'] as { 'date-parts'?: number[][] } | undefined)?.['date-parts']?.[0]) ?? ((msg.published as { 'date-parts'?: number[][] } | undefined)?.['date-parts']?.[0]);
  const year = dateParts?.[0];
  const date = dateParts && dateParts.length >= 2 ? `${dateParts[0]}-${String(dateParts[1]).padStart(2, '0')}${dateParts[2] ? `-${String(dateParts[2]).padStart(2, '0')}` : ''}` : undefined;
  const title = Array.isArray(msg.title) ? String(msg.title[0] ?? '') : String(msg.title ?? '');
  const container = Array.isArray(msg['container-title']) ? String(msg['container-title'][0] ?? '') : '';
  const type = Array.isArray(msg.type) ? String(msg.type[0]) : String(msg.type ?? '');
  const volume = str(msg.volume);
  const issue = str(msg.issue);
  const pages = str(msg.page);
  const publisher = str(msg.publisher);
  const doi = str(msg.DOI);
  const url = str(msg.URL);
  const abstract = str(msg.abstract)?.replace(/<[^>]+>/g, '').trim();
  const edition = str(msg['edition-number']);
  const tags = Array.isArray(msg.subject) ? (msg.subject as string[]).map((s) => s.toLowerCase()) : undefined;
  return {
    type: cslType(type) === 'article-journal' ? 'article-journal' : cslType(type),
    title: title || 'Untitled',
    ...(authors.length ? { authors } : {}),
    ...(editors.length ? { editors } : {}),
    ...(year ? { year } : {}),
    ...(date ? { date } : {}),
    ...(container ? { container } : {}),
    ...(volume ? { volume } : {}),
    ...(issue ? { issue } : {}),
    ...(pages ? { pages: pages.replace(/-/g, '–') } : {}),
    ...(publisher ? { publisher } : {}),
    ...(doi ? { doi } : {}),
    ...(url ? { url } : {}),
    ...(abstract ? { abstract } : {}),
    ...(edition ? { edition } : {}),
    ...(tags?.length ? { tags } : {}),
    source: 'crossref',
  };
}

/**
 * GET a URL as text. In the desktop app, Zotero/Crossref requests go through
 * the Electron main process (the renderer can't reach the local Zotero API
 * from file://); in a browser the global fetch is used.
 */
async function webGetText(url: string, fetchImpl?: typeof fetch, signal?: AbortSignal): Promise<{ status: number; text: string }> {
  const desktop = typeof window !== 'undefined' ? window.synapseDesktop : undefined;
  if (!fetchImpl && desktop?.citationsGet) {
    try {
      return { status: 200, text: await desktop.citationsGet(url) };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const m = /HTTP (\d{3})/.exec(msg);
      if (m) return { status: Number(m[1]), text: '' };
      throw e;
    }
  }
  const f = fetchImpl ?? fetch;
  const res = await f(url, { headers: { Accept: 'application/json' }, signal });
  const text = await res.text();
  // The dev proxy reports an unreachable Zotero as 502 + JSON error.
  if (res.status === 502 && /not reachable on 127\.0\.0\.1/.test(text)) throw new TypeError('Zotero is not reachable on 127.0.0.1:23119');
  return { status: res.status, text };
}

/** Fetch a reference's metadata from Crossref by DOI. */
export async function lookupDoi(doi: string, fetchImpl?: typeof fetch, signal?: AbortSignal): Promise<NewReference> {
  const id = normalizeDoi(doi);
  if (!id) throw new Error('Enter a DOI first');
  let res: { status: number; text: string };
  try {
    res = await webGetText(`${CROSSREF_API}${encodeURIComponent(id)}`, fetchImpl, signal);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/Failed to fetch|NetworkError|fetch failed|Could not reach api\.crossref\.org/i.test(msg)) throw new Error('Could not reach Crossref. Check your internet connection.');
    throw e;
  }
  if (res.status === 404) throw new Error(`No Crossref record found for DOI ${id}`);
  if (res.status < 200 || res.status >= 300) throw new Error(`Crossref lookup failed (HTTP ${res.status})`);
  let data: { message?: Record<string, unknown> };
  try {
    data = JSON.parse(res.text) as { message?: Record<string, unknown> };
  } catch {
    throw new Error('Crossref returned an unreadable response');
  }
  if (!data.message) throw new Error('Crossref returned no record');
  return referenceFromCrossref(data.message);
}

// ---------------------------------------------------------------------------
// Zotero integration
// ---------------------------------------------------------------------------

export const ZOTERO_LOCAL_DEFAULT = 'http://127.0.0.1:23119';

/** Map a Zotero API item (local or web) to a reference draft. */
export function referenceFromZotero(item: Record<string, unknown>, library = '0'): NewReference | null {
  const data = (item.data ?? item) as Record<string, unknown>;
  const itemType = String(data.itemType ?? '');
  const zkey = String(data.key ?? item.key ?? '');
  if (/^(attachment|note|annotation)$/i.test(itemType)) return null;
  type Creator = { creatorType?: string; firstName?: string; lastName?: string; name?: string };
  const creators = (data.creators as Creator[] | undefined) ?? [];
  const toName = (c: Creator): RefName | null =>
    c.name ? { family: c.name, literal: true } : c.lastName ? { family: c.lastName, ...(c.firstName ? { given: c.firstName } : {}) } : null;
  const named = creators.filter((c) => c.creatorType === 'author');
  // Items without an explicit "author" creator type (e.g. some books) use their first creator.
  const authors = (named.length ? named : creators).map(toName).filter((n): n is RefName => !!n);
  const editors = creators.filter((c) => c.creatorType === 'editor').map(toName).filter((n): n is RefName => !!n);
  const dateStr = String(data.date ?? '');
  const ym = /(\d{4})/.exec(dateStr);
  const iso = /^(\d{4})(?:[-/](\d{1,2}))?(?:[-/](\d{1,2}))?/.exec(dateStr.trim());
  const typeMap: Record<string, RefType> = {
    'journalArticle': 'article-journal',
    'magazineArticle': 'article-magazine',
    'newspaperArticle': 'article-newspaper',
    'book': 'book',
    'bookSection': 'chapter',
    'report': 'report',
    'thesis': 'thesis',
    'webPage': 'webpage',
    'dataset': 'dataset',
    'computerProgram': 'software',
    'manuscript': 'manuscript',
    'preprint': 'article-journal',
    'conferencePaper': 'article-journal',
  };
  const tags = ((data.tags as { tag?: string }[] | undefined) ?? []).map((t) => t.tag ?? '').filter(Boolean).map((t) => t.toLowerCase());
  const page = str(data.pages);
  const container = str(data.publicationTitle as string) || str(data.bookTitle as string) || str(data.websiteTitle as string) || str(data.proceedingsTitle as string) || str(data.blogTitle as string);
  const publisher = str(data.publisher as string) || str(data.university as string);
  return {
    type: typeMap[itemType] ?? 'other',
    title: str(data.title as string) ?? 'Untitled',
    ...(authors.length ? { authors } : {}),
    ...(editors.length ? { editors } : {}),
    ...(ym ? { year: Number(ym[1]) } : {}),
    ...(iso && (iso[2] || iso[3]) ? { date: iso[3] ? `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}` : `${iso[1]}-${iso[2].padStart(2, '0')}` } : {}),
    ...(container ? { container } : {}),
    ...(str(data.volume as string) ? { volume: str(data.volume as string) } : {}),
    ...(str(data.issue as string) ? { issue: str(data.issue as string) } : {}),
    ...(page ? { pages: page.replace(/-/g, '–') } : {}),
    ...(publisher ? { publisher } : {}),
    ...(str(data.place as string) ? { place: str(data.place as string) } : {}),
    ...(str(data.edition as string) ? { edition: str(data.edition as string) } : {}),
    ...(str(data.DOI as string) ? { doi: str(data.DOI as string) } : {}),
    ...(str(data.url as string) ? { url: str(data.url as string) } : {}),
    ...(str(data.accessDate as string) ? { accessed: String(data.accessDate).slice(0, 10) } : {}),
    ...(str(data.abstractNote as string) ? { abstract: str(data.abstractNote as string) } : {}),
    ...(tags.length ? { tags } : {}),
    ...(str(data.extra as string) ? { notes: str(data.extra as string) } : {}),
    ...(zkey ? { zoteroKey: zkey, zoteroLibrary: library } : {}),
    source: 'zotero',
  };
}

export interface ZoteroFetchOptions {
  /** Base URL of the local Zotero API (default http://127.0.0.1:23119). */
  localUrl?: string;
  /** Web API key (optional). */
  apiKey?: string;
  /** Numeric Zotero user id for the Web API. */
  userId?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export interface ZoteroFetchResult {
  refs: NewReference[];
  /** Which endpoint answered: local desktop Zotero or the zotero.org Web API. */
  via: 'local' | 'web';
  skipped: number;
}

/** Fetch top-level bibliographic items from Zotero (local API first, then Web API if a key is set). */
export async function fetchZoteroItems(opts: ZoteroFetchOptions = {}): Promise<ZoteroFetchResult> {
  const fetchImpl = opts.fetchImpl;
  const local = (opts.localUrl || ZOTERO_LOCAL_DEFAULT).replace(/\/+$/, '');
  let lastError: unknown = null;
  const parse = (text: string): ZoteroFetchResult | null => {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return null;
    }
    if (!Array.isArray(data)) return null;
    const refs: NewReference[] = [];
    let skipped = 0;
    for (const it of data) {
      const r = referenceFromZotero(it as Record<string, unknown>, opts.apiKey ? (opts.userId ?? '') : '0');
      if (r) refs.push(r);
      else skipped++;
    }
    return { refs, via: opts.apiKey ? 'web' : 'local', skipped };
  };

  if (!opts.apiKey) {
    // 1) Local Zotero 7 API (no key needed; Zotero must be running).
    // In a browser (not the desktop app) the request goes through the dev
    // server's `/zotero` proxy first, since Zotero's local API has no CORS headers.
    const inDesktop = typeof window !== 'undefined' && !!window.synapseDesktop;
    const servedOverHttp = typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
    const bases = !fetchImpl && !inDesktop && servedOverHttp ? ['/zotero', local] : [local];
    for (const base of bases) {
      for (const endpoint of ['/api/users/0/items/top?format=json&limit=100', '/api/users/0/items?format=json&limit=100']) {
        try {
          const res = await webGetText(`${base}${endpoint}`, fetchImpl, opts.signal);
          if (res.status < 200 || res.status >= 300) {
            lastError = new Error(`Zotero local API replied HTTP ${res.status}`);
            continue;
          }
          const parsed = parse(res.text);
          if (parsed) return parsed;
        } catch (e) {
          lastError = e;
        }
      }
    }
  }
  if (opts.apiKey && opts.userId) {
    // 2) Zotero Web API v3.
    const url = `https://api.zotero.org/users/${encodeURIComponent(opts.userId)}/items/top?format=json&limit=100&key=${encodeURIComponent(opts.apiKey)}`;
    try {
      const res = await webGetText(url, fetchImpl, opts.signal);
      if (res.status === 403) throw new Error('Zotero rejected the API key (HTTP 403). Check the key and user ID.');
      if (res.status < 200 || res.status >= 300) throw new Error(`Zotero Web API replied HTTP ${res.status}`);
      const parsed = parse(res.text);
      if (parsed) return parsed;
    } catch (e) {
      lastError = e;
    }
  }
  if (lastError instanceof Error) {
    // The dev proxy answers 502 with a JSON error when Zotero isn't running.
    if (/Failed to fetch|NetworkError|ECONNREFUSED|fetch failed|Could not reach 127\.0\.0\.1|Could not reach localhost|not reachable on 127\.0\.0\.1/i.test(lastError.message)) {
      throw new Error('Could not reach Zotero. Make sure Zotero 7 is running (and, in the desktop app, that “Allow other applications on this computer to communicate with Zotero” is enabled in Settings → Advanced → Miscellaneous).');
    }
    throw lastError;
  }
  throw new Error('Zotero returned no items.');
}
export interface ZoteroSyncResult {
  added: number;
  updated: number;
  total: number;
}

/**
 * Merge Zotero items into the library. Items already linked by `zoteroKey`
 * are refreshed (keeping their local citation key so notes keep working);
 * new items are added with generated keys.
 */
export function mergeZoteroReferences(
  existing: Reference[],
  incoming: NewReference[],
  makeId: () => string,
  now = Date.now(),
): { references: Reference[]; added: number; updated: number } {
  const byZotero = new Map<string, Reference>();
  for (const r of existing) if (r.zoteroKey) byZotero.set(r.zoteroKey, r);
  const usedKeys = new Set(existing.map((r) => r.key));
  const refs = [...existing];
  let added = 0;
  let updated = 0;
  for (const inc of incoming) {
    if (inc.zoteroKey) {
      const cur = byZotero.get(inc.zoteroKey);
      if (cur) {
        const merged: Reference = {
          ...cur,
          type: inc.type,
          title: inc.title,
          authors: inc.authors,
          editors: inc.editors,
          year: inc.year,
          date: inc.date,
          container: inc.container,
          volume: inc.volume,
          issue: inc.issue,
          pages: inc.pages,
          publisher: inc.publisher,
          place: inc.place,
          edition: inc.edition,
          doi: inc.doi,
          url: inc.url,
          accessed: inc.accessed,
          abstract: inc.abstract,
          tags: inc.tags,
          notes: inc.notes,
          updatedAt: now,
          // Keep the local citation key; notes reference it.
          key: cur.key,
        };
        const idx = refs.findIndex((r) => r.id === cur.id);
        if (idx !== -1) {
          const changed = JSON.stringify({ ...cur, updatedAt: 0 }) !== JSON.stringify({ ...merged, updatedAt: 0 });
          if (changed) {
            refs[idx] = merged;
            updated++;
          }
        }
        continue;
      }
    }
    const key = inc.key ? avoidKeyCollision(normalizeKey(inc.key), usedKeys) : makeCitationKey(inc, usedKeys);
    usedKeys.add(key);
    refs.push({ ...inc, id: makeId(), key, createdAt: now, updatedAt: now });
    added++;
  }
  return { references: refs, added, updated };
}

// ---------------------------------------------------------------------------
// Workspace helpers
// ---------------------------------------------------------------------------

/** All references in the workspace (library), or an empty list. */
export function libraryOf(ws: Pick<Workspace, 'references'> | undefined): Reference[] {
  return ws?.references ?? [];
}

/** Search the library by author, title, journal, year, key or DOI. */
export function searchReferences(refs: Reference[], query: string): Reference[] {
  const q = query.trim().toLowerCase();
  if (!q) return refs;
  const words = q.split(/\s+/);
  return refs.filter((r) => {
    const hay = [r.key, r.title, r.container, r.publisher, r.doi, r.year ? String(r.year) : '', ...(r.authors ?? []).map((a) => `${a.given ?? ''} ${a.family}`), ...(r.tags ?? [])].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Format a single reference for copying as a full citation. */
export function formatOne(ref: Reference, styleId: string | undefined): string {
  return formatReference(ref, styleId);
}

/**
 * Props for `MarkdownView` that render `[@key]` citations and `:::bibliography`
 * for a page. React-free (a plain function over workspace data).
 */
export interface CitationRenderProps {
  citations: CitationLookup | null;
  citationStyle: string;
  bibliography: (opts: { all: boolean }) => BibliographyEntry[];
}

export function citationRenderProps(page: Page | null, references: Reference[] | undefined, styleId: string | undefined, onCitation?: (tokens: CitationToken[]) => void): CitationRenderProps & { onCitation?: (tokens: CitationToken[]) => void } {
  const style = getCitationStyle(styleId);
  const lookup = page ? citationLookupForPage(page, references, style.id) : null;
  return {
    citations: lookup,
    citationStyle: style.id,
    bibliography: (opts) => buildBibliography(page, references, style.id, opts),
    ...(onCitation ? { onCitation } : {}),
  };
}

export { REF_TYPES };
