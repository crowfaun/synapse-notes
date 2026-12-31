import { describe, expect, it } from 'vitest';
import {
  authorsAma,
  authorsApa,
  authorsHarvard,
  authorsVancouver,
  compressNumbers,
  formatInText,
  formatReference,
  getCitationStyle,
  initialsOf,
  journalAbbrev,
  orderBibliography,
  pageRange,
  plainCitation,
  citationRuns,
} from './citationStyles';
import {
  buildBibliography,
  citationRenderProps,
  createReference,
  makeCitationKey,
  mergeZoteroReferences,
  fetchZoteroItems,
  lookupDoi,
  normalizeDoi,
  numberCitations,
  parseBibTeX,
  parseCitationInner,
  parseCslJson,
  parseReferencesImport,
  parseRis,
  pagesCitingKey,
  referenceFromCrossref,
  referenceFromCsl,
  referenceFromZotero,
  referenceToCsl,
  renderCitation,
  renameCitationKey,
  toBibTeX,
  toRis,
  type NewReference,
} from './citations';
import type { Page, Reference } from './types';

const NOW = 1700000000000;

function ref(partial: Partial<Reference>): Reference {
  return {
    id: 'r1',
    key: 'smith2023',
    type: 'article-journal',
    title: 'Effect of beta blockers on heart failure mortality',
    authors: [
      { family: 'Smith', given: 'Jane A' },
      { family: 'Jones', given: 'Robert' },
    ],
    year: 2023,
    container: 'New England Journal of Medicine',
    volume: '388',
    issue: '12',
    pages: '1120-1131',
    doi: '10.1056/NEJMoa1234567',
    source: 'manual',
    createdAt: NOW,
    updatedAt: NOW,
    ...partial,
  };
}

function page(content: string): Page {
  return {
    id: 'p1',
    title: 'Heart failure',
    folderId: null,
    tags: [],
    tiles: [{ id: 'main', type: 'note', x: 0, y: 0, w: 400, h: 300, content }],
    viewX: 0,
    viewY: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('citation keys and parsing', () => {
  it('generates author-year keys and disambiguates collisions with a title word', () => {
    expect(makeCitationKey({ authors: [{ family: 'Müller', given: 'Anna' }], year: 2024, title: 'X' })).toBe('muller2024');
    expect(makeCitationKey({ authors: [{ family: 'Smith' }], year: 2023, title: 'The effect of beta blockers' }, ['smith2023'])).toBe('smith2023effect');
    expect(makeCitationKey({ authors: [{ family: 'Smith' }], year: 2023, title: 'Another paper' }, ['smith2023', 'smith2023another'])).toBe('smith2023another2');
    expect(makeCitationKey({ title: 'Anon' })).toBe('refnd');
  });

  it('parses single, multiple and locator citations', () => {
    expect(parseCitationInner('@smith2023')).toEqual([{ key: 'smith2023' }]);
    const multi = parseCitationInner('@smith2023; @jones2022, p. 34');
    expect(multi).toEqual([{ key: 'smith2023' }, { key: 'jones2022', locator: 'p. 34' }]);
    expect(parseCitationInner('-@smith2023, pp. 4–6')).toEqual([{ key: 'smith2023', locator: 'pp. 4–6', suppressAuthor: true }]);
    expect(parseCitationInner('see @smith2023')).toEqual([{ key: 'smith2023', prefix: 'see' }]);
    expect(parseCitationInner('not a cite')).toBeNull();
    expect(parseCitationInner('see something')).toBeNull();
  });
});

describe('author formatting per style', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ family: `Author${String.fromCharCode(65 + i)}`, given: 'John Q' }));
  it('initials', () => {
    expect(initialsOf('Jane A')).toEqual(['J', 'A']);
    expect(initialsOf('Jean-Luc')).toEqual(['J', 'L']);
  });
  it('vancouver lists up to 6 authors then et al', () => {
    expect(authorsVancouver([{ family: 'Smith', given: 'Jane A' }, { family: 'Jones', given: 'Robert' }])).toBe('Smith JA, Jones R');
    const short = authorsVancouver(many.slice(0, 6));
    expect(short).not.toContain('et al');
    expect(authorsVancouver(many)).toBe(`${many.slice(0, 6).map((a) => `${a.family} JQ`).join(', ')}, et al`);
  });
  it('AMA lists up to 6, otherwise first 3 then et al', () => {
    expect(authorsAma(many.slice(0, 6))).not.toContain('et al');
    expect(authorsAma(many)).toBe('AuthorA JQ, AuthorB JQ, AuthorC JQ, et al');
  });
  it('APA uses ampersand and serial comma', () => {
    expect(authorsApa([{ family: 'Smith', given: 'Jane A' }, { family: 'Jones', given: 'Robert' }])).toBe('Smith, J. A., & Jones, R.');
    expect(authorsApa([{ family: 'Smith', given: 'Jane' }, { family: 'Jones', given: 'Robert' }, { family: 'Lee', given: 'Min' }])).toBe('Smith, J., Jones, R., & Lee, M.');
  });
  it('Harvard abbreviates 4+ authors with et al.', () => {
    expect(authorsHarvard(many)).toBe('AuthorA, J.Q. et al.');
    expect(authorsHarvard([{ family: 'Smith', given: 'Jane A' }, { family: 'Jones', given: 'Robert' }])).toBe('Smith, J.A. and Jones, R.');
  });
});

