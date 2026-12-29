/**
 * SM-2 spaced repetition, simplified for study notes.
 *
 * Grades: 0 = Again, 1 = Hard, 2 = Good, 3 = Easy.
 * Intervals are in days. A card is "due" when due <= now.
 *
 * Scheduling is driven by `StudySettings` (see types.ts). The defaults
 * reproduce the classic behaviour: Again → 10 min, new cards 1/1/4 days,
 * ease ±0.15, ease floor 1.3.
 */
import type { Flashcard, StudySettings } from './types';
import { DEFAULT_STUDY_SETTINGS } from './types';

export type Grade = 0 | 1 | 2 | 3;

export const DAY_MS = 24 * 60 * 60 * 1000;
export const MINUTE_MS = 60 * 1000;

export interface Schedule {
  ease: number;
  interval: number;
  reps: number;
  lapses: number;
  due: number;
}

/** Fill in any missing study settings with defaults. */
export function getStudySettings(raw: Partial<StudySettings> | undefined): StudySettings {
  return { ...DEFAULT_STUDY_SETTINGS, ...(raw ?? {}) };
}

export function scheduleCard(
  card: Pick<Flashcard, 'ease' | 'interval' | 'reps' | 'lapses'>,
  grade: Grade,
  now = Date.now(),
  rawSettings?: Partial<StudySettings>,
): Schedule {
  const settings = getStudySettings(rawSettings);
  let { ease, interval, reps, lapses } = card;
  if (grade === 0) {
    lapses += 1;
    reps = 0;
    ease = Math.max(settings.minEase, ease - settings.lapsePenalty);
    interval = 0;
    return { ease, interval, reps, lapses, due: now + settings.againMinutes * MINUTE_MS };
  }
  if (reps === 0) {
    interval = grade === 1 ? settings.hardInterval : grade === 2 ? settings.goodInterval : settings.easyInterval;
  } else if (reps === 1) {
    interval = grade === 1 ? Math.max(1, Math.round(settings.hardInterval * 2)) : grade === 2 ? Math.max(1, Math.round(settings.goodInterval * 3)) : Math.max(1, Math.round(settings.easyInterval * 1.5));
  } else {
    const factor = grade === 1 ? 1.2 : grade === 2 ? ease : ease * 1.3;
    interval = Math.max(interval + 1, Math.round(interval * factor));
  }
  interval = Math.max(1, Math.round(interval * settings.intervalModifier));
  if (settings.maxInterval > 0) interval = Math.min(settings.maxInterval, interval);
  ease = Math.min(3.0, Math.max(settings.minEase, ease + (grade === 1 ? -settings.hardPenalty : grade === 2 ? 0 : settings.easyBonus)));
  reps += 1;
  return { ease, interval, reps, lapses, due: now + interval * DAY_MS };
}

export function isDue(card: Pick<Flashcard, 'due'>, now = Date.now()): boolean {
  return card.due <= now;
}

export function isNew(card: Pick<Flashcard, 'reps'>): boolean {
  return card.reps === 0;
}

/** Human-friendly "next review" label. */
export function describeInterval(days: number): string {
  if (days <= 0) return '10 min';
  if (days === 1) return '1 day';
  if (days < 30) return `${days} days`;
  if (days < 365) return `${Math.round(days / 30)} mo`;
  return `${(days / 365).toFixed(1)} yr`;
}

/** Human-friendly label for a number of minutes. */
export function describeMinutes(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 24 * 60) return `${(minutes / 60).toFixed(minutes % 60 === 0 ? 0 : 1)} hr`;
  return describeInterval(Math.round(minutes / (24 * 60)));
}

/** Preview the interval each grade would produce, for button labels. */
export function previewIntervals(
  card: Pick<Flashcard, 'ease' | 'interval' | 'reps' | 'lapses'>,
  now = Date.now(),
  rawSettings?: Partial<StudySettings>,
): [string, string, string, string] {
  const settings = getStudySettings(rawSettings);
  const labels = ([0, 1, 2, 3] as Grade[]).map((g) => {
    const s = scheduleCard(card, g, now, settings);
    if (g === 0) return describeMinutes(settings.againMinutes);
    return describeInterval(s.interval);
  });
  return labels as [string, string, string, string];
}
