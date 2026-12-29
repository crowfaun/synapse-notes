/**
 * Anki-style cloze deletions: {{c1::answer}} or {{c1::answer::hint}}.
 * A note with several cloze numbers produces one card per number.
 */
export interface ClozeSegment {
  text: string;
  /** Cloze number when this segment is a deletion. */
  cloze?: number;
  hint?: string;
}

export interface ClozeCard {
  /** Cloze number (1-based). */
  n: number;
  /** Text with this cloze hidden, others shown. */
  question: string;
  /** Text with every cloze revealed. */
  answer: string;
}

const CLOZE_RE = /\{\{c(\d+)::([\s\S]*?)(?:::\s*([\s\S]*?))?\}\}/g;

export function parseCloze(text: string): ClozeSegment[] {
  const out: ClozeSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(CLOZE_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ text: text.slice(last, idx) });
    out.push({ text: m[2], cloze: Number(m[1]), hint: m[3]?.trim() || undefined });
    last = idx + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Distinct cloze numbers in the text, ascending. */
export function clozeNumbers(text: string): number[] {
  const nums = new Set<number>();
  for (const m of text.matchAll(CLOZE_RE)) nums.add(Number(m[1]));
  return [...nums].sort((a, b) => a - b);
}

/** Build one card per cloze number. */
export function buildClozeCards(text: string): ClozeCard[] {
  const segs = parseCloze(text);
  const nums = clozeNumbers(text);
  return nums.map((n) => {
    let question = '';
    let answer = '';
    for (const s of segs) {
      if (s.cloze === undefined) {
        question += s.text;
        answer += s.text;
      } else {
        answer += s.text;
        if (s.cloze === n) question += s.hint ? `[${s.hint}]` : '[...]';
        else question += s.text;
      }
    }
    return { n, question, answer };
  });
}

/** Render cloze text for display: active cloze hidden, others shown. */
export function renderClozeQuestion(text: string, active: number): string {
  return text.replace(CLOZE_RE, (_m, n: string, body: string, hint?: string) => {
    if (Number(n) === active) return hint ? `[${hint}]` : '[...]';
    return body;
  });
}

/** Render cloze text with every deletion revealed. */
export function renderClozeAnswer(text: string): string {
  return text.replace(CLOZE_RE, (_m, _n: string, body: string) => body);
}

/** A cloze deletion found in note markdown, with its source offsets. */
export interface ClozeMatch {
  /** Cloze number (1-based). */
  n: number;
  /** The hidden answer text. */
  answer: string;
  hint?: string;
  /** Offsets of the whole `{{cN::…}}` token in the source. */
  start: number;
  end: number;
}

/** Find every cloze deletion in a piece of markdown, in source order. */
export function findClozes(text: string): ClozeMatch[] {
  const out: ClozeMatch[] = [];
  for (const m of text.matchAll(CLOZE_RE)) {
    const start = m.index ?? 0;
    out.push({ n: Number(m[1]), answer: m[2], hint: m[3]?.trim() || undefined, start, end: start + m[0].length });
  }
  return out;
}

/** True when the text contains at least one cloze deletion. */
export function hasCloze(text: string): boolean {
  return /\{\{c\d+::/.test(text);
}

/** Wrap `answer` as the next cloze deletion, using the next free cloze number in `text`. */
export function nextClozeToken(text: string, answer: string, hint?: string): string {
  const nums = clozeNumbers(text);
  const n = nums.length ? Math.max(...nums) + 1 : 1;
  const clean = answer.trim();
  return hint?.trim() ? `{{c${n}::${clean}::${hint.trim()}}}` : `{{c${n}::${clean}}}`;
}

/** A cloze card generated from a note: the note text plus which deletion it hides. */
export interface NoteClozeCard {
  n: number;
  /** The full note text the card was generated from. */
  text: string;
  /** The hidden answer for this card. */
  answer: string;
  hint?: string;
}

/** One card per distinct cloze number in the note text. */
export function noteClozeCards(text: string): NoteClozeCard[] {
  const matches = findClozes(text);
  const seen = new Set<number>();
  const out: NoteClozeCard[] = [];
  for (const m of matches) {
    if (seen.has(m.n)) continue;
    seen.add(m.n);
    out.push({ n: m.n, text, answer: m.answer, hint: m.hint });
  }
  return out;
}

/** Stable key for a cloze card generated from a note tile. */
export function noteClozeKey(tileId: string, n: number): string {
  return `cloze:${tileId}:${n}`;
}

/** A cloze card generated from a note tile, ready to be stored as a Flashcard. */
export interface NoteClozeSpec {
  /** Deterministic id so re-syncing updates the same card and keeps its schedule. */
  id: string;
  n: number;
  text: string;
  answer: string;
  hint?: string;
}

/** Build the cloze cards for a note tile. Ids are stable per tile and cloze number. */
export function noteClozeSpecs(tileId: string, text: string): NoteClozeSpec[] {
  return noteClozeCards(text).map((c) => ({ id: noteClozeKey(tileId, c.n), n: c.n, text: c.text, answer: c.answer, hint: c.hint }));
}
