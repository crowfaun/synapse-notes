/**
 * Markdown table helpers for the live-preview table editor.
 *
 * A table block is stored as plain GFM pipe syntax:
 *
 *   | Drug class | Example |
 *   | --- | :---: |
 *   | ACE inhibitor | Enalapril |
 *
 * Advanced features (merged cells and styling) are stored in a trailing HTML
 * comment so the table stays readable in any Markdown viewer:
 *
 *   <!-- synapse:table {"merges":[{"r":0,"c":1,"rs":1,"cs":2}],"style":{"headerBg":"#e0e7ff"}} -->
 *
 * Grid coordinates: row 0 is the header row, rows 1..n are the body rows.
 */
export type TableAlign = 'left' | 'center' | 'right';

export interface Merge {
  /** Grid row of the anchor cell (0 = header row). */
  r: number;
  /** Column of the anchor cell. */
  c: number;
  /** Rows spanned (>= 1). */
  rs: number;
  /** Columns spanned (>= 1). */
  cs: number;
}

export type TableBorder = 'grid' | 'rows' | 'outer' | 'none';

export interface TableStyle {
  /** Header row fill colour. */
  headerBg?: string;
  /** Header row text colour. */
  headerColor?: string;
  /** Bold header row (default true). */
  headerBold?: boolean;
  /** First column fill colour (row headers). */
  firstColBg?: string;
  /** Bold first column. */
  firstColBold?: boolean;
  /** Body cell fill colour. */
  bodyBg?: string;
  /** Alternate body row shading. */
  stripe?: boolean;
  /** Border style. */
  border?: TableBorder;
  /** Border colour. */
  borderColor?: string;
  /** Corner radius in px. */
  radius?: number;
  /** Font size in px. */
  fontSize?: number;
}

export interface ParsedTable {
  header: string[];
  rows: string[][];
  align: TableAlign[];
  merges: Merge[];
  style: TableStyle;
}

/** A visible cell in the laid-out grid. */
export interface CellView {
  r: number;
  c: number;
  rs: number;
  cs: number;
  text: string;
  header: boolean;
}

const META_RE = /^<!--\s*synapse:table\s+(\{[\s\S]*\})\s*-->$/;

/** True when `line` is the table metadata comment. */
export function isTableMeta(line: string | undefined): boolean {
  return !!line && META_RE.test(line.trim());
}

/**
 * Split a pipe row into trimmed cells. Pipes inside `[[wikilinks]]`, inline
 * code spans and escaped `\|` are kept as part of the cell.
 */
export function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  let depth = 0;
  let inCode = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      cur += ch;
      continue;
    }
    if (!inCode && ch === '[' && s[i + 1] === '[') {
      depth++;
      cur += '[[';
      i++;
      continue;
    }
    if (!inCode && ch === ']' && s[i + 1] === ']' && depth > 0) {
      depth--;
      cur += ']]';
      i++;
      continue;
    }
    if (ch === '|' && depth === 0 && !inCode) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function parseAlign(cell: string): TableAlign {
  const c = cell.trim();
  const left = c.startsWith(':');
  const right = c.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  return 'left';
}

/** True when `line` is a GFM delimiter row such as `| --- | :---: |`. */
export function isDelimiterRow(line: string | undefined): boolean {
  if (!line) return false;
  const t = line.trim();
  if (!t.includes('-')) return false;
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(t);
}

function normalizeMerges(raw: unknown[], nRows: number, nCols: number): Merge[] {
  const out: Merge[] = [];
  const taken: boolean[][] = Array.from({ length: nRows }, () => Array<boolean>(nCols).fill(false));
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Partial<Merge>;
    const r = Number(m.r);
    const c = Number(m.c);
    const rs = Number(m.rs);
    const cs = Number(m.cs);
    if (![r, c, rs, cs].every(Number.isFinite)) continue;
    if (r < 0 || c < 0 || r >= nRows || c >= nCols) continue;
    const rr = Math.min(Math.trunc(rs), nRows - r);
    const cc = Math.min(Math.trunc(cs), nCols - c);
    if (rr < 1 || cc < 1 || (rr === 1 && cc === 1)) continue;
    let overlap = false;
    for (let i = r; i < r + rr && !overlap; i++) {
      for (let j = c; j < c + cc; j++) {
        if (taken[i][j]) {
          overlap = true;
          break;
        }
      }
    }
    if (overlap) continue;
    for (let i = r; i < r + rr; i++) for (let j = c; j < c + cc; j++) taken[i][j] = true;
    out.push({ r, c, rs: rr, cs: cc });
  }
  return out;
}

