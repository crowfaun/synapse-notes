/**
 * Inline and line-level markdown formatting used by the editor keyboard
 * shortcuts (Ctrl+B, Ctrl+I, …). All helpers are pure: they take the current
 * text plus the selection and return the new text and selection.
 */
export interface FormatResult {
  value: string;
  start: number;
  end: number;
}

export type FormatKind = 'bold' | 'italic' | 'underline' | 'strike' | 'highlight' | 'code' | 'bullet' | 'ordered' | 'h1' | 'h2' | 'h3';

/**
 * Toggle a pair of inline markers around the selection.
 * - With a selection: wraps it, or unwraps when the markers already surround it.
 * - With a caret: inserts the empty markers and places the caret between them
 *   so the next characters are typed in that format; pressing the shortcut
 *   again removes the empty markers.
 */
export function toggleInlineFormat(value: string, start: number, end: number, open: string, close: string): FormatResult {
  const s = Math.max(0, Math.min(start, value.length));
  const e = Math.max(s, Math.min(end, value.length));
  // `*` and `_` are shared by bold (`**`) and italic (`*`), so they need
  // run-length aware toggling to allow bold + italic together (`***text***`).
  if (open === close && open.length === 1 && (open === '*' || open === '_')) {
    return toggleRunFormat(value, s, e, open);
  }
  const before = value.slice(0, s);
  const sel = value.slice(s, e);
  const after = value.slice(e);

  // Selection includes the markers themselves: `**bold**` → `bold`.
  if (sel.length >= open.length + close.length && sel.startsWith(open) && sel.endsWith(close)) {
    const inner = sel.slice(open.length, sel.length - close.length);
    return { value: before + inner + after, start: s, end: s + inner.length };
  }
  // Markers sit just outside the selection (or the caret is between empty markers).
  if (before.endsWith(open) && after.startsWith(close)) {
    const newBefore = before.slice(0, before.length - open.length);
    const newAfter = after.slice(close.length);
    return { value: newBefore + sel + newAfter, start: s - open.length, end: e - open.length };
  }
  if (sel.length === 0) {
    return { value: before + open + close + after, start: s + open.length, end: s + open.length };
  }
  return { value: before + open + sel + close + after, start: s + open.length, end: e + open.length };
}

/**
 * Toggle a single-character emphasis marker (`*` italic, `_` italic) when the
 * same character also forms a double marker (`**` bold, `__` bold).
 *
 * - `**bold**` + italic → `***bold***` (both), not `*bold*`.
 * - `***both***` + italic → `**bold**` (italic removed, bold kept).
 * - `***both***` + bold → `*italic*` (bold removed, italic kept).
 * - `*italic*` + bold → `***both***`.
 * - `**bold**` + bold → `bold` (unchanged behaviour).
 */
function toggleRunFormat(value: string, start: number, end: number, ch: string): FormatResult {
  const s = Math.max(0, Math.min(start, value.length));
  const e = Math.max(s, Math.min(end, value.length));
  const before = value.slice(0, s);
  const sel = value.slice(s, e);
  const after = value.slice(e);

  // Count the run of `ch` immediately before the selection and after it.
  const runBefore = (() => {
    let n = 0;
    while (n < before.length && before[before.length - 1 - n] === ch) n++;
    return n;
  })();
  const runAfter = (() => {
    let n = 0;
    while (n < after.length && after[n] === ch) n++;
    return n;
  })();

  // Selection includes the markers themselves.
  if (sel.length >= 2 && sel.startsWith(ch) && sel.endsWith(ch)) {
    let lead = 0;
    while (lead < sel.length && sel[lead] === ch) lead++;
    let trail = 0;
    while (trail < sel.length - lead && sel[sel.length - 1 - trail] === ch) trail++;
    const inner = sel.slice(lead, sel.length - trail);
    if (lead === trail && lead === 1) {
      // `*italic*` → `italic` (italic removed).
      return { value: before + inner + after, start: s, end: s + inner.length };
    }
    if (lead === trail && lead === 2) {
      // `**bold**` → `***bold***` (italic added on top of bold).
      return { value: before + ch + sel + ch + after, start: s + 3, end: s + 3 + inner.length };
    }
    if (lead === trail && lead >= 3) {
      // `***both***` → `**bold**` (italic removed, bold kept).
      return { value: before + ch + ch + inner + ch + ch + after, start: s + 2, end: s + 2 + inner.length };
    }
    return { value: before + inner + after, start: s, end: s + inner.length };
  }

  // Markers sit just outside the selection.
  if (runBefore > 0 && runAfter > 0) {
    // The selection is wrapped by a run of `ch` on both sides. The run length
    // tells us which formats are active: 1 = italic, 2 = bold, 3 = both.
    const run = Math.min(runBefore, runAfter);
    const strip = (n: number) => ({
      value: before.slice(0, before.length - n) + sel + after.slice(n),
      start: s - n,
      end: e - n,
    });
    if (run === 1) {
      // Italic only → add bold: `*x*` → `***x***`.
      return { value: before + ch + ch + sel + ch + ch + after, start: s + 2, end: e + 2 };
    }
    if (run === 2) {
      // Bold only → add italic: `**x**` → `***x***`.
      return { value: before + ch + sel + ch + after, start: s + 1, end: e + 1 };
    }
    // Both active → remove italic, keep bold: `***x***` → `**x**`.
    return strip(1);
  }

  if (sel.length === 0) {
    return { value: before + ch + ch + after, start: s + 1, end: s + 1 };
  }
  return { value: before + ch + sel + ch + after, start: s + 1, end: e + 1 };
}