describe('journal abbreviation and page ranges', () => {
  it('abbreviates common medical journals by NLM title', () => {
    expect(journalAbbrev(ref({ container: 'New England Journal of Medicine' }))).toBe('N Engl J Med');
    expect(journalAbbrev(ref({ container: 'The Lancet' }))).toBe('Lancet');
    expect(journalAbbrev(ref({ container: 'Journal of the American College of Cardiology' }))).toBe('J Am Coll Cardiol');
    expect(journalAbbrev(ref({ container: 'Journal of Unknown Things' }))).toBe('Journal of Unknown Things');
  });
  it('normalises page ranges with an en dash', () => {
    expect(pageRange('1120-1131')).toBe('1120–1131');
    expect(pageRange('e123')).toBe('e123');
  });
  it('compresses numeric citations', () => {
    expect(compressNumbers([1, 2, 3, 5])).toBe('1–3, 5');
    expect(compressNumbers([4, 1])).toBe('1, 4');
    expect(compressNumbers([7, 8])).toBe('7, 8');
  });
});

describe('reference formatting', () => {
  it('vancouver journal article', () => {
    const s = formatReference(ref({}), 'vancouver');
    expect(s).toBe('Smith JA, Jones R. Effect of beta blockers on heart failure mortality. N Engl J Med. 2023;388(12):1120–1131 doi: 10.1056/NEJMoa1234567');
  });
  it('ama 11th edition', () => {
    const s = formatReference(ref({}), 'ama');
    expect(s).toBe('Smith JA, Jones R. Effect of beta blockers on heart failure mortality. *N Engl J Med*. 2023;*388*(12):1120–1131. doi:10.1056/NEJMoa1234567');
  });
  it('apa 7th edition', () => {
    const s = formatReference(ref({}), 'apa');
    expect(s).toBe('Smith, J. A., & Jones, R. (2023). Effect of beta blockers on heart failure mortality. *New England Journal of Medicine*, *388*(12), 1120–1131. https://doi.org/10.1056/NEJMoa1234567');
  });
  it('harvard (cite them right)', () => {
    const s = formatReference(ref({}), 'harvard');
    expect(s).toBe('Smith, J.A. and Jones, R. (2023) ‘Effect of beta blockers on heart failure mortality’, *New England Journal of Medicine*, 388(12), pp. 1120–1131. doi: 10.1056/NEJMoa1234567.');
  });
  it('mla 9th edition', () => {
    const s = formatReference(ref({}), 'mla');
    expect(s).toBe('Smith, Jane A., and Robert Jones "Effect of beta blockers on heart failure mortality." *New England Journal of Medicine*, vol. 388, no. 12, 2023, pp. 1120–1131. https://doi.org/10.1056/NEJMoa1234567.');
  });
  it('chicago 17th author-date', () => {
    const s = formatReference(ref({}), 'chicago');
    expect(s).toBe('Smith, Jane A., and Robert Jones. 2023. "Effect of beta blockers on heart failure mortality." *New England Journal of Medicine* 388 (12): 1120–1131. https://doi.org/10.1056/NEJMoa1234567.');
  });
  it('formats a book', () => {
    const book = ref({ type: 'book', title: 'Braunwald’s Heart Disease', container: undefined, volume: undefined, issue: undefined, pages: undefined, doi: undefined, publisher: 'Elsevier', place: 'Philadelphia', edition: '12th' });
    expect(formatReference(book, 'vancouver')).toBe('Smith JA, Jones R. Braunwald’s Heart Disease. 12th ed. Philadelphia: Elsevier; 2023');
    expect(formatReference(book, 'apa')).toBe('Smith, J. A., & Jones, R. (2023). *Braunwald’s Heart Disease* (12th ed.). Elsevier.');
    expect(formatReference(book, 'harvard')).toBe('Smith, J.A. and Jones, R. (2023) *Braunwald’s Heart Disease*. 12th edn. Philadelphia: Elsevier.');
  });
  it('plainCitation strips italics markers and citationRuns splits them', () => {
    expect(plainCitation('*N Engl J Med*. 2023')).toBe('N Engl J Med. 2023');
    expect(citationRuns('a *b* c')).toEqual([{ text: 'a ', italic: false }, { text: 'b', italic: true }, { text: ' c', italic: false }]);
  });
});

