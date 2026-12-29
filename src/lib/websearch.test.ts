import { describe, expect, it } from 'vitest';
import { decodeEntities, htmlToText, parseEuropePmc, parseWikipediaSearch } from './websearch';

describe('decodeEntities / htmlToText', () => {
  it('decodes named and numeric entities', () => {
    expect(decodeEntities('heart &amp; lungs &#39;x&#39; &#x2014;')).toBe("heart & lungs 'x' —");
  });
  it('strips tags and collapses whitespace', () => {
    expect(htmlToText('<b>Heart</b>  failure\n is <i>common</i>')).toBe('Heart failure is common');
  });
});

describe('parseEuropePmc', () => {
  const data = {
    resultList: {
      result: [
        { title: 'Pathophysiology of heart failure.', authorString: 'Smith J, Doe A.', journalTitle: 'Cardiol Rev', pubYear: '2024', pmid: '123', abstractText: '<p>Heart failure is a syndrome.</p>' },
        { title: 'No id paper', authorString: 'Nobody', journalTitle: 'J', pubYear: '2020' },
        { title: 'PMC only', pmcid: 'PMC999', journalTitle: 'J', pubYear: '2021', abstractText: 'Abstract text' },
      ],
    },
  };
  it('maps records to results with PubMed links', () => {
    const out = parseEuropePmc(data, 5);
    expect(out.length).toBe(2);
    expect(out[0].url).toBe('https://pubmed.ncbi.nlm.nih.gov/123/');
    expect(out[0].source).toBe('Smith J, Doe A · Cardiol Rev · 2024');
    expect(out[0].snippet).toBe('Heart failure is a syndrome.');
    expect(out[1].url).toBe('https://europepmc.org/article/PMC/PMC999');
  });
  it('respects the limit and tolerates bad input', () => {
    expect(parseEuropePmc(data, 1).length).toBe(1);
    expect(parseEuropePmc(null)).toEqual([]);
  });
});

describe('parseWikipediaSearch', () => {
  it('builds article urls and strips snippet markup', () => {
    const out = parseWikipediaSearch({ query: { search: [{ title: 'Heart failure', snippet: '<span class="searchmatch">Heart</span> failure is a syndrome' }] } });
    expect(out[0].url).toBe('https://en.wikipedia.org/wiki/Heart_failure');
    expect(out[0].snippet).toBe('Heart failure is a syndrome');
    expect(out[0].source).toBe('en.wikipedia.org');
  });
});
