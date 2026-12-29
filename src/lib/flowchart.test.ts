import { describe, expect, it } from 'vitest';
import {
  addFlowEdge,
  addFlowNode,
  autoLayout,
  edgeGeometry,
  emptyFlowchart,
  extractMermaid,
  flowchartFromMermaid,
  flowchartFromParsed,
  newFlowNode,
  nodeAnchor,
  nodeSize,
  parseFlowchartTile,
  parseMermaidFlow,
  removeFlowNode,
  toMermaid,
  updateFlowNode,
  wrapFlowText,
} from './flowchart';
import type { Flowchart } from './types';

const sample = (): Flowchart => ({
  id: 'f1',
  direction: 'TD',
  nodes: [
    { id: 'a', text: 'Decreased cardiac output', shape: 'terminator', x: 0, y: 0 },
    { id: 'b', text: 'RAAS activation', shape: 'process', x: 0, y: 100 },
    { id: 'c', text: 'Afterload increased?', shape: 'decision', x: 0, y: 200 },
  ],
  edges: [
    { id: 'e1', from: 'a', to: 'b' },
    { id: 'e2', from: 'b', to: 'c', label: 'Yes' },
  ],
});

describe('flowchart model', () => {
  it('wraps labels and sizes nodes by shape', () => {
    expect(wrapFlowText('Decreased cardiac output', 12)).toEqual(['Decreased', 'cardiac', 'output']);
    expect(wrapFlowText('a\nb')).toEqual(['a', 'b']);
    const process = nodeSize({ text: 'Short', shape: 'process' });
    const decision = nodeSize({ text: 'Short', shape: 'decision' });
    expect(decision.w).toBeGreaterThanOrEqual(150);
    expect(decision.h).toBeGreaterThan(process.h);
  });

  it('adds, updates and removes nodes and edges', () => {
    let chart = emptyFlowchart('f');
    const n1 = newFlowNode('process', 10, 20);
    const n2 = newFlowNode('decision', 100, 120);
    chart = addFlowNode(addFlowNode(chart, n1), n2);
    expect(chart.nodes).toHaveLength(2);
    chart = addFlowEdge(chart, n1.id, n2.id, { label: 'Yes' });
    expect(chart.edges).toHaveLength(1);
    // Duplicate and self edges are ignored.
    expect(addFlowEdge(chart, n1.id, n2.id).edges).toHaveLength(1);
    expect(addFlowEdge(chart, n1.id, n1.id).edges).toHaveLength(1);
    chart = updateFlowNode(chart, n1.id, { text: 'Renamed' });
    expect(chart.nodes[0].text).toBe('Renamed');
    chart = removeFlowNode(chart, n2.id);
    expect(chart.nodes).toHaveLength(1);
    expect(chart.edges).toHaveLength(0);
  });

  it('clips edges to node outlines', () => {
    const chart = sample();
    const geo = edgeGeometry(chart.nodes[0], chart.nodes[1]);
    // Starts at the bottom edge of the first node and ends at the top of the second.
    expect(geo.y1).toBeGreaterThan(chart.nodes[0].y);
    expect(geo.y2).toBeLessThan(chart.nodes[1].y + nodeSize(chart.nodes[1]).h);
    const anchor = nodeAnchor(chart.nodes[1], { x: 0, y: 0 });
    expect(anchor.y).toBe(chart.nodes[1].y);
  });

  it('auto-layouts roots first and pushes targets down a layer', () => {
    const chart = autoLayout(sample());
    const y = (id: string) => chart.nodes.find((n) => n.id === id)!.y;
    expect(y('a')).toBeLessThan(y('b'));
    expect(y('b')).toBeLessThan(y('c'));
  });
});