describe('in-text citations', () => {
  const refs: Record<string, Reference> = {
    smith2023: ref({ key: 'smith2023' }),
    jones2022: ref({ key: 'jones2022', authors: [{ family: 'Jones', given: 'R' }, { family: 'Brown', given: 'K' }, { family: 'Lee', given: 'M' }], year: 2022 }),
  };
  const lookup = { refs, numbers: { smith2023: 1, jones2022: 2 } };
  it('numeric styles compress and format per style', () => {
    expect(formatInText([{ key: 'smith2023' }, { key: 'jones2022' }], lookup, 'vancouver')).toEqual({ text: '1, 2', form: 'brackets', kind: 'numeric' });
    expect(formatInText([{ key: 'smith2023' }], lookup, 'ama')).toEqual({ text: '1', form: 'superscript', kind: 'numeric' });
    expect(formatInText([{ key: 'jones2022', locator: 'p. 4' }], lookup, 'vancouver').text).toBe('2(p. 4)');
    expect(formatInText([{ key: 'jones2022', locator: 'p. 4' }], lookup, 'ama').text).toBe('2(p4)');
  });
  it('author-date styles', () => {
    expect(formatInText([{ key: 'smith2023' }], lookup, 'apa').text).toBe('Smith & Jones, 2023');
    expect(formatInText([{ key: 'smith2023' }, { key: 'jones2022' }], lookup, 'apa').text).toBe('Smith & Jones, 2023; Jones et al., 2022');
    expect(formatInText([{ key: 'jones2022' }], lookup, 'apa').text).toBe('Jones et al., 2022');
    expect(formatInText([{ key: 'jones2022' }], { refs: { jones2022: ref({ key: 'jones2022', authors: [{ family: 'Jones' }, { family: 'Brown' }, { family: 'Lee' }, { family: 'Kim' }], year: 2022 }) } }, 'apa').text).toBe('Jones et al., 2022');
    expect(formatInText([{ key: 'smith2023', locator: 'p. 12' }], lookup, 'harvard').text).toBe('Smith and Jones, 2023, p. 12');
    expect(formatInText([{ key: 'jones2022' }], lookup, 'harvard').text).toBe('Jones, Brown and Lee, 2022');
    expect(formatInText([{ key: 'jones2022' }], lookup, 'mla').text).toBe('Jones et al. 2022');
    expect(formatInText([{ key: 'smith2023', suppressAuthor: true, locator: 'p. 12' }], lookup, 'apa').text).toBe('2023, p. 12');
    expect(formatInText([{ key: 'smith2023' }], lookup, 'mla').text).toBe('Smith and Jones 2023');
  });
  it('reports missing keys', () => {
    const out = renderCitation([{ key: 'nope' }], lookup, 'apa');
    expect(out.missing).toBe(true);
    expect(out.text).toContain('?nope');
  });
  it('style lookup falls back to vancouver', () => {
    expect(getCitationStyle('unknown').id).toBe('vancouver');
  });
});

