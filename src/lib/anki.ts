/**
 * Anki import: reads an .apkg (zip with a SQLite collection) or a plain
 * tab-separated .txt export. SQLite parsing is done in the browser with
 * sql.js loaded lazily from a CDN, so no native module is needed.
 */
import { unzipSync, strFromU8 } from 'fflate';
import type { CardKind, Flashcard } from './types';
import { clozeNumbers } from './cloze';

export interface AnkiNote {
  deck: string;
  front: string;
  back: string;
  kind: CardKind;
  clozeText?: string;
  tags: string[];
}

export interface AnkiParseResult {
  notes: AnkiNote[];
  decks: string[];
  /** Non-fatal problems (e.g. unsupported schema). */
  warnings: string[];
}

/** Strip Anki HTML to plain text / simple markdown. */
export function ankiHtmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<img[^>]*src="([^"]+)"[^>]*>/gi, '![]($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Parse a tab-separated Anki text export (front, back, tags). */
export function parseAnkiText(text: string, deck = 'Imported'): AnkiParseResult {
  const notes: AnkiNote[] = [];
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    if (!raw.trim() || raw.startsWith('#')) continue;
    const cols = raw.split('\t');
    if (cols.length < 2) continue;
    const front = ankiHtmlToText(cols[0]);
    const back = ankiHtmlToText(cols[1]);
    const tags = (cols[2] ?? '').split(/\s+/).filter(Boolean);
    if (!front) continue;
    const isCloze = /\{\{c\d+::/.test(front);
    notes.push({ deck, front, back, kind: isCloze ? 'cloze' : 'basic', clozeText: isCloze ? front : undefined, tags });
  }
  return { notes, decks: notes.length ? [deck] : [], warnings: [] };
}

/** Convert parsed Anki notes into Synapse flashcards. */
export function ankiNotesToCards(notes: AnkiNote[], pageId: string, now = Date.now()): Flashcard[] {
  const cards: Flashcard[] = [];
  let i = 0;
  for (const n of notes) {
    const base = { pageId, ease: 2.5, interval: 0, reps: 0, lapses: 0, due: now, createdAt: now, deck: n.deck };
    if (n.kind === 'cloze' && n.clozeText) {
      for (const num of clozeNumbers(n.clozeText)) {
        cards.push({ ...base, id: `c-anki-${now}-${i++}`, front: `Cloze ${num}`, back: n.back, kind: 'cloze', clozeText: n.clozeText, clozeIndex: num });
      }
    } else {
      cards.push({ ...base, id: `c-anki-${now}-${i++}`, front: n.front, back: n.back, kind: 'basic' });
    }
  }
  return cards;
}

/** Read the zip entries of an .apkg file. */
export function readApkgEntries(bytes: Uint8Array): Record<string, Uint8Array> {
  return unzipSync(bytes);
}

/** Extract notes from an Anki SQLite database buffer using sql.js. */
export async function notesFromSqlite(dbBytes: Uint8Array): Promise<AnkiParseResult> {
  const warnings: string[] = [];
  const SQL = await loadSqlJs();
  const db = new SQL.Database(dbBytes);
  const notes: AnkiNote[] = [];
  const decks: string[] = [];
  try {
    // Decks (schema 11+): id, name
    const deckNames = new Map<string, string>();
    try {
      const res = db.exec('SELECT id, name FROM decks');
      if (res[0]) {
        for (const row of res[0].values) {
          const name = String(row[1]).split('\u001f').pop() ?? String(row[1]);
          deckNames.set(String(row[0]), name);
          decks.push(name);
        }
      }
    } catch {
      warnings.push('Could not read deck names');
    }
    // Cards: note id → deck id
    const noteDeck = new Map<string, string>();
    try {
      const res = db.exec('SELECT nid, did FROM cards');
      if (res[0]) for (const row of res[0].values) noteDeck.set(String(row[0]), String(row[1]));
    } catch {
      // ignore
    }
    // Notes: id, mid, tags, flds
    const res = db.exec('SELECT id, mid, tags, flds FROM notes');
    if (res[0]) {
      for (const row of res[0].values) {
        const id = String(row[0]);
        const tags = String(row[2] ?? '').split(/\s+/).filter(Boolean);
        const flds = String(row[3] ?? '').split('\u001f');
        const deck = deckNames.get(noteDeck.get(id) ?? '') ?? 'Imported';
        const first = ankiHtmlToText(flds[0] ?? '');
        const second = ankiHtmlToText(flds[1] ?? '');
        if (!first) continue;
        const isCloze = /\{\{c\d+::/.test(first);
        notes.push({ deck, front: first, back: second, kind: isCloze ? 'cloze' : 'basic', clozeText: isCloze ? first : undefined, tags });
      }
    }
  } finally {
    db.close();
  }
  return { notes, decks: [...new Set(decks)], warnings };
}

/** Parse an .apkg file (zip) into notes. */
export async function parseApkg(bytes: Uint8Array): Promise<AnkiParseResult> {
  const entries = readApkgEntries(bytes);
  const names = Object.keys(entries);
  const dbName = names.find((n) => n === 'collection.anki21') ?? names.find((n) => n === 'collection.anki2');
  if (!dbName) return { notes: [], decks: [], warnings: ['No Anki collection found in this package'] };
  const warnings: string[] = [];
  if (names.includes('collection.anki21') && !names.includes('collection.anki21b')) {
    // ok
  }
  if (names.includes('collection.anki21b')) warnings.push('Newer Anki export format — some cards may be missing');
  const result = await notesFromSqlite(entries[dbName]);
  return { ...result, warnings: [...warnings, ...result.warnings] };
}

// sql.js is loaded lazily from a CDN the first time an .apkg is imported.
let sqlPromise: Promise<SqlJsStatic> | null = null;
interface SqlJsStatic {
  Database: new (data: Uint8Array) => { exec(sql: string): { values: unknown[][] }[]; close(): void };
}
async function loadSqlJs(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const url = 'https://cdn.jsdelivr.net/npm/sql.js@1.13.0/dist/sql-wasm.js';
      const mod = await import(/* @vite-ignore */ url);
      const init = (mod.default ?? mod) as (opts: { locateFile: (f: string) => string }) => Promise<SqlJsStatic>;
      return init({ locateFile: (f) => `https://cdn.jsdelivr.net/npm/sql.js@1.13.0/dist/${f}` });
    })();
  }
  return sqlPromise;
}

export { strFromU8 };