function cleanStyle(raw: unknown): TableStyle {
  if (!raw || typeof raw !== 'object') return {};
  const s = raw as Record<string, unknown>;
  const out: TableStyle = {};
  const str = (k: 'headerBg' | 'headerColor' | 'firstColBg' | 'bodyBg' | 'borderColor') => {
    if (typeof s[k] === 'string' && (s[k] as string).trim()) out[k] = (s[k] as string).trim();
  };
  str('headerBg');
  str('headerColor');
  str('firstColBg');
  str('bodyBg');
  str('borderColor');
  if (typeof s.headerBold === 'boolean') out.headerBold = s.headerBold;
  if (typeof s.firstColBold === 'boolean') out.firstColBold = s.firstColBold;
  if (typeof s.stripe === 'boolean') out.stripe = s.stripe;
  if (s.border === 'grid' || s.border === 'rows' || s.border === 'outer' || s.border === 'none') out.border = s.border;
  if (typeof s.radius === 'number' && Number.isFinite(s.radius)) out.radius = Math.max(0, Math.min(24, Math.round(s.radius)));
  if (typeof s.fontSize === 'number' && Number.isFinite(s.fontSize)) out.fontSize = Math.max(10, Math.min(22, Math.round(s.fontSize)));
  return out;
}

/** Parse a markdown table block. Returns null when the text isn't a table. */
export function parseTable(text: string): ParsedTable | null {
  const all = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  let meta: { merges?: unknown; style?: unknown } = {};
  const lines = all.filter((l) => {
    const m = META_RE.exec(l);
    if (!m) return true;
    try {
      meta = JSON.parse(m[1]) as { merges?: unknown; style?: unknown };
    } catch {
      // Corrupt metadata — treat as a plain table.
    }
    return false;
  });
  if (lines.length < 2 || !isDelimiterRow(lines[1])) return null;
  const header = splitTableRow(lines[0]);
  const delim = splitTableRow(lines[1]);
  const cols = Math.max(header.length, delim.length);
  const pad = (r: string[]) => Array.from({ length: cols }, (_, i) => r[i] ?? '');
  const align: TableAlign[] = Array.from({ length: cols }, (_, i) => parseAlign(delim[i] ?? '---'));
  const rows = lines.slice(2).map((l) => pad(splitTableRow(l)));
  const merges = normalizeMerges(Array.isArray(meta.merges) ? meta.merges : [], rows.length + 1, cols);
  return { header: pad(header), rows, align, merges, style: cleanStyle(meta.style) };
}

function escapeCell(cell: string): string {
  // Pipes inside inline code spans are left alone: the splitter ignores them there.
  // Line breaks become `<br>` so lists and multi-line notes survive in one cell.
  let out = '';
  let inCode = false;
  for (const ch of cell.replace(/\r\n?/g, '\n').replace(/\n/g, '<br>')) {
    if (ch === '`') {
      inCode = !inCode;
      out += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      out += '\\|';
      continue;
    }
    out += ch;
  }
  return out.trim();
}

/** Serialise a table back to GFM pipe syntax (plus a metadata comment when styled/merged). */
export function serializeTable(t: ParsedTable): string {
  const cols = t.header.length;
  const row = (cells: string[]) => `| ${Array.from({ length: cols }, (_, i) => escapeCell(cells[i] ?? '')).join(' | ')} |`;
  const delim = `| ${Array.from({ length: cols }, (_, i) => {
    const a = t.align[i] ?? 'left';
    return a === 'center' ? ':---:' : a === 'right' ? '---:' : '---';
  }).join(' | ')} |`;
  const out = [row(t.header), delim, ...t.rows.map(row)];
  const style = cleanStyle(t.style);
  const meta: { merges?: Merge[]; style?: TableStyle } = {};
  if (t.merges.length) meta.merges = t.merges;
  if (Object.keys(style).length) meta.style = style;
  if (meta.merges || meta.style) out.push(`<!-- synapse:table ${JSON.stringify(meta)} -->`);
  return out.join('\n');
}

/** All grid rows, header first. */
export function gridRows(t: ParsedTable): string[][] {
  return [t.header, ...t.rows];
}

/** The merge covering grid cell (r, c), if any. */
export function mergeAt(t: ParsedTable, r: number, c: number): Merge | undefined {
  return t.merges.find((m) => r >= m.r && r < m.r + m.rs && c >= m.c && c < m.c + m.cs);
}

