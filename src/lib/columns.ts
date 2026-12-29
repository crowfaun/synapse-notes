/**
 * Multi-column blocks inside a note.
 *
 * A columns block is plain Markdown wrapped in HTML comments, so it stays
 * invisible in other Markdown tools and survives the vault round-trip:
 *
 *   <!-- synapse:columns -->
 *   Left column text
 *   <!-- synapse:column -->
 *   Right column text
 *   <!-- /synapse:columns -->
 */

export const COLUMN_OPEN = '<!-- synapse:columns -->';
export const COLUMN_SEP = '<!-- synapse:column -->';
export const COLUMN_CLOSE = '<!-- /synapse:columns -->';

/** Opening marker, optionally carrying relative column widths (e.g. `{"widths":[40,60]}`). */
export function columnsOpen(widths?: number[] | null): string {
  if (!widths || widths.length < 2) return COLUMN_OPEN;
  return `<!-- synapse:columns ${JSON.stringify({ widths })} -->`;
}

const OPEN_RE = /^<!--\s*synapse:columns(?:\s+(\{[^}]*\}))?\s*-->$/;

/** Parse an opening marker line into its optional widths, or null when it isn't one. */
function parseOpen(line: string): { widths: number[] | null } | null {
  const m = OPEN_RE.exec(line.trim());
  if (!m) return null;
  if (!m[1]) return { widths: null };
  try {
    const data = JSON.parse(m[1]) as { widths?: unknown };
    if (Array.isArray(data.widths) && data.widths.length >= 2 && data.widths.every((w) => typeof w === 'number' && w > 0)) {
      return { widths: data.widths as number[] };
    }
  } catch {
    // Malformed metadata — fall back to equal widths.
  }
  return { widths: null };
}

/** True when the text is a complete columns block. */
export function isColumnsBlock(text: string): boolean {
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n');
  return lines.length >= 3 && parseOpen(lines[0]) !== null && lines[lines.length - 1].trim() === COLUMN_CLOSE;
}

/** Split a columns block into its column texts, or null when it isn't one. */
export function parseColumns(text: string): string[] | null {
  return parseColumnsBlock(text)?.cols ?? null;
}

/** Parse a columns block into its column texts and optional relative widths. */
export function parseColumnsBlock(text: string): { cols: string[]; widths: number[] | null } | null {
  if (!isColumnsBlock(text)) return null;
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n');
  const open = parseOpen(lines[0]);
  const inner = lines.slice(1, -1);
  const cols: string[][] = [[]];
  for (const line of inner) {
    if (line.trim() === COLUMN_SEP) cols.push([]);
    else cols[cols.length - 1].push(line);
  }
  // A trailing empty column is written as a separator directly before the
  // closing marker, so the blank line that precedes it belongs to the marker.
  if (cols.length > 1 && cols[cols.length - 1].length === 1 && cols[cols.length - 1][0] === '') cols[cols.length - 1] = [];
  const texts = cols.map((c) => c.join('\n').replace(/^\n+|\n+$/g, ''));
  const widths = open?.widths && open.widths.length === texts.length ? open.widths : null;
  return { cols: texts, widths };
}

/** Serialise column texts back into a columns block. */
export function serializeColumns(cols: string[], widths?: number[] | null): string {
  const list = cols.length ? cols : [''];
  const body = list
    .map((c) => c.replace(/^\n+|\n+$/g, ''))
    .join(`\n${COLUMN_SEP}\n`)
    .replace(/\n+$/, '');
  const w = widths && widths.length === list.length ? widths : null;
  return `${columnsOpen(w)}\n${body}\n${COLUMN_CLOSE}`;
}

/** Normalise relative widths to percentages that add up to 100. */
export function normalizeWidths(widths: number[]): number[] {
  const total = widths.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return widths.map(() => 100 / widths.length);
  return widths.map((w) => (w / total) * 100);
}

/** CSS `grid-template-columns` value for a set of relative widths. */
export function columnsTemplate(widths: number[] | null | undefined, count: number): string {
  if (!widths || widths.length !== count || count < 2) return `repeat(${Math.max(1, count)}, minmax(0, 1fr))`;
  const pct = normalizeWidths(widths);
  return pct.map((p) => `minmax(0, ${p.toFixed(3)}fr)`).join(' ');
}

/** Width of the draggable divider track in the column editor, in px. */
export const COLUMN_DIVIDER_PX = 14;

/**
 * Grid template for the column editor: the column tracks with a fixed-width
 * divider track between each pair, where the draggable divider sits.
 */
export function columnsEditorTemplate(widths: number[] | null | undefined, count: number): string {
  const n = Math.max(1, count);
  const tracks =
    widths && widths.length === n && n >= 2
      ? normalizeWidths(widths).map((p) => `minmax(0, ${p.toFixed(3)}fr)`)
      : Array.from({ length: n }, () => 'minmax(0, 1fr)');
  return tracks.join(` ${COLUMN_DIVIDER_PX}px `);
}

interface LineInfo {
  lines: string[];
  starts: number[];
}

function lineInfo(value: string): LineInfo {
  const lines = value.split('\n');
  const starts: number[] = [];
  let off = 0;
  for (const l of lines) {
    starts.push(off);
    off += l.length + 1;
  }
  return { lines, starts };
}

function lineAt(info: LineInfo, pos: number): number {
  const p = Math.max(0, Math.min(pos, info.starts[info.lines.length - 1] + info.lines[info.lines.length - 1].length));
  // A position at the very end of a line belongs to that line, not the next one.
  for (let i = 0; i < info.lines.length; i++) {
    if (p >= info.starts[i] && p < info.starts[i] + info.lines[i].length + 1) return i;
  }
  return info.lines.length - 1;
}

