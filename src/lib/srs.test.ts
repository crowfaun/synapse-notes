import { describe, expect, it } from 'vitest';
import { DAY_MS, describeInterval, isDue, isNew, previewIntervals, scheduleCard } from './srs';

const fresh = { ease: 2.5, interval: 0, reps: 0, lapses: 0 };
const now = 1_700_000_000_000;

describe('scheduleCard', () => {
  it('schedules a new card graded Good for 1 day', () => {
    const s = scheduleCard(fresh, 2, now);
    expect(s.interval).toBe(1);
    expect(s.reps).toBe(1);
    expect(s.due).toBe(now + DAY_MS);
    expect(s.ease).toBe(2.5);
  });

  it('schedules a new card graded Easy for 4 days with higher ease', () => {
    const s = scheduleCard(fresh, 3, now);
    expect(s.interval).toBe(4);
    expect(s.ease).toBeCloseTo(2.65);
  });

  it('resets the card on Again and re-queues it in 10 minutes', () => {
    const learned = { ease: 2.5, interval: 10, reps: 3, lapses: 0 };
    const s = scheduleCard(learned, 0, now);
    expect(s.reps).toBe(0);
    expect(s.lapses).toBe(1);
    expect(s.interval).toBe(0);
    expect(s.due).toBe(now + 10 * 60 * 1000);
    expect(s.ease).toBeCloseTo(2.3);
  });

  it('never drops ease below 1.3', () => {
    let card = { ...fresh };
    for (let i = 0; i < 20; i++) card = scheduleCard(card, 0, now);
    expect(card.ease).toBe(1.3);
  });

  it('grows intervals on repeated Good grades', () => {
    let card = { ...fresh };
    const intervals: number[] = [];
    for (let i = 0; i < 4; i++) {
      card = scheduleCard(card, 2, now);
      intervals.push(card.interval);
    }
    expect(intervals).toEqual([1, 3, 8, 20]);
  });

  it('gives Hard a shorter interval than Good', () => {
    const learned = { ease: 2.5, interval: 10, reps: 3, lapses: 0 };
    expect(scheduleCard(learned, 1, now).interval).toBeLessThan(scheduleCard(learned, 2, now).interval);
  });
});

describe('helpers', () => {
  it('detects due and new cards', () => {
    expect(isDue({ due: now - 1 }, now)).toBe(true);
    expect(isDue({ due: now + 1 }, now)).toBe(false);
    expect(isNew({ reps: 0 })).toBe(true);
    expect(isNew({ reps: 1 })).toBe(false);
  });

  it('describes intervals', () => {
    expect(describeInterval(0)).toBe('10 min');
    expect(describeInterval(1)).toBe('1 day');
    expect(describeInterval(12)).toBe('12 days');
    expect(describeInterval(60)).toBe('2 mo');
    expect(describeInterval(730)).toBe('2.0 yr');
  });

  it('previews four grade intervals', () => {
    expect(previewIntervals(fresh, now)).toEqual(['10 min', '1 day', '1 day', '4 days']);
  });
});
