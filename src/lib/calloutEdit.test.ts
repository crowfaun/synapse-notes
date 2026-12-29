import { describe, expect, it } from 'vitest';
import { calloutBodyText, parseCalloutBlock, serializeCallout, withCalloutBody } from './calloutEdit';

describe('callout editing', () => {
  it('parses a callout block into type, title and body lines', () => {
    const c = parseCalloutBlock('> [!tip] High yield\n> First line\n> Second line');
    expect(c).toEqual({ type: 'tip', title: 'High yield', body: ['First line', 'Second line'] });
  });

  it('returns null for non-callout text', () => {
    expect(parseCalloutBlock('> just a quote')).toBeNull();
    expect(parseCalloutBlock('plain text')).toBeNull();
  });

  it('round-trips through serialise', () => {
    const raw = '> [!warning] Watch out\n> Line one\n> Line two';
    expect(serializeCallout(parseCalloutBlock(raw)!)).toBe(raw);
  });

  it('adds the > prefix to every body line automatically', () => {
    const c = withCalloutBody({ type: 'note', title: 'Title', body: [''] }, 'Alpha\nBeta\nGamma');
    expect(serializeCallout(c)).toBe('> [!note] Title\n> Alpha\n> Beta\n> Gamma');
  });

  it('keeps blank lines as bare > markers', () => {
    const c = withCalloutBody({ type: 'note', title: '', body: [''] }, 'One\n\nTwo');
    expect(serializeCallout(c)).toBe('> [!note]\n> One\n>\n> Two');
    expect(calloutBodyText(c)).toBe('One\n\nTwo');
  });
});
