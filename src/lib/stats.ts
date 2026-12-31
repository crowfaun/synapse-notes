/**
 * Study statistics: review activity over time, upcoming forecast, card
 * maturity and progress broken down by topic (tags and tag groups).
 *
 * Everything here is pure so the study dashboard can derive its charts
 * straight from the workspace.
 */
import type { Flashcard, McqQuestion, Page, ReviewLogEntry, Workspace } from './types';
import { collectTags, groupTags, normalizeTag, tagColor, tagSettingsOf, titleCaseTag } from './tags';

/** Keep the review log bounded so the workspace doesn't grow forever. */
export const MAX_REVIEW_LOG = 10000;

/** Cards with an interval of at least this many days count as mature. */
export const MATURE_DAYS = 21;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Append a graded review to the log, trimming the oldest entries past `max`. */
export function appendReview(log: ReviewLogEntry[] | undefined, entry: ReviewLogEntry, max = MAX_REVIEW_LOG): ReviewLogEntry[] {
  const next = [...(log ?? []), entry];
  return next.length > max ? next.slice(next.length - max) : next;
}

/** Local midnight for the day containing `ts`. */
export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Local calendar day key, e.g. "2026-03-09". */
export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Human label for a day, e.g. "Mon 9 Mar". */
export function dayLabel(ts: number): string {
  const d = new Date(ts);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

type StatsWorkspace = Pick<Workspace, 'pages' | 'cards' | 'questions' | 'settings' | 'reviewLog'>;

// ---------- review activity ----------

export interface ActivityDay {
  key: string;
  /** Local midnight of the day. */
  start: number;
  weekday: string;
  day: number;
  label: string;
  /** Reviews on the day (graded log entries plus legacy timestamps). */
  reviews: number;
  /** Graded log entries on the day (the only ones with a known outcome). */
  logged: number;
  /** Logged reviews that weren't "Again". */
  passed: number;
  again: number;
}

/**
 * Reviews per day for the last `days` days, oldest first, ending today.
 * Uses the graded review log, and falls back to the older `page.reviewedAt`
 * timestamps for history recorded before the log existed.
 */
export function reviewActivity(ws: Pick<Workspace, 'pages' | 'reviewLog'>, days: number, now = Date.now()): ActivityDay[] {
  const today = startOfDay(now);
  const buckets: ActivityDay[] = [];
  const byKey = new Map<string, ActivityDay>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const start = d.getTime();
    const bucket: ActivityDay = { key: dayKey(start), start, weekday: WEEKDAYS[d.getDay()], day: d.getDate(), label: dayLabel(start), reviews: 0, logged: 0, passed: 0, again: 0 };
    buckets.push(bucket);
    byKey.set(bucket.key, bucket);
  }
  const loggedStamps = new Set<number>();
  for (const e of ws.reviewLog ?? []) {
    loggedStamps.add(e.t);
    const bucket = byKey.get(dayKey(e.t));
    if (!bucket) continue;
    bucket.reviews += 1;
    bucket.logged += 1;
    if (e.grade > 0) bucket.passed += 1;
    else bucket.again += 1;
  }
  for (const p of ws.pages) {
    for (const t of p.reviewedAt ?? []) {
      if (loggedStamps.has(t)) continue;
      const bucket = byKey.get(dayKey(t));
      if (bucket) bucket.reviews += 1;
    }
  }
  return buckets;
}

/** Calendar days (local) that have at least one review. */
export function activeDayKeys(ws: Pick<Workspace, 'pages' | 'reviewLog'>): Set<string> {
  const keys = new Set<string>();
  for (const e of ws.reviewLog ?? []) keys.add(dayKey(e.t));
  for (const p of ws.pages) for (const t of p.reviewedAt ?? []) keys.add(dayKey(t));
  return keys;
}

