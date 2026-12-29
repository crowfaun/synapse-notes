/**
 * Per-block alignment directives.
 *
 * A line of the form `<!-- align:center -->` placed immediately before a
 * block (paragraph, heading, image, list, …) aligns just that block. It is a
 * plain HTML comment, so it is invisible in rendered notes and ignored by
 * other Markdown tools.
 */
export type BlockAlign = 'left' | 'center' | 'right' | 'justify';

export const BLOCK_ALIGNS: BlockAlign[] = ['left', 'center', 'right', 'justify'];

const DIRECTIVE_RE = /^\s*<!--\s*align\s*:\s*(left|center|centre|right|justify)\s*-->\s*$/i;

/** Parse an alignment directive line, or null when the line isn't one. */
export function parseAlignDirective(line: string): BlockAlign | null {
  const m = DIRECTIVE_RE.exec(line);
  if (!m) return null;
  const word = m[1].toLowerCase();
  return (word === 'centre' ? 'center' : word) as BlockAlign;
}

/** True when the line is an alignment directive. */
export function isAlignDirective(line: string): boolean {
  return DIRECTIVE_RE.test(line);
}

/** Split leading alignment directives from a block's markdown. */
export function stripAlignDirective(text: string): { align: BlockAlign | null; body: string } {
  const lines = text.split('\n');
  let align: BlockAlign | null = null;
  let i = 0;
  while (i < lines.length) {
    const a = parseAlignDirective(lines[i]);
    if (a) {
      align = a;
      i++;
      continue;
    }
    // Blank lines between the directive and the block it applies to are skipped.
    if (align && !lines[i].trim()) {
      i++;
      continue;
    }
    break;
  }
  return { align, body: lines.slice(i).join('\n') };
}

/** Set (or clear, with null) the alignment of a block's markdown text. */
export function setBlockAlign(text: string, align: BlockAlign | null): string {
  const { body } = stripAlignDirective(text);
  if (!align) return body;
  return `<!-- align:${align} -->\n${body}`;
}

/** Clicking the active alignment clears it so the block inherits the tile's alignment. */
export function toggleBlockAlign(text: string, align: BlockAlign): string {
  const current = stripAlignDirective(text).align;
  return setBlockAlign(text, current === align ? null : align);
}

/**
 * Toggle the alignment of the block that contains `pos` in a whole-note
 * string. Used by the plain textarea editor: the directive is inserted on the
 * line above the block, or replaced/removed when one is already there.
 * Returns the new text and the caret position.
 */
export function toggleAlignAtPos(value: string, pos: number, align: BlockAlign): { value: string; caret: number } {
  const p = Math.max(0, Math.min(pos, value.length));
  const lineStart = value.lastIndexOf('\n', p - 1) + 1;
  // The directive may sit on the line directly above (possibly with blank lines between).
  let prevEnd = lineStart - 1;
  let prevStart = prevEnd >= 0 ? value.lastIndexOf('\n', prevEnd - 1) + 1 : -1;
  let existing: { start: number; end: number; align: BlockAlign } | null = null;
  while (prevStart >= 0) {
    const line = value.slice(prevStart, prevEnd);
    const a = parseAlignDirective(line);
    if (a) {
      existing = { start: prevStart, end: prevEnd + 1, align: a };
      break;
    }
    if (line.trim()) break;
    prevEnd = prevStart - 1;
    prevStart = prevEnd >= 0 ? value.lastIndexOf('\n', prevEnd - 1) + 1 : -1;
  }
  if (existing) {
    if (existing.align === align) {
      // Remove the directive line entirely.
      const next = value.slice(0, existing.start) + value.slice(existing.end);
      return { value: next, caret: Math.max(0, p - (existing.end - existing.start)) };
    }
    const replacement = `<!-- align:${align} -->`;
    const next = value.slice(0, existing.start) + replacement + value.slice(existing.end - 1);
    return { value: next, caret: p + replacement.length + 1 - (existing.end - existing.start) };
  }
  const directive = `<!-- align:${align} -->\n`;
  return { value: value.slice(0, lineStart) + directive + value.slice(lineStart), caret: p + directive.length };
}
