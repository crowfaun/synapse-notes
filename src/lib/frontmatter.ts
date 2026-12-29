/**
 * Structured frontmatter: parse the raw YAML lines stored on pages/tiles into
 * editable properties (key, type, value) and serialise them back.
 */
export type PropertyType = 'text' | 'list' | 'number' | 'checkbox' | 'date';

export interface Property {
  key: string;
  type: PropertyType;
  /** text/date/number: the raw string; list: comma-separated items; checkbox: 'true' | 'false'. */
  value: string;
}

/** Common Obsidian-style property names offered as suggestions. */
export const PROPERTY_SUGGESTIONS: { key: string; type: PropertyType }[] = [
  { key: 'aliases', type: 'list' },
  { key: 'cssclasses', type: 'list' },
  { key: 'tags', type: 'list' },
  { key: 'exam', type: 'text' },
  { key: 'lecture', type: 'text' },
  { key: 'source', type: 'text' },
  { key: 'high-yield', type: 'checkbox' },
  { key: 'reviewed', type: 'checkbox' },
  { key: 'difficulty', type: 'number' },
  { key: 'date', type: 'date' },
];

function unquote(raw: string): string {
  const v = raw.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    try {
      return v.startsWith('"') ? String(JSON.parse(v)) : v.slice(1, -1);
    } catch {
      return v.slice(1, -1);
    }
  }
  return v;
}

function parseList(raw: string): string[] {
  const v = raw.trim();
  if (v.startsWith('[') && v.endsWith(']')) {
    return v
      .slice(1, -1)
      .split(',')
      .map((s) => unquote(s))
      .filter(Boolean);
  }
  return v ? [unquote(v)] : [];
}

/** Parse raw frontmatter lines into properties. */
export function parseProperties(raw: string | undefined): Property[] {
  if (!raw) return [];
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const props: Property[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1];
    const rest = m[2].trim();
    // Block list: `key:` followed by `- item` lines.
    if (!rest) {
      const items: string[] = [];
      let j = i + 1;
      while (j < lines.length && /^\s*-\s+/.test(lines[j])) {
        items.push(unquote(lines[j].replace(/^\s*-\s+/, '')));
        j++;
      }
      if (items.length) {
        props.push({ key, type: 'list', value: items.join(', ') });
        i = j - 1;
        continue;
      }
      props.push({ key, type: 'text', value: '' });
      continue;
    }
    if (rest.startsWith('[') && rest.endsWith(']')) {
      props.push({ key, type: 'list', value: parseList(rest).join(', ') });
    } else if (/^(true|false)$/i.test(rest)) {
      props.push({ key, type: 'checkbox', value: rest.toLowerCase() });
    } else if (/^-?\d+(\.\d+)?$/.test(rest)) {
      props.push({ key, type: 'number', value: rest });
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(rest)) {
      props.push({ key, type: 'date', value: rest });
    } else {
      props.push({ key, type: 'text', value: unquote(rest) });
    }
  }
  return props;
}

function quoteIfNeeded(value: string): string {
  const v = value.trim();
  if (!v) return '""';
  if (/^[A-Za-z0-9_][\w .\-/]*$/.test(v) && !/^(true|false|null)$/i.test(v) && !/^-?\d+(\.\d+)?$/.test(v)) return v;
  return JSON.stringify(v);
}

/** Serialise properties back to YAML lines. */
export function serializeProperties(props: Property[]): string {
  const lines: string[] = [];
  for (const p of props) {
    const key = p.key.trim();
    if (!key) continue;
    switch (p.type) {
      case 'list': {
        const items = p.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        lines.push(`${key}: [${items.map((s) => (/^[A-Za-z0-9_][\w .\-/]*$/.test(s) ? s : JSON.stringify(s))).join(', ')}]`);
        break;
      }
      case 'checkbox':
        lines.push(`${key}: ${p.value === 'true' ? 'true' : 'false'}`);
        break;
      case 'number':
        lines.push(`${key}: ${p.value.trim() === '' ? '0' : p.value.trim()}`);
        break;
      case 'date':
        lines.push(`${key}: ${p.value.trim()}`);
        break;
      default:
        lines.push(`${key}: ${quoteIfNeeded(p.value)}`);
    }
  }
  return lines.join('\n');
}

/** Infer the best editor type for a newly typed key. */
export function inferType(key: string): PropertyType {
  const hit = PROPERTY_SUGGESTIONS.find((s) => s.key.toLowerCase() === key.trim().toLowerCase());
  return hit?.type ?? 'text';
}
