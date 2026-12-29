/**
 * Flowcharts: the data model behind the flowchart editor.
 *
 * A flowchart is a list of nodes (with positions) and directed edges. It can
 * be serialised to Mermaid source (for export / notes) and parsed back from
 * Mermaid (so AI-generated diagrams and pasted Mermaid become editable nodes).
 */
import type { AiSettings, Flowchart, FlowEdge, FlowNode, FlowShape } from './types';
import { uid } from './id';
import { chat } from './ai';

export const FLOW_SHAPES: { id: FlowShape; label: string }[] = [
  { id: 'process', label: 'Process' },
  { id: 'decision', label: 'Decision' },
  { id: 'terminator', label: 'Start / end' },
  { id: 'data', label: 'Input / output' },
  { id: 'note', label: 'Note' },
];

export const FLOW_COLORS = ['#5b5bd6', '#0f9d8f', '#c47a12', '#d1436a', '#8b4fd8', '#5b6478'];

/** Maximum characters per wrapped line inside a node. */
export const FLOW_WRAP = 24;

/** Wrap a node label into lines of at most `max` characters, honouring explicit newlines. */
export function wrapFlowText(text: string, max = FLOW_WRAP): string[] {
  const out: string[] = [];
  for (const raw of text.split('\n')) {
    const words = raw.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push('');
      continue;
    }
    let line = '';
    for (const w of words) {
      if (!line) line = w;
      else if ((line + ' ' + w).length <= max) line += ' ' + w;
      else {
        out.push(line);
        line = w;
      }
    }
    out.push(line);
  }
  return out.length ? out : [''];
}

/** Size of a node box in flowchart world units. */
export function nodeSize(node: Pick<FlowNode, 'text' | 'shape'>): { w: number; h: number } {
  const lines = wrapFlowText(node.text);
  const longest = Math.max(...lines.map((l) => l.length), 3);
  const w = Math.min(240, Math.max(112, longest * 7.4 + 34));
  const h = Math.max(44, lines.length * 17 + 22);
  if (node.shape === 'decision') return { w: Math.max(w, 150), h: Math.max(h + 22, 76) };
  if (node.shape === 'terminator') return { w: w + 18, h };
  return { w, h };
}

/** Centre of a node box. */
export function nodeCenter(node: FlowNode): { x: number; y: number } {
  const { w, h } = nodeSize(node);
  return { x: node.x + w / 2, y: node.y + h / 2 };
}

/** Point on the node's outline in the direction of `toward`. */
export function nodeAnchor(node: FlowNode, toward: { x: number; y: number }): { x: number; y: number } {
  const { w, h } = nodeSize(node);
  const cx = node.x + w / 2;
  const cy = node.y + h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const hw = w / 2;
  const hh = h / 2;
  let t: number;
  if (node.shape === 'decision') {
    t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  } else {
    const tx = dx === 0 ? Infinity : hw / Math.abs(dx);
    const ty = dy === 0 ? Infinity : hh / Math.abs(dy);
    t = Math.min(tx, ty);
  }
  return { x: cx + dx * t, y: cy + dy * t };
}

export interface FlowEdgeGeometry {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Midpoint for the edge label. */
  mx: number;
  my: number;
  d: string;
}

/** Straight arrow between two nodes, clipped to their outlines. */
export function edgeGeometry(from: FlowNode, to: FlowNode): FlowEdgeGeometry {
  const fc = nodeCenter(from);
  const tc = nodeCenter(to);
  const a = nodeAnchor(from, tc);
  const b = nodeAnchor(to, fc);
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: `M ${a.x} ${a.y} L ${b.x} ${b.y}` };
}

export interface FlowBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bounding box of every node, with padding. */
export function flowchartBounds(chart: Flowchart, pad = 36): FlowBounds {
  if (!chart.nodes.length) return { x: 0, y: 0, w: 400, h: 260 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of chart.nodes) {
    const { w, h } = nodeSize(n);
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + w);
    maxY = Math.max(maxY, n.y + h);
  }
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

