/**
 * Built-in citation styles. Each style formats references directly from the
 * library's `Reference` records so no external CSL processor is needed.
 *
 * Implemented styles (latest editions at time of writing):
 *   - Vancouver (ICMJE / NLM numbered)
 *   - AMA Manual of Style, 11th edition (superscript numbers)
 *   - APA Publication Manual, 7th edition (author–date)
 *   - Harvard, Cite Them Right 12th edition (author–date)
 *   - MLA Handbook, 9th edition (author–page)
 *   - Chicago Manual of Style, 17th edition (author–date)
 *
 * Formatted strings may contain `*italic*` spans (journal names, volumes,
 * book titles). `plainCitation()` strips the markers for copying/export.
 */
import type { RefName, Reference } from './types';

export type CitationStyleKind = 'numeric' | 'author-date';
/** How in-text markers are drawn: `[1]`, superscript `1`, or `(Author, year)`. */
export type InTextForm = 'brackets' | 'superscript' | 'parentheses';

export interface CitationStyleInfo {
  id: string;
  name: string;
  /** Compact label for selectors. */
  short: string;
  kind: CitationStyleKind;
  inText: InTextForm;
  description: string;
}

export const CITATION_STYLES: CitationStyleInfo[] = [
  {
    id: 'vancouver',
    name: 'Vancouver (ICMJE)',
    short: 'Vancouver',
    kind: 'numeric',
    inText: 'brackets',
    description: 'Numbered references in citation order. The ICMJE recommendation for medical journals.',
  },
  {
    id: 'ama',
    name: 'AMA Manual of Style, 11th ed.',
    short: 'AMA 11',
    kind: 'numeric',
    inText: 'superscript',
    description: 'Superscript numbers in citation order. Standard for JAMA and most US medical journals.',
  },
  {
    id: 'apa',
    name: 'APA, 7th ed.',
    short: 'APA 7',
    kind: 'author-date',
    inText: 'parentheses',
    description: 'Author–date citations with an alphabetised reference list.',
  },
  {
    id: 'harvard',
    name: 'Harvard (Cite Them Right, 12th ed.)',
    short: 'Harvard',
    kind: 'author-date',
    inText: 'parentheses',
    description: 'Author–date citations with an alphabetised reference list (Cite Them Right).',
  },
  {
    id: 'mla',
    name: 'MLA, 9th ed.',
    short: 'MLA 9',
    kind: 'author-date',
    inText: 'parentheses',
    description: 'Author–page citations with a works cited list.',
  },
  {
    id: 'chicago',
    name: 'Chicago, 17th ed. (author–date)',
    short: 'Chicago 17',
    kind: 'author-date',
    inText: 'parentheses',
    description: 'Author–date citations with an alphabetised reference list.',
  },
];

export const DEFAULT_CITATION_STYLE = 'vancouver';

export function getCitationStyle(id: string | undefined | null): CitationStyleInfo {
  return CITATION_STYLES.find((s) => s.id === id) ?? CITATION_STYLES[0];
}

/** A parsed in-text citation token, e.g. `@smith2023, p. 12` → key + locator. */
export interface CitationToken {
  key: string;
  /** Text before the key, e.g. "see". */
  prefix?: string;
  /** Text after the key, e.g. "p. 12" or "chapter 3". */
  locator?: string;
  /** `-@key` suppresses the author name in author–date styles. */
  suppressAuthor?: boolean;
}

export interface CitationLookup {
  /** Citation key → reference. */
  refs: Record<string, Reference>;
  /** Citation key → number (1-based) for numeric styles. */
  numbers?: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Small text helpers
// ---------------------------------------------------------------------------

/** Remove `*` markers so user text can't inject italics into formatted output. */
function clean(v: string | undefined): string {
  return (v ?? '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
}

/** Strip the italic markers from a formatted citation. */
export function plainCitation(s: string): string {
  return s.replace(/\*/g, '');
}

function endWithPeriod(s: string): string {
  const t = s.trim();
  if (!t) return t;
  if (/[.?!]$/.test(t)) return t;
  return `${t}.`;
}

/** Split a formatted string into plain/italic runs for rendering. */
export function citationRuns(s: string): { text: string; italic: boolean }[] {
  const runs: { text: string; italic: boolean }[] = [];
  const re = /\*([^*]+)\*/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) runs.push({ text: s.slice(last, idx), italic: false });
    runs.push({ text: m[1], italic: true });
    last = idx + m[0].length;
  }
  if (last < s.length) runs.push({ text: s.slice(last), italic: false });
  return runs;
}

/** Accent-fold and lowercase a family name for citation keys and sorting. */
export function foldName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// ---------------------------------------------------------------------------
// Author names
// ---------------------------------------------------------------------------

function isLiteral(n: RefName): boolean {
  return !!n.literal || !n.given?.trim();
}

/** Initials as single letters, e.g. "John A." → ["J", "A"]. */
export function initialsOf(given: string | undefined): string[] {
  if (!given) return [];
  return given
    .split(/[\s.-]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part[0].toUpperCase());
}

/** Vancouver / AMA: `Smith AB`. */
function nameNlm(n: RefName): string {
  const family = clean(n.family);
  if (isLiteral(n)) return family || clean(n.given);
  return `${family} ${initialsOf(n.given).join('')}`.trim();
}

/** APA: `Smith, A. B.` */
function nameApa(n: RefName): string {
  const family = clean(n.family);
  if (isLiteral(n)) return family || clean(n.given);
  const ini = initialsOf(n.given)
    .map((i) => `${i}.`)
    .join(' ');
  return ini ? `${family}, ${ini}` : family;
}

/** Harvard (Cite Them Right): `Smith, A.B.` */
function nameHarvard(n: RefName): string {
  const family = clean(n.family);
  if (isLiteral(n)) return family || clean(n.given);
  const ini = initialsOf(n.given).join('.');
  return ini ? `${family}, ${ini}.` : family;
}