describe('mermaid round-trip', () => {
  it('serialises shapes, labels and dashed edges', () => {
    const md = toMermaid(sample());
    expect(md).toContain('flowchart TD');
    expect(md).toContain('N1(["Decreased cardiac output"])');
    expect(md).toContain('N2["RAAS activation"]');
    expect(md).toContain('N3{"Afterload increased?"}');
    expect(md).toContain('N2 -->|Yes| N3');
  });

  it('parses a chain with shapes and branch labels', () => {
    const parsed = parseMermaidFlow(`flowchart TD
  A[Decreased cardiac output] --> B[RAAS activation]
  B --> C{Afterload increased?}
  C -->|Yes| D[Vasoconstriction]
  C -->|No| E([Compensated])
  D -.-> F[/Monitor/]`);
    expect(parsed).not.toBeNull();
    expect(parsed!.direction).toBe('TD');
    expect(parsed!.nodes.map((n) => n.text)).toEqual(['Decreased cardiac output', 'RAAS activation', 'Afterload increased?', 'Vasoconstriction', 'Compensated', 'Monitor']);
    expect(parsed!.nodes.find((n) => n.text === 'Afterload increased?')!.shape).toBe('decision');
    expect(parsed!.nodes.find((n) => n.text === 'Compensated')!.shape).toBe('terminator');
    expect(parsed!.nodes.find((n) => n.text === 'Monitor')!.shape).toBe('data');
    expect(parsed!.edges).toHaveLength(5);
    expect(parsed!.edges.find((e) => e.label === 'Yes')).toMatchObject({ from: 'C', to: 'D' });
    expect(parsed!.edges.find((e) => e.dashed)).toMatchObject({ from: 'D', to: 'F' });
  });

  it('supports LR direction and semicolon-separated statements', () => {
    const parsed = parseMermaidFlow('graph LR; A[One] --> B[Two]; B --> C[Three]');
    expect(parsed!.direction).toBe('LR');
    expect(parsed!.nodes).toHaveLength(3);
    expect(parsed!.edges).toHaveLength(2);
  });

  it('returns null for non-flowchart source', () => {
    expect(parseMermaidFlow('sequenceDiagram\n A->>B: hi')).toBeNull();
    expect(parseMermaidFlow('')).toBeNull();
  });

  it('builds a laid-out editable flowchart from Mermaid', () => {
    const chart = flowchartFromMermaid('flowchart TD\n A[Start] --> B{OK?}\n B -->|Yes| C[Done]\n B -->|No| A', 'f1', 'Test')!;
    expect(chart.nodes).toHaveLength(3);
    expect(chart.edges).toHaveLength(3);
    expect(chart.title).toBe('Test');
    const start = chart.nodes.find((n) => n.text === 'Start')!;
    const done = chart.nodes.find((n) => n.text === 'Done')!;
    expect(start.y).toBeLessThan(done.y);
    // Round-trips back to Mermaid with the same structure.
    const again = flowchartFromMermaid(toMermaid(chart), 'f2')!;
    expect(again.nodes.map((n) => n.text).sort()).toEqual(['Done', 'OK?', 'Start']);
    expect(again.edges).toHaveLength(3);
  });

  it('extracts mermaid from a fenced AI reply', () => {
    expect(extractMermaid('Here:\n```mermaid\nflowchart TD\n A --> B\n```\nDone')).toBe('flowchart TD\n A --> B');
    expect(extractMermaid('flowchart LR\n A --> B')).toBe('flowchart LR\n A --> B');
  });

  it('flowchartFromParsed keeps labels and skips self loops', () => {
    const chart = flowchartFromParsed({ direction: 'TD', nodes: [{ id: 'A', text: 'A', shape: 'process' }, { id: 'B', text: 'B', shape: 'process' }], edges: [{ from: 'A', to: 'B', label: 'go' }, { from: 'A', to: 'A' }] }, 'f');
    expect(chart.edges).toHaveLength(1);
    expect(chart.edges[0].label).toBe('go');
  });

  it('parseFlowchartTile reads editor JSON, legacy Mermaid and empty content', () => {
    const chart = sample();
    const fromJson = parseFlowchartTile(JSON.stringify(chart), 'tile-1', 'Fallback');
    expect(fromJson.id).toBe('tile-1');
    expect(fromJson.nodes).toHaveLength(3);
    expect(fromJson.edges).toHaveLength(chart.edges.length);

    const fromMermaid = parseFlowchartTile('flowchart LR\n A[Start] --> B[End]', 'tile-2', 'Legacy');
    expect(fromMermaid.direction).toBe('LR');
    expect(fromMermaid.nodes.map((n) => n.text)).toEqual(['Start', 'End']);

    expect(parseFlowchartTile('', 'tile-3', 'Empty')).toEqual(emptyFlowchart('tile-3', 'Empty'));
    expect(parseFlowchartTile('{not json', 'tile-4').nodes).toEqual([]);
  });
});