/** Consecutive days with reviews, ending today (or yesterday if today is still empty). */
export function currentStreak(ws: Pick<Workspace, 'pages' | 'reviewLog'>, now = Date.now()): number {
  const active = activeDayKeys(ws);
  const d = new Date(startOfDay(now));
  if (!active.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1);
  let streak = 0;
  while (active.has(dayKey(d.getTime()))) {
    streak += 1;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

// ---------- forecast ----------

export interface ForecastDay {
  start: number;
  weekday: string;
  day: number;
  label: string;
  /** Reviews scheduled for the day (today includes anything overdue). */
  count: number;
  /** Part of today's count that was already overdue before today. */
  overdue: number;
}

/** Reviews coming due over the next `days` days, starting with today. */
export function reviewForecast(
  cards: Pick<Flashcard, 'reps' | 'due'>[],
  questions: Pick<McqQuestion, 'reps' | 'due'>[],
  days = 7,
  now = Date.now(),
): ForecastDay[] {
  const today = startOfDay(now);
  const out: ForecastDay[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() + i);
    const start = d.getTime();
    out.push({ start, weekday: WEEKDAYS[d.getDay()], day: d.getDate(), label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dayLabel(start), count: 0, overdue: 0 });
  }
  for (const item of [...cards, ...questions]) {
    if (item.reps === 0) continue;
    if (item.due < today) {
      out[0].count += 1;
      out[0].overdue += 1;
      continue;
    }
    for (let i = 0; i < out.length; i++) {
      const end = new Date(out[i].start);
      end.setDate(end.getDate() + 1);
      if (item.due < end.getTime()) {
        out[i].count += 1;
        break;
      }
    }
  }
  return out;
}

// ---------- maturity ----------

export interface Maturity {
  total: number;
  /** Never studied. */
  new: number;
  /** Lapsed and waiting to be relearned. */
  learning: number;
  /** Studied, interval under three weeks. */
  young: number;
  /** Studied, interval of three weeks or more. */
  mature: number;
}

export type MaturityKey = 'new' | 'learning' | 'young' | 'mature';

export const MATURITY_KEYS: MaturityKey[] = ['new', 'learning', 'young', 'mature'];

export function cardMaturity(items: Pick<Flashcard, 'reps' | 'lapses' | 'interval'>[]): Maturity {
  const m: Maturity = { total: 0, new: 0, learning: 0, young: 0, mature: 0 };
  for (const c of items) {
    m.total += 1;
    if (c.reps === 0) {
      if (c.lapses > 0) m.learning += 1;
      else m.new += 1;
    } else if (c.interval >= MATURE_DAYS) m.mature += 1;
    else m.young += 1;
  }
  return m;
}

/** 0..1 progress score: new = 0, relearning = 0.25, young = 0.6, mature = 1. */
export function masteryScore(m: Maturity): number {
  if (m.total === 0) return 0;
  return (m.learning * 0.25 + m.young * 0.6 + m.mature) / m.total;
}

// ---------- overview ----------

export interface StudyOverview {
  maturity: Maturity;
  /** Reviews due now (studied cards only). */
  due: number;
  /** All reviews on record (graded log + legacy timestamps). */
  reviews: number;
  /** Reviews with a recorded grade. */
  logged: number;
  passed: number;
  /** Share of graded reviews that weren't "Again"; null until something is graded. */
  accuracy: number | null;
  mastery: number;
  streak: number;
}

function reviewCounts(ws: StatsWorkspace, pageIds?: Set<string>): { reviews: number; logged: number; passed: number } {
  let logged = 0;
  let passed = 0;
  const stamps = new Set<number>();
  for (const e of ws.reviewLog ?? []) {
    if (pageIds && !pageIds.has(e.pageId)) continue;
    logged += 1;
    stamps.add(e.t);
    if (e.grade > 0) passed += 1;
  }
  let legacy = 0;
  for (const p of ws.pages) {
    if (pageIds && !pageIds.has(p.id)) continue;
    for (const t of p.reviewedAt ?? []) if (!stamps.has(t)) legacy += 1;
  }
  return { reviews: logged + legacy, logged, passed };
}

export function studyOverview(ws: StatsWorkspace, now = Date.now()): StudyOverview {
  const items = [...ws.cards, ...(ws.questions ?? [])];
  const maturity = cardMaturity(items);
  const due = items.filter((i) => i.reps > 0 && i.due <= now).length;
  const { reviews, logged, passed } = reviewCounts(ws);
  return {
    maturity,
    due,
    reviews,
    logged,
    passed,
    accuracy: logged > 0 ? passed / logged : null,
    mastery: masteryScore(maturity),
    streak: currentStreak(ws, now),
  };
}

// ---------- topics ----------

export interface TopicStat {
  id: string;
  name: string;
  color: string;
  /** Normalised tags rolled into this topic (empty for untagged). */
  tags: string[];
  maturity: Maturity;
  due: number;
  reviews: number;
  logged: number;
  passed: number;
  accuracy: number | null;
  mastery: number;
}

export interface TopicBreakdown {
  /** Configured tag groups that have at least one tag in use. */
  groups: TopicStat[];
  /** In-use tags that aren't in any group. */
  tags: TopicStat[];
  /** Cards on pages with no tags at all. */
  untagged: TopicStat | null;
}

function pageTagSet(p: Page): Set<string> {
  const set = new Set<string>();
  for (const t of p.tags ?? []) {
    const n = normalizeTag(t);
    if (n) set.add(n);
  }
  for (const tile of p.tiles) {
    for (const t of tile.tags ?? []) {
      const n = normalizeTag(t);
      if (n) set.add(n);
    }
  }
  return set;
}

function statFor(id: string, name: string, color: string, tags: string[], pages: Page[], ws: StatsWorkspace, now: number): TopicStat {
  const pageIds = new Set(pages.map((p) => p.id));
  const items = [...ws.cards.filter((c) => pageIds.has(c.pageId)), ...(ws.questions ?? []).filter((q) => pageIds.has(q.pageId))];
  const maturity = cardMaturity(items);
  const due = items.filter((i) => i.reps > 0 && i.due <= now).length;
  const { reviews, logged, passed } = reviewCounts(ws, pageIds);
  return { id, name, color, tags, maturity, due, reviews, logged, passed, accuracy: logged > 0 ? passed / logged : null, mastery: masteryScore(maturity) };
}

/** Progress per tag group and per ungrouped tag, plus untagged cards. */
export function topicStats(ws: StatsWorkspace, now = Date.now()): TopicBreakdown {
  const tags = tagSettingsOf(ws.settings);
  const used = collectTags(ws.pages);
  const grouped = groupTags(tags, used);
  const tagSets = new Map<string, Set<string>>();
  for (const p of ws.pages) tagSets.set(p.id, pageTagSet(p));
  const pagesWithAny = (wanted: string[]) => {
    const set = new Set(wanted);
    return ws.pages.filter((p) => {
      for (const t of tagSets.get(p.id)!) if (set.has(t)) return true;
      return false;
    });
  };
  const groups = grouped.groups
    .filter((g) => g.tags.length > 0)
    .map(({ group, tags: members }) => statFor(`group:${group.id}`, group.name, group.color, members.map((m) => m.tag), pagesWithAny(members.map((m) => m.tag)), ws, now));
  const ungrouped = grouped.ungrouped
    .map((u) => statFor(`tag:${u.tag}`, titleCaseTag(u.tag), tagColor(tags, u.tag), [u.tag], pagesWithAny([u.tag]), ws, now))
    .sort((a, b) => b.maturity.total - a.maturity.total || a.name.localeCompare(b.name));
  const untaggedPages = ws.pages.filter((p) => tagSets.get(p.id)!.size === 0);
  const untagged = untaggedPages.length > 0 ? statFor('untagged', 'Untagged', '#64748b', [], untaggedPages, ws, now) : null;
  return { groups, tags: ungrouped, untagged };
}