/** Expand trailing initials to full stops for MLA/Chicago: "Jane A" → "Jane A." */
function withInitialPeriods(given: string): string {
  return given
    .split(/\s+/)
    .map((w) => (/^[A-Z]$/.test(w) ? `${w}.` : w))
    .join(' ');
}

/** MLA: `Smith, John` (full given name). */
function nameMla(n: RefName): string {
  const family = clean(n.family);
  if (isLiteral(n)) return family || clean(n.given);
  const given = withInitialPeriods(clean(n.given));
  return given ? `${family}, ${given}` : family;
}

/** Chicago: `Smith, John` for the first author, `John Smith` for later ones. */
function nameChicago(n: RefName, inverted: boolean): string {
  const family = clean(n.family);
  if (isLiteral(n)) return family || clean(n.given);
  const given = withInitialPeriods(clean(n.given));
  if (!given) return family;
  return inverted ? `${family}, ${given}` : `${given} ${family}`;
}

function joinWithAnd(parts: string[], word: string, serialComma: boolean): string {
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]}${serialComma ? ',' : ''} ${word} ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')}${serialComma ? ',' : ''} ${word} ${parts[parts.length - 1]}`;
}

export function authorsVancouver(authors: RefName[] | undefined): string {
  const list = authors ?? [];
  if (!list.length) return '';
  const names = list.slice(0, 6).map(nameNlm);
  return list.length > 6 ? `${names.join(', ')}, et al` : names.join(', ');
}

export function authorsAma(authors: RefName[] | undefined): string {
  const list = authors ?? [];
  if (!list.length) return '';
  const names = (list.length > 6 ? list.slice(0, 3) : list).map(nameNlm);
  return list.length > 6 ? `${names.join(', ')}, et al` : names.join(', ');
}

export function authorsApa(authors: RefName[] | undefined): string {
  const list = authors ?? [];
  if (!list.length) return '';
  if (list.length === 1) return nameApa(list[0]);
  if (list.length > 20) {
    const first = list.slice(0, 19).map(nameApa).join(', ');
    return `${first}, ... ${nameApa(list[list.length - 1])}`;
  }
  return joinWithAnd(list.map(nameApa), '&', true);
}

export function authorsHarvard(authors: RefName[] | undefined): string {
  const list = authors ?? [];
  if (!list.length) return '';
  if (list.length > 3) return `${nameHarvard(list[0])} et al.`;
  if (list.length === 1) return nameHarvard(list[0]);
  return joinWithAnd(list.map(nameHarvard), 'and', false);
}

/** MLA: first author inverted, second author given normally. */
function mlaAuthors(authors: RefName[] | undefined): string {
  const list = authors ?? [];
  if (!list.length) return '';
  if (list.length === 1) return nameMla(list[0]);
  const rest = (n: RefName) => {
    if (isLiteral(n)) return clean(n.family);
    const given = withInitialPeriods(clean(n.given));
    return given ? `${given} ${clean(n.family)}` : clean(n.family);
  };
  if (list.length === 2) return `${nameMla(list[0])}, and ${rest(list[1])}`;
  return `${nameMla(list[0])}, et al.`;
}

export function authorsChicago(authors: RefName[] | undefined): string {
  const list = authors ?? [];
  if (!list.length) return '';
  if (list.length > 10) {
    // Chicago 17: list the first seven, then et al.
    return `${list.slice(0, 7).map((n, i) => nameChicago(n, i === 0)).join(', ')}, et al.`;
  }
  const parts = list.map((n, i) => nameChicago(n, i === 0));
  if (parts.length === 1) return parts[0];
  return joinWithAnd(parts, 'and', true);
}

/** First author's family name (or the literal organisation name). */
export function firstFamily(ref: Reference): string {
  const a = ref.authors?.[0];
  if (!a) return '';
  return clean(a.family) || clean(a.given);
}

/** "Smith et al.", "Smith & Jones", "Smith and Jones" — for author–date in-text citations. */
function shortAuthor(ref: Reference, join: 'amp' | 'and', etAl = true): string {
  const list = ref.authors ?? [];
  if (!list.length) return shortTitle(ref);
  const word = join === 'amp' ? '&' : 'and';
  if (list.length === 1) return firstFamily(ref);
  if (list.length === 2) {
    const second = clean(list[1].family) || clean(list[1].given);
    return `${firstFamily(ref)} ${word} ${second}`;
  }
  if (list.length === 3 && !etAl) {
    const names = list.map((n) => clean(n.family) || clean(n.given));
    // APA uses a serial comma; Harvard (Cite Them Right) does not.
    return joinWithAnd(names, word, join === 'amp');
  }
  // APA: three or more authors are "et al." from the first citation.
  return `${firstFamily(ref)} et al.`;
}

function shortTitle(ref: Reference): string {
  const t = clean(ref.title);
  if (!t) return 'Untitled';
  const words = t.split(' ');
  return words.length > 4 ? `${words.slice(0, 4).join(' ')}…` : t;
}

// ---------------------------------------------------------------------------
// Journal abbreviations for common medical journals (NLM / AMA style)
// ---------------------------------------------------------------------------

