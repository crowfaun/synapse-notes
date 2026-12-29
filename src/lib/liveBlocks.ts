/**
 * Split a note into the blocks that the inline live-preview editor renders
 * one by one. Each line is its own block, except multi-line constructs
 * (fenced code, quotes/callouts, tables) which stay together.
 */
export interface LiveBlock {
  text: string;
  /** Start offset in the source (inclusive). */
  start: number;
  /** End offset in the source (exclusive). */
  end: number;
}

export function splitBlocks(source: string): LiveBlock[] {
  const lines = source.split('\n');
  const blocks: LiveBlock[] = [];
  let offset = 0;
  let i = 0;

  const push = (from: number, to: number) => {
    const text = lines.slice(from, to).join('\n');
    blocks.push({ text, start: offset, end: offset + text.length });
    offset += text.length + 1;
    i = to;
  };

  while (i < lines.length) {
    const line = lines[i];
    // columns block: <!-- synapse:columns --> … <!-- /synapse:columns -->
    if (/^<!--\s*synapse:columns(?:\s|\s*-->)/.test(line.trim())) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== '<!-- /synapse:columns -->') j++;
      if (j < lines.length) {
        push(i, j + 1);
        continue;
      }
    }
    // fenced code
    if (line.trim().startsWith('```')) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim().startsWith('```')) j++;
      push(i, Math.min(j + 1, lines.length));
      continue;
    }
    // quote / callout
    if (/^>\s?/.test(line)) {
      let j = i;
      while (j < lines.length && /^>\s?/.test(lines[j])) j++;
      push(i, j);
      continue;
    }
    // table (including its trailing `<!-- synapse:table … -->` metadata comment)
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      let j = i + 2;
      while (j < lines.length && lines[j].includes('|') && lines[j].trim()) j++;
      if (j < lines.length && /^\s*<!--\s*synapse:table\b/.test(lines[j])) j++;
      push(i, j);
      continue;
    }
    push(i, i + 1);
  }
  return blocks;
}
