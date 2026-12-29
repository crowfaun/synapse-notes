import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Download,
  GitBranch,
  LayoutGrid,
  Maximize,
  Minus,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { FlowShape, Flowchart, FlowEdge, FlowNode } from '../lib/types';
import {
  FLOW_COLORS,
  FLOW_SHAPES,
  addFlowEdge,
  addFlowNode,
  autoLayout,
  edgeGeometry,
  flowchartBounds,
  flowchartFromMermaid,
  generateFlowchart,
  newFlowNode,
  nodeSize,
  removeFlowEdge,
  removeFlowNode,
  toMermaid,
  updateFlowEdge,
  updateFlowNode,
  wrapFlowText,
} from '../lib/flowchart';
import { getSettings, useStore } from '../store/store';

interface Props {
  pageId: string;
  chart: Flowchart;
  /** Called with the updated chart whenever it changes. */
  onChange: (chart: Flowchart) => void;
  /** Called when the editor should close. */
  onClose: () => void;
  /** Called when the chart should be deleted. */
  onDelete: () => void;
}

type Drag =
  | { kind: 'node'; id: string; startX: number; startY: number; nodeX: number; nodeY: number }
  | { kind: 'pan'; startX: number; startY: number; viewX: number; viewY: number }
  | { kind: 'connect'; from: string; x: number; y: number };

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.8;

/** SVG path for a node's outline, centred on its box. */
function shapePath(shape: FlowShape, w: number, h: number): string {
  const hw = w / 2;
  const hh = h / 2;
  switch (shape) {
    case 'decision':
      return `M 0 ${-hh} L ${hw} 0 L 0 ${hh} L ${-hw} 0 Z`;
    case 'terminator':
      return `M ${-hw + hh} ${-hh} H ${hw - hh} A ${hh} ${hh} 0 0 1 ${hw - hh} ${hh} H ${-hw + hh} A ${hh} ${hh} 0 0 1 ${-hw + hh} ${-hh} Z`;
    case 'data':
      return `M ${-hw + 14} ${-hh} H ${hw} L ${hw - 14} ${hh} H ${-hw} Z`;
    case 'note':
      return `M ${-hw} ${-hh} H ${hw - 14} L ${hw} ${-hh + 14} V ${hh} H ${-hw} Z`;
    default:
      return `M ${-hw + 8} ${-hh} H ${hw - 8} Q ${hw} ${-hh} ${hw} ${-hh + 8} V ${hh - 8} Q ${hw} ${hh} ${hw - 8} ${hh} H ${-hw + 8} Q ${-hw} ${hh} ${-hw} ${hh - 8} V ${-hh + 8} Q ${-hw} ${-hh} ${-hw + 8} ${-hh} Z`;
  }
}

/**
 * Full flowchart editor: draw nodes and arrows on a pannable, zoomable canvas,
 * edit labels and shapes, auto-layout, generate with AI, and import/export
 * Mermaid. Opened from a flowchart tile or the page's flowchart list.
 */