describe('numbering and bibliography', () => {
  const a = ref({ key: 'alpha2020', authors: [{ family: 'Zulu', given: 'Z' }], title: 'Zebra study', year: 2020 });
  const b = ref({ key: 'beta2021', authors: [{ family: 'Alpha', given: 'A' }], title: 'Aardvark study', year: 2021 });
  const c = ref({ key: 'gamma2022', authors: [{ family: 'Mike', given: 'M' }], title: 'Middle study', year: 2022 });
  const library = [a, b, c];
  it('numbers citations in order of first appearance on the page', () => {
    const p = page('First [@gamma2022] then [@alpha2020] and again [@gamma2022].');
    const nums = numberCitations(p, { alpha2020: a, beta2021: b, gamma2022: c });
    expect(nums).toEqual({ gamma2022: 1, alpha2020: 2 });
    expect(pagesCitingKey([p], 'gamma2022')).toHaveLength(1);
  });
  it('numeric bibliography follows citation numbers', () => {
    const p = page('Unlike this [@gamma2022] and [@alpha2020].');
    const entries = buildBibliography(p, library, 'vancouver');
    expect(entries.map((e) => e.key)).toEqual(['gamma2022', 'alpha2020']);
    expect(entries.map((e) => e.number)).toEqual([1, 2]);
  });
  it('author-date bibliography is alphabetised by author', () => {
    const p = page('Cite [@gamma2022].');
    const entries = buildBibliography(p, library, 'apa', { all: true });
    expect(entries.map((e) => e.key)).toEqual(['beta2021', 'gamma2022', 'alpha2020']);
    // Without ll, author–date styles list only the sources cited on the page.
    expect(buildBibliography(p, library, 'apa').map((e) => e.key)).toEqual(['gamma2022']);
    expect(entries.every((e) => e.number === undefined)).toBe(true);
  });
  it(':::bibliography all lists the whole library', () => {
    const p = page('No cites here.');
    expect(buildBibliography(p, library, 'vancouver', { all: true })).toHaveLength(3);
  });
  it('orders numeric libraries alphabetically when no numbers are given', () => {
    expect(orderBibliography(library, 'ama').map((r) => r.key)).toEqual(['beta2021', 'gamma2022', 'alpha2020']);
  });
  it('citationRenderProps builds a lookup and bibliography callback', () => {
    const p = page('Text [@beta2021].');
    const props = citationRenderProps(p, library, 'vancouver');
    expect(props.citations?.numbers).toEqual({ beta2021: 1 });
    expect(props.bibliography({ all: false }).map((e) => e.key)).toEqual(['beta2021']);
    expect(props.bibliography({ all: true })).toHaveLength(3);
  });
});

