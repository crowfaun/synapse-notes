import { describe, expect, it } from 'vitest';
import { extractMermaid } from './mermaidAi';
import { formatEventTime, type CalendarEvent } from './googleCalendar';

describe('extractMermaid', () => {
  it('pulls the first mermaid fence out of a reply', () => {
    const reply = 'Here you go:\n```mermaid\nflowchart TD\n  A --> B\n```\nHope that helps!';
    expect(extractMermaid(reply)).toBe('flowchart TD\n  A --> B');
  });

  it('accepts a plain fence without the language tag', () => {
    expect(extractMermaid('```\ngraph LR\n A-->B\n```')).toBe('graph LR\n A-->B');
  });

  it('strips surrounding fences when there is no inner fence', () => {
    expect(extractMermaid('```mermaid\nsequenceDiagram\n A->>B: hi\n```')).toBe('sequenceDiagram\n A->>B: hi');
  });

  it('returns bare source unchanged', () => {
    expect(extractMermaid('flowchart TD\n A --> B')).toBe('flowchart TD\n A --> B');
  });
});

describe('formatEventTime', () => {
  const now = new Date('2026-03-10T09:00:00');
  const ev = (start: string, allDay = false): CalendarEvent => ({ id: '1', title: 'T', start, end: start, allDay });

  it('labels today and tomorrow', () => {
    const today = new Date(now);
    today.setHours(14, 30, 0, 0);
    expect(formatEventTime(ev(today.toISOString()), now)).toMatch(/^Today · /);
    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    tomorrow.setHours(10, 0, 0, 0);
    expect(formatEventTime(ev(tomorrow.toISOString()), now)).toMatch(/^Tomorrow · /);
  });

  it('shows all-day events without a time', () => {
    // All-day events arrive as a local calendar date (YYYY-MM-DD), not a UTC instant.
    const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect(formatEventTime(ev(localDate, true), now)).toBe('Today · All day');
  });

  it('returns an empty string for an invalid date', () => {
    expect(formatEventTime(ev('not-a-date'), now)).toBe('');
  });
});