export function emptyFlowchart(id: string, title?: string): Flowchart {
  return { id, title, direction: 'TD', nodes: [], edges: [] };
}

/**
 * Read a flowchart tile's content. Accepts the JSON form written by the editor,
 * or plain Mermaid source (e.g. from an older Mermaid tile or a pasted snippet).
 */
export function parseFlowchartTile(content: string | undefined, id: string, title?: string): Flowchart {
  const raw = (content ?? '').trim();
  if (!raw) return emptyFlowchart(id, title);
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Partial<Flowchart>;
      if (Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) {
        return {
          id,
          title: parsed.title ?? title,
          direction: parsed.direction === 'LR' ? 'LR' : 'TD',
          nodes: parsed.nodes,
          edges: parsed.edges,
        };
      }
    } catch {
      // Fall through to Mermaid parsing.
    }
  }
  return flowchartFromMermaid(raw, id, title) ?? emptyFlowchart(id, title);
}

export function newFlowNode(shape: FlowShape, x: number, y: number, text?: string): FlowNode {
  const defaults: Record<FlowShape, string> = {
    process: 'New step',
    decision: 'Decision?',
    terminator: 'Start',
    data: 'Input',
    note: 'Note',
  };
  return { id: uid('fn-'), text: text ?? defaults[shape], shape, x: Math.round(x), y: Math.round(y) };
}

export function addFlowNode(chart: Flowchart, node: FlowNode): Flowchart {
  return { ...chart, nodes: [...chart.nodes, node] };
}

export function updateFlowNode(chart: Flowchart, id: string, patch: Partial<Omit<FlowNode, 'id'>>): Flowchart {
  return { ...chart, nodes: chart.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) };
}

/** Remove a node and every edge attached to it. */
export function removeFlowNode(chart: Flowchart, id: string): Flowchart {
  return { ...chart, nodes: chart.nodes.filter((n) => n.id !== id), edges: chart.edges.filter((e) => e.from !== id && e.to !== id) };
}

/** Add an edge. Self-loops and duplicate edges are ignored. */
export function addFlowEdge(chart: Flowchart, from: string, to: string, opts: { label?: string; dashed?: boolean } = {}): Flowchart {
  if (from === to) return chart;
  if (!chart.nodes.some((n) => n.id === from) || !chart.nodes.some((n) => n.id === to)) return chart;
  if (chart.edges.some((e) => e.from === from && e.to === to)) return chart;
  const edge: FlowEdge = { id: uid('fe-'), from, to, ...(opts.label ? { label: opts.label } : {}), ...(opts.dashed ? { dashed: true } : {}) };
  return { ...chart, edges: [...chart.edges, edge] };
}