/** Lay the table out as a grid; covered cells are null. */
export function layoutTable(t: ParsedTable): (CellView | null)[][] {
  const grid = gridRows(t);
  const nRows = grid.length;
  const nCols = t.header.length;
  const out: (CellView | null)[][] = grid.map((row, r) => row.map((text, c) => ({ r, c, rs: 1, cs: 1, text, header: r === 0 })));
  for (const m of t.merges) {
    if (m.r < 0 || m.c < 0 || m.r >= nRows || m.c >= nCols) continue;
    const rs = Math.min(m.rs, nRows - m.r);
    const cs = Math.min(m.cs, nCols - m.c);
    out[m.r][m.c] = { r: m.r, c: m.c, rs, cs, text: grid[m.r][m.c] ?? '', header: m.r === 0 };
    for (let r = m.r; r < m.r + rs; r++) for (let c = m.c; c < m.c + cs; c++) if (r !== m.r || c !== m.c) out[r][c] = null;
  }
  return out;
}

/** Set the text of the cell at (r, c), redirecting to the anchor of a merged cell. */
export function setCellText(t: ParsedTable, r: number, c: number, text: string): ParsedTable {
  const m = mergeAt(t, r, c);
  const ar = m ? m.r : r;
  const ac = m ? m.c : c;
  if (ar === 0) return { ...t, header: t.header.map((h, i) => (i === ac ? text : h)) };
  return { ...t, rows: t.rows.map((row, ri) => (ri === ar - 1 ? row.map((cell, ci) => (ci === ac ? text : cell)) : row)) };
}

/** Merge the rectangle (r0,c0)–(r1,c1), expanding to cover any partially selected merges. */
export function mergeRange(t: ParsedTable, r0: number, c0: number, r1: number, c1: number): ParsedTable {
  const nRows = t.rows.length + 1;
  const nCols = t.header.length;
  let a = Math.max(0, Math.min(r0, r1));
  let b = Math.min(nRows - 1, Math.max(r0, r1));
  let l = Math.max(0, Math.min(c0, c1));
  let rr = Math.min(nCols - 1, Math.max(c0, c1));
  if (a === b && l === rr) return t;
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of t.merges) {
      const mR = m.r + m.rs - 1;
      const mC = m.c + m.cs - 1;
      if (m.r <= b && mR >= a && m.c <= rr && mC >= l) {
        if (m.r < a) {
          a = m.r;
          changed = true;
        }
        if (mR > b) {
          b = mR;
          changed = true;
        }
        if (m.c < l) {
          l = m.c;
          changed = true;
        }
        if (mC > rr) {
          rr = mC;
          changed = true;
        }
      }
    }
  }
  const layout = layoutTable(t);
  const texts: string[] = [];
  for (let r = a; r <= b; r++) {
    for (let c = l; c <= rr; c++) {
      const cell = layout[r][c];
      if (cell && cell.text.trim()) texts.push(cell.text.trim());
    }
  }
  const grid = gridRows(t).map((row) => [...row]);
  for (let r = a; r <= b; r++) for (let c = l; c <= rr; c++) grid[r][c] = '';
  grid[a][l] = texts.join(' ');
  const merges = t.merges.filter((m) => !(m.r >= a && m.r <= b && m.c >= l && m.c <= rr));
  merges.push({ r: a, c: l, rs: b - a + 1, cs: rr - l + 1 });
  return { ...t, header: grid[0], rows: grid.slice(1), merges };
}

/** Split the merged cell covering (r, c) back into individual cells. */
export function splitCell(t: ParsedTable, r: number, c: number): ParsedTable {
  const m = mergeAt(t, r, c);
  if (!m || (m.rs === 1 && m.cs === 1)) return t;
  return { ...t, merges: t.merges.filter((x) => x !== m) };
}

/** Merge the cell at (r, c) with the next cell to the right or below. */
export function mergeWith(t: ParsedTable, r: number, c: number, dir: 'right' | 'down'): ParsedTable {
  const nRows = t.rows.length + 1;
  const nCols = t.header.length;
  const cur = mergeAt(t, r, c);
  const cr = cur ? cur.r : r;
  const cc = cur ? cur.c : c;
  const crs = cur ? cur.rs : 1;
  const ccs = cur ? cur.cs : 1;
  if (dir === 'right') {
    const nc = cc + ccs;
    if (nc >= nCols) return t;
    const other = mergeAt(t, cr, nc);
    const or = other ? other.r : cr;
    const oc = other ? other.c : nc;
    const ors = other ? other.rs : 1;
    const ocs = other ? other.cs : 1;
    return mergeRange(t, Math.min(cr, or), Math.min(cc, oc), Math.max(cr + crs - 1, or + ors - 1), Math.max(cc + ccs - 1, oc + ocs - 1));
  }
  const nr = cr + crs;
  if (nr >= nRows) return t;
  const other = mergeAt(t, nr, cc);
  const or = other ? other.r : nr;
  const oc = other ? other.c : cc;
  const ors = other ? other.rs : 1;
  const ocs = other ? other.cs : 1;
  return mergeRange(t, Math.min(cr, or), Math.min(cc, oc), Math.max(cr + crs - 1, or + ors - 1), Math.max(cc + ccs - 1, oc + ocs - 1));
}