const JOURNAL_ABBREV: Record<string, string> = {
  'new england journal of medicine': 'N Engl J Med',
  'the new england journal of medicine': 'N Engl J Med',
  'n engl j med': 'N Engl J Med',
  lancet: 'Lancet',
  'the lancet': 'Lancet',
  jama: 'JAMA',
  'journal of the american medical association': 'JAMA',
  bmj: 'BMJ',
  'the bmj': 'BMJ',
  'british medical journal': 'BMJ',
  'annals of internal medicine': 'Ann Intern Med',
  'nature': 'Nature',
  'science': 'Science',
  'circulation': 'Circulation',
  'journal of the american college of cardiology': 'J Am Coll Cardiol',
  'european heart journal': 'Eur Heart J',
  'chest': 'Chest',
  'american journal of respiratory and critical care medicine': 'Am J Respir Crit Care Med',
  'journal of clinical oncology': 'J Clin Oncol',
  'the lancet infectious diseases': 'Lancet Infect Dis',
  'lancet infectious diseases': 'Lancet Infect Dis',
  'the lancet oncology': 'Lancet Oncol',
  'lancet oncology': 'Lancet Oncol',
  'the lancet neurology': 'Lancet Neurol',
  'lancet neurology': 'Lancet Neurol',
  'the lancet respiratory medicine': 'Lancet Respir Med',
  'lancet respiratory medicine': 'Lancet Respir Med',
  'the lancet diabetes & endocrinology': 'Lancet Diabetes Endocrinol',
  'lancet diabetes & endocrinology': 'Lancet Diabetes Endocrinol',
  'the lancet global health': 'Lancet Glob Health',
  'lancet global health': 'Lancet Glob Health',
  'the lancet haematology': 'Lancet Haematol',
  'lancet haematology': 'Lancet Haematol',
  'lancet psychiatry': 'Lancet Psychiatry',
  'the lancet psychiatry': 'Lancet Psychiatry',
  'the lancet public health': 'Lancet Public Health',
  'lancet public health': 'Lancet Public Health',
  'lancet rheumatology': 'Lancet Rheumatol',
  'the lancet rheumatology': 'Lancet Rheumatol',
  'lancet gastroenterology & hepatology': 'Lancet Gastroenterol Hepatol',
  'the lancet gastroenterology & hepatology': 'Lancet Gastroenterol Hepatol',
  'the lancet child & adolescent health': 'Lancet Child Adolesc Health',
  'lancet child & adolescent health': 'Lancet Child Adolesc Health',
  'lancet hiv': 'Lancet HIV',
  'the lancet hiv': 'Lancet HIV',
  'the lancet microbe': 'Lancet Microbe',
  'lancet microbe': 'Lancet Microbe',
  'lancet regional health': 'Lancet Reg Health',
  'lancet planetary health': 'Lancet Planet Health',
  'the lancet planetary health': 'Lancet Planet Health',
  'lancet eclinicalmedicine': 'EClinicalMedicine',
  'eclinicalmedicine': 'EClinicalMedicine',
  'lancet respiratory medicine (online)': 'Lancet Respir Med',
  'new england journal of medicine evidence': 'NEJM Evid',
  'annals of surgery': 'Ann Surg',
  'archives of internal medicine': 'Arch Intern Med',
  'jama internal medicine': 'JAMA Intern Med',
  'jama cardiology': 'JAMA Cardiol',
  'jama neurology': 'JAMA Neurol',
  'jama oncology': 'JAMA Oncol',
  'jama psychiatry': 'JAMA Psychiatry',
  'jama pediatrics': 'JAMA Pediatr',
  'jama surgery': 'JAMA Surg',
  'jama dermatology': 'JAMA Dermatol',
  'jama ophthalmology': 'JAMA Ophthalmol',
  'jama otolaryngology–head & neck surgery': 'JAMA Otolaryngol Head Neck Surg',
  'jama health forum': 'JAMA Health Forum',
  'jama network open': 'JAMA Netw Open',
  'bmc medicine': 'BMC Med',
  'plos medicine': 'PLoS Med',
  'nature medicine': 'Nat Med',
  'nature reviews cardiology': 'Nat Rev Cardiol',
  'nature reviews drug discovery': 'Nat Rev Drug Discov',
  'nature reviews immunology': 'Nat Rev Immunol',
  'nature reviews microbiology': 'Nat Rev Microbiol',
  'nature reviews neurology': 'Nat Rev Neurol',
  'nature reviews cancer': 'Nat Rev Cancer',
  'nature reviews molecular cell biology': 'Nat Rev Mol Cell Biol',
  'cell': 'Cell',
  'lancet diabetology & endocrinology': 'Lancet Diabetes Endocrinol',
  'diabetes care': 'Diabetes Care',
  'diabetologia': 'Diabetologia',
  'kidney international': 'Kidney Int',
  'journal of the american society of nephrology': 'J Am Soc Nephrol',
  'gut': 'Gut',
  'journal of hepatology': 'J Hepatol',
  'hepatology': 'Hepatology',
  'gastroenterology': 'Gastroenterology',
  'gut microbes': 'Gut Microbes',
  'blood': 'Blood',
  'haematologica': 'Haematologica',
  'leukemia': 'Leukemia',
  'american journal of hematology': 'Am J Hematol',
  'journal of thrombosis and haemostasis': 'J Thromb Haemost',
  'arteriosclerosis, thrombosis, and vascular biology': 'Arterioscler Thromb Vasc Biol',
  'stroke': 'Stroke',
  'neurology': 'Neurology',
  'brain': 'Brain',
  'annals of neurology': 'Ann Neurol',
  'jama clinical challenge': 'JAMA',
  'thorax': 'Thorax',
  'european respiratory journal': 'Eur Respir J',
  'american journal of cardiology': 'Am J Cardiol',
  'heart': 'Heart',
  'jacc': 'JACC',
  'jacc: basic to translational science': 'JACC Basic Transl Sci',
  'jacc: cardiovascular imaging': 'JACC Cardiovasc Imaging',
  'jacc: cardiovascular interventions': 'JACC Cardiovasc Interv',
  'jacc: clinical electrophysiology': 'JACC Clin Electrophysiol',
  'jacc: heart failure': 'JACC Heart Fail',
  'european journal of heart failure': 'Eur J Heart Fail',
  'european heart journal: acute cardiovascular care': 'Eur Heart J Acute Cardiovasc Care',
  'clinical infectious diseases': 'Clin Infect Dis',
  'the journal of infectious diseases': 'J Infect Dis',
  'emerging infectious diseases': 'Emerg Infect Dis',
  'journal of antimicrobial chemotherapy': 'J Antimicrob Chemother',
  'clinical microbiology reviews': 'Clin Microbiol Rev',
  'journal of clinical endocrinology & metabolism': 'J Clin Endocrinol Metab',
  'the journal of clinical endocrinology & metabolism': 'J Clin Endocrinol Metab',
  'thyroid': 'Thyroid',
  'european journal of endocrinology': 'Eur J Endocrinol',
  'rheumatology': 'Rheumatology (Oxford)',
  'annals of the rheumatic diseases': 'Ann Rheum Dis',
  'arthritis & rheumatology': 'Arthritis Rheumatol',
  'lancet rheumatology (online)': 'Lancet Rheumatol',
  'psychological medicine': 'Psychol Med',
  'british journal of psychiatry': 'Br J Psychiatry',
  'american journal of psychiatry': 'Am J Psychiatry',
  'journal of the national cancer institute': 'J Natl Cancer Inst',
  'ca: a cancer journal for clinicians': 'CA Cancer J Clin',
  'lancet oncology (online)': 'Lancet Oncol',
  'cancer cell': 'Cancer Cell',
  'journal of pathology': 'J Pathol',
  'the journal of pathology': 'J Pathol',
  'american journal of clinical pathology': 'Am J Clin Pathol',
  'journal of clinical pathology': 'J Clin Pathol',
  'archives of disease in childhood': 'Arch Dis Child',
  'pediatrics': 'Pediatrics',
  'the journal of pediatrics': 'J Pediatr',
  'obstetrics & gynecology': 'Obstet Gynecol',
  'american journal of obstetrics and gynecology': 'Am J Obstet Gynecol',
  'bjog: an international journal of obstetrics & gynaecology': 'BJOG',
  'bju international': 'BJU Int',
  'european urology': 'Eur Urol',
  'journal of urology': 'J Urol',
  'anesthesiology': 'Anesthesiology',
  'anesthesia & analgesia': 'Anesth Analg',
  'critical care medicine': 'Crit Care Med',
  'intensive care medicine': 'Intensive Care Med',
  'annals of emergency medicine': 'Ann Emerg Med',
  'emergency medicine journal': 'Emerg Med J',
  'academic emergency medicine': 'Acad Emerg Med',
  'journal of internal medicine': 'J Intern Med',
  'bmj open': 'BMJ Open',
  'plos one': 'PLoS One',
  'elife': 'eLife',
  'cell metabolism': 'Cell Metab',
  'immunity': 'Immunity',
  'nature immunology': 'Nat Immunol',
  'science translational medicine': 'Sci Transl Med',
  'science immunology': 'Sci Immunol',
  'journal of experimental medicine': 'J Exp Med',
  'journal of clinical investigation': 'J Clin Invest',
  'molecular psychiatry': 'Mol Psychiatry',
  'neurology: clinical practice': 'Neurol Clin Pract',
  'headache': 'Headache',
  'epilepsia': 'Epilepsia',
  'the cochrane database of systematic reviews': 'Cochrane Database Syst Rev',
  'cochrane database of systematic reviews': 'Cochrane Database Syst Rev',
  'the journal of allergy and clinical immunology': 'J Allergy Clin Immunol',
  'journal of allergy and clinical immunology': 'J Allergy Clin Immunol',
  'allergy': 'Allergy',
  'annals of allergy, asthma & immunology': 'Ann Allergy Asthma Immunol',
  'cancer discovery': 'Cancer Discov',
  'nature cancer': 'Nat Cancer',
  'nature metabolism': 'Nat Metab',
  'cell reports medicine': 'Cell Rep Med',
  'med': 'Med',
  'the lancet respiratory medicine (online)': 'Lancet Respir Med',
  'the lancet gastroenterology & hepatology (online)': 'Lancet Gastroenterol Hepatol',
};