export function updateFlowEdge(chart: Flowchart, id: string, patch: Partial<Omit<FlowEdge, 'id' | 'from' | 'to'>>): Flowchart {
  return { ...chart, edges: chart.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
}

export function removeFlowEdge(chart: Flowchart, id: string): Flowchart {
  return { ...chart, edges: chart.edges.filter((e) => e.id !== id) };
}

/**
 * Layered auto-layout: roots (no incoming edges) sit in the first layer, each
 * edge pushes its target one layer further down. Works for both directions.
 */
export function autoLayout(chart: Flowchart): Flowchart {
  const nodes = chart.nodes;
  if (!nodes.length) return chart;
  const incoming = new Map<string, number>();
  for (const n of nodes) incoming.set(n.id, 0);
  for (const e of chart.edges) if (incoming.has(e.to)) incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
  const adj = new Map<string, string[]>();
  for (const e of chart.edges) {
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from)!.push(e.to);
  }
  const layer = new Map<string, number>();
  const queue: string[] = nodes.filter((n) => (incoming.get(n.id) ?? 0) === 0).map((n) => n.id);
  if (!queue.length) queue.push(nodes[0].id);
  for (const id of queue) layer.set(id, 0);
  let guard = 0;
  while (queue.length && guard++ < 10000) {
    const id = queue.shift()!;
    const l = layer.get(id) ?? 0;
    for (const next of adj.get(id) ?? []) {
      if (!layer.has(next)) {
        layer.set(next, l + 1);
        queue.push(next);
      }
    }
  }
  for (const n of nodes) if (!layer.has(n.id)) layer.set(n.id, 0);

  const byLayer = new Map<number, FlowNode[]>();
  for (const n of nodes) {
    const l = layer.get(n.id) ?? 0;
    if (!byLayer.has(l)) byLayer.set(l, []);
    byLayer.get(l)!.push(n);
  }
  const layers = [...byLayer.entries()].sort((a, b) => a[0] - b[0]);
  const GAP_MAIN = 58;
  const GAP_CROSS = 34;
  const pos = new Map<string, { x: number; y: number }>();

  if (chart.direction === 'TD') {
    let y = 0;
    for (const [, list] of layers) {
      const sizes = list.map((n) => nodeSize(n));
      const total = sizes.reduce((a, s) => a + s.w, 0) + GAP_CROSS * (list.length - 1);
      const rowH = Math.max(...sizes.map((s) => s.h));
      let x = -total / 2;
      list.forEach((n, i) => {
        pos.set(n.id, { x: Math.round(x), y: Math.round(y + (rowH - sizes[i].h) / 2) });
        x += sizes[i].w + GAP_CROSS;
      });
      y += rowH + GAP_MAIN;
    }
  } else {
    let x = 0;
    for (const [, list] of layers) {
      const sizes = list.map((n) => nodeSize(n));
      const total = sizes.reduce((a, s) => a + s.h, 0) + GAP_CROSS * (list.length - 1);
      const colW = Math.max(...sizes.map((s) => s.w));
      let y = -total / 2;
      list.forEach((n, i) => {
        pos.set(n.id, { x: Math.round(x + (colW - sizes[i].w) / 2), y: Math.round(y) });
        y += sizes[i].h + GAP_CROSS;
      });
      x += colW + GAP_MAIN;
    }
  }
  return { ...chart, nodes: nodes.map((n) => ({ ...n, ...(pos.get(n.id) ?? {}) })) };
}

/** Mermaid-safe node id for a flowchart node. */
function mermaidId(index: number): string {
  return `N${index + 1}`;
}