describe('creating, renaming and editing references', () => {
  it('creates a reference with a unique key', () => {
    const r = createReference({ type: 'article-journal', title: 'T', authors: [{ family: 'Smith' }], year: 2023, source: 'manual' }, 'ref-1', ['smith2023'], NOW);
    expect(r.key).toBe('smith2023t');
    expect(r.createdAt).toBe(NOW);
  });
  it('renaming a key rewrites citations in notes', () => {
    const pages = [page('A [@smith2023] B [@smith2023, p. 4] C [@smith20230] and [-@smith2023].')];
    const res = renameCitationKey(pages, 'smith2023', 'smith2023effect');
    expect(res.changed).toBe(true);
    expect(res.pages[0].tiles[0].content).toBe('A [@smith2023effect] B [@smith2023effect, p. 4] C [@smith20230] and [-@smith2023effect].');
  });
  it('leaves pages untouched when the key is not cited', () => {
    const pages = [page('Nothing [@other2020].')];
    const res = renameCitationKey(pages, 'smith2023', 'newkey');
    expect(res.changed).toBe(false);
    expect(res.pages).toBe(pages);
  });
});

const sampleBib = `@article{smith2023,
  author = {Smith, Jane A. and Jones, Robert},
  title = {Effect of beta blockers on heart failure mortality},
  journal = {New England Journal of Medicine},
  year = {2023},
  volume = {388},
  number = {12},
  pages = {1120--1131},
  doi = {10.1056/NEJMoa1234567}
}

@book{braunwald2019,
  author = {Braunwald, Eugene},
  title = {Braunwald's Heart Disease},
  publisher = {Elsevier},
  address = {Philadelphia},
  year = {2019},
  edition = {11th}
}`;

const sampleRis = `TY  - JOUR
ID  - smith2023
AU  - Smith, Jane A.
AU  - Jones, Robert
TI  - Effect of beta blockers on heart failure mortality
JO  - New England Journal of Medicine
VL  - 388
IS  - 12
SP  - 1120
EP  - 1131
PY  - 2023
DO  - 10.1056/NEJMoa1234567
ER  - 
`;

describe('import and export', () => {
  it('parses BibTeX', () => {
    const refs = parseBibTeX(sampleBib);
    expect(refs).toHaveLength(2);
    expect(refs[0].key).toBe('smith2023');
    expect(refs[0].authors).toEqual([{ family: 'Smith', given: 'Jane A.' }, { family: 'Jones', given: 'Robert' }]);
    expect(refs[0].pages).toBe('1120–1131');
    expect(refs[0].volume).toBe('388');
    expect(refs[0].issue).toBe('12');
    expect(refs[1].type).toBe('book');
    expect(refs[1].place).toBe('Philadelphia');
  });
  it('parses RIS', () => {
    const refs = parseRis(sampleRis);
    expect(refs).toHaveLength(1);
    expect(refs[0].title).toBe('Effect of beta blockers on heart failure mortality');
    expect(refs[0].authors?.[0]).toEqual({ family: 'Smith', given: 'Jane A.' });
    expect(refs[0].pages).toBe('1120–1131');
    expect(refs[0].doi).toBe('10.1056/NEJMoa1234567');
    expect(refs[0].year).toBe(2023);
    expect(refs[0].container).toBe('New England Journal of Medicine');
  });
  it('auto-detects formats', () => {
    expect(parseReferencesImport(sampleBib).format).toBe('bibtex');
    expect(parseReferencesImport(sampleRis).format).toBe('ris');
    expect(parseReferencesImport(JSON.stringify([referenceToCsl(ref({}))])).format).toBe('csl');
  });
  it('parses CSL-JSON (array, single item, items wrapper)', () => {
    const item = { id: 'x', type: 'article-journal', title: 'T', author: [{ family: 'Doe', given: 'Jane' }], issued: { 'date-parts': [[2021, 5, 3]] }, 'container-title': 'The Lancet', volume: '397', issue: '1', page: '1-10', DOI: '10.1/x' };
    const one = referenceFromCsl(item);
    expect(one.authors).toEqual([{ family: 'Doe', given: 'Jane' }]);
    expect(one.year).toBe(2021);
    expect(one.date).toBe('2021-05-03');
    expect(one.container).toBe('The Lancet');
    expect(one.doi).toBe('10.1/x');
    expect(parseCslJson(JSON.stringify(item))).toHaveLength(1);
    expect(parseCslJson(JSON.stringify({ items: [item, item] }))).toHaveLength(2);
  });
  it('round-trips BibTeX and RIS exports', () => {
    const bib = toBibTeX([ref({})]);
    expect(bib).toContain('@article{smith2023,');
    expect(parseBibTeX(bib)[0].title).toBe('Effect of beta blockers on heart failure mortality');
    const ris = toRis([ref({})]);
    expect(ris).toContain('TY  - JOUR');
    expect(parseRis(ris)[0].pages).toBe('1120–1131');
  });
});