const isMarker = (t: string) => parseOpen(t) !== null || t === COLUMN_SEP || t === COLUMN_CLOSE;

/** The columns block containing `pos`, with its source range, or null. */
export function columnsAtPos(value: string, pos: number): { start: number; end: number; cols: string[]; widths: number[] | null } | null {
  const info = lineInfo(value);
  const li = lineAt(info, pos);
  // Walk back to the nearest block boundary: an opening marker means we're inside a block.
  let open = -1;
  for (let i = li; i >= 0; i--) {
    const t = info.lines[i].trim();
    if (parseOpen(t) !== null) {
      open = i;
      break;
    }
    if (t === COLUMN_CLOSE) break;
  }
  if (open === -1) return null;
  let close = -1;
  for (let i = open + 1; i < info.lines.length; i++) {
    if (info.lines[i].trim() === COLUMN_CLOSE) {
      close = i;
      break;
    }
  }
  if (close === -1) return null;
  const parsed = parseColumnsBlock(info.lines.slice(open, close + 1).join('\n'));
  if (!parsed) return null;
  return { start: info.starts[open], end: info.starts[close] + info.lines[close].length, cols: parsed.cols, widths: parsed.widths };
}

/**
 * Turn the paragraph at `pos` into a columns block with `n` columns, or add a
 * column when the caret is already inside a columns block.
 */
export function splitColumnsAt(value: string, pos: number, n = 2): { value: string; caret: number } {
  const existing = columnsAtPos(value, pos);
  if (existing) {
    const cols = [...existing.cols, ''];
    // Keep the existing proportions and give the new column an average share.
    const widths = existing.widths ? [...existing.widths, existing.widths.reduce((a, b) => a + b, 0) / existing.widths.length] : null;
    const block = serializeColumns(cols, widths);
    return { value: value.slice(0, existing.start) + block + value.slice(existing.end), caret: existing.start + block.length };
  }
  const info = lineInfo(value);
  const li = lineAt(info, pos);
  const isParaLine = (t: string) => t.trim() !== '' && !isMarker(t.trim());
  if (!isParaLine(info.lines[li])) {
    // Empty line: drop a fresh empty columns block in here.
    const block = serializeColumns(Array.from({ length: n }, () => ''));
    const start = info.starts[li];
    const end = start + info.lines[li].length;
    return { value: value.slice(0, start) + block + value.slice(end), caret: start + COLUMN_OPEN.length + 1 };
  }
  let a = li;
  let b = li;
  while (a > 0 && isParaLine(info.lines[a - 1])) a--;
  while (b < info.lines.length - 1 && isParaLine(info.lines[b + 1])) b++;
  const paraLines = info.lines.slice(a, b + 1);
  const cols: string[] = Array.from({ length: n }, () => '');
  if (paraLines.length >= n) {
    const per = Math.ceil(paraLines.length / n);
    for (let i = 0; i < n; i++) cols[i] = paraLines.slice(i * per, (i + 1) * per).join('\n');
  } else {
    cols[0] = paraLines.join('\n');
  }
  const block = serializeColumns(cols);
  const start = info.starts[a];
  const end = info.starts[b] + info.lines[b].length;
  return { value: value.slice(0, start) + block + value.slice(end), caret: start + COLUMN_OPEN.length + 1 };
}

/** Append an empty column to the columns block at `pos`. */
export function addColumnAt(value: string, pos: number): { value: string; caret: number } {
  const existing = columnsAtPos(value, pos);
  if (!existing) return splitColumnsAt(value, pos, 2);
  const widths = existing.widths ? [...existing.widths, existing.widths.reduce((a, b) => a + b, 0) / existing.widths.length] : null;
  const block = serializeColumns([...existing.cols, ''], widths);
  return { value: value.slice(0, existing.start) + block + value.slice(existing.end), caret: existing.start + block.length };
}

/** Remove one column; the last remaining column unwraps back to plain text. */
export function removeColumnAt(value: string, pos: number, index: number): { value: string; caret: number } {
  const existing = columnsAtPos(value, pos);
  if (!existing) return { value, caret: pos };
  const cols = existing.cols.filter((_, i) => i !== index);
  if (cols.length <= 1) {
    const plain = cols[0] ?? '';
    return { value: value.slice(0, existing.start) + plain + value.slice(existing.end), caret: existing.start + plain.length };
  }
  const widths = existing.widths ? existing.widths.filter((_, i) => i !== index) : null;
  const block = serializeColumns(cols, widths);
  return { value: value.slice(0, existing.start) + block + value.slice(existing.end), caret: existing.start + block.length };
}

/** Set the relative widths of the columns block at `pos` (e.g. after dragging a divider). */
export function setColumnWidthsAt(value: string, pos: number, widths: number[]): { value: string; caret: number } {
  const existing = columnsAtPos(value, pos);
  if (!existing || widths.length !== existing.cols.length) return { value, caret: pos };
  const block = serializeColumns(existing.cols, widths);
  return { value: value.slice(0, existing.start) + block + value.slice(existing.end), caret: existing.start + block.length };
}

/** Turn the columns block at `pos` back into ordinary paragraphs. */
export function unwrapColumnsAt(value: string, pos: number): { value: string; caret: number } {
  const existing = columnsAtPos(value, pos);
  if (!existing) return { value, caret: pos };
  const plain = existing.cols.filter((c) => c.trim()).join('\n\n');
  return { value: value.slice(0, existing.start) + plain + value.slice(existing.end), caret: existing.start + plain.length };
}