function escapeMermaidLabel(text: string): string {
  return text.replace(/"/g, "'").replace(/\n/g, '<br/>');
}

/** Serialise a flowchart to Mermaid `flowchart` source. */
export function toMermaid(chart: Flowchart): string {
  const ids = new Map<string, string>();
  chart.nodes.forEach((n, i) => ids.set(n.id, mermaidId(i)));
  const lines: string[] = [`flowchart ${chart.direction}`];
  for (const n of chart.nodes) {
    const id = ids.get(n.id)!;
    const label = escapeMermaidLabel(n.text || ' ');
    switch (n.shape) {
      case 'decision':
        lines.push(`  ${id}{"${label}"}`);
        break;
      case 'terminator':
        lines.push(`  ${id}(["${label}"])`);
        break;
      case 'data':
        lines.push(`  ${id}[/"${label}"/]`);
        break;
      case 'note':
        lines.push(`  ${id}>"${label}"]`);
        break;
      default:
        lines.push(`  ${id}["${label}"]`);
    }
  }
  for (const e of chart.edges) {
    const from = ids.get(e.from);
    const to = ids.get(e.to);
    if (!from || !to) continue;
    const arrow = e.dashed ? '-.->' : '-->';
    const label = e.label?.trim();
    lines.push(label ? `  ${from} ${arrow}|${escapeMermaidLabel(label)}| ${to}` : `  ${from} ${arrow} ${to}`);
  }
  return lines.join('\n');
}

export interface ParsedFlow {
  direction: 'TD' | 'LR';
  nodes: { id: string; text: string; shape: FlowShape }[];
  edges: { from: string; to: string; label?: string; dashed?: boolean }[];
}

function cleanLabel(raw: string): string {
  return raw
    .replace(/^"|"$/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

/** Parse one Mermaid statement (a chain like `A[Start] --> B{OK?} -->|Yes| C[Done]`). */
function parseStatement(stmt: string, nodes: Map<string, ParsedFlow['nodes'][number]>, edges: ParsedFlow['edges']): void {
  let i = 0;
  const n = stmt.length;
  const skipWs = () => {
    while (i < n && /\s/.test(stmt[i])) i++;
  };
  const readId = (): string | null => {
    const m = /^[A-Za-z0-9_]+/.exec(stmt.slice(i));
    if (!m) return null;
    i += m[0].length;
    return m[0];
  };
  const readShape = (): { text: string; shape: FlowShape } | null => {
    skipWs();
    const rest = stmt.slice(i);
    const patterns: [RegExp, FlowShape][] = [
      [/^\(\[([\s\S]*?)\]\)/, 'terminator'],
      [/^\[\/([\s\S]*?)\/\]/, 'data'],
      [/^\[\\?([\s\S]*?)\\\]/, 'data'],
      [/^\["([\s\S]*?)"\]/, 'process'],
      [/^\[([\s\S]*?)\]/, 'process'],
      [/^\{([\s\S]*?)\}/, 'decision'],
      [/^\(([\s\S]*?)\)/, 'process'],
      [/^>([\s\S]*?)\]/, 'note'],
    ];
    for (const [re, shape] of patterns) {
      const m = re.exec(rest);
      if (m) {
        i += m[0].length;
        return { text: cleanLabel(m[1]), shape };
      }
    }
    return null;
  };
  const readEdge = (): { label?: string; dashed?: boolean } | null => {
    skipWs();
    const rest = stmt.slice(i);
    let m = /^(-->|---|-.->|==>|--x|--o)\s*\|([^|]*)\|/.exec(rest);
    if (m) {
      i += m[0].length;
      return { label: cleanLabel(m[2]), dashed: m[1].startsWith('-.') };
    }
    m = /^--\s+([^->][\s\S]*?)\s+-->/.exec(rest);
    if (m) {
      i += m[0].length;
      return { label: cleanLabel(m[1]) };
    }
    m = /^-\.\s*([\s\S]*?)\s*\.->/.exec(rest);
    if (m) {
      i += m[0].length;
      return { label: cleanLabel(m[1]), dashed: true };
    }
    m = /^==\s*([\s\S]*?)\s*==>/.exec(rest);
    if (m) {
      i += m[0].length;
      return { label: cleanLabel(m[1]) };
    }
    m = /^(-->|---|-.->|==>|--x|--o)/.exec(rest);
    if (m) {
      i += m[0].length;
      return { dashed: m[1].startsWith('-.') };
    }
    return null;
  };

  let prev: string | null = null;
  let pending: { label?: string; dashed?: boolean } | null = null;
  let guard = 0;
  while (i < n && guard++ < 500) {
    skipWs();
    if (i >= n) break;
    const id = readId();
    if (!id) {
      i++;
      continue;
    }
    const shape = readShape();
    const existing = nodes.get(id);
    if (existing) {
      if (shape && shape.text) {
        existing.text = shape.text;
        existing.shape = shape.shape;
      }
    } else {
      nodes.set(id, { id, text: shape?.text || id, shape: shape?.shape ?? 'process' });
    }
    if (prev && pending) edges.push({ from: prev, to: id, ...(pending.label ? { label: pending.label } : {}), ...(pending.dashed ? { dashed: true } : {}) });
    pending = readEdge();
    prev = pending ? id : null;
  }
}

/** Parse Mermaid `flowchart` / `graph` source into nodes and edges. Returns null when it isn't a flowchart. */
export function parseMermaidFlow(source: string): ParsedFlow | null {
  const lines = source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%'));
  if (!lines.length) return null;
  const head = /^(flowchart|graph)\s+(TD|TB|LR|RL|BT)?/i.exec(lines[0]);
  if (!head) return null;
  const direction: 'TD' | 'LR' = /LR|RL/i.test(head[2] ?? '') ? 'LR' : 'TD';
  const nodes = new Map<string, ParsedFlow['nodes'][number]>();
  const edges: ParsedFlow['edges'] = [];
  // Statements may share the header line (`graph LR; A --> B`) or be separated by semicolons.
  const rest = lines[0].slice(head[0].length).replace(/^;/, '');
  const statements = [rest, ...lines.slice(1)]
    .join('\n')
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const stmt of statements) {
    if (/^(subgraph|end|classDef|class|style|linkStyle|click|direction)\b/.test(stmt)) continue;
    parseStatement(stmt, nodes, edges);
  }
  return { direction, nodes: [...nodes.values()], edges };
}

/** Turn parsed Mermaid into a laid-out flowchart. */
export function flowchartFromParsed(parsed: ParsedFlow, id: string, title?: string): Flowchart {
  const idMap = new Map<string, string>();
  const nodes: FlowNode[] = parsed.nodes.map((n) => {
    const nid = uid('fn-');
    idMap.set(n.id, nid);
    return { id: nid, text: n.text, shape: n.shape, x: 0, y: 0 };
  });
  const edges: FlowEdge[] = [];
  for (const e of parsed.edges) {
    const from = idMap.get(e.from);
    const to = idMap.get(e.to);
    if (!from || !to || from === to) continue;
    if (edges.some((x) => x.from === from && x.to === to)) continue;
    edges.push({ id: uid('fe-'), from, to, ...(e.label ? { label: e.label } : {}), ...(e.dashed ? { dashed: true } : {}) });
  }
  return autoLayout({ id, title, direction: parsed.direction, nodes, edges });
}

/** Parse Mermaid source straight into a laid-out flowchart, or null when it isn't a flowchart. */
export function flowchartFromMermaid(source: string, id: string, title?: string): Flowchart | null {
  const parsed = parseMermaidFlow(source);
  if (!parsed || !parsed.nodes.length) return null;
  return flowchartFromParsed(parsed, id, title);
}

const FLOW_PROMPT = `You are a Mermaid.js flowchart generator for medical study notes.
Return ONLY valid Mermaid source (no markdown fences, no prose).
Rules:
- Start with "flowchart TD" (or "flowchart LR" for wide pathways).
- Use node shapes: [step] for processes, {question?} for decisions, ([Start]) / ([End]) for terminators, [/input/] for inputs/outputs.
- Label decision branches with -->|Yes| and -->|No|.
- Keep node labels short (under 6 words) and wrap labels containing punctuation in double quotes.
- Do not use HTML tags, clickable links, subgraphs or styling directives.`;

/** Pull the first mermaid code fence out of a model reply, or strip fences from the whole reply. */
export function extractMermaid(reply: string): string {
  const fence = /```(?:mermaid)?\s*\n([\s\S]*?)```/i.exec(reply);
  if (fence) return fence[1].trim();
  return reply
    .replace(/^```(?:mermaid)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

/** Ask the configured AI provider for a flowchart and turn the reply into editable nodes. */
export async function generateFlowchart(ai: AiSettings, prompt: string, context: string, id: string, title?: string, signal?: AbortSignal): Promise<Flowchart> {
  const user = context.trim() ? `Flowchart request: ${prompt}\n\nUse this note as context:\n${context.slice(0, 6000)}` : `Flowchart request: ${prompt}`;
  const reply = await chat(
    ai,
    [
      { role: 'system', content: FLOW_PROMPT },
      { role: 'user', content: user },
    ],
    signal,
  );
  const source = extractMermaid(reply);
  if (!source) throw new Error('The model returned an empty diagram.');
  const chart = flowchartFromMermaid(source, id, title);
  if (!chart) throw new Error('The model did not return a flowchart. Try rephrasing the request.');
  return chart;
}
