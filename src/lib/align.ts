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

/* ---------- image alignment inside notes ---------- */

export type ImageAlign = 'left' | 'center' | 'right';

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const IMAGE_TOKEN_RE = /!\[\[([^\[\]\n]+?)\]\]|!\[[^\]\n]*\]\([^)\n]+\)/g;
const QUOTE_PREFIX_RE = /^(\s*(?:>\s?)+)/;

export interface ImageToken {
  /** 0-based line index in the source. */
  line: number;
  /** Quote/callout prefix of the line (e.g. "> "), or "" for top-level lines. */
  prefix: string;
}

/**
 * Every image embed in a note, in render order. Wikilink embeds only count
 * when the target is an image file; `![[Page#Heading]]` is a block reference.
 */
export function imageTokens(source: string): ImageToken[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: ImageToken[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const pm = QUOTE_PREFIX_RE.exec(line);
    const prefix = pm ? pm[1] : '';
    const body = prefix ? line.slice(prefix.length) : line;
    for (const m of body.matchAll(IMAGE_TOKEN_RE)) {
      if (m[1] !== undefined) {
        const pipe = m[1].indexOf('|');
        const target = (pipe === -1 ? m[1] : m[1].slice(0, pipe)).trim();
        const name = target.split('/').pop() || target;
        if (!IMAGE_EXT_RE.test(name)) continue;
      }
      out.push({ line: i, prefix });
    }
  }
  return out;
}

/** The alignment directive directly above `line` (skipping blank lines), if any. */
function directiveAbove(lines: string[], line: number, prefix: string): { index: number; align: BlockAlign } | null {
  let j = line - 1;
  while (j >= 0) {
    const raw = lines[j];
    if (prefix && !QUOTE_PREFIX_RE.test(raw)) break;
    const stripped = prefix ? raw.replace(QUOTE_PREFIX_RE, '') : raw;
    const a = parseAlignDirective(stripped);
    if (a) return { index: j, align: a };
    if (stripped.trim()) break;
    j--;
  }
  return null;
}

/** Effective alignment of each image in a note. Images default to centred. */
export function imageAlignments(source: string): ImageAlign[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  return imageTokens(source).map((t) => {
    const d = directiveAbove(lines, t.line, t.prefix);
    return d && (d.align === 'left' || d.align === 'right') ? d.align : 'center';
  });
}

/**
 * Set the alignment of the image at `index` (in render order). Centre is the
 * default, so choosing it removes any directive; left/right write one above
 * the image's line (keeping a callout's `> ` prefix when the image is quoted).
 */
export function setImageAlign(source: string, index: number, align: ImageAlign): string {
  const normalized = source.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const token = imageTokens(normalized)[index];
  if (!token) return source;
  const existing = directiveAbove(lines, token.line, token.prefix);
  if (align === 'center') {
    if (!existing) return source;
    lines.splice(existing.index, 1);
    return lines.join('\n');
  }
  const directive = `${token.prefix}<!-- align:${align} -->`;
  if (existing) {
    if (existing.align === align) return source;
    lines[existing.index] = directive;
    return lines.join('\n');
  }
  lines.splice(token.line, 0, directive);
  return lines.join('\n');
}
