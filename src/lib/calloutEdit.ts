/**
 * Helpers for editing a `> [!type] Title` callout block in place.
 * The editor works on the parsed shape (type, title, body lines) so the user
 * never has to type the leading `>` markers themselves.
 */
export interface ParsedCallout {
  type: string;
  title: string;
  body: string[];
}

const HEADER = /^>\s*\[!([\w-]+)\]\s*(.*)$/;

/** Parse a raw callout block, or return null when the text is not a callout. */
export function parseCalloutBlock(text: string): ParsedCallout | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const m = HEADER.exec(lines[0] ?? '');
  if (!m) return null;
  const body = lines.slice(1).map((l) => l.replace(/^>\s?/, ''));
  return { type: m[1].toLowerCase(), title: m[2], body };
}

/** Re-serialise a callout back to markdown, prefixing every body line with `>`. */
export function serializeCallout(c: ParsedCallout): string {
  const head = `> [!${c.type}]${c.title.trim() ? ` ${c.title}` : ''}`;
  const body = c.body.map((l) => (l ? `> ${l}` : '>'));
  return [head, ...body].join('\n');
}

/** Body text as shown in the editor (no `>` prefixes). */
export function calloutBodyText(c: ParsedCallout): string {
  return c.body.join('\n');
}

/** Replace the body from the editor's plain text. */
export function withCalloutBody(c: ParsedCallout, text: string): ParsedCallout {
  return { ...c, body: text.split('\n') };
}