export function FlowchartEditor({ pageId, chart, onChange, onClose, onDelete }: Props) {
  const ws = useStore((s) => s.ws);
  const pushToast = useStore((s) => s.pushToast);
  const ai = getSettings(ws.settings).ai;
  const page = ws.pages.find((p) => p.id === pageId);

  const [view, setView] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [editingNode, setEditingNode] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [labelDraft, setLabelDraft] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMermaid, setShowMermaid] = useState(false);
  const [mermaidDraft, setMermaidDraft] = useState('');
  const [mermaidError, setMermaidError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [connectMode, setConnectMode] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [pointerWorld, setPointerWorld] = useState<{ x: number; y: number } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [palettePos, setPalettePos] = useState<{ left: number; top: number } | null>(null);
  const paletteRef = useRef<HTMLDivElement>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const chartRef = useRef(chart);
  chartRef.current = chart;
  const viewRef = useRef(view);
  viewRef.current = view;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Close the palette on outside click.
  useEffect(() => {
    if (!paletteOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (paletteRef.current?.contains(t) || t.closest('.flow-palette')) return;
      setPaletteOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [paletteOpen]);

  // Escape closes the editor (or cancels the current mode first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (connectMode || connectFrom) {
        setConnectMode(false);
        setConnectFrom(null);
        return;
      }
      if (selectedNode || selectedEdge) {
        setSelectedNode(null);
        setSelectedEdge(null);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [connectMode, connectFrom, selectedNode, selectedEdge, onClose]);

  // Fit the chart into the stage on first open.
  const fit = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const b = flowchartBounds(chartRef.current, 60);
    const z = Math.min(1.2, Math.max(MIN_ZOOM, Math.min(rect.width / b.w, rect.height / b.h)));
    setZoom(z);
    setView({ x: (rect.width - b.w * z) / 2 - b.x * z, y: (rect.height - b.h * z) / 2 - b.y * z });
  }, []);
  useEffect(() => {
    const t = setTimeout(fit, 30);
    return () => clearTimeout(t);
  }, [fit]);

  const toWorld = (clientX: number, clientY: number) => {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: (clientX - rect.left - viewRef.current.x) / zoomRef.current, y: (clientY - rect.top - viewRef.current.y) / zoomRef.current };
  };

  const commit = (next: Flowchart) => onChange(next);

  // ---- pointer interactions ----
  const onWindowMove = useCallback((e: PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.kind === 'node') {
      const dx = (e.clientX - d.startX) / zoomRef.current;
      const dy = (e.clientY - d.startY) / zoomRef.current;
      const next = updateFlowNode(chartRef.current, d.id, { x: Math.round(d.nodeX + dx), y: Math.round(d.nodeY + dy) });
      onChange(next);
    } else if (d.kind === 'pan') {
      setView({ x: d.viewX + (e.clientX - d.startX), y: d.viewY + (e.clientY - d.startY) });
    } else if (d.kind === 'connect') {
      const rect = stageRef.current!.getBoundingClientRect();
      const p = { x: (e.clientX - rect.left - viewRef.current.x) / zoomRef.current, y: (e.clientY - rect.top - viewRef.current.y) / zoomRef.current };
      dragRef.current = { ...d, x: p.x, y: p.y };
      setPointerWorld(p);
    }
  }, [onChange]);

  const onWindowUp = useCallback((e: PointerEvent) => {
    const d = dragRef.current;
    dragRef.current = null;
    window.removeEventListener('pointermove', onWindowMove);
    window.removeEventListener('pointerup', onWindowUp);
    window.removeEventListener('pointercancel', onWindowUp);
    if (!d) return;
    if (d.kind === 'connect') {
      // Drop on a node to connect, otherwise cancel.
      const target = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('[data-flow-node]') as HTMLElement | null;
      const to = target?.dataset.flowNode;
      if (to && to !== d.from) {
        const next = addFlowEdge(chartRef.current, d.from, to);
        if (next !== chartRef.current) onChange(next);
      }
      setPointerWorld(null);
      setConnectFrom(null);
    }
  }, [onChange, onWindowMove]);

  const startTracking = () => {
    window.addEventListener('pointermove', onWindowMove);
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
  };

  const beginNodeDrag = (node: FlowNode) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (connectMode) {
      // In connect mode, clicking a node starts an arrow from it.
      setConnectFrom(node.id);
      const p = toWorld(e.clientX, e.clientY);
      dragRef.current = { kind: 'connect', from: node.id, x: p.x, y: p.y };
      setPointerWorld(p);
      startTracking();
      return;
    }
    setSelectedNode(node.id);
    setSelectedEdge(null);
    dragRef.current = { kind: 'node', id: node.id, startX: e.clientX, startY: e.clientY, nodeX: node.x, nodeY: node.y };
    startTracking();
  };

  const beginPan = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    const t = e.target as HTMLElement;
    if (t.closest('[data-flow-node]') || t.closest('.flow-edge-hit') || t.closest('.flow-toolbar') || t.closest('.flow-palette')) return;
    setSelectedNode(null);
    setSelectedEdge(null);
    setConnectFrom(null);
    dragRef.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, viewX: viewRef.current.x, viewY: viewRef.current.y };
    startTracking();
  };

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const rect = stageRef.current!.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      setZoom((z) => {
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z * (e.deltaY < 0 ? 1.08 : 0.92)));
        setView((v) => ({ x: px - ((px - v.x) * next) / z, y: py - ((py - v.y) * next) / z }));
        return next;
      });
    } else {
      setView((v) => ({ x: v.x - e.deltaX, y: v.y - e.deltaY }));
    }
  };

  // ---- editing actions ----
  const addNode = (shape: FlowShape) => {
    const el = stageRef.current;
    const rect = el?.getBoundingClientRect();
    const cx = rect ? (rect.width / 2 - view.x) / zoom : 0;
    const cy = rect ? (rect.height / 2 - view.y) / zoom : 0;
    const n = chart.nodes.length;
    const node = newFlowNode(shape, cx - 70 + (n % 4) * 26, cy - 24 + (n % 4) * 26);
    commit(addFlowNode(chart, node));
    setSelectedNode(node.id);
    setSelectedEdge(null);
    setPaletteOpen(false);
  };

  const startEditNode = (node: FlowNode) => {
    setEditingNode(node.id);
    setTextDraft(node.text);
  };
  const commitNodeText = () => {
    if (!editingNode) return;
    const text = textDraft.trim() || ' ';
    if (text !== chart.nodes.find((n) => n.id === editingNode)?.text) commit(updateFlowNode(chart, editingNode, { text }));
    setEditingNode(null);
  };

  const deleteNode = (id: string) => {
    commit(removeFlowNode(chart, id));
    setSelectedNode(null);
    setEditingNode(null);
  };

  const setNodeShape = (id: string, shape: FlowShape) => commit(updateFlowNode(chart, id, { shape }));
  const setNodeColor = (id: string, color: string | undefined) => commit(updateFlowNode(chart, id, { color }));

  const selectEdge = (edge: FlowEdge) => {
    setSelectedEdge(edge.id);
    setSelectedNode(null);
    setLabelDraft(edge.label ?? '');
  };
  const commitEdgeLabel = () => {
    if (!selectedEdge) return;
    const label = labelDraft.trim() || undefined;
    const edge = chart.edges.find((e) => e.id === selectedEdge);
    if (edge && edge.label !== label) commit(updateFlowEdge(chart, selectedEdge, { label }));
  };
  const toggleEdgeDashed = () => {
    if (!selectedEdge) return;
    const edge = chart.edges.find((e) => e.id === selectedEdge);
    if (edge) commit(updateFlowEdge(chart, selectedEdge, { dashed: !edge.dashed }));
  };
  const deleteEdge = (id: string) => {
    commit(removeFlowEdge(chart, id));
    setSelectedEdge(null);
  };

  const runLayout = () => {
    commit(autoLayout(chart));
    setTimeout(fit, 30);
  };

  const toggleDirection = () => {
    commit(autoLayout({ ...chart, direction: chart.direction === 'TD' ? 'LR' : 'TD' }));
    setTimeout(fit, 30);
  };

  const generate = async () => {
    const ask = prompt.trim();
    if (!ask) {
      setError('Describe the flowchart you want first.');
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setError(null);
    try {
      const main = page?.tiles.find((t) => t.id === 'main')?.content ?? '';
      const generated = await generateFlowchart(ai, ask, main, chart.id, chart.title, ctrl.signal);
      commit({ ...generated, id: chart.id, title: chart.title });
      setPrompt('');
      pushToast('Flowchart generated');
      setTimeout(fit, 30);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const openMermaid = () => {
    setMermaidDraft(toMermaid(chart));
    setMermaidError(null);
    setShowMermaid(true);
  };
  const applyMermaid = () => {
    const parsed = flowchartFromMermaid(mermaidDraft, chart.id, chart.title);
    if (!parsed) {
      setMermaidError('That doesn’t look like a Mermaid flowchart. Start with “flowchart TD” or “flowchart LR”.');
      return;
    }
    commit(parsed);
    setShowMermaid(false);
    setMermaidError(null);
    setTimeout(fit, 30);
  };
  const copyMermaid = async () => {
    try {
      await navigator.clipboard.writeText(toMermaid(chart));
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard may be unavailable; ignore.
    }
  };
  const downloadSvg = () => {
    const svg = stageRef.current?.querySelector('svg.flow-svg');
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    const b = flowchartBounds(chart, 24);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`);
    clone.setAttribute('width', String(Math.round(b.w)));
    clone.setAttribute('height', String(Math.round(b.h)));
    clone.style.transform = '';
    const blob = new Blob([clone.outerHTML], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(chart.title || 'flowchart').replace(/[^\w\- ]+/g, '').trim() || 'flowchart'}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const selected = chart.nodes.find((n) => n.id === selectedNode) ?? null;
  const selectedEdgeObj = chart.edges.find((e) => e.id === selectedEdge) ?? null;
  const nodeById = useMemo(() => new Map(chart.nodes.map((n) => [n.id, n])), [chart.nodes]);

  const connectLine = useMemo(() => {
    if (!connectFrom || !pointerWorld) return null;
    const from = nodeById.get(connectFrom);
    if (!from) return null;
    const { w, h } = nodeSize(from);
    return { x1: from.x + w / 2, y1: from.y + h / 2, x2: pointerWorld.x, y2: pointerWorld.y };
  }, [connectFrom, pointerWorld, nodeById]);

  return (
    <div className="flow-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flow-modal" role="dialog" aria-label={`Flowchart editor${chart.title ? `: ${chart.title}` : ''}`}>
        <div className="flow-head">
          <GitBranch size={17} color="var(--accent)" />
          <input
            className="flow-title-input"
            value={chart.title ?? ''}
            placeholder="Untitled flowchart"
            aria-label="Flowchart title"
            onChange={(e) => commit({ ...chart, title: e.target.value || undefined })}
          />
          <div className="flow-ai-row">
            <Sparkles size={14} className="flow-ai-icon" />
            <input
              className="flow-ai-input"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void generate();
                }
              }}
              placeholder="Describe a flowchart… e.g. “RAAS pathway in heart failure”"
              aria-label="Describe the flowchart to generate"
              disabled={busy}
            />
            {busy ? (
              <button type="button" className="btn btn-sm" onClick={() => abortRef.current?.abort()} title="Stop generating">
                <X size={13} /> Stop
              </button>
            ) : (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void generate()} disabled={!prompt.trim()} title="Generate with AI">
                <Wand2 size={13} /> Generate
              </button>
            )}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Close flowchart editor (Esc)" aria-label="Close flowchart editor">
            <X size={17} />
          </button>
        </div>
        {error && (
          <div className="flow-error" role="alert">
            {error}
          </div>
        )}

        <div className="flow-toolbar" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flow-tool-group" ref={paletteRef}>
            <button
              type="button"
              className={`btn btn-sm${paletteOpen ? ' active' : ''}`}
              onClick={(e) => {
                if (paletteOpen) {
                  setPaletteOpen(false);
                  return;
                }
                const r = e.currentTarget.getBoundingClientRect();
                setPalettePos({ left: r.left, top: r.bottom + 6 });
                setPaletteOpen(true);
              }}
              title="Add a node"
              aria-expanded={paletteOpen}
            >
              <Plus size={13} /> Add node
            </button>
            {paletteOpen && palettePos && createPortal(
              <div className="flow-palette" style={{ position: 'fixed', left: palettePos.left, top: palettePos.top }} onPointerDown={(e) => e.stopPropagation()}>
                {FLOW_SHAPES.map((s) => (
                  <button key={s.id} type="button" className="flow-palette-item" onClick={() => addNode(s.id)}>
                    <span className={`flow-palette-shape shape-${s.id}`} />
                    {s.label}
                  </button>
                ))}
              </div>,
              document.body,
            )}
          </div>
          <button
            type="button"
            className={`btn btn-sm${connectMode ? ' active' : ''}`}
            onClick={() => {
              setConnectMode((m) => !m);
              setConnectFrom(null);
            }}
            title="Connect two nodes: click this, then drag from one node to another"
            aria-pressed={connectMode}
          >
            <GitBranch size={13} /> Connect
          </button>
          <span className="flow-tool-sep" />
          <button type="button" className="btn btn-sm" onClick={runLayout} title="Arrange nodes automatically">
            <LayoutGrid size={13} /> Auto-layout
          </button>
          <button type="button" className="btn btn-sm" onClick={toggleDirection} title="Switch between top-down and left-right">
            <ArrowLeftRight size={13} /> {chart.direction === 'TD' ? 'Top-down' : 'Left-right'}
          </button>
          <span className="flow-tool-sep" />
          <button type="button" className="btn btn-sm" onClick={openMermaid} title="View or paste Mermaid source">
            <Copy size={13} /> Mermaid
          </button>
          <button type="button" className="btn btn-sm" onClick={downloadSvg} title="Download as SVG">
            <Download size={13} /> SVG
          </button>
          <span className="flow-tool-spacer" />
          <button type="button" className="icon-btn" onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z * 0.9))} title="Zoom out">
            <Minus size={15} />
          </button>
          <span className="flow-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" className="icon-btn" onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z * 1.1))} title="Zoom in">
            <Plus size={15} />
          </button>
          <button type="button" className="icon-btn" onClick={fit} title="Fit to view">
            <Maximize size={14} />
          </button>
        </div>

        <div
          ref={stageRef}
          className={`flow-stage${connectMode ? ' connecting' : ''}`}
          onPointerDown={beginPan}
          onWheel={onWheel}
          onDoubleClick={(e) => {
            const t = e.target as HTMLElement;
            if (t.closest('[data-flow-node]') || t.closest('.flow-inspector') || t.closest('.flow-edge-hit') || t.closest('.flow-edge-label')) return;
            const p = toWorld(e.clientX, e.clientY);
            const node = newFlowNode('process', p.x - 60, p.y - 22);
            commit(addFlowNode(chart, node));
            setSelectedNode(node.id);
            setEditingNode(node.id);
            setTextDraft(node.text);
          }}
        >
          <div className="flow-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${zoom})` }}>
            <svg className="flow-svg" width="1" height="1" overflow="visible">
              <defs>
                <marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
                </marker>
              </defs>
              {chart.edges.map((edge) => {
                const from = nodeById.get(edge.from);
                const to = nodeById.get(edge.to);
                if (!from || !to) return null;
                const geo = edgeGeometry(from, to);
                const active = selectedEdge === edge.id;
                return (
                  <g key={edge.id} className={`flow-edge${active ? ' selected' : ''}${edge.dashed ? ' dashed' : ''}`}>
                    <path className="flow-edge-hit" d={geo.d} onPointerDown={(e) => { e.stopPropagation(); selectEdge(edge); }} onClick={(e) => { e.stopPropagation(); selectEdge(edge); }} />
                    <path className="flow-edge-line" d={geo.d} markerEnd="url(#flow-arrow)" />
                    {edge.label && (
                      <g transform={`translate(${geo.mx}, ${geo.my})`} className="flow-edge-label" onPointerDown={(e) => { e.stopPropagation(); selectEdge(edge); }} onClick={(e) => { e.stopPropagation(); selectEdge(edge); }}>
                        <rect x={-edge.label.length * 3.6 - 8} y={-10} width={edge.label.length * 7.2 + 16} height={20} rx={10} />
                        <text textAnchor="middle" dominantBaseline="central">{edge.label}</text>
                      </g>
                    )}
                  </g>
                );
              })}
              {connectLine && <line className="flow-connect-line" x1={connectLine.x1} y1={connectLine.y1} x2={connectLine.x2} y2={connectLine.y2} />}
            </svg>
            {chart.nodes.map((node) => {
              const { w, h } = nodeSize(node);
              const lines = wrapFlowText(node.text);
              const isSelected = selectedNode === node.id;
              const isEditing = editingNode === node.id;
              const color = node.color ?? 'var(--accent)';
              return (
                <div
                  key={node.id}
                  data-flow-node={node.id}
                  className={`flow-node shape-${node.shape}${isSelected ? ' selected' : ''}${isEditing ? ' editing' : ''}${connectFrom === node.id ? ' connecting-from' : ''}`}
                  style={{ left: node.x, top: node.y, width: w, height: h, ['--flow-color' as string]: color }}
                  onPointerDown={beginNodeDrag(node)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startEditNode(node);
                  }}
                >
                  <svg className="flow-node-shape" width={w} height={h} viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`} aria-hidden="true">
                    <path d={shapePath(node.shape, w, h)} />
                  </svg>
                  {isEditing ? (
                    <textarea
                      className="flow-node-input"
                      autoFocus
                      value={textDraft}
                      onChange={(e) => setTextDraft(e.target.value)}
                      onPointerDown={(e) => e.stopPropagation()}
                      onBlur={commitNodeText}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          commitNodeText();
                        }
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setEditingNode(null);
                        }
                      }}
                      aria-label="Node text"
                    />
                  ) : (
                    <span className="flow-node-text">
                      {lines.map((l, i) => (
                        <React.Fragment key={i}>
                          {i > 0 && <br />}
                          {l || '\u00a0'}
                        </React.Fragment>
                      ))}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {chart.nodes.length === 0 && (
            <div className="flow-empty">
              <GitBranch size={26} />
              <strong>Empty flowchart</strong>
              <span>Double-click the canvas to add a node, use “Add node”, or describe it above and press Generate.</span>
            </div>
          )}

          {selected && !editingNode && (
            <div className="flow-inspector" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
              <div className="flow-inspector-title">Node</div>
              <input
                className="flow-inspector-input"
                value={selected.text}
                onChange={(e) => commit(updateFlowNode(chart, selected.id, { text: e.target.value }))}
                aria-label="Selected node text"
              />
              <div className="flow-inspector-row">
                {FLOW_SHAPES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`flow-shape-btn${selected.shape === s.id ? ' active' : ''}`}
                    title={s.label}
                    aria-label={s.label}
                    aria-pressed={selected.shape === s.id}
                    onClick={() => setNodeShape(selected.id, s.id)}
                  >
                    <span className={`flow-palette-shape shape-${s.id}`} />
                  </button>
                ))}
              </div>
              <div className="flow-inspector-row">
                {FLOW_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`flow-color-btn${selected.color === c ? ' active' : ''}`}
                    style={{ background: c }}
                    title={c}
                    aria-label={`Colour ${c}`}
                    onClick={() => setNodeColor(selected.id, selected.color === c ? undefined : c)}
                  />
                ))}
                <button type="button" className="btn btn-sm btn-ghost flow-del-btn" onClick={() => deleteNode(selected.id)} title="Delete node and its arrows">
                  <Trash2 size={12} /> Delete
                </button>
              </div>
            </div>
          )}

          {selectedEdgeObj && (
            <div className="flow-inspector" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
              <div className="flow-inspector-title">Arrow</div>
              <input
                className="flow-inspector-input"
                value={labelDraft}
                onChange={(e) => setLabelDraft(e.target.value)}
                onBlur={commitEdgeLabel}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                placeholder="Label, e.g. Yes / No"
                aria-label="Arrow label"
              />
              <div className="flow-inspector-row">
                <button type="button" className={`btn btn-sm${selectedEdgeObj.dashed ? ' active' : ''}`} onClick={toggleEdgeDashed} title="Toggle dashed line">
                  Dashed
                </button>
                <button type="button" className="btn btn-sm btn-ghost flow-del-btn" onClick={() => deleteEdge(selectedEdgeObj.id)} title="Delete arrow">
                  <Trash2 size={12} /> Delete
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flow-foot">
          <span className="flow-hint">
            {connectMode ? 'Drag from one node to another to connect them · Esc cancels' : 'Drag nodes to move · double-click a node to rename · double-click empty canvas to add · Ctrl+scroll to zoom'}
          </span>
          <button type="button" className="btn btn-sm btn-ghost flow-delete-chart" onClick={onDelete} title="Delete this flowchart">
            <Trash2 size={12} /> Delete flowchart
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
            <Check size={13} /> Done
          </button>
        </div>

        {showMermaid && (
          <div className="flow-mermaid-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setShowMermaid(false)}>
            <div className="flow-mermaid" role="dialog" aria-label="Mermaid source">
              <div className="flow-mermaid-head">
                <strong>Mermaid source</strong>
                <span className="flow-mermaid-hint">Edit and apply to rebuild the flowchart, or copy it into a note.</span>
                <button type="button" className="icon-btn" onClick={() => setShowMermaid(false)} title="Close" aria-label="Close Mermaid source">
                  <X size={15} />
                </button>
              </div>
              <textarea
                className="flow-mermaid-text"
                value={mermaidDraft}
                onChange={(e) => {
                  setMermaidDraft(e.target.value);
                  setMermaidError(null);
                }}
                spellCheck={false}
                aria-label="Mermaid source"
              />
              {mermaidError && <div className="flow-error">{mermaidError}</div>}
              <div className="flow-mermaid-actions">
                <button type="button" className="btn btn-sm" onClick={() => void copyMermaid()}>
                  {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}
                </button>
                <span style={{ flex: 1 }} />
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowMermaid(false)}>
                  Cancel
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={applyMermaid}>
                  Apply to flowchart
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** A small read-only preview of a flowchart, used on tiles and in lists. */
export function FlowchartPreview({ chart, className }: { chart: Flowchart; className?: string }) {
  const nodeById = useMemo(() => new Map(chart.nodes.map((n) => [n.id, n])), [chart.nodes]);
  const b = useMemo(() => flowchartBounds(chart, 20), [chart]);
  if (!chart.nodes.length) return null;
  return (
    <svg className={`flow-preview${className ? ` ${className}` : ''}`} viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`} role="img" aria-label={chart.title ?? 'Flowchart'}>
      <defs>
        <marker id="flow-preview-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--text-3)" />
        </marker>
      </defs>
      {chart.edges.map((edge) => {
        const from = nodeById.get(edge.from);
        const to = nodeById.get(edge.to);
        if (!from || !to) return null;
        const geo = edgeGeometry(from, to);
        return <path key={edge.id} d={geo.d} className="flow-preview-edge" markerEnd="url(#flow-preview-arrow)" />;
      })}
      {chart.nodes.map((node) => {
        const { w, h } = nodeSize(node);
        const lines = wrapFlowText(node.text);
        return (
          <g key={node.id} transform={`translate(${node.x + w / 2}, ${node.y + h / 2})`}>
            <path d={shapePath(node.shape, w, h)} className="flow-preview-node" style={node.color ? { stroke: node.color } : undefined} />
            <text className="flow-preview-text" textAnchor="middle" dominantBaseline="central">
              {lines.slice(0, 3).map((l, i) => (
                <tspan key={i} x={0} dy={i === 0 ? `${-(Math.min(lines.length, 3) - 1) * 0.55}em` : '1.1em'}>
                  {l}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

