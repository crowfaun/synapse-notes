import { describe, expect, it } from 'vitest';
import { inferType, parseProperties, serializeProperties } from './frontmatter';

describe('frontmatter properties', () => {
  it('parses text, list, number, checkbox and date values', () => {
    const raw = 'exam: cardiology\nlecture: 4\naliases: [HF, CCF]\nhigh-yield: true\ndate: 2026-12-27\nsource: "Guyton & Hall"';
    expect(parseProperties(raw)).toEqual([
      { key: 'exam', type: 'text', value: 'cardiology' },
      { key: 'lecture', type: 'number', value: '4' },
      { key: 'aliases', type: 'list', value: 'HF, CCF' },
      { key: 'high-yield', type: 'checkbox', value: 'true' },
      { key: 'date', type: 'date', value: '2026-12-27' },
      { key: 'source', type: 'text', value: 'Guyton & Hall' },
    ]);
  });

  it('parses block lists', () => {
    expect(parseProperties('aliases:\n  - HF\n  - CCF\nexam: cardio')).toEqual([
      { key: 'aliases', type: 'list', value: 'HF, CCF' },
      { key: 'exam', type: 'text', value: 'cardio' },
    ]);
  });

  it('serialises back to YAML lines', () => {
    const raw = serializeProperties([
      { key: 'exam', type: 'text', value: 'cardiology' },
      { key: 'aliases', type: 'list', value: 'HF, CCF' },
      { key: 'high-yield', type: 'checkbox', value: 'true' },
      { key: 'lecture', type: 'number', value: '4' },
      { key: 'source', type: 'text', value: 'Guyton & Hall' },
    ]);
    expect(raw).toBe('exam: cardiology\naliases: [HF, CCF]\nhigh-yield: true\nlecture: 4\nsource: "Guyton & Hall"');
  });

  it('round-trips through parse → serialize → parse', () => {
    const raw = 'exam: cardiology\naliases: [HF, CCF]\nhigh-yield: true\nlecture: 4';
    expect(serializeProperties(parseProperties(raw))).toBe(raw);
  });

  it('infers types for known keys', () => {
    expect(inferType('aliases')).toBe('list');
    expect(inferType('high-yield')).toBe('checkbox');
    expect(inferType('difficulty')).toBe('number');
    expect(inferType('something-else')).toBe('text');
  });
});
