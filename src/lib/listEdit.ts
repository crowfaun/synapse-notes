/**
 * List editing helpers for the live editor: continuing a list on Enter,
 * exiting it on an empty item, indenting with Tab and outdenting with
 * Shift+Tab. All functions are pure and operate on the active block's text.
 */
export interface ListEditResult {
  /** Replacement text for the block. */
  text: string;
  /** Caret position within `text`. */
  caret: number;
}

const LIST_RE = /^(\s*)([-*+]|\d+[.)])(\s+)(.*)$/;

export interface ListLine {
  indent: string;
  marker: string;
  space: string;
  content: string;
  ordered: boolean;
  number: number;
}

/** Parse a single list line, or null when the line isn't a list item. */
export function parseListLine(line: string): ListLine | null {
  const m = LIST_RE.exec(line);
  if (!m) return null;
  const ordered = /\d/.test(m[2]);
  return { indent: m[1], marker: m[2], space: m[3], content: m[4], ordered, number: ordered ? parseInt(m[2], 10) : 0 };
}

/** True when the line is a list item (bullet or numbered). */
export function isListLine(line: string): boolean {
  return LIST_RE.test(line);
}

/** The marker to use for the next item after `line`. */
function nextMarker(line: ListLine): string {
  return line.ordered ? `${line.number + 1}.` : line.marker;
}

/**
 * Enter inside a list item.
 * - On a non-empty item: splits it and starts the next item with the same
 *   indent and marker (numbers increment).
 * - On an empty item: removes the marker, leaving a plain empty line (exits the list).
 */
export function enterInList(line: string, caret: number): ListEditResult | null {
  const parsed = parseListLine(line);
  if (!parsed) return null;
  const before = line.slice(0, caret);
  const after = line.slice(caret);
  const beforeParsed = parseListLine(before);
  // Caret is inside the marker/indent itself: treat as a plain split.
  if (!beforeParsed) return null;
  const contentBefore = beforeParsed.content;
  const contentAfter = after;
  if (!contentBefore.trim() && !contentAfter.trim()) {
    // Empty item: drop the marker entirely.
    return { text: '', caret: 0 };
  }
  const marker = nextMarker(parsed);
  const insert = `\n${parsed.indent}${marker}${parsed.space}`;
  const text = before + insert + contentAfter;
  return { text, caret: before.length + insert.length };
}

/**
 * Tab / Shift+Tab on a list item: indent or outdent by two spaces.
 * Returns null when the line isn't a list item.
 */
export function indentList(line: string, caret: number, outdent: boolean): ListEditResult | null {
  const parsed = parseListLine(line);
  if (!parsed) return null;
  if (outdent) {
    const remove = Math.min(2, parsed.indent.length);
    if (remove === 0) return { text: line, caret };
    const text = line.slice(remove);
    return { text, caret: Math.max(0, caret - remove) };
  }
  const text = `  ${line}`;
  return { text, caret: caret + 2 };
}

/**
 * Backspace at the very start of a list item's content: outdent one level,
 * or remove the marker when the item is already at the top level.
 */
export function backspaceAtListStart(line: string): ListEditResult | null {
  const parsed = parseListLine(line);
  if (!parsed) return null;
  if (parsed.indent.length > 0) {
    const remove = Math.min(2, parsed.indent.length);
    return { text: line.slice(remove), caret: 0 };
  }
  // Top-level item: strip the marker, leaving the content as a plain line.
  const text = parsed.content;
  return { text, caret: 0 };
}

/** Offset where the item's content begins (after indent + marker + space). */
export function listContentStart(line: string): number | null {
  const m = LIST_RE.exec(line);
  if (!m) return null;
  return m[1].length + m[2].length + m[3].length;
}