describe('DOI lookup mapping (Crossref)', () => {
  it('normalises DOIs from URLs and doi: prefixes', () => {
    expect(normalizeDoi('https://doi.org/10.1056/NEJMoa1234567')).toBe('10.1056/NEJMoa1234567');
    expect(normalizeDoi('doi: 10.1001/jama.2023.1')).toBe('10.1001/jama.2023.1');
  });
  it('maps a Crossref message to a reference draft', () => {
    const draft = referenceFromCrossref({
      title: ['Trial of a new drug'],
      author: [{ family: 'Doe', given: 'Jane' }, { name: 'The Study Group' }],
      issued: { 'date-parts': [[2022, 3, 12]] },
      'container-title': ['The Lancet'],
      volume: '399',
      issue: '10328',
      page: '1001-1010',
      publisher: 'Elsevier BV',
      DOI: '10.1016/S0140-6736(22)00001-1',
      URL: 'https://doi.org/10.1016/S0140-6736(22)00001-1',
      type: 'journal-article',
      subject: ['Cardiology'],
    });
    expect(draft.type).toBe('article-journal');
    expect(draft.title).toBe('Trial of a new drug');
    expect(draft.authors).toEqual([{ family: 'Doe', given: 'Jane' }, { family: 'The Study Group', literal: true }]);
    expect(draft.year).toBe(2022);
    expect(draft.date).toBe('2022-03-12');
    expect(draft.pages).toBe('1001–1010');
    expect(draft.source).toBe('crossref');
    expect(draft.tags).toEqual(['cardiology']);
  });
});

