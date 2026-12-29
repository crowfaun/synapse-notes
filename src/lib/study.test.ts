import { describe, expect, it } from 'vitest';
import { buildOcclusionCards, hiddenBoxes, isTargetBox, occlusionCardsToFlashcards, revealedBoxes } from './occlusion';
import { buildStudyQueue, buildStudyTree, interleave, pageIdsInFolder } from './study';
import { getStudySettings, previewIntervals, scheduleCard } from './srs';
import type { Flashcard, Folder, OcclusionRect, Page } from './types';

const rects: OcclusionRect[] = [
  { id: 'r1', x: 0, y: 0, w: 10, h: 10, label: 'Aorta' },
  { id: 'r2', x: 20, y: 0, w: 10, h: 10, label: 'Pulmonary artery' },
  { id: 'r3', x: 40, y: 0, w: 10, h: 10, label: 'Left atrium' },
];

describe('occlusion cards', () => {
  it('makes one card per label by default', () => {
    const specs = buildOcclusionCards(rects, { mode: 'per-label' });
    expect(specs).toHaveLength(3);
    expect(specs[0].targets).toEqual(['r1']);
    expect(specs[0].label).toBe('Aorta');
    expect(specs[0].hidden).toEqual(['r1', 'r2', 'r3']);
  });

  it('makes one card hiding every box in "all" mode', () => {
    const specs = buildOcclusionCards(rects, { mode: 'all' });
    expect(specs).toHaveLength(1);
    expect(specs[0].targets).toEqual(['r1', 'r2', 'r3']);
    expect(specs[0].label).toBe('Aorta · Pulmonary artery · Left atrium');
  });

  it('makes one card per custom group and ignores unknown ids', () => {
    const specs = buildOcclusionCards(rects, { mode: 'custom', groups: [{ id: 'g1', rectIds: ['r1', 'r3'] }, { id: 'g2', rectIds: ['r2', 'nope'] }] });
    expect(specs.map((s) => s.targets)).toEqual([['r1', 'r3'], ['r2']]);
  });

  it('falls back to per-label when custom mode has no groups', () => {
    expect(buildOcclusionCards(rects, { mode: 'custom', groups: [] })).toHaveLength(3);
  });

  it('only hides the asked boxes when reveal is "targets"', () => {
    const specs = buildOcclusionCards(rects, { mode: 'per-label', reveal: 'targets' });
    expect(specs[0].hidden).toEqual(['r1']);
    expect(specs[0].revealed).toEqual(['r1']);
  });

  it('turns specs into occlusion flashcards with targets and reveal', () => {
    let n = 0;
    const cards = occlusionCardsToFlashcards(buildOcclusionCards(rects, { mode: 'all', reveal: 'targets' }), { pageId: 'p1', image: 'img.png', rects, reveal: 'targets' }, () => `c${++n}`);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'c1', pageId: 'p1', kind: 'occlusion', image: 'img.png', occlusionTargets: ['r1', 'r2', 'r3'], occlusionReveal: 'targets' });
    expect(hiddenBoxes(cards[0])).toEqual(['r1', 'r2', 'r3']);
    expect(revealedBoxes(cards[0])).toEqual(['r1', 'r2', 'r3']);
    expect(isTargetBox(cards[0], 'r2')).toBe(true);
  });

  it('treats cards without targets as asking every box', () => {
    const card = { occlusions: rects };
    expect(hiddenBoxes(card)).toEqual(['r1', 'r2', 'r3']);
    expect(revealedBoxes(card)).toEqual(['r1', 'r2', 'r3']);
    expect(isTargetBox(card, 'r1')).toBe(true);
  });
});

const folders: Folder[] = [
  { id: 'f-cardio', name: 'Cardiovascular', parentId: null },
  { id: 'f-pharm', name: 'Pharmacology', parentId: null },
  { id: 'f-sub', name: 'Antibiotics', parentId: 'f-pharm' },
];

const page = (id: string, title: string, folderId: string | null): Page => ({ id, title, folderId, tags: [], tiles: [], viewX: 0, viewY: 0, createdAt: 0, updatedAt: 0 });
const pages = [page('p-hf', 'Heart Failure', 'f-cardio'), page('p-bb', 'Beta Blockers', 'f-cardio'), page('p-ab', 'Antibiotics', 'f-sub'), page('p-root', 'Inbox', null)];

const card = (id: string, pageId: string, reps: number, due: number): Flashcard => ({ id, pageId, front: id, back: id, ease: 2.5, interval: 1, reps, lapses: 0, due, createdAt: 0 });

