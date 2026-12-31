import { describe, expect, it } from 'vitest';
import { appendReview, cardMaturity, currentStreak, dayKey, masteryScore, reviewActivity, reviewForecast, startOfDay, studyOverview, topicStats } from './stats';
import type { Flashcard, McqQuestion, Page, ReviewLogEntry, Workspace } from './types';

const DAY = 86400000;

function at(y: number, m: number, d: number, h = 12): number {
  return new Date(y, m - 1, d, h, 0, 0, 0).getTime();
}

function card(id: string, pageId: string, over: Partial<Flashcard> = {}): Flashcard {
  return { id, pageId, front: id, back: id, ease: 2.5, interval: 0, reps: 0, lapses: 0, due: 0, createdAt: 0, ...over };
}

function page(id: string, tags: string[], tileTags: string[] = []): Page {
  return {
    id,
    title: id,
    folderId: null,
    tags,
    tiles: [{ id: 'main', type: 'note', x: 0, y: 0, w: 560, h: 320, content: '', tags: tileTags }],
    viewX: 0,
    viewY: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

function entry(t: number, pageId: string, grade: 0 | 1 | 2 | 3 = 2, kind: 'card' | 'mcq' = 'card'): ReviewLogEntry {
  return { t, pageId, cardId: 'c', kind, grade };
}

describe('review log', () => {
  it('appends entries and trims the oldest past the cap', () => {
    const log = appendReview([entry(1, 'p')], entry(2, 'p'));
    expect(log.map((e) => e.t)).toEqual([1, 2]);
    const capped = appendReview([entry(1, 'p'), entry(2, 'p')], entry(3, 'p'), 2);
    expect(capped.map((e) => e.t)).toEqual([2, 3]);
    expect(appendReview(undefined, entry(5, 'p'))).toHaveLength(1);
  });
});

describe('reviewActivity', () => {
  const now = at(2026, 3, 10, 15);

  it('buckets graded reviews by local day, oldest first, ending today', () => {
    const ws = {
      pages: [page('p', [])],
      reviewLog: [entry(at(2026, 3, 10, 9), 'p', 2), entry(at(2026, 3, 10, 10), 'p', 0), entry(at(2026, 3, 8, 20), 'p', 3), entry(at(2026, 2, 1), 'p', 2)],
    };
    const days = reviewActivity(ws, 7, now);
    expect(days).toHaveLength(7);
    expect(days[0].key).toBe('2026-03-04');
    expect(days[6].key).toBe('2026-03-10');
    expect(days[6]).toMatchObject({ reviews: 2, logged: 2, passed: 1, again: 1 });
    expect(days[4]).toMatchObject({ key: '2026-03-08', reviews: 1, passed: 1, again: 0 });
    expect(days[5].reviews).toBe(0);
    // Outside the window.
    expect(days.reduce((n, d) => n + d.reviews, 0)).toBe(3);
  });

  it('counts legacy page.reviewedAt timestamps that are not in the log', () => {
    const t1 = at(2026, 3, 9, 8);
    const t2 = at(2026, 3, 9, 9);
    const ws = {
      pages: [{ ...page('p', []), reviewedAt: [t1, t2] }],
      reviewLog: [entry(t1, 'p', 2)],
    };
    const days = reviewActivity(ws, 3, now);
    const day = days.find((d) => d.key === '2026-03-09')!;
    expect(day.reviews).toBe(2);
    expect(day.logged).toBe(1);
    expect(day.passed).toBe(1);
  });
});

describe('currentStreak', () => {
  it('counts consecutive days ending today', () => {
    const now = at(2026, 3, 10, 15);
    const ws = { pages: [], reviewLog: [entry(at(2026, 3, 10, 8), 'p'), entry(at(2026, 3, 9, 8), 'p'), entry(at(2026, 3, 8, 23), 'p'), entry(at(2026, 3, 6, 8), 'p')] };
    expect(currentStreak(ws, now)).toBe(3);
  });

  it('still counts a streak that has not been extended today yet', () => {
    const now = at(2026, 3, 10, 7);
    const ws = { pages: [], reviewLog: [entry(at(2026, 3, 9, 8), 'p'), entry(at(2026, 3, 8, 8), 'p')] };
    expect(currentStreak(ws, now)).toBe(2);
  });

  it('is zero with no reviews or a gap', () => {
    const now = at(2026, 3, 10, 15);
    expect(currentStreak({ pages: [], reviewLog: [] }, now)).toBe(0);
    expect(currentStreak({ pages: [], reviewLog: [entry(at(2026, 3, 7, 8), 'p')] }, now)).toBe(0);
  });

  it('includes legacy reviewedAt timestamps', () => {
    const now = at(2026, 3, 10, 15);
    const ws = { pages: [{ ...page('p', []), reviewedAt: [at(2026, 3, 10, 8), at(2026, 3, 9, 8)] }], reviewLog: [] };
    expect(currentStreak(ws, now)).toBe(2);
  });
});

describe('reviewForecast', () => {
  const now = at(2026, 3, 10, 15);

  it('buckets studied cards by due day, with overdue folded into today', () => {
    const cards = [
      card('overdue', 'p', { reps: 2, due: now - 3 * DAY }),
      card('today', 'p', { reps: 1, due: at(2026, 3, 10, 20) }),
      card('tomorrow', 'p', { reps: 1, due: at(2026, 3, 11, 9) }),
      card('in3', 'p', { reps: 3, due: at(2026, 3, 13, 9) }),
      card('far', 'p', { reps: 3, due: at(2026, 4, 20, 9) }),
      card('new', 'p', { reps: 0, due: now - DAY }),
    ];
    const qs: McqQuestion[] = [{ id: 'q', pageId: 'p', stem: '', options: [], correct: [0], explanation: '', ease: 2.5, interval: 1, reps: 1, lapses: 0, due: at(2026, 3, 12, 9), createdAt: 0 }];
    const f = reviewForecast(cards, qs, 7, now);
    expect(f).toHaveLength(7);
    expect(f[0]).toMatchObject({ count: 2, overdue: 1 });
    expect(f[1].count).toBe(1);
    expect(f[2].count).toBe(1);
    expect(f[3].count).toBe(1);
    expect(f[4].count).toBe(0);
    expect(f.reduce((n, d) => n + d.count, 0)).toBe(5);
  });
});

describe('cardMaturity', () => {
  it('classifies new, learning, young and mature cards', () => {
    const m = cardMaturity([
      card('n', 'p'),
      card('l', 'p', { reps: 0, lapses: 1 }),
      card('y', 'p', { reps: 2, interval: 6 }),
      card('m', 'p', { reps: 4, interval: 21 }),
      card('m2', 'p', { reps: 5, interval: 90 }),
    ]);
    expect(m).toEqual({ total: 5, new: 1, learning: 1, young: 1, mature: 2 });
    expect(masteryScore(m)).toBeCloseTo((0.25 + 0.6 + 2) / 5);
    expect(masteryScore({ total: 0, new: 0, learning: 0, young: 0, mature: 0 })).toBe(0);
  });
});

describe('studyOverview', () => {
  const now = at(2026, 3, 10, 15);

  it('summarises due, accuracy, mastery and streak', () => {
    const ws: Workspace = {
      version: 1,
      folders: [],
      pages: [page('p', [])],
      cards: [card('a', 'p', { reps: 2, interval: 30, due: now - DAY }), card('b', 'p', { reps: 1, interval: 3, due: now + DAY }), card('c', 'p')],
      reviewLog: [entry(at(2026, 3, 10, 9), 'p', 2), entry(at(2026, 3, 10, 10), 'p', 0), entry(at(2026, 3, 9, 9), 'p', 3)],
      activePageId: null,
      recent: [],
      pinned: [],
      starred: [],
      dailyNewLimit: 20,
    };
    const o = studyOverview(ws, now);
    expect(o.due).toBe(1);
    expect(o.reviews).toBe(3);
    expect(o.logged).toBe(3);
    expect(o.passed).toBe(2);
    expect(o.accuracy).toBeCloseTo(2 / 3);
    expect(o.streak).toBe(2);
    expect(o.maturity).toEqual({ total: 3, new: 1, learning: 0, young: 1, mature: 1 });
  });

  it('reports no accuracy before anything is graded', () => {
    const ws: Workspace = { version: 1, folders: [], pages: [], cards: [], activePageId: null, recent: [], pinned: [], starred: [], dailyNewLimit: 20 };
    const o = studyOverview(ws, now);
    expect(o.accuracy).toBeNull();
    expect(o.reviews).toBe(0);
    expect(o.mastery).toBe(0);
  });
});

describe('topicStats', () => {
  const now = at(2026, 3, 10, 15);

  function ws(): Workspace {
    return {
      version: 1,
      folders: [],
      pages: [
        page('p-cardio', ['cardiology', 'high-yield']),
        page('p-renal', ['renal'], ['cardiology']),
        page('p-misc', []),
      ],
      cards: [
        card('c1', 'p-cardio', { reps: 3, interval: 40, due: now + DAY }),
        card('c2', 'p-cardio', { reps: 1, interval: 2, due: now - DAY }),
        card('c3', 'p-renal', { reps: 2, interval: 10, due: now + 2 * DAY }),
        card('c4', 'p-misc'),
      ],
      reviewLog: [entry(at(2026, 3, 10, 9), 'p-cardio', 2), entry(at(2026, 3, 10, 10), 'p-cardio', 0), entry(at(2026, 3, 9, 9), 'p-renal', 3)],
      settings: {
        tags: {
          groups: [{ id: 'g1', name: 'Cardio & renal', color: '#d1436a', tags: ['cardiology', 'renal'] }],
          colors: { 'high-yield': '#c47a12' },
          notes: {},
        },
      } as unknown as Workspace['settings'],
      activePageId: null,
      recent: [],
      pinned: [],
      starred: [],
      dailyNewLimit: 20,
    };
  }

  it('rolls grouped tags into one topic and keeps ungrouped tags separate', () => {
    const t = topicStats(ws(), now);
    expect(t.groups).toHaveLength(1);
    const g = t.groups[0];
    expect(g).toMatchObject({ id: 'group:g1', name: 'Cardio & renal', color: '#d1436a', tags: ['cardiology', 'renal'] });
    // p-cardio and p-renal both carry a grouped tag; p-renal's cardiology is on a tile.
    expect(g.maturity).toEqual({ total: 3, new: 0, learning: 0, young: 2, mature: 1 });
    expect(g.due).toBe(1);
    expect(g.reviews).toBe(3);
    expect(g.accuracy).toBeCloseTo(2 / 3);
    expect(g.mastery).toBeCloseTo((0.6 * 2 + 1) / 3);

    expect(t.tags.map((x) => x.name)).toEqual(['High-yield']);
    expect(t.tags[0]).toMatchObject({ id: 'tag:high-yield', color: '#c47a12' });
    expect(t.tags[0].maturity.total).toBe(2);
    expect(t.tags[0].accuracy).toBeCloseTo(1 / 2);

    expect(t.untagged).toMatchObject({ id: 'untagged', name: 'Untagged' });
    expect(t.untagged!.maturity).toEqual({ total: 1, new: 1, learning: 0, young: 0, mature: 0 });
  });

  it('omits groups with no tags in use and untagged when every page is tagged', () => {
    const base = ws();
    const w: Workspace = {
      ...base,
      pages: base.pages.filter((p) => p.id !== 'p-misc'),
      cards: base.cards.filter((c) => c.pageId !== 'p-misc'),
      settings: { tags: { groups: [{ id: 'g2', name: 'Empty', color: '#000', tags: ['unused'] }, ...base.settings!.tags!.groups], colors: {}, notes: {} } } as unknown as Workspace['settings'],
    };
    const t = topicStats(w, now);
    expect(t.groups.map((g) => g.name)).toEqual(['Cardio & renal']);
    expect(t.untagged).toBeNull();
  });
});

describe('day helpers', () => {
  it('startOfDay is local midnight and dayKey is stable', () => {
    const t = at(2026, 3, 10, 15);
    const s = startOfDay(t);
    expect(new Date(s).getHours()).toBe(0);
    expect(new Date(s).getDate()).toBe(10);
    expect(dayKey(t)).toBe('2026-03-10');
  });
});