describe('Zotero mapping and merging', () => {
  const zoteroItem = {
    key: 'ABCD1234',
    data: {
      key: 'ABCD1234',
      itemType: 'journalArticle',
      title: 'Beta blockers in heart failure',
      creators: [
        { creatorType: 'author', firstName: 'Jane A.', lastName: 'Smith' },
        { creatorType: 'author', firstName: 'Robert', lastName: 'Jones' },
        { creatorType: 'editor', firstName: 'Min', lastName: 'Lee' },
      ],
      date: '2023-05-01',
      publicationTitle: 'New England Journal of Medicine',
      volume: '388',
      issue: '12',
      pages: '1120-1131',
      DOI: '10.1056/NEJMoa1234567',
      url: 'https://www.nejm.org/doi/full/10.1056/NEJMoa1234567',
      abstractNote: 'An abstract.',
      tags: [{ tag: 'Cardiology' }],
    },
  };
  it('maps a Zotero item to a reference draft', () => {
    const draft = referenceFromZotero(zoteroItem)!;
    expect(draft.title).toBe('Beta blockers in heart failure');
    expect(draft.type).toBe('article-journal');
    expect(draft.authors).toEqual([{ family: 'Smith', given: 'Jane A.' }, { family: 'Jones', given: 'Robert' }]);
    expect(draft.editors).toEqual([{ family: 'Lee', given: 'Min' }]);
    expect(draft.year).toBe(2023);
    expect(draft.date).toBe('2023-05-01');
    expect(draft.container).toBe('New England Journal of Medicine');
    expect(draft.pages).toBe('1120–1131');
    expect(draft.zoteroKey).toBe('ABCD1234');
    expect(draft.zoteroLibrary).toBe('0');
    expect(draft.tags).toEqual(['cardiology']);
    expect(draft.source).toBe('zotero');
  });
  it('ignores notes, attachments and annotations', () => {
    expect(referenceFromZotero({ key: 'X', data: { itemType: 'note', note: 'hi' } })).toBeNull();
    expect(referenceFromZotero({ key: 'Y', data: { itemType: 'attachment' } })).toBeNull();
  });
  it('merges new items and refreshes linked ones while keeping local keys', () => {
    const draft = referenceFromZotero(zoteroItem)!;
    let n = 0;
    const first = mergeZoteroReferences([], [draft], () => `id-${++n}`, NOW);
    expect(first.added).toBe(1);
    expect(first.references[0].key).toBe('smith2023');
    // The user renames the local key, then Zotero metadata changes.
    const renamed = [{ ...first.references[0], key: 'hf-beta-blockers' }];
    const updatedDraft = { ...draft, title: 'Beta blockers in heart failure: an update', year: 2024 };
    const second = mergeZoteroReferences(renamed, [updatedDraft], () => `id-${++n}`, NOW + 1);
    expect(second.added).toBe(0);
    expect(second.updated).toBe(1);
    expect(second.references[0].key).toBe('hf-beta-blockers');
    expect(second.references[0].title).toBe('Beta blockers in heart failure: an update');
    // Syncing unchanged data reports no updates.
    const third = mergeZoteroReferences(second.references, [updatedDraft], () => `id-${++n}`, NOW + 2);
    expect(third.updated).toBe(0);
    expect(third.added).toBe(0);
  });
});

describe('Zotero and Crossref network clients', () => {
  const item = { key: 'K1', data: { key: 'K1', itemType: 'journalArticle', title: 'Net paper', creators: [{ creatorType: 'author', lastName: 'Ng' }], date: '2024' } };
  const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  it('reads the local Zotero API and skips notes', async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      return jsonRes([item, { key: 'N1', data: { itemType: 'note' } }]);
    }) as unknown as typeof fetch;
    const res = await fetchZoteroItems({ localUrl: 'http://127.0.0.1:23119/', fetchImpl: fake });
    expect(res.via).toBe('local');
    expect(res.refs).toHaveLength(1);
    expect(res.refs[0].title).toBe('Net paper');
    expect(res.refs[0].zoteroKey).toBe('K1');
    expect(res.skipped).toBe(1);
    expect(calls[0]).toBe('http://127.0.0.1:23119/api/users/0/items/top?format=json&limit=100');
  });
  it('falls back to /items when /items/top is unavailable', async () => {
    const fake = (async (url: string) => (url.includes('/items/top') ? jsonRes({}, 404) : jsonRes([item]))) as unknown as typeof fetch;
    const res = await fetchZoteroItems({ fetchImpl: fake });
    expect(res.refs).toHaveLength(1);
  });
  it('uses the Zotero Web API when a key and user id are given', async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      return jsonRes([item]);
    }) as unknown as typeof fetch;
    const res = await fetchZoteroItems({ apiKey: 'secret', userId: '123', fetchImpl: fake });
    expect(res.via).toBe('web');
    expect(calls[0]).toContain('https://api.zotero.org/users/123/items/top');
  });
  it('explains when Zotero cannot be reached', async () => {
    const fake = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(fetchZoteroItems({ fetchImpl: fake })).rejects.toThrow(/Could not reach Zotero/);
  });
  it('looks up a DOI through the injected fetch', async () => {
    const fake = (async (url: string) => {
      expect(url).toBe('https://api.crossref.org/works/10.1056%2FNEJMoa1234567');
      return jsonRes({ message: { title: ['Fetched'], author: [{ family: 'Kim', given: 'Lee' }], issued: { 'date-parts': [[2023]] }, 'container-title': ['JAMA'], type: 'journal-article', DOI: '10.1056/NEJMoa1234567' } });
    }) as unknown as typeof fetch;
    const draft = await lookupDoi('https://doi.org/10.1056/NEJMoa1234567', fake);
    expect(draft.title).toBe('Fetched');
    expect(draft.container).toBe('JAMA');
    expect(draft.year).toBe(2023);
  });
  it('reports unknown DOIs clearly', async () => {
    const fake = (async () => jsonRes({}, 404)) as unknown as typeof fetch;
    await expect(lookupDoi('10.9999/nope', fake)).rejects.toThrow(/No Crossref record/);
  });
});

