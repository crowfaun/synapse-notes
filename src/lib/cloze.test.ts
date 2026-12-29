import { describe, expect, it } from 'vitest';
import { findClozes, hasCloze, nextClozeToken, noteClozeCards, noteClozeKey, noteClozeSpecs } from './cloze';

describe('cloze in notes', () => {
  it('finds deletions with offsets and hints', () => {
    const text = 'The {{c1::left ventricle}} pumps to the {{c2::aorta::big artery}}.';
    const found = findClozes(text);
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ n: 1, answer: 'left ventricle', hint: undefined });
    expect(found[1]).toMatchObject({ n: 2, answer: 'aorta', hint: 'big artery' });
    expect(text.slice(found[0].start, found[0].end)).toBe('{{c1::left ventricle}}');
    expect(hasCloze(text)).toBe(true);
    expect(hasCloze('no clozes here')).toBe(false);
  });

  it('builds one card per distinct cloze number', () => {
    const text = '{{c1::A}} and {{c1::B}} and {{c2::C}}';
    const cards = noteClozeCards(text);
    expect(cards.map((c) => c.n)).toEqual([1, 2]);
    expect(cards[0].answer).toBe('A');
    expect(cards[1].answer).toBe('C');
  });

  it('uses stable ids per tile and cloze number', () => {
    const specs = noteClozeSpecs('t-1', '{{c1::A}} {{c2::B}}');
    expect(specs.map((s) => s.id)).toEqual([noteClozeKey('t-1', 1), noteClozeKey('t-1', 2)]);
    expect(noteClozeSpecs('t-1', '{{c1::A}} {{c2::B}}').map((s) => s.id)).toEqual(specs.map((s) => s.id));
  });

  it('picks the next free cloze number when wrapping a selection', () => {
    expect(nextClozeToken('', 'preload')).toBe('{{c1::preload}}');
    expect(nextClozeToken('{{c1::a}} {{c3::b}}', 'preload')).toBe('{{c4::preload}}');
    expect(nextClozeToken('', 'preload', 'hint')).toBe('{{c1::preload::hint}}');
  });
});