/** Toggle a line prefix (list marker or heading) on every line the selection touches. */
export function toggleLineFormat(value: string, start: number, end: number, kind: 'bullet' | 'ordered' | 'h1' | 'h2' | 'h3'): FormatResult {
  const s = Math.max(0, Math.min(start, value.length));
  const e = Math.max(s, Math.min(end, value.length));
  const lineStart = value.lastIndexOf('\n', s - 1) + 1;
  let lineEnd = value.indexOf('\n', e);
  if (lineEnd === -1) lineEnd = value.length;
  // A selection that ends right after a newline should not touch the next line.
  if (e > s && value[e - 1] === '\n') lineEnd = e - 1;
  const block = value.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  const targets = nonEmpty.length ? nonEmpty : lines;

  let next: string[];
  if (kind === 'bullet') {
    const re = /^\s*[-*+]\s+/;
    const all = targets.every((l) => re.test(l));
    next = lines.map((l) => {
      if (!l.trim()) return l;
      return all ? l.replace(re, '') : re.test(l) ? l : `- ${l}`;
    });
  } else if (kind === 'ordered') {
    const re = /^\s*\d+[.)]\s+/;
    const all = targets.every((l) => re.test(l));
    let n = 1;
    next = lines.map((l) => {
      if (!l.trim()) return l;
      if (all) return l.replace(re, '');
      const body = l.replace(re, '');
      return `${n++}. ${body}`;
    });
  } else {
    const level = kind === 'h1' ? 1 : kind === 'h2' ? 2 : 3;
    const prefix = `${'#'.repeat(level)} `;
    const existing = /^#{1,6}\s+/;
    const all = targets.every((l) => l.startsWith(prefix));
    next = lines.map((l) => {
      if (!l.trim()) return l;
      if (all) return l.slice(prefix.length);
      return prefix + l.replace(existing, '');
    });
  }
  const newBlock = next.join('\n');
  return { value: value.slice(0, lineStart) + newBlock + value.slice(lineEnd), start: lineStart, end: lineStart + newBlock.length };
}

/** Map a keyboard event to a formatting command, or null when it isn't one. */
export function formatShortcut(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): FormatKind | null {
  if (!(e.ctrlKey || e.metaKey)) return null;
  const key = e.key.toLowerCase();
  if (e.altKey) {
    if (e.shiftKey) return null;
    if (key === '1') return 'h1';
    if (key === '2') return 'h2';
    if (key === '3') return 'h3';
    return null;
  }
  if (e.shiftKey) {
    if (key === 'x') return 'strike';
    if (key === 'h') return 'highlight';
    if (key === '7' || key === '&') return 'ordered';
    if (key === '8' || key === '*') return 'bullet';
    if (key === '`' || key === '~') return 'code';
    return null;
  }
  if (key === 'b') return 'bold';
  if (key === 'i') return 'italic';
  if (key === 'u') return 'underline';
  if (key === 'e') return 'code';
  return null;
}

/** Apply a formatting command to the given selection. */
export function applyFormat(value: string, start: number, end: number, kind: FormatKind): FormatResult {
  switch (kind) {
    case 'bold':
      return toggleInlineFormat(value, start, end, '**', '**');
    case 'italic':
      return toggleInlineFormat(value, start, end, '*', '*');
    case 'underline':
      return toggleInlineFormat(value, start, end, '++', '++');
    case 'strike':
      return toggleInlineFormat(value, start, end, '~~', '~~');
    case 'highlight':
      return toggleInlineFormat(value, start, end, '==', '==');
    case 'code':
      return toggleInlineFormat(value, start, end, '`', '`');
    case 'bullet':
    case 'ordered':
    case 'h1':
    case 'h2':
    case 'h3':
      return toggleLineFormat(value, start, end, kind);
  }
}