/** Abbreviated journal name for NLM-style styles (falls back to the given name). */
export function journalAbbrev(ref: Reference): string {
  const given = clean(ref.container);
  if (!given) return '';
  const key = given.replace(/\.$/, '').toLowerCase();
  return JOURNAL_ABBREV[key] ?? given;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

function dateParts(ref: Reference): { year?: number; month?: number; day?: number } {
  const out: { year?: number; month?: number; day?: number } = {};
  if (ref.year) out.year = ref.year;
  const m = /^(\d{4})(?:[-/](\d{1,2}))?(?:[-/](\d{1,2}))?/.exec((ref.date ?? '').trim());
  if (m) {
    if (!out.year) out.year = Number(m[1]);
    if (m[2]) out.month = Number(m[2]);
    if (m[3]) out.day = Number(m[3]);
  }
  return out;
}

function apaDate(ref: Reference): string {
  const { year, month, day } = dateParts(ref);
  if (!year) return 'n.d.';
  const y = `(${year})`;
  if (month && day) return `${y}, ${MONTHS[month - 1]} ${day}`;
  if (month) return `${y}, ${MONTHS[month - 1]}`;
  // Numeric years are followed by a full stop: (2023).
  return `${y}.`;
}

function mlaDate(ref: Reference): string {
  const { year, month, day } = dateParts(ref);
  if (!year) return '';
  if (month && day) return `${day} ${MONTHS_SHORT[month - 1]} ${year}`;
  if (month) return `${MONTHS_SHORT[month - 1]} ${year}`;
  return String(year);
}

function chicagoDate(ref: Reference): string {
  const { year, month, day } = dateParts(ref);
  if (!year) return '';
  if (month && day) return `${MONTHS[month - 1]} ${day}, ${year}`;
  if (month) return `${MONTHS[month - 1]} ${year}`;
  return String(year);
}

/** Long form for "Accessed" dates: "12 March 2023". */
export function longDate(value: string | undefined): string {
  if (!value) return '';
  const m = /^(\d{4})(?:[-/](\d{1,2}))?(?:[-/](\d{1,2}))?/.exec(value.trim());
  if (!m) return clean(value);
  if (m[2] && m[3]) return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  if (m[2]) return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  return m[1];
}

function doiUrl(ref: Reference): string {
  const doi = clean(ref.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  return doi ? `https://doi.org/${doi}` : '';
}

function cleanDoi(ref: Reference): string {
  return clean(ref.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
}

function urlOf(ref: Reference): string {
  return clean(ref.url);
}

/** Page range with en dash: "45-67" → "45–67". */
export function pageRange(pages: string | undefined): string {
  const p = clean(pages).replace(/\s*[-–—]+\s*/g, '–');
  return p;
}

/** Volume(issue) for numeric styles. */
function volIssue(ref: Reference): string {
  const vol = clean(ref.volume);
  const issue = clean(ref.issue);
  if (vol && issue) return `${vol}(${issue})`;
  return vol || (issue ? `(${issue})` : '');
}

function isJournal(ref: Reference): boolean {
  return ref.type === 'article-journal' || ref.type === 'article-magazine' || ref.type === 'article-newspaper';
}

function ordinalEdition(edition: string | undefined): string {
  const e = clean(edition);
  if (!e) return '';
  if (/ed(\.|n|ition)?$/i.test(e) || /^[a-z]+$/i.test(e) && e.length <= 6 && /^(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)$/i.test(e)) return e;
  return `${e} ed.`;
}

function apaEdition(edition: string | undefined): string {
  const e = clean(edition);
  if (!e) return '';
  if (/ed/i.test(e)) return e;
  return `${e} ed.`;
}

function harvardEdition(edition: string | undefined): string {
  const e = clean(edition);
  if (!e) return '';
  if (/edn|ed\./i.test(e)) return e;
  return `${e} edn.`;
}

function mlaEdition(edition: string | undefined): string {
  const e = clean(edition);
  if (!e) return '';
  if (/ed\.|edition/i.test(e)) return e;
  return `${e} ed.`;
}

// ---------------------------------------------------------------------------
// Reference formatting per style
// ---------------------------------------------------------------------------

/** Place: Publisher; Year. (NLM style) */
function nlmImprint(ref: Reference, year: string): string {
  const pub = [clean(ref.place), clean(ref.publisher)].filter(Boolean).join(': ');
  return endWithPeriod([pub, year].filter(Boolean).join('; '));
}

function vancouver(ref: Reference): string {
  const authors = authorsVancouver(ref.authors);
  const title = clean(ref.title);
  const year = ref.year ? String(ref.year) : (dateParts(ref).year ? String(dateParts(ref).year) : '');
  const doi = cleanDoi(ref);
  const url = urlOf(ref);
  const parts: string[] = [];
  const push = (s: string) => {
    if (s) parts.push(s);
  };
  if (authors) push(endWithPeriod(authors));

  if (isJournal(ref)) {
    const journal = journalAbbrev(ref);
    let src = journal ? `${journal}. ` : '';
    src += year;
    const vi = volIssue(ref);
    if (vi) src += `;${vi}`;
    const pages = pageRange(ref.pages);
    if (pages) src += `:${pages}`;
    push(endWithPeriod(title));
    push(endWithPeriod(src));
  } else if (ref.type === 'chapter') {
    push(endWithPeriod(title));
    push(endWithPeriod(`In: ${clean(ref.container) || 'Book title'}`));
    if (ref.edition) push(endWithPeriod(ordinalEdition(ref.edition)));
    push(nlmImprint(ref, year));
    if (ref.pages) push(`p. ${pageRange(ref.pages)}.`);
  } else if (ref.type === 'webpage') {
    const site = clean(ref.container) || clean(ref.publisher);
    push(endWithPeriod(title));
    let line = site;
    if (year) line += `${line ? '; ' : ''}${year}`;
    if (ref.accessed) line += ` [cited ${longDate(ref.accessed)}]`;
    push(endWithPeriod(line));
    if (url) push(`Available from: ${url}`);
  } else {
    // book, report, thesis, software, dataset, manuscript …
    // Title. Edition. Place: Publisher; Year.
    push(endWithPeriod(title));
    if (ref.edition) push(endWithPeriod(ordinalEdition(ref.edition)));
    push(nlmImprint(ref, year));
  }
  let out = parts.join(' ').trim();
  // NLM: no full stop after the final imprint element.
  out = out.replace(/\.+$/, '');
  if (isJournal(ref) && doi) out += ` doi: ${doi}`;
  else if (isJournal(ref) && url && !doi) out += ` Available from: ${url}`;
  return out;
}

function ama(ref: Reference): string {
  const authors = authorsAma(ref.authors);
  const title = clean(ref.title);
  const year = ref.year ? String(ref.year) : (dateParts(ref).year ? String(dateParts(ref).year) : '');
  const doi = cleanDoi(ref);
  const url = urlOf(ref);
  const parts: string[] = [];
  if (authors) parts.push(endWithPeriod(authors));

  if (isJournal(ref)) {
    const journal = journalAbbrev(ref);
    let src = '';
    if (journal) src += `*${journal}*. `;
    src += year;
    const vi = volIssue(ref);
    if (vi) {
      const m = /^(\d+)(?:\(([^)]+)\))?$/.exec(vi);
      // AMA italicises the volume but not the issue: 2023;388(12):1120-1131.
      src += `;${m ? `*${m[1]}*${m[2] ? `(${m[2]})` : ''}` : vi}`;
    }
    const pages = pageRange(ref.pages);
    if (pages) src += `:${pages}`;
    parts.push(endWithPeriod(title));
    parts.push(endWithPeriod(src));
  } else if (ref.type === 'chapter') {
    parts.push(endWithPeriod(title));
    const book = clean(ref.container);
    parts.push(`In: ${book || 'Book title'}.`);
    if (ref.edition) parts.push(endWithPeriod(ordinalEdition(ref.edition)));
    parts.push(endWithPeriod([clean(ref.publisher), year].filter(Boolean).join('; ') + (ref.pages ? `:${pageRange(ref.pages)}` : '')));
  } else if (ref.type === 'webpage') {
    parts.push(endWithPeriod(title));
    const site = clean(ref.container) || clean(ref.publisher);
    let line = site;
    if (year) line += `${line ? '. ' : ''}${year}`;
    if (ref.date) line += `${line ? '. ' : ''}${chicagoDate(ref)}`;
    if (line) parts.push(endWithPeriod(line));
    if (ref.accessed) parts.push(`Accessed ${longDate(ref.accessed)}.`);
    if (url) parts.push(endWithPeriod(url));
  } else if (ref.type === 'thesis') {
    const label = /philosophy|phd|doctor/i.test(ref.title ?? '') ? 'PhD thesis' : 'Thesis';
    parts.push(endWithPeriod(title));
    parts.push(`${label}.`);
    parts.push(endWithPeriod([clean(ref.publisher), year].filter(Boolean).join('; ')));
  } else {
    const ed = ordinalEdition(ref.edition);
    parts.push(endWithPeriod(title + (ed ? `. ${ed}` : '')));
    parts.push(endWithPeriod([clean(ref.publisher), year].filter(Boolean).join('; ')));
  }
  let out = parts.filter(Boolean).join(' ').trim();
  if (isJournal(ref) && doi) out += ` doi:${doi}`;
  else if (isJournal(ref) && url && !doi) out += ` ${url}`;
  return out;
}

function apa(ref: Reference): string {
  const authors = authorsApa(ref.authors);
  const date = endWithPeriod(apaDate(ref));
  const title = clean(ref.title);
  const doiLink = doiUrl(ref);
  const url = urlOf(ref);
  const link = doiLink || url;
  const parts: string[] = [];

  if (isJournal(ref)) {
    let head = authors ? endWithPeriod(authors) : '';
    if (head) parts.push(head);
    parts.push(date);
    parts.push(endWithPeriod(title));
    const journal = clean(ref.container);
    const vol = clean(ref.volume);
    const issue = clean(ref.issue);
    const pages = pageRange(ref.pages);
    let src = journal ? `*${journal}*` : '';
    if (vol) src += `${src ? ', ' : ''}*${vol}*`;
    // APA: the issue number goes directly after the italic volume: *388*(12), 1120–1131.
    if (issue && vol) src += `(${issue})`;
    else if (issue) src += `${src ? ', ' : ''}(${issue})`;
    if (pages) src += `, ${pages}`;
    if (src) parts.push(endWithPeriod(src));
  } else if (ref.type === 'chapter') {
    if (authors) parts.push(endWithPeriod(authors));
    parts.push(date);
    parts.push(endWithPeriod(title));
    const editors = editedByApa(ref);
    const book = clean(ref.container);
    const ed = apaEdition(ref.edition);
    let inside = `In ${editors}${book ? `, *${book}*` : ''}`;
    if (ed) inside += ` (${ed}` + (ref.pages ? `, pp. ${pageRange(ref.pages)})` : ')');
    else if (ref.pages) inside += ` (pp. ${pageRange(ref.pages)})`;
    parts.push(endWithPeriod(inside));
    if (ref.publisher) parts.push(endWithPeriod(clean(ref.publisher)));
  } else if (ref.type === 'webpage') {
    if (authors) parts.push(endWithPeriod(authors));
    parts.push(date);
    let titlePart = `*${title}*`;
    parts.push(endWithPeriod(titlePart));
    if (ref.container) parts.push(endWithPeriod(clean(ref.container)));
  } else {
    if (authors) parts.push(endWithPeriod(authors));
    parts.push(date);
    const ed = apaEdition(ref.edition);
    let t = `*${title}*`;
    if (ed) t += ` (${ed})`;
    parts.push(endWithPeriod(t));
    if (ref.publisher) parts.push(endWithPeriod(clean(ref.publisher)));
  }
  let out = parts.filter(Boolean).join(' ').trim();
  if (link) out += ` ${link}`;
  return out.trim();
}

function editedByApa(ref: Reference): string {
  const eds = ref.editors ?? [];
  if (!eds.length) return '';
  const names = eds.map((n) => {
    if (n.literal || !n.given) return clean(n.family);
    const ini = initialsOf(n.given).map((i) => `${i}.`).join(' ');
    return `${ini} ${clean(n.family)}`.trim();
  });
  const joined = eds.length === 1 ? names[0] : joinWithAnd(names, '&', true);
  return `${joined} (${eds.length === 1 ? 'Ed.' : 'Eds.'}), `;
}

function harvard(ref: Reference): string {
  const authors = authorsHarvard(ref.authors);
  const year = dateParts(ref).year ? String(dateParts(ref).year) : 'no date';
  const title = clean(ref.title);
  const doi = cleanDoi(ref);
  const url = urlOf(ref);
  let out = '';

  if (isJournal(ref)) {
    let line = authors ? `${authors} (${year}) ` : `(${year}) `;
    line += `‘${title}’, *${clean(ref.container) || 'Journal'}*`;
    const vol = clean(ref.volume);
    const issue = clean(ref.issue);
    if (vol) line += `, ${vol}`;
    if (issue) line += `(${issue})`;
    const pages = pageRange(ref.pages);
    if (pages) line += `, pp. ${pages.includes('–') || /^\d+$/.test(pages) ? pages : pages}`;
    line = endWithPeriod(line);
    if (doi) line += ` doi: ${doi}.`;
    else if (url) line += ` Available at: ${url} (Accessed: ${longDate(ref.accessed) || 'n.d.'}).`;
    out = line;
  } else if (ref.type === 'chapter') {
    let line = authors ? `${authors} (${year}) ` : `(${year}) `;
    line += `‘${title}’, in `;
    const eds = ref.editors ?? [];
    if (eds.length) line += `${eds.map((e) => nameHarvard(e)).join(', ')} (${eds.length === 1 ? 'ed.' : 'eds.'}) `;
    line += `*${clean(ref.container) || 'Book title'}*.`;
    if (ref.edition) line += ` ${harvardEdition(ref.edition)}`;
    const place = clean(ref.place);
    line += ` ${place ? `${place}: ` : ''}${clean(ref.publisher) || 'Publisher'}`;
    if (ref.pages) line += `, pp. ${pageRange(ref.pages)}`;
    out = endWithPeriod(line);
  } else if (ref.type === 'webpage') {
    let line = authors ? `${authors} (${year}) ` : `(${year}) `;
    line += `*${title}*.`;
    if (ref.container) line += ` ${clean(ref.container)}.`;
    line += ` Available at: ${url || 'URL'}`;
    if (ref.accessed) line += ` (Accessed: ${longDate(ref.accessed)})`;
    out = endWithPeriod(line);
  } else {
    let line = authors ? `${authors} (${year}) ` : `(${year}) `;
    line += `*${title}*.`;
    if (ref.edition) line += ` ${harvardEdition(ref.edition)}`;
    const place = clean(ref.place);
    line += ` ${place ? `${place}: ` : ''}${clean(ref.publisher) || 'Publisher'}.`;
    if (ref.type === 'thesis') line = line.replace(`*${title}*.`, `*${title}*. Thesis.`);
    out = endWithPeriod(line);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function mla(ref: Reference): string {
  const authors = mlaAuthors(ref.authors);
  const title = clean(ref.title);
  const doi = cleanDoi(ref);
  const url = urlOf(ref);
  let out = '';
  if (isJournal(ref)) {
    let s = authors ? `${authors} ` : '';
    s += `"${title}." *${clean(ref.container) || 'Journal'}*`;
    const vol = clean(ref.volume);
    const issue = clean(ref.issue);
    const year = dateParts(ref).year;
    if (vol) s += `, vol. ${vol}`;
    if (issue) s += `, no. ${issue}`;
    if (year) s += `, ${year}`;
    if (ref.pages) s += `, pp. ${pageRange(ref.pages)}`;
    s += '.';
    if (doi) s += ` https://doi.org/${doi}.`;
    else if (url) s += ` ${url}.`;
    out = s;
  } else if (ref.type === 'chapter') {
    let s = authors ? `${authors} ` : '';
    s += `"${title}." *${clean(ref.container) || 'Book title'}*`;
    const eds = ref.editors ?? [];
    if (eds.length) s += `, edited by ${eds.map((e) => nameMla(e)).join(' and ')}`;
    if (ref.edition) s += `, ${mlaEdition(ref.edition)}`;
    if (ref.publisher) s += `, ${clean(ref.publisher)}`;
    const year = dateParts(ref).year;
    if (year) s += `, ${year}`;
    if (ref.pages) s += `, pp. ${pageRange(ref.pages)}`;
    s += '.';
    out = s;
  } else if (ref.type === 'webpage') {
    let s = authors ? `${authors} ` : '';
    s += `"${title}." *${clean(ref.container) || 'Website'}*`;
    const d = mlaDate(ref);
    if (d) s += `, ${d}`;
    if (url) s += `, ${url}`;
    s += '.';
    if (ref.accessed) s += ` Accessed ${mlaDate({ ...ref, date: ref.accessed, year: undefined }).replace(/\./g, '.') || longDate(ref.accessed)}.`;
    out = s;
  } else {
    let s = authors ? `${authors} ` : '';
    s += `*${title}*.`;
    if (ref.edition) s += ` ${mlaEdition(ref.edition)}`;
    if (ref.publisher) s += ` ${clean(ref.publisher)},`;
    const year = dateParts(ref).year;
    if (year) s += ` ${year}.`;
    out = s;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function chicago(ref: Reference): string {
  const authors = authorsChicago(ref.authors);
  const year = dateParts(ref).year ? String(dateParts(ref).year) : 'n.d.';
  const title = clean(ref.title);
  const doi = cleanDoi(ref);
  const url = urlOf(ref);
  const placePub = () => {
    const place = clean(ref.place);
    const pub = clean(ref.publisher);
    return [place, pub].filter(Boolean).join(': ');
  };
  let out = '';
  if (isJournal(ref)) {
    let s = authors ? endWithPeriod(authors) : '';
    if (s) s += ' ';
    s += `${year}. "${title}." *${clean(ref.container) || 'Journal'}*`;
    const vol = clean(ref.volume);
    const issue = clean(ref.issue);
    if (vol) s += ` ${vol}`;
    if (issue) s += ` (${issue})`;
    if (ref.pages) s += `: ${pageRange(ref.pages)}`;
    s += '.';
    if (doi) s += ` https://doi.org/${doi}.`;
    else if (url) s += ` ${url}.`;
    out = s;
  } else if (ref.type === 'chapter') {
    let s = authors ? `${authors}. ` : '';
    s += `${year}. "${title}." In *${clean(ref.container) || 'Book title'}*`;
    const eds = ref.editors ?? [];
    if (eds.length) s += `, edited by ${eds.map((e, i) => nameChicago(e, i === 0)).join(', ')}`;
    if (ref.pages) s += `, ${pageRange(ref.pages)}`;
    s += '.';
    if (placePub()) s += ` ${placePub()}.`;
    out = s;
  } else if (ref.type === 'webpage') {
    let s = authors ? `${authors}. ` : '';
    s += `${year}. "${title}."`;
    if (ref.container) s += ` ${clean(ref.container)}.`;
    const d = chicagoDate(ref);
    if (d && !/^\d{4}$/.test(d)) s += ` ${d}.`;
    if (url) s += ` ${url}.`;
    out = s;
  } else {
    let s = authors ? `${authors}. ` : '';
    s += `${year}. *${title}*.`;
    if (ref.edition) s += ` ${ordinalEdition(ref.edition).replace(/ed\.$/, 'ed.')}`;
    if (placePub()) s += ` ${placePub()}.`;
    out = s;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Format one reference as a full bibliography entry in the given style. */
export function formatReference(ref: Reference, styleId: string | undefined): string {
  switch (getCitationStyle(styleId).id) {
    case 'ama':
      return ama(ref);
    case 'apa':
      return apa(ref);
    case 'harvard':
      return harvard(ref);
    case 'mla':
      return mla(ref);
    case 'chicago':
      return chicago(ref);
    case 'vancouver':
    default:
      return vancouver(ref);
  }
}

// ---------------------------------------------------------------------------
// In-text citations
// ---------------------------------------------------------------------------

/** Compress sorted numbers into a citation string: [1, 2, 3, 5] → "1–3, 5". */
export function compressNumbers(nums: number[]): string {
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    if (j - i >= 2) parts.push(`${sorted[i]}–${sorted[j]}`);
    else for (let k = i; k <= j; k++) parts.push(String(sorted[k]));
    i = j + 1;
  }
  return parts.join(', ');
}

/** Number for a key (falls back to its position in citation order). */
function numberOf(key: string, lookup: CitationLookup): number | undefined {
  const n = lookup.numbers?.[key];
  return typeof n === 'number' ? n : undefined;
}

function authorDateInText(token: CitationToken, ref: Reference, style: CitationStyleInfo): string {
  const year = dateParts(ref).year ? String(dateParts(ref).year) : 'n.d.';
  const join: 'amp' | 'and' = style.id === 'apa' ? 'amp' : 'and';
  // Harvard lists up to three authors in text; APA abbreviates 3+ to "et al.".
  const name = token.suppressAuthor ? '' : shortAuthor(ref, join, style.id !== 'harvard');
  // APA uses bare page numbers ("Smith, 2023, p. 12"); Harvard keeps the "p." prefix.
  const rawLocator = clean(token.locator).replace(/^,\s*/, '');
  const locator = style.id === 'apa' && !token.suppressAuthor ? rawLocator.replace(/^pp?\.?\s*/i, '') : rawLocator;
  const prefix = clean(token.prefix);
  let body = '';
  if (style.id === 'mla') {
    body = `${name || shortTitle(ref)} ${year}`;
    if (locator) body += ` ${locator}`;
  } else if (token.suppressAuthor) {
    const yr = locator ? `${year}, ${locator}` : year;
    body = prefix ? `${prefix} ${yr}` : yr;
    return body;
  } else if (style.id === 'apa' || style.id === 'harvard') {
    body = name ? `${name}, ${year}` : `${shortTitle(ref)}, ${year}`;
    if (locator) body += `, ${locator}`;
  } else {
    // Chicago author–date
    body = name ? `${name} ${year}` : `${shortTitle(ref)} ${year}`;
    if (locator) body += `, ${locator}`;
  }
  return prefix ? `${prefix} ${body}` : body;
}

/**
 * Format an in-text citation cluster. Returns the marker text without any
 * surrounding markup (the renderer adds brackets / superscript styling).
 * `mode` tells the renderer how to present it.
 */
export function formatInText(tokens: CitationToken[], lookup: CitationLookup, styleId: string | undefined): { text: string; form: InTextForm; kind: CitationStyleKind } {
  const style = getCitationStyle(styleId);
  if (style.kind === 'numeric') {
    const nums: number[] = [];
    for (const t of tokens) {
      const n = numberOf(t.key, lookup);
      if (n !== undefined) nums.push(n);
    }
    // A single citation with a locator reads "2(p. 58)" (ICMJE) or "2(p58)"; a
    // cluster of several citations falls back to the compressed number list.
    if (tokens.length === 1) {
      const n = numberOf(tokens[0].key, lookup);
      const loc = clean(tokens[0].locator).replace(/^,\s*/, '');
      if (n !== undefined && loc) {
        // Vancouver: 2(p. 58) / 2(pp. 58–63); AMA (11th ed.): 2(p58) / 2(pp58-63).
        const m = /^(pp?|pages?)\.?\s*(.+)$/i.exec(loc);
        const range = /[–—-]/.test(loc.replace(/^pp?\.?\s*/i, ''));
        const pages = (m ? m[2] : loc).trim();
        const text = style.id === 'ama' ? `${n}(${range ? 'pp' : 'p'}${pages.replace(/\s*[-–—]\s*/g, '-')})` : `${n}(${range ? 'pp.' : 'p.'} ${pages.replace(/\s*[-–—]\s*/g, '–')})`;
        return { text, form: style.inText, kind: style.kind };
      }
    }
    const text = compressNumbers(nums);
    return { text, form: style.inText, kind: style.kind };
  }
  const parts = tokens.map((t) => {
    const ref = lookup.refs[t.key];
    return ref ? authorDateInText(t, ref, style) : `?${t.key}`;
  });
  return { text: parts.join('; '), form: style.inText, kind: style.kind };
}

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

/** Sort key for author–date bibliographies: first author, year, title. */
export function bibliographySortKey(ref: Reference): string {
  const fam = foldName(firstFamily(ref));
  const year = String(ref.year ?? dateParts(ref).year ?? '0').padStart(4, '0');
  const title = clean(ref.title).toLowerCase();
  return `${fam || '~'}|${year}|${title}`;
}

/** Order references for a bibliography in the given style. */
export function orderBibliography(refs: Reference[], styleId: string | undefined, numbers?: Record<string, number>): Reference[] {
  const style = getCitationStyle(styleId);
  if (style.kind === 'numeric') {
    return [...refs].sort((a, b) => {
      const na = numbers?.[a.key] ?? Number.MAX_SAFE_INTEGER;
      const nb = numbers?.[b.key] ?? Number.MAX_SAFE_INTEGER;
      if (na !== nb) return na - nb;
      return bibliographySortKey(a).localeCompare(bibliographySortKey(b));
    });
  }
  return [...refs].sort((a, b) => bibliographySortKey(a).localeCompare(bibliographySortKey(b)));
}

/** A single-line author–year–title label for lists and pickers. */
export function referenceSummary(ref: Reference): string {
  const fam = firstFamily(ref);
  const year = ref.year ?? dateParts(ref).year;
  const title = clean(ref.title);
  const bits = [fam ? (ref.authors && ref.authors.length > 1 ? `${fam} et al.` : fam) : '', String(year ?? ''), title].filter(Boolean);
  return bits.join(' · ');
}
