import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Network, Tag, X } from 'lucide-react';
import { useStore } from '../store/store';
import { tagColor, tagSettingsOf, tagStyle } from '../lib/tags';
import { buildGraph } from '../lib/graph';
import type { GraphNode } from '../lib/types';

interface SimNode extends GraphNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

const ACCENT_COLORS: Record<string, string> = {
  indigo: '#5b5bd6',
  teal: '#0f9d8f',
  amber: '#c47a12',
  rose: '#d1436a',
  violet: '#8b4fd8',
  slate: '#5b6478',
};
const FALLBACK_COLORS = ['#5b5bd6', '#0f9d8f', '#c47a12', '#d1436a', '#8b4fd8', '#5b6478', '#2f7fd6', '#1f9d55'];

const WIDTH = 1000;
const HEIGHT = 640;

export function GraphView() {
  const ws = useStore((s) => s.ws);
  const openPage = useStore((s) => s.openPage);
  const openPageByTitle = useStore((s) => s.openPageByTitle);
  const setGraphOpen = useStore((s) => s.setGraphOpen);
  const [showTags, setShowTags] = useState(true);
  const tagSettings = tagSettingsOf(useStore((s) => s.ws.settings));

  const { nodes: rawNodes, edges } = useMemo(() => buildGraph(ws.pages, { includeTags: showTags }), [ws.pages, showTags]);

  // Colour pages by their folder's chosen accent; folders without one get a stable fallback.
  const folderColor = useMemo(() => {
    const map = new Map<string, string>();
    ws.folders.forEach((f, i) => {
      map.set(f.id, (f.color && ACCENT_COLORS[f.color]) || FALLBACK_COLORS[i % FALLBACK_COLORS.length]);
    });
    return map;
  }, [ws.folders]);
  const colorOf = (n: GraphNode) => {
    if (n.kind === 'tag') return tagColor(tagSettings, n.id.replace(/^tag:/, ''));
    if (n.missing) return '#d1436a';
    return (n.folderId && folderColor.get(n.folderId)) || '#5b5bd6';
  };
  const legend = useMemo(() => {
    const seen = new Map<string, string>();
    for (const n of rawNodes) {
      if (n.kind !== 'page' || !n.folderId) continue;
      const f = ws.folders.find((x) => x.id === n.folderId);
      if (f && !seen.has(f.id)) seen.set(f.id, f.name);
    }
    return [...seen.entries()].map(([id, name]) => ({ id, name, color: folderColor.get(id) ?? '#5b5bd6' }));
  }, [rawNodes, ws.folders, folderColor]);
  const tagCount = useMemo(() => rawNodes.filter((n) => n.kind === 'tag').length, [rawNodes]);

  const [nodes, setNodes] = useState<SimNode[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [panning, setPanning] = useState<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const nodesRef = useRef<SimNode[]>([]);
  const alphaRef = useRef(1);
  const rafRef = useRef(0);
  const dragRef = useRef<{ id: string; moved: boolean } | null>(null);

  // Initialise positions on a circle, then run a small force simulation.
  useEffect(() => {
    const n = rawNodes.length;
    const initial: SimNode[] = rawNodes.map((node, i) => {
      const angle = (i / Math.max(1, n)) * Math.PI * 2;
      const radius = 150 + (i % 3) * 60;
      return {
        ...node,
        x: WIDTH / 2 + Math.cos(angle) * radius,
        y: HEIGHT / 2 + Math.sin(angle) * radius,
        vx: 0,
        vy: 0,
        r: 7 + Math.min(9, node.degree * 1.6),
      };
    });
    nodesRef.current = initial;
    setNodes(initial);
    alphaRef.current = 1;

    const edgeList = edges.map((e) => ({ s: e.source, t: e.target }));
    const tick = () => {
      const ns = nodesRef.current;
      const alpha = alphaRef.current;
      if (alpha < 0.01) return;
      const byId = new Map(ns.map((x) => [x.id, x]));
      // repulsion
      for (let i = 0; i < ns.length; i++) {
        for (let j = i + 1; j < ns.length; j++) {
          const a = ns[i];
          const b = ns[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let d2 = dx * dx + dy * dy;
          if (d2 < 1) {
            dx = Math.random() - 0.5;
            dy = Math.random() - 0.5;
            d2 = 1;
          }
          const d = Math.sqrt(d2);
          const force = (2600 * alpha) / d2;
          const fx = (dx / d) * force;
          const fy = (dy / d) * force;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }
      // springs
      for (const e of edgeList) {
        const a = byId.get(e.s);
        const b = byId.get(e.t);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const target = 130;
        const force = (d - target) * 0.012 * alpha;
        const fx = (dx / d) * force;
        const fy = (dy / d) * force;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
      // centering + integrate
      for (const n of ns) {
        n.vx += (WIDTH / 2 - n.x) * 0.0025 * alpha;
        n.vy += (HEIGHT / 2 - n.y) * 0.0025 * alpha;
        if (dragRef.current?.id === n.id) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        n.vx *= 0.82;
        n.vy *= 0.82;
        n.x += n.vx;
        n.y += n.vy;
        n.x = Math.max(40, Math.min(WIDTH - 40, n.x));
        n.y = Math.max(30, Math.min(HEIGHT - 30, n.y));
      }
      alphaRef.current = alpha * 0.985;
      setNodes([...ns]);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [rawNodes, edges]);

  // Escape closes the overlay.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGraphOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setGraphOpen]);

  const toSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * WIDTH;
    const sy = ((clientY - rect.top) / rect.height) * HEIGHT;
    return { x: (sx - view.x) / view.k, y: (sy - view.y) / view.k };
  };

  const onNodeDown = (id: string) => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    dragRef.current = { id, moved: false };
    alphaRef.current = Math.max(alphaRef.current, 0.3);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (dragRef.current) {
      const p = toSvg(e.clientX, e.clientY);
      const n = nodesRef.current.find((x) => x.id === dragRef.current!.id);
      if (n) {
        n.x = p.x;
        n.y = p.y;
        dragRef.current.moved = true;
        setNodes([...nodesRef.current]);
      }
      return;
    }
    if (panning) {
      setView((v) => ({ ...v, x: panning.vx + (e.clientX - panning.x), y: panning.vy + (e.clientY - panning.y) }));
    }
  };

  const onPointerUp = () => {
    if (dragRef.current) {
      const { id, moved } = dragRef.current;
      dragRef.current = null;
      if (!moved) {
        const node = rawNodes.find((n) => n.id === id);
        if (node && node.kind !== 'tag') {
          if (node.missing) openPageByTitle(node.title);
          else openPage(node.id);
          setGraphOpen(false);
        }
      }
    }
    setPanning(null);
  };

  const neighbours = useMemo(() => {
    if (!hover) return null;
    const set = new Set<string>([hover]);
    for (const e of edges) {
      if (e.source === hover) set.add(e.target);
      if (e.target === hover) set.add(e.source);
    }
    return set;
  }, [hover, edges]);

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selectedNode = selected ? rawNodes.find((n) => n.id === selected) : null;
  const selectedLinks = useMemo(() => {
    if (!selected) return [];
    return edges
      .filter((e) => e.source === selected || e.target === selected)
      .map((e) => (e.source === selected ? e.target : e.source))
      .map((id) => rawNodes.find((n) => n.id === id))
      .filter((n): n is GraphNode => !!n);
  }, [selected, edges, rawNodes]);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setGraphOpen(false)}>
      <div className="graph-modal">
        <div className="graph-head">
          <Network size={18} color="var(--accent)" />
          <div>
            <h2>Link graph</h2>
            <div className="sub">
              {rawNodes.filter((n) => n.kind === 'page').length} pages · {edges.filter((e) => !e.target.startsWith('tag:')).length} links · {rawNodes.filter((n) => n.missing).length} unresolved
              {showTags ? ` · ${tagCount} tag${tagCount === 1 ? '' : 's'}` : ''}
            </div>
          </div>
          <div className="spacer" />
          <button className={`btn btn-sm${showTags ? ' active' : ''}`} onClick={() => setShowTags((v) => !v)} title="Show tag hubs linked to the pages that carry them" aria-pressed={showTags}>
            <Tag size={13} /> Tags
          </button>
          <button className="btn btn-sm" onClick={() => setView({ x: 0, y: 0, k: 1 })} title="Reset view">
            <Maximize2 size={13} /> Reset view
          </button>
          <button className="icon-btn" onClick={() => setGraphOpen(false)} title="Close graph">
            <X size={18} />
          </button>
        </div>
        <div className="graph-body">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={(e) => {
              setPanning({ x: e.clientX, y: e.clientY, vx: view.x, vy: view.y });
              setSelected(null);
            }}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerUp}
            onWheel={(e) => {
              const factor = e.deltaY < 0 ? 1.1 : 0.9;
              setView((v) => ({ ...v, k: Math.min(2.5, Math.max(0.5, v.k * factor)) }));
            }}
          >
            <g transform={`translate(${view.x}, ${view.y}) scale(${view.k})`}>
              {edges.map((e, i) => {
                const a = nodeById.get(e.source);
                const b = nodeById.get(e.target);
                if (!a || !b) return null;
                const dim = neighbours && !(neighbours.has(e.source) && neighbours.has(e.target));
                const hot = hover === e.source || hover === e.target;
                return (
                  <line
                    key={i}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={hot ? '#5b5bd6' : '#b9c0d6'}
                    strokeWidth={hot ? 2 : 1.2}
                    strokeOpacity={dim ? 0.12 : 0.75}
                    strokeDasharray={b.missing || a.missing ? '4 4' : undefined}
                  />
                );
              })}
              {nodes.map((n) => {
                const dim = neighbours && !neighbours.has(n.id);
                const color = colorOf(n);
                const isHot = hover === n.id || selected === n.id;
                const isTag = n.kind === 'tag';
                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x}, ${n.y})`}
                    opacity={dim ? 0.22 : 1}
                    style={{ cursor: isTag ? 'default' : 'pointer' }}
                    onPointerDown={onNodeDown(n.id)}
                    onPointerEnter={() => setHover(n.id)}
                    onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelected(n.id);
                    }}
                  >
                    {isHot && <circle r={n.r + 6} fill={color} opacity={0.18} />}
                    {isTag ? (
                      <rect x={-n.r} y={-n.r} width={n.r * 2} height={n.r * 2} rx={3} fill={color} stroke="#fff" strokeWidth={2} />
                    ) : (
                      <circle r={n.r} fill={n.missing ? '#fff' : color} stroke={n.missing ? color : '#fff'} strokeWidth={n.missing ? 2 : 2.5} strokeDasharray={n.missing ? '3 2' : undefined} />
                    )}
                    <text className={`graph-node-label${n.missing ? ' missing' : ''}${isTag ? ' tag' : ''}`} textAnchor="middle" y={n.r + 14}>
                      {n.title.length > 26 ? n.title.slice(0, 25) + '…' : n.title}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          {selectedNode && (
            <div
              style={{
                position: 'absolute',
                right: 14,
                top: 14,
                width: 240,
                background: '#fff',
                border: '1px solid var(--border)',
                borderRadius: 12,
                boxShadow: 'var(--shadow-md)',
                padding: '12px 14px',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 2 }}>{selectedNode.title}</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 8 }}>
                {selectedNode.kind === 'tag'
                  ? `Tag on ${selectedLinks.length} page${selectedLinks.length === 1 ? '' : 's'}`
                  : selectedNode.missing
                    ? 'Unresolved link — no page yet'
                    : `${selectedNode.degree} connection${selectedNode.degree === 1 ? '' : 's'}`}
              </div>
              {selectedNode.kind === 'page' && (selectedNode.tags?.length ?? 0) > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                  {selectedNode.tags!.map((t) => (
                    <span key={t} className="tag tag-colored" style={{ ...tagStyle(tagColor(tagSettings, t)), fontSize: 11 }}>
                      #{t}
                    </span>
                  ))}
                </div>
              )}
              {selectedLinks.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 10 }}>
                  {selectedLinks.map((l) => (
                    <button key={l.id} className={`outgoing-chip${l.missing ? ' missing' : ''}`} style={{ margin: 0 }} onClick={() => setSelected(l.id)}>
                      {l.title}
                    </button>
                  ))}
                </div>
              )}
              {selectedNode.kind !== 'tag' && (
                <button
                  className="btn btn-primary btn-sm"
                  style={{ width: '100%' }}
                  onClick={() => {
                    if (selectedNode.missing) openPageByTitle(selectedNode.title);
                    else openPage(selectedNode.id);
                    setGraphOpen(false);
                  }}
                >
                  {selectedNode.missing ? 'Create this page' : 'Open page'}
                </button>
              )}
            </div>
          )}

          <div className="graph-legend">
            {legend.map((l) => (
              <span key={l.id}>
                <i style={{ background: l.color }} /> {l.name}
              </span>
            ))}
            {showTags && (
              <span>
                <i style={{ background: 'var(--teal)', borderRadius: 2 }} /> Tag
              </span>
            )}
            <span>
              <i style={{ background: '#fff', border: '1.5px dashed #d1436a' }} /> Unresolved
            </span>
          </div>
          <div className="graph-tip">Drag nodes · scroll to zoom · click a node to open</div>
        </div>
      </div>
    </div>
  );
}
