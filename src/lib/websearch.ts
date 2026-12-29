/**
 * Web search for the AI chat. Uses Europe PMC (biomedical literature, no API
 * key, CORS-enabled) as the primary source and falls back to the Wikipedia
 * search API. Both are plain fetches from the renderer.
 */
import type { WebResult } from './types';

const EUROPEPMC_URL = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const WIKI_URL = 'https://en.wikipedia.org/w/api.php';

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
};

/** Decode the handful of HTML entities search engines emit. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

/** Strip tags and decode entities from a snippet of HTML. */
export function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

/** Parse Europe PMC's `search` JSON response into web results. */
export function parseEuropePmc(data: unknown, limit = 5): WebResult[] {
  const list = (data as { resultList?: { result?: unknown } })?.resultList?.result;
  if (!Array.isArray(list)) return [];
  const out: WebResult[] = [];
  for (const item of list) {
    const r = item as { title?: unknown; authorString?: unknown; journalTitle?: unknown; pubYear?: unknown; pmid?: unknown; pmcid?: unknown; doi?: unknown; abstractText?: unknown };
    if (typeof r.title !== 'string' || !r.title.trim()) continue;
    const pmid = typeof r.pmid === 'string' ? r.pmid : '';
    const pmcid = typeof r.pmcid === 'string' ? r.pmcid : '';
    const doi = typeof r.doi === 'string' ? r.doi : '';
    const url = pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : pmcid ? `https://europepmc.org/article/PMC/${pmcid}` : doi ? `https://doi.org/${doi}` : '';
    if (!url) continue;
    const authors = typeof r.authorString === 'string' ? r.authorString.replace(/\.$/, '') : '';
    const journal = typeof r.journalTitle === 'string' ? r.journalTitle : '';
    const year = typeof r.pubYear === 'string' ? r.pubYear : '';
    const source = [authors, journal, year].filter(Boolean).join(' · ') || 'Europe PMC';
    const abstract = typeof r.abstractText === 'string' ? htmlToText(r.abstractText) : '';
    out.push({ title: htmlToText(r.title), url, snippet: abstract, source });
    if (out.length >= limit) break;
  }
  return out;
}

/** Parse Wikipedia's `list=search` response. */
export function parseWikipediaSearch(data: unknown, limit = 5): WebResult[] {
  const list = (data as { query?: { search?: unknown } })?.query?.search;
  if (!Array.isArray(list)) return [];
  const out: WebResult[] = [];
  for (const item of list) {
    const r = item as { title?: unknown; snippet?: unknown };
    if (typeof r.title !== 'string' || !r.title) continue;
    out.push({
      title: r.title,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`,
      snippet: typeof r.snippet === 'string' ? htmlToText(r.snippet) : '',
      source: 'en.wikipedia.org',
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function searchEuropePmc(query: string, limit: number, signal?: AbortSignal): Promise<WebResult[]> {
  const url = `${EUROPEPMC_URL}?query=${encodeURIComponent(query)}&format=json&pageSize=${limit}&resultType=core`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Europe PMC error ${res.status}`);
  return parseEuropePmc(await res.json(), limit);
}

async function searchWikipedia(query: string, limit: number, signal?: AbortSignal): Promise<WebResult[]> {
  const url = `${WIKI_URL}?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json&origin=*`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Wikipedia error ${res.status}`);
  return parseWikipediaSearch(await res.json(), limit);
}

/**
 * Search the web. Tries Europe PMC (biomedical literature) first and falls
 * back to Wikipedia when it fails or returns nothing, so the feature still
 * works on restricted networks.
 */
export async function webSearch(query: string, limit = 4, signal?: AbortSignal): Promise<WebResult[]> {
  const q = query.trim();
  if (!q) return [];
  let primaryError: unknown = null;
  try {
    const results = await searchEuropePmc(q, limit, signal);
    if (results.length) return results;
  } catch (e) {
    if (signal?.aborted) throw e;
    primaryError = e;
  }
  try {
    const results = await searchWikipedia(q, limit, signal);
    if (results.length) return results;
  } catch (e) {
    if (signal?.aborted) throw e;
    if (primaryError) throw primaryError;
    throw e;
  }
  return [];
}