describe('study tree', () => {
  const now = 1000;
  const cards = [card('c1', 'p-hf', 1, 500), card('c2', 'p-hf', 0, now), card('c3', 'p-bb', 1, 5000), card('c4', 'p-ab', 1, 500), card('c5', 'p-root', 0, now)];

  it('rolls up due/new counts through folders and subfolders', () => {
    const tree = buildStudyTree(folders, pages, cards, [], now);
    expect(tree.totals).toMatchObject({ total: 5, due: 2, new: 2, learning: 1 });
    const cardio = tree.folders.find((f) => f.folder.id === 'f-cardio')!;
    expect(cardio).toMatchObject({ total: 3, due: 1, new: 1, learning: 1 });
    expect(cardio.ownPages.map((p) => p.page.title)).toEqual(['Heart Failure', 'Beta Blockers']);
    const pharm = tree.folders.find((f) => f.folder.id === 'f-pharm')!;
    expect(pharm).toMatchObject({ total: 1, due: 1 });
    expect(pharm.children[0].folder.name).toBe('Antibiotics');
    expect(tree.rootPages.map((p) => p.page.title)).toEqual(['Inbox']);
  });

  it('lists page ids inside a folder and its descendants', () => {
    expect(pageIdsInFolder(folders, pages, 'f-pharm').sort()).toEqual(['p-ab']);
    expect(pageIdsInFolder(folders, pages, 'f-cardio').sort()).toEqual(['p-bb', 'p-hf']);
  });
});

describe('study queue', () => {
  const now = 10_000;
  const cards = [card('due1', 'p1', 2, 100), card('due2', 'p1', 2, 200), card('new1', 'p1', 0, now), card('new2', 'p1', 0, now), card('new3', 'p2', 0, now), card('later', 'p2', 2, 99_999)];
  const qs = [{ id: 'q1', pageId: 'p1', reps: 0, due: now } as never];

  it('picks due reviews then new cards up to the daily limit', () => {
    const q = buildStudyQueue(cards, [], { newPerDay: 2 }, {}, now);
    expect(q.cards.map((c) => c.id)).toEqual(['due1', 'due2', 'new1', 'new2']);
  });

  it('scopes to a set of pages', () => {
    const q = buildStudyQueue(cards, [], { newPerDay: 10 }, { pageIds: ['p2'] }, now);
    expect(q.cards.map((c) => c.id)).toEqual(['new3']);
  });

  it('caps new cards per session', () => {
    const q = buildStudyQueue(cards, [], { newPerDay: 10, newPerSession: 1 }, {}, now);
    expect(q.cards.filter((c) => c.reps === 0).map((c) => c.id)).toEqual(['new1']);
  });

  it('cram mode returns every card in scope regardless of due date', () => {
    const q = buildStudyQueue(cards, [], { newPerDay: 1 }, { pageIds: ['p2'], cram: true }, now);
    expect(q.cards.map((c) => c.id).sort()).toEqual(['later', 'new3']);
  });

  it('includes MCQs unless disabled', () => {
    expect(buildStudyQueue(cards, qs, {}, {}, now).questions).toHaveLength(1);
    expect(buildStudyQueue(cards, qs, { includeMcqs: false }, {}, now).questions).toHaveLength(0);
    expect(buildStudyQueue(cards, qs, {}, { includeMcqs: false }, now).questions).toHaveLength(0);
  });

  it('interleaves cards and MCQs', () => {
    expect(interleave([1, 2, 3], ['a', 'b'])).toEqual(['a', 1, 'b', 2, 3]);
  });
});

describe('study settings', () => {
  const fresh = { ease: 2.5, interval: 0, reps: 0, lapses: 0 };
  const now = 1_700_000_000_000;

  it('fills defaults', () => {
    expect(getStudySettings(undefined).newPerDay).toBe(20);
    expect(getStudySettings({ newPerDay: 5 }).newPerDay).toBe(5);
  });

  it('honours custom learning steps and ease changes', () => {
    const s = scheduleCard(fresh, 3, now, { easyInterval: 7, easyBonus: 0.3 });
    expect(s.interval).toBe(7);
    expect(s.ease).toBeCloseTo(2.8);
    const again = scheduleCard({ ease: 2.5, interval: 10, reps: 3, lapses: 0 }, 0, now, { againMinutes: 3, lapsePenalty: 0.4 });
    expect(again.due).toBe(now + 3 * 60 * 1000);
    expect(again.ease).toBeCloseTo(2.1);
  });

  it('caps intervals at maxInterval and applies the modifier', () => {
    const s = scheduleCard({ ease: 2.5, interval: 300, reps: 5, lapses: 0 }, 2, now, { maxInterval: 100 });
    expect(s.interval).toBe(100);
    const m = scheduleCard({ ease: 2.5, interval: 10, reps: 5, lapses: 0 }, 2, now, { intervalModifier: 1.5 });
    expect(m.interval).toBe(38);
  });

  it('previews the configured Again delay', () => {
    expect(previewIntervals(fresh, now, { againMinutes: 3 })[0]).toBe('3 min');
  });
});