/** Insert a column at `at` (0-based) with empty cells. */
export function insertColumn(t: ParsedTable, at: number): ParsedTable {
  const idx = Math.max(0, Math.min(t.header.length, at));
  const ins = (r: string[]) => [...r.slice(0, idx), '', ...r.slice(idx)];
  const merges = t.merges.map((m) => {
    if (m.c >= idx) return { ...m, c: m.c + 1 };
    if (m.c < idx && m.c + m.cs > idx) return { ...m, cs: m.cs + 1 };
    return m;
  });
  return { header: ins(t.header), rows: t.rows.map(ins), align: [...t.align.slice(0, idx), 'left', ...t.align.slice(idx)], merges, style: t.style };
}

/** Remove column `at`; the last remaining column is kept. */
export function removeColumn(t: ParsedTable, at: number): ParsedTable {
  if (t.header.length <= 1 || at < 0 || at >= t.header.length) return t;
  const del = (r: string[]) => r.filter((_, i) => i !== at);
  const merges: Merge[] = [];
  for (const m of t.merges) {
    if (at < m.c || at >= m.c + m.cs) {
      merges.push(m.c > at ? { ...m, c: m.c - 1 } : m);
      continue;
    }
    const cs = m.cs - 1;
    if (cs >= 1 && (cs > 1 || m.rs > 1)) merges.push({ ...m, cs });
  }
  return { header: del(t.header), rows: t.rows.map(del), align: t.align.filter((_, i) => i !== at), merges, style: t.style };
}

/** Insert an empty row at `at` (0-based, into the body rows). */
export function insertRow(t: ParsedTable, at: number): ParsedTable {
  const idx = Math.max(0, Math.min(t.rows.length, at));
  const g = idx + 1;
  const blank = Array.from({ length: t.header.length }, () => '');
  const merges = t.merges.map((m) => {
    if (m.r >= g) return { ...m, r: m.r + 1 };
    if (m.r < g && m.r + m.rs > g) return { ...m, rs: m.rs + 1 };
    return m;
  });
  return { ...t, rows: [...t.rows.slice(0, idx), blank, ...t.rows.slice(idx)], merges };
}

/** Remove body row `at`; the header row is never removed. */
export function removeRow(t: ParsedTable, at: number): ParsedTable {
  if (at < 0 || at >= t.rows.length) return t;
  const g = at + 1;
  const merges: Merge[] = [];
  for (const m of t.merges) {
    if (g < m.r || g >= m.r + m.rs) {
      merges.push(m.r > g ? { ...m, r: m.r - 1 } : m);
      continue;
    }
    const rs = m.rs - 1;
    if (rs >= 1 && (rs > 1 || m.cs > 1)) merges.push({ ...m, rs });
  }
  return { ...t, rows: t.rows.filter((_, i) => i !== at), merges };
}

/** Cycle a column's alignment left → center → right → left. */
export function cycleAlign(t: ParsedTable, at: number): ParsedTable {
  const next: TableAlign = t.align[at] === 'left' ? 'center' : t.align[at] === 'center' ? 'right' : 'left';
  return { ...t, align: t.align.map((a, i) => (i === at ? next : a)) };
}

// ---------------------------------------------------------------------------
// Presentation helpers shared by the renderer and the editor
// ---------------------------------------------------------------------------

export function tableClasses(style: TableStyle): string {
  return `tbl tbl-border-${style.border ?? 'grid'}`;
}

export function tableVars(style: TableStyle): Record<string, string> {
  const vars: Record<string, string> = {};
  if (style.borderColor) vars['--tbl-border'] = style.borderColor;
  if (style.radius != null) vars['--tbl-radius'] = `${style.radius}px`;
  if (style.fontSize != null) vars['--tbl-font'] = `${style.fontSize}px`;
  return vars;
}

/** Inline style for the cell at grid position (r, c). */
export function cellStyle(t: ParsedTable, r: number, c: number): { background?: string; color?: string; fontWeight?: number } {
  const s = t.style;
  const out: { background?: string; color?: string; fontWeight?: number } = {};
  if (r === 0) {
    if (s.headerBg) out.background = s.headerBg;
    if (s.headerColor) out.color = s.headerColor;
    if (s.headerBold === false) out.fontWeight = 500;
    return out;
  }
  if (c === 0 && s.firstColBg) out.background = s.firstColBg;
  else if (s.bodyBg) out.background = s.bodyBg;
  if (c === 0 && s.firstColBold) out.fontWeight = 650;
  if (s.stripe && r % 2 === 0 && !(c === 0 && s.firstColBg)) out.background = 'rgba(91, 91, 214, 0.055)';
  return out;
}
