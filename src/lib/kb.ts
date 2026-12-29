/**
 * Local knowledge base for the AI chat: splits every note into passages,
 * scores them against a question with a small BM25-style ranker and returns
 * the best matches. Everything runs in the renderer; nothing is uploaded
 * until a question is asked.
 */
import type { KbChunk, Page, Tile } from './types';

/** Words too common to help rank passages. */
const STOP_WORDS = new Set(
  'a an and are as at be been but by can could did do does for from had has have how i if in into is it its may might more most no not of on or our out over should so some such than that the their them then there these they this those to too under up was we were what when where which while who why will with would you your'.split(
    ' ',
  ),
);

/** Split text into lower-cased search terms (keeps numbers and unicode letters). */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!raw || raw.length < 2 || STOP_WORDS.has(raw)) continue;
    out.push(raw);
  }
  return out;
}

/** Very light stemming so "blockers" matches "blocker" and "diuretics" matches "diuretic". */
export function stem(term: string): string {
  if (term.length <= 3) return term;
  if (term.endsWith('ies') && term.length > 4) return `${term.slice(0, -3)}y`;
  if (term.endsWith('sses')) return term.slice(0, -2);
  if (term.endsWith('s') && !term.endsWith('ss') && !term.endsWith('us') && !term.endsWith('is')) return term.slice(0, -1);
  return term;
}

/** Strip markdown syntax so passages read as plain prose. */
export function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[\[[^\]]*\]\]/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/[*_~`]{1,3}/g, '')
    .replace(/==([^=]+)==/g, '$1')
    .replace(/\|/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Split a markdown body into passages at headings, keeping the heading with each passage. */
export function splitPassages(markdown: string, maxChars = 900): { heading?: string; text: string }[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: { heading?: string; body: string[] }[] = [];
  let current: { heading?: string; body: string[] } = { body: [] };
  for (const line of lines) {
    const h = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      if (current.body.some((l) => l.trim())) sections.push(current);
      current = { heading: h[2].trim(), body: [] };
    } else {
      current.body.push(line);
    }
  }
  if (current.body.some((l) => l.trim())) sections.push(current);

  const out: { heading?: string; text: string }[] = [];
  for (const s of sections) {
    const body = s.body.join('\n').trim();
    if (!body) {
      if (s.heading) out.push({ heading: s.heading, text: s.heading });
      continue;
    }
    // Long sections are split on paragraph boundaries so each passage stays focused.
    const paragraphs = body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    let buf = '';
    const flush = () => {
      if (!buf.trim()) return;
      out.push({ heading: s.heading, text: buf.trim() });
      buf = '';
    };
    for (const p of paragraphs) {
      if (buf && buf.length + p.length + 2 > maxChars) flush();
      if (p.length > maxChars) {
        // A single huge paragraph: hard-wrap on sentence boundaries.
        const sentences = p.split(/(?<=[.!?])\s+/);
        for (const sent of sentences) {
          if (buf && buf.length + sent.length + 1 > maxChars) flush();
          buf = buf ? `${buf} ${sent}` : sent;
        }
      } else {
        buf = buf ? `${buf}\n\n${p}` : p;
      }
    }
    flush();
  }
  return out;
}

function tileText(tile: Tile): string {
  if (tile.type === 'note' || tile.type === 'callout') return tile.content ?? '';
  if (tile.type === 'checklist') return (tile.items ?? []).map((i) => `- ${i.done ? '[x]' : '[ ]'} ${i.text}`).join('\n');
  if (tile.type === 'link') return tile.label || tile.url ? `[${tile.label ?? tile.url}](${tile.url ?? ''})` : '';
  if (tile.type === 'image') return tile.caption ?? '';
  return '';
}

/** Build the searchable passages for every page in the workspace. */
export function buildIndex(pages: Page[]): KbChunk[] {
  const chunks: KbChunk[] = [];
  for (const page of pages) {
    for (const tile of page.tiles) {
      if (tile.popout) continue;
      const raw = tileText(tile);
      if (!raw.trim()) continue;
      for (const part of splitPassages(raw)) {
        const plain = stripMarkdown(part.text);
        if (!plain) continue;
        const heading = part.heading ?? (tile.type === 'note' && tile.title ? tile.title : undefined);
        const text = heading && !plain.toLowerCase().startsWith(heading.toLowerCase()) ? `${heading}\n${plain}` : plain;
        chunks.push({
          pageId: page.id,
          pageTitle: page.title,
          heading,
          tileId: tile.id,
          text,
          terms: tokenize(`${page.title} ${heading ?? ''} ${text}`).map(stem),
        });
      }
    }
  }
  return chunks;
}

export interface KbHit {
  chunk: KbChunk;
  score: number;
}

/**
 * Rank passages against a question. Uses BM25-style term weighting with a
 * bonus for matches in the page title and heading, so a question about
 * "beta blockers" surfaces the Beta Blockers note first.
 */
export function searchIndex(chunks: KbChunk[], query: string, topK = 6): KbHit[] {
  const qTerms = [...new Set(tokenize(query).map(stem))];
  if (!qTerms.length || !chunks.length) return [];

  const docFreq = new Map<string, number>();
  for (const c of chunks) {
    for (const t of new Set(c.terms)) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
  }
  const avgLen = chunks.reduce((n, c) => n + c.terms.length, 0) / chunks.length || 1;
  const k1 = 1.4;
  const b = 0.7;

  const hits: KbHit[] = [];
  for (const c of chunks) {
    const tf = new Map<string, number>();
    for (const t of c.terms) tf.set(t, (tf.get(t) ?? 0) + 1);
    const titleTerms = new Set(tokenize(`${c.pageTitle} ${c.heading ?? ''}`).map(stem));
    let score = 0;
    for (const q of qTerms) {
      const f = tf.get(q) ?? 0;
      if (!f) continue;
      const df = docFreq.get(q) ?? 0;
      const idf = Math.log(1 + (chunks.length - df + 0.5) / (df + 0.5));
      const norm = f * (k1 + 1) / (f + k1 * (1 - b + b * (c.terms.length / avgLen)));
      score += idf * norm;
      if (titleTerms.has(q)) score += idf * 1.6;
    }
    if (score > 0) hits.push({ chunk: c, score });
  }
  hits.sort((a, b2) => b2.score - a.score);
  return hits.slice(0, Math.max(1, topK));
}

/** Compact a passage for display in a citation chip. */
export function passagePreview(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}
