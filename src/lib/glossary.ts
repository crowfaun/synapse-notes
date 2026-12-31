import type { ChatMessage, Folder, GlossaryScope, GlossaryTerm, Page } from './types';
import { folderSubtree } from './folders';

/** A term as consumed by the markdown renderer. */
export interface GlossaryMatchTerm {
  id?: string;
  term: string;
  aliases?: string[];
  definition?: string;
  /** Where the term applies (shown on the hover card). */
  scope?: GlossaryScope;
  /** True when the definition was drafted by AI. */
  aiGenerated?: boolean;
}

export interface GlossaryMatch {
  start: number;
  end: number;
  termId?: string;
  /** The canonical term name. */
  term: string;
  definition?: string;
  scope?: GlossaryScope;
  aiGenerated?: boolean;
}

export interface GlossaryMatchOptions {
  caseSensitive?: boolean;
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

/** Trim and collapse whitespace in a term name. */
export function normalizeTerm(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** All surface forms of a term (the name plus aliases), longest first. */
export function surfaceForms(term: Pick<GlossaryTerm, 'term' | 'aliases'>): string[] {
  const forms = [term.term, ...(term.aliases ?? [])].map(normalizeTerm).filter(Boolean);
  return [...new Set(forms)].sort((a, b) => b.length - a.length);
}

/** True when the term is visible on the given page. */
export function termAppliesToPage(term: Pick<GlossaryTerm, 'scope'>, page: Pick<Page, 'id' | 'folderId'>, folders: Folder[]): boolean {
  const scope = term.scope;
  if (scope.kind === 'vault') return true;
  if (scope.kind === 'page') return scope.pageId === page.id;
  if (!page.folderId) return false;
  return scope.folderIds.some((fid) => folderSubtree(folders, fid).has(page.folderId as string));
}

/** Terms visible on a page, longest surface form first so matching prefers specific terms. */
export function termsForPage(terms: GlossaryTerm[] | undefined, page: Pick<Page, 'id' | 'folderId'>, folders: Folder[]): GlossaryTerm[] {
  if (!terms?.length) return [];
  return terms
    .filter((t) => termAppliesToPage(t, page, folders))
    .sort((a, b) => {
      const la = Math.max(...surfaceForms(a).map((s) => s.length), 0);
      const lb = Math.max(...surfaceForms(b).map((s) => s.length), 0);
      return lb - la || a.term.localeCompare(b.term);
    });
}

/**
 * Find glossary terms in plain text. Matches whole words only, prefers the
 * longest surface form at each position, and never overlaps.
 */
export function findTermMatches(text: string, terms: GlossaryMatchTerm[] | undefined, opts: GlossaryMatchOptions = {}): GlossaryMatch[] {
  if (!text || !terms?.length) return [];
  const caseSensitive = !!opts.caseSensitive;
  const candidates: { form: string; needle: string; term: GlossaryMatchTerm }[] = [];
  for (const t of terms) {
    for (const form of surfaceForms(t)) {
      candidates.push({ form, needle: caseSensitive ? form : form.toLowerCase(), term: t });
    }
  }
  if (!candidates.length) return [];
  candidates.sort((a, b) => b.needle.length - a.needle.length);

  const hay = caseSensitive ? text : text.toLowerCase();
  const out: GlossaryMatch[] = [];
  let i = 0;
  while (i < hay.length) {
    let hit: (typeof candidates)[number] | null = null;
    for (const c of candidates) {
      if (!hay.startsWith(c.needle, i)) continue;
      const end = i + c.needle.length;
      const first = c.form[0];
      const last = c.form[c.form.length - 1];
      if (WORD_CHAR.test(first) && i > 0 && WORD_CHAR.test(text[i - 1])) continue;
      if (WORD_CHAR.test(last) && end < text.length && WORD_CHAR.test(text[end])) continue;
      hit = c;
      break;
    }
    if (hit) {
      out.push({ start: i, end: i + hit.needle.length, termId: hit.term.id, term: hit.term.term, definition: hit.term.definition, scope: hit.term.scope, aiGenerated: hit.term.aiGenerated });
      i += hit.needle.length;
    } else {
      i++;
    }
  }
  return out;
}

/** Human-readable label for a scope. */
export function scopeLabel(scope: GlossaryScope, folders: Folder[], pages?: Pick<Page, 'id' | 'title'>[]): string {
  if (scope.kind === 'vault') return 'Entire vault';
  if (scope.kind === 'page') {
    const p = pages?.find((x) => x.id === scope.pageId);
    return p ? `Page · ${p.title}` : 'This page';
  }
  const names = scope.folderIds.map((id) => folders.find((f) => f.id === id)?.name).filter((n): n is string => !!n);
  if (!names.length) return 'Folders';
  return names.length <= 2 ? `Folders · ${names.join(', ')}` : `Folders · ${names[0]} +${names.length - 1}`;
}

/** Short badge text for a scope. */
export function scopeKindLabel(scope: GlossaryScope): string {
  if (scope.kind === 'vault') return 'Vault';
  if (scope.kind === 'page') return 'Page';
  return 'Folders';
}

/** Group terms alphabetically for the full glossary view. */
export function groupTermsByLetter(terms: GlossaryTerm[]): { letter: string; terms: GlossaryTerm[] }[] {
  const map = new Map<string, GlossaryTerm[]>();
  for (const t of terms) {
    const ch = normalizeTerm(t.term).charAt(0).toUpperCase();
    const letter = /[A-Z]/.test(ch) ? ch : '#';
    const list = map.get(letter) ?? [];
    list.push(t);
    map.set(letter, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b)))
    .map(([letter, list]) => ({ letter, terms: list.sort((a, b) => a.term.localeCompare(b.term)) }));
}

/** Pages whose note content mentions the term. */
export function pagesWithTerm(term: Pick<GlossaryTerm, 'term' | 'aliases'>, pages: Page[], opts: GlossaryMatchOptions = {}): Page[] {
  const matcher: GlossaryMatchTerm = { term: term.term, aliases: term.aliases };
  return pages.filter((p) => p.tiles.some((t) => !!t.content && findTermMatches(t.content, [matcher], opts).length > 0));
}

export interface NewGlossaryTerm {
  term: string;
  definition: string;
  scope: GlossaryScope;
  aliases?: string[];
  sourcePageId?: string;
  aiGenerated?: boolean;
}

/** Build a new glossary term record. */
export function createGlossaryTerm(input: NewGlossaryTerm, id: string, now = Date.now()): GlossaryTerm {
  const aliases = (input.aliases ?? []).map(normalizeTerm).filter(Boolean);
  return {
    id,
    term: normalizeTerm(input.term),
    ...(aliases.length ? { aliases } : {}),
    definition: input.definition.trim(),
    scope: input.scope,
    ...(input.sourcePageId ? { sourcePageId: input.sourcePageId } : {}),
    createdAt: now,
    updatedAt: now,
    ...(input.aiGenerated ? { aiGenerated: true } : {}),
  };
}

/** Return a new list with the term replaced. */
export function patchGlossaryTerm(terms: GlossaryTerm[], id: string, patch: Partial<Omit<GlossaryTerm, 'id' | 'createdAt'>>, now = Date.now()): GlossaryTerm[] {
  return terms.map((t) => {
    if (t.id !== id) return t;
    const next: GlossaryTerm = { ...t, ...patch, id: t.id, createdAt: t.createdAt, updatedAt: now };
    next.term = normalizeTerm(next.term);
    if (next.aliases) {
      const aliases = next.aliases.map(normalizeTerm).filter(Boolean);
      if (aliases.length) next.aliases = aliases;
      else delete next.aliases;
    }
    return next;
  });
}

/** Return a new list without the term. */
export function removeGlossaryTerm(terms: GlossaryTerm[], id: string): GlossaryTerm[] {
  return terms.filter((t) => t.id !== id);
}

/** Find an existing term with the same name (case-insensitive) and scope. */
export function findDuplicateTerm(terms: GlossaryTerm[] | undefined, term: string, scope: GlossaryScope): GlossaryTerm | undefined {
  const key = normalizeTerm(term).toLowerCase();
  return (terms ?? []).find((t) => normalizeTerm(t.term).toLowerCase() === key && sameScope(t.scope, scope));
}

export function sameScope(a: GlossaryScope, b: GlossaryScope): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'vault') return true;
  if (a.kind === 'page' && b.kind === 'page') return a.pageId === b.pageId;
  if (a.kind === 'folders' && b.kind === 'folders') {
    const sa = [...a.folderIds].sort().join('|');
    const sb = [...b.folderIds].sort().join('|');
    return sa === sb;
  }
  return false;
}

