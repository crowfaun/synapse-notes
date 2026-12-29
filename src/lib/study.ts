/**
 * Study decks: the flashcard stacks organised by folder → subfolder → page,
 * with due/new counts and the logic that picks which cards a session studies.
 */
import type { Flashcard, Folder, McqQuestion, Page, StudySettings } from './types';
import { getStudySettings } from './srs';

export interface DeckStats {
  total: number;
  due: number;
  new: number;
  /** Cards introduced today (reps > 0 and first reviewed today is approximated by due in the future). */
  learning: number;
}

export interface PageDeck extends DeckStats {
  page: Page;
  cards: Flashcard[];
  questions: McqQuestion[];
}

export interface FolderDeck extends DeckStats {
  folder: Folder;
  pages: PageDeck[];
  children: FolderDeck[];
  /** Pages filed directly in this folder (not in subfolders). */
  ownPages: PageDeck[];
}

export interface StudyTree {
  /** Pages that are not in any folder. */
  rootPages: PageDeck[];
  folders: FolderDeck[];
  totals: DeckStats;
}

export function emptyStats(): DeckStats {
  return { total: 0, due: 0, new: 0, learning: 0 };
}

export function addStats(a: DeckStats, b: DeckStats): DeckStats {
  return { total: a.total + b.total, due: a.due + b.due, new: a.new + b.new, learning: a.learning + b.learning };
}

/** Stats for a set of cards at `now`. */
export function cardStats(cards: Pick<Flashcard, 'reps' | 'due'>[], now = Date.now()): DeckStats {
  const s = emptyStats();
  for (const c of cards) {
    s.total += 1;
    if (c.reps === 0) s.new += 1;
    else if (c.due <= now) s.due += 1;
    else s.learning += 1;
  }
  return s;
}

/** Build the folder → subfolder → page deck tree with rolled-up stats. */
export function buildStudyTree(folders: Folder[], pages: Page[], cards: Flashcard[], questions: McqQuestion[], now = Date.now()): StudyTree {
  const cardsByPage = new Map<string, Flashcard[]>();
  for (const c of cards) {
    const list = cardsByPage.get(c.pageId);
    if (list) list.push(c);
    else cardsByPage.set(c.pageId, [c]);
  }
  const qsByPage = new Map<string, McqQuestion[]>();
  for (const q of questions) {
    const list = qsByPage.get(q.pageId);
    if (list) list.push(q);
    else qsByPage.set(q.pageId, [q]);
  }
  const pageDeck = (p: Page): PageDeck => {
    const cs = cardsByPage.get(p.id) ?? [];
    const qs = qsByPage.get(p.id) ?? [];
    return { page: p, cards: cs, questions: qs, ...cardStats(cs, now) };
  };
  const build = (parentId: string | null): FolderDeck[] =>
    folders
      .filter((f) => f.parentId === parentId)
      .map((folder) => {
        const ownPages = pages.filter((p) => p.folderId === folder.id).map(pageDeck);
        const children = build(folder.id);
        let stats = emptyStats();
        for (const pd of ownPages) stats = addStats(stats, pd);
        for (const ch of children) stats = addStats(stats, ch);
        return { folder, pages: ownPages, ownPages, children, ...stats };
      });
  const rootPages = pages.filter((p) => p.folderId === null).map(pageDeck);
  const folderDecks = build(null);
  let totals = emptyStats();
  for (const pd of rootPages) totals = addStats(totals, pd);
  for (const fd of folderDecks) totals = addStats(totals, fd);
  return { rootPages, folders: folderDecks, totals };
}

/** All page ids inside a folder and its descendants. */
export function pageIdsInFolder(folders: Folder[], pages: Page[], folderId: string): string[] {
  const folderIds = new Set<string>([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && folderIds.has(f.parentId) && !folderIds.has(f.id)) {
        folderIds.add(f.id);
        grew = true;
      }
    }
  }
  return pages.filter((p) => p.folderId && folderIds.has(p.folderId)).map((p) => p.id);
}

export interface StudyScope {
  /** Restrict to these page ids. Empty/undefined = every page. */
  pageIds?: string[];
  /** Include MCQs in the session. */
  includeMcqs?: boolean;
  /** Include flashcards in the session. */
  includeCards?: boolean;
  /** Study every card regardless of due date (cram mode). */
  cram?: boolean;
  /** Human label for the studied set, shown in the session header. */
  label?: string;
}

export interface StudyQueue {
  cards: Flashcard[];
  questions: McqQuestion[];
}

/**
 * Pick the cards and questions for a session.
 * Normal mode: due reviews first, then up to `newPerDay` new cards (and
 * `newPerSession` when set). Cram mode: every card in scope, shuffled if
 * enabled in settings.
 */
export function buildStudyQueue(
  cards: Flashcard[],
  questions: McqQuestion[],
  rawSettings: Partial<StudySettings> | undefined,
  scope: StudyScope = {},
  now = Date.now(),
): StudyQueue {
  const settings = getStudySettings(rawSettings);
  const inScope = (pageId: string) => !scope.pageIds || scope.pageIds.length === 0 || scope.pageIds.includes(pageId);
  const includeCards = scope.includeCards !== false;
  const includeMcqs = scope.includeMcqs !== false && settings.includeMcqs;

  const pick = <T extends { reps: number; due: number }>(pool: T[], newLimit: number): T[] => {
    if (scope.cram) return [...pool];
    const due = pool.filter((c) => c.reps > 0 && c.due <= now).sort((a, b) => a.due - b.due);
    const fresh = pool.filter((c) => c.reps === 0);
    const limit = settings.newPerSession > 0 ? Math.min(newLimit, settings.newPerSession) : newLimit;
    return [...due, ...fresh.slice(0, Math.max(0, limit))];
  };

  let pickedCards = includeCards ? pick(cards.filter((c) => inScope(c.pageId)), settings.newPerDay) : [];
  let pickedQs = includeMcqs ? pick(questions.filter((q) => inScope(q.pageId)), settings.mcqNewPerDay) : [];

  if (settings.shuffle) {
    pickedCards = shuffle(pickedCards);
    pickedQs = shuffle(pickedQs);
  }
  return { cards: pickedCards, questions: pickedQs };
}

function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Interleave two lists so a session mixes cards and MCQs. */
export function interleave<T, U>(a: T[], b: U[]): (T | U)[] {
  const out: (T | U)[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (j < b.length) out.push(b[j++]);
    if (i < a.length) out.push(a[i++]);
  }
  return out;
}