// Type-level check that NewReference accepts a draft without a key.
const _draft: NewReference = { type: 'other', title: 'x', source: 'manual' };
void _draft;

import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { MarkdownView } from './markdown';

describe('citation rendering in markdown', () => {
  const library = [
    ref({ key: 'smith2023' }),
    ref({ key: 'jones2022', authors: [{ family: 'Jones', given: 'R' }], year: 2022, title: 'A second study' }),
  ];
  const render = (source: string, styleId: string) =>
    renderToStaticMarkup(React.createElement(MarkdownView, { source, ...citationRenderProps(page(source), library, styleId) }));

  it('renders numeric citations in brackets with Vancouver and as superscripts with AMA', () => {
    const src = 'Heart failure mortality fell [@smith2023]. Another trial [@jones2022] agreed.';
    const v = render(src, 'vancouver');
    expect(v).toContain('class="md-citation cite-brackets cite-numeric"');
    expect(v).toContain('data-citation="smith2023"');
    expect(v).toContain('>[1]</button>');
    expect(v).toContain('>[2]</button>');
    const ama = render(src, 'ama');
    expect(ama).toContain('class="md-citation cite-superscript cite-numeric"');
    expect(ama).not.toContain('>[1]</button>');
  });

  it('renders author–date citations with parentheses', () => {
    const html = render('As shown [@smith2023].', 'apa');
    expect(html).toContain('class="md-citation cite-parentheses cite-author-date"');
    expect(html).toContain('>(Smith &amp; Jones, 2023)</button>');
  });

  it('renders combined citations and flags missing keys', () => {
    const html = render('Combined [@smith2023; @jones2022] and missing [@ghost2020].', 'vancouver');
    expect(html).toContain('>[1, 2]</button>');
    expect(html).toContain('cite-missing');
    expect(html).toContain('ghost2020 not in the library');
  });

  it('leaves the raw marker alone when no citation lookup is provided', () => {
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: 'Plain [@smith2023] marker.' }));
    expect(html).not.toContain('md-citation');
    expect(html).toContain('[@smith2023]');
  });

  it('expands :::bibliography into the formatted reference list', () => {
    const html = render('First [@smith2023] then [@jones2022].\n\n:::bibliography', 'vancouver');
    expect(html).toContain('class="md-bibliography md-bibliography-numeric"');
    expect(html).toContain('class="md-bib-entry" data-key="smith2023"');
    expect(html).toContain('N Engl J Med. 2023;388(12):1120–1131');
    expect(html).toContain('class="md-bib-num">1.</span>');
    expect(html).toContain('class="md-bib-num">2.</span>');
    // AMA italicises the journal name in the reference list.
    const ama = render('First [@smith2023].\n\n:::bibliography', 'ama');
    expect(ama).toContain('<em>N Engl J Med</em>');
  });

  it('lists the whole library with :::bibliography all', () => {
    const html = render('Uncited text.\n\n:::bibliography all', 'apa');
    expect(html).toContain('data-key="smith2023"');
    expect(html).toContain('data-key="jones2022"');
  });
});