export const GLOSSARY_SYSTEM_PROMPT = `You are a medical school tutor writing glossary entries for revision notes.
Write a concise, accurate definition of the term in 1–2 sentences (at most 45 words).
Lead with what it is or does, then add the single most exam-relevant detail if useful.
Plain text only: no markdown, no bullet points, no quotes, no "Definition:" prefix.`;

/** Build the chat messages asking the model for a glossary definition. */
export function buildGlossaryPrompt(term: string, context?: { pageTitle?: string; snippet?: string }): ChatMessage[] {
  const lines = [`Term: ${normalizeTerm(term)}`];
  if (context?.pageTitle) lines.push(`From the note: ${context.pageTitle}`);
  if (context?.snippet?.trim()) lines.push(`Context:\n${context.snippet.trim().slice(0, 2000)}`);
  return [
    { role: 'system', content: GLOSSARY_SYSTEM_PROMPT },
    { role: 'user', content: lines.join('\n\n') },
  ];
}

/** Clean up a model reply into a plain-text definition. */
export function parseGlossaryDefinition(reply: string): string {
  let text = reply.trim();
  // Strip a wrapping code fence if the model added one.
  const fence = /^```[a-zA-Z]*\n([\s\S]*?)\n```$/.exec(text);
  if (fence) text = fence[1].trim();
  text = text.replace(/^(definition|answer)\s*:\s*/i, '').trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith('“') && text.endsWith('”'))) text = text.slice(1, -1).trim();
  return text;
}
