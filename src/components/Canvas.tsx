import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ImagePlus,
  Layers,
  Link2,
  ListChecks,
  Maximize,
  Minus,
  Plus,
  Quote,
  RotateCcw,
  StickyNote,
  ZoomIn,
  ZoomOut,
  Map as MapIcon,
  Frame,
  Waypoints,
  X,
  GitBranch,
    FileCode2,
} from 'lucide-react';
import { useStore, getSettings } from '../store/store';
import type { Page, Tile, TileGroup, TileType } from '../lib/types';
import { GRID_SIZE, snapMove, snapResize, type Rect, type SnapGuide } from '../lib/snap';
import { clampPopoutOffset, layoutPopouts, popoutTabHeight, POPOUT_TAB_W, POPOUT_TUCK } from '../lib/popouts';
import { sortByLayer } from '../lib/layers';
import { TileView } from './TileView';
import { FlowchartEditor } from './FlowchartEditor';
import { parseFlowchartTile } from '../lib/flowchart';
import { EditorBarSlotContext } from './EditorBar';
import { usePlugins } from '../plugins/registry';
import { connectorGeometry, groupBounds, minimapToWorld, minimapView, viewportWorldRect, worldToMinimap, type Box } from '../lib/canvasExtras';

interface Props {
  page: Page;
}

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 1.6;

const ADD_MENU: { type: TileType; label: string; hint: string; icon: React.ReactNode }[] = [
  { type: 'note', label: 'Note', hint: 'Markdown note with wikilinks', icon: <StickyNote size={15} /> },
  { type: 'callout', label: 'Callout', hint: 'Highlighted key point', icon: <Quote size={15} /> },
  { type: 'flashcards', label: 'Flashcards', hint: 'Spaced-repetition cards', icon: <Layers size={15} /> },
  { type: 'checklist', label: 'Checklist', hint: 'To-do / exam checklist', icon: <ListChecks size={15} /> },
  { type: 'link', label: 'Link', hint: 'External reference', icon: <Link2 size={15} /> },
  { type: 'image', label: 'Image', hint: 'Diagram or photo', icon: <ImagePlus size={15} /> },
  { type: 'mcq', label: 'MCQs', hint: 'Clinical vignette questions', icon: <ListChecks size={15} /> },
  { type: 'occlusion', label: 'Labelled image', hint: 'Add labels or cover boxes to a picture', icon: <ImagePlus size={15} /> },
  { type: 'flowchart', label: 'Flowchart', hint: 'Pathways and mechanisms, with AI', icon: <GitBranch size={15} /> },
  { type: 'pdf', label: 'PDF reader', hint: 'Read a textbook PDF right on the canvas', icon: <FileCode2 size={15} /> },
];

type Interaction =
  | { kind: 'pan'; startX: number; startY: number; viewX: number; viewY: number }
  | { kind: 'move'; tileId: string; startX: number; startY: number; tileX: number; tileY: number; w: number; h: number; zoom: number; others: Rect[] }
  | { kind: 'resize'; tileId: string; startX: number; startY: number; tileX: number; tileY: number; w: number; h: number; zoom: number; others: Rect[] }
  | { kind: 'popout'; tileId: string; startX: number; startY: number; tabX: number; tabY: number; tabH: number; zoom: number; moved: boolean }
  | { kind: 'group'; groupId: string; startX: number; startY: number; zoom: number; moved: boolean; startTiles: Record<string, { x: number; y: number }> }
  | { kind: 'minimap'; startX: number; startY: number; viewX: number; viewY: number; scale: number; moved: boolean };

/** Minimap size in CSS pixels. */
const MINIMAP_W = 188;
const MINIMAP_H = 132;

/** Label shown on a collapsed popout tab. */
function popoutLabel(t: Tile): string {
  const label = t.popout?.label || t.title || t.label || t.caption || t.type;
  return label.length > 22 ? `${label.slice(0, 21).trimEnd()}…` : label;
}

export function Canvas({ page }: Props) {
  const selectedTileId = useStore((s) => s.selectedTileId);
  const editingTileId = useStore((s) => s.editingTileId);
  const selectTile = useStore((s) => s.selectTile);
  const setEditingTile = useStore((s) => s.setEditingTile);
  const moveTile = useStore((s) => s.moveTile);
  const resizeTile = useStore((s) => s.resizeTile);
  const setPageView = useStore((s) => s.setPageView);
  const addTile = useStore((s) => s.addTile);
  const updateTile = useStore((s) => s.updateTile);
  const removeTile = useStore((s) => s.removeTile);
  const plugins = usePlugins();
  const addMenu = [...ADD_MENU, ...plugins.tileTypes.map((pt) => ({ type: pt.type, label: pt.label, hint: pt.hint ?? 'Plugin tile', icon: pt.icon ?? <StickyNote size={15} /> }))];
  const setPopoutOpen = useStore((s) => s.setPopoutOpen);
  const attachPopout = useStore((s) => s.attachPopout);
  const detachPopout = useStore((s) => s.detachPopout);
  const unpopout = useStore((s) => s.unpopout);
  const connectFrom = useStore((s) => s.connectFrom);
  const setConnectFrom = useStore((s) => s.setConnectFrom);
  const addConnector = useStore((s) => s.addConnector);
  const removeConnector = useStore((s) => s.removeConnector);
  const updateConnector = useStore((s) => s.updateConnector);
  const updateGroup = useStore((s) => s.updateGroup);
  const removeGroup = useStore((s) => s.removeGroup);
  const pushToast = useStore((s) => s.pushToast);
  const canvasSettings = getSettings(useStore((s) => s.ws.settings)).canvas ?? {};
  const showMinimap = canvasSettings.minimap !== false;
  const showConnectors = canvasSettings.connectors !== false;
  const showGroups = canvasSettings.groups !== false;
  const [selectedConnector, setSelectedConnector] = useState<string | null>(null);
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [groupDraft, setGroupDraft] = useState('');
  const [minimapOpen, setMinimapOpen] = useState(true);
  const [minimapDragging, setMinimapDragging] = useState(false);
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });
  const [popoutDrag, setPopoutDrag] = useState<{ tileId: string; x: number; y: number; hostId: string | null; offset: number } | null>(null);
  const popoutDragRef = useRef(popoutDrag);
  popoutDragRef.current = popoutDrag;

  const wrapRef = useRef<HTMLDivElement>(null);
  const [barSlot, setBarSlot] = useState<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [editingZoom, setEditingZoom] = useState(false);
  const [zoomInput, setZoomInput] = useState('100');
  const [view, setView] = useState({ x: page.viewX, y: page.viewY });
  const [addOpen, setAddOpen] = useState(false);
  const [panning, setPanning] = useState(false);
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const interaction = useRef<Interaction | null>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pageIdRef = useRef(page.id);
  pageIdRef.current = page.id;

  // Reset the viewport when switching pages.
  useEffect(() => {
    setView({ x: page.viewX, y: page.viewY });
    setZoom(1);
    setAddOpen(false);
    setSelectedConnector(null);
    setEditingGroup(null);
    setConnectFrom(null);
    knownGroups.current = new Set((page.groups ?? []).map((g) => g.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.id]);

  // When a group is created, pan just enough to reveal its title bar if it
  // would otherwise sit above the visible canvas (e.g. grouping a tile at y=0).
  const knownGroups = useRef<Set<string>>(new Set());
  useEffect(() => {
    const ids = new Set((page.groups ?? []).map((g) => g.id));
    const added = [...ids].filter((id) => !knownGroups.current.has(id));
    knownGroups.current = ids;
    if (!added.length) return;
    const group = page.groups?.find((g) => g.id === added[0]);
    const box = group ? groupBounds(page.tiles, group) : null;
    if (!box) return;
    const screenTop = box.y * zoomRef.current + viewRef.current.y;
    if (screenTop < 10) setView((v) => ({ ...v, y: v.y + (10 - screenTop) }));
  }, [page.groups, page.tiles]);

  // Track the canvas size so the minimap knows which part of the world is visible.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setViewportSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Escape cancels arrow drawing or clears the connector selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const state = useStore.getState();
      if (state.connectFrom) {
        state.setConnectFrom(null);
        return;
      }
      setSelectedConnector(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Close the add menu on outside click.
  useEffect(() => {
    if (!addOpen) return;
    const onDown = (e: MouseEvent) => {
      if (addRef.current && !addRef.current.contains(e.target as Node)) setAddOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [addOpen]);

  const persistView = useCallback(
    (v: { x: number; y: number }) => {
      setPageView(pageIdRef.current, Math.round(v.x), Math.round(v.y));
    },
    [setPageView],
  );

  // ---- pointer interactions ----
  // Move/up are tracked on window so a drag keeps working when the pointer
  // leaves the canvas (e.g. over the right panel) or the tile re-renders.
  const onWindowMove = useCallback(
    (e: PointerEvent) => {
      const it = interaction.current;
      if (!it) return;
      if (it.kind === 'pan') {
        setView({ x: it.viewX + (e.clientX - it.startX), y: it.viewY + (e.clientY - it.startY) });
      } else if (it.kind === 'minimap') {
        // Dragging the minimap pans the canvas: the viewport rect follows the
        // pointer, so the world moves opposite to the drag (like grabbing the
        // viewport box). A press without movement is a click and keeps the
        // centred view set on pointer down.
        const dx = e.clientX - it.startX;
        const dy = e.clientY - it.startY;
        if (!it.moved && Math.hypot(dx, dy) < 3) return;
        it.moved = true;
        setView({ x: it.viewX - dx / it.scale, y: it.viewY - dy / it.scale });
      } else if (it.kind === 'move') {
        // Snap from the raw pointer position, not the already-snapped tile
        // position, so the tile never gets stuck on a guide.
        const raw = {
          x: it.tileX + (e.clientX - it.startX) / it.zoom,
          y: it.tileY + (e.clientY - it.startY) / it.zoom,
          w: it.w,
          h: it.h,
        };
        const snapped = snapMove(raw, it.others);
        moveTile(pageIdRef.current, it.tileId, snapped.x, snapped.y);
        setGuides(snapped.guides);
      } else if (it.kind === 'resize') {
        const raw = {
          x: it.tileX,
          y: it.tileY,
          w: it.w + (e.clientX - it.startX) / it.zoom,
          h: it.h + (e.clientY - it.startY) / it.zoom,
        };
        const snapped = snapResize(raw, it.others);
        resizeTile(pageIdRef.current, it.tileId, snapped.w, snapped.h);
        setGuides(snapped.guides);
      } else if (it.kind === 'group') {
        const dx = (e.clientX - it.startX) / it.zoom;
        const dy = (e.clientY - it.startY) / it.zoom;
        if (!it.moved && Math.hypot(dx, dy) < 3) return;
        it.moved = true;
        // Move the group's tiles by the total delta from the drag start.
        const state = useStore.getState();
        const pg = state.ws.pages.find((p) => p.id === pageIdRef.current);
        const grp = pg?.groups?.find((g) => g.id === it.groupId);
        if (!grp) return;
        const members = new Set(grp.tileIds);
        const startTiles = it.startTiles;
        for (const t of pg!.tiles) {
          if (!members.has(t.id)) continue;
          const s = startTiles[t.id];
          if (!s) continue;
          state.moveTile(pageIdRef.current, t.id, s.x + dx, s.y + dy);
        }
      } else if (it.kind === 'popout') {
        const dx = (e.clientX - it.startX) / it.zoom;
        const dy = (e.clientY - it.startY) / it.zoom;
        if (!it.moved && Math.hypot(dx, dy) < 4) return;
        it.moved = true;
        const x = it.tabX + dx;
        const y = it.tabY + dy;
        // Find the host whose side the tab is nearest to.
        const state = useStore.getState();
        const pg = state.ws.pages.find((p) => p.id === pageIdRef.current);
        let best: { hostId: string; offset: number; dist: number } | null = null;
        for (const t of pg?.tiles ?? []) {
          if (t.popout || t.id === it.tileId) continue;
          const right = t.x + t.w - POPOUT_TUCK;
          const left = t.x - POPOUT_TAB_W + POPOUT_TUCK;
          const dist = Math.min(Math.abs(x - right), Math.abs(x - left));
          if (dist > 56) continue;
          if (y + it.tabH < t.y - 24 || y > t.y + t.h + 24) continue;
          if (!best || dist < best.dist) best = { hostId: t.id, offset: clampPopoutOffset(t.h, it.tabH, y - t.y), dist };
        }
        setPopoutDrag({ tileId: it.tileId, x, y, hostId: best?.hostId ?? null, offset: best?.offset ?? 0 });
      }
    },
    [moveTile, resizeTile],
  );

  const onWindowUp = useCallback(() => {
    const it = interaction.current;
    if (!it) return;
    interaction.current = null;
    setGuides([]);
    window.removeEventListener('pointermove', onWindowMove);
    window.removeEventListener('pointerup', onWindowUp);
    window.removeEventListener('pointercancel', onWindowUp);
    if (it.kind === 'pan') {
      setPanning(false);
      persistView(viewRef.current);
    } else if (it.kind === 'minimap') {
      setMinimapDragging(false);
      persistView(viewRef.current);
    } else if (it.kind === 'popout') {
      const drag = popoutDragRef.current;
      setPopoutDrag(null);
      if (!it.moved || !drag) return;
      if (drag.hostId) {
        attachPopout(pageIdRef.current, it.tileId, drag.hostId, drag.offset);
      } else {
        // Dropped in open space: keep it as a standalone tab where it landed.
        detachPopout(pageIdRef.current, it.tileId, drag.x, drag.y);
      }
    }
  }, [onWindowMove, persistView, attachPopout, detachPopout]);

  const startTracking = () => {
    window.addEventListener('pointermove', onWindowMove);
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
  };

  const beginPan = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    const target = e.target as HTMLElement;
    if (target.closest('.tile')) return;
    if (target.closest('.flow-backdrop')) return;
    if (target.closest('.canvas-zoom') || target.closest('.canvas-empty-card') || target.closest('.canvas-add')) return;
    if (target.closest('.canvas-minimap') || target.closest('.tile-group-head') || target.closest('.tile-connector')) return;
    // Clicking empty canvas cancels arrow drawing and clears connector selection.
    if (connectFrom) setConnectFrom(null);
    if (selectedConnector) setSelectedConnector(null);
    // Dragging the canvas must never start a text selection: without this the
    // browser highlights text under the pointer and the next drag moves the
    // selection instead of panning.
    e.preventDefault();
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) sel.removeAllRanges();
    interaction.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, viewX: viewRef.current.x, viewY: viewRef.current.y };
    startTracking();
    setPanning(true);
    selectTile(null);
    setEditingTile(null);
  };

  const beginMove = (tile: Tile) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    // The drag handle on image-only tiles and the title button are meant to start a move.
    if (target.closest('button, input, textarea, a, .tile-resize') && !target.closest('.tile-bare-btn[title="Drag to move"], .tile-title-btn')) return;
    // While editing, the header is locked so text selection and clicks inside the
    // editor don't move the tile — except the dot in the corner, which is the
    // dedicated drag handle for moving a tile that is being edited.
    if (editingTileId === tile.id && !target.closest('.tile-dot')) return;
    const others = page.tiles.filter((t) => t.id !== tile.id).map((t) => ({ x: t.x, y: t.y, w: t.w, h: t.h }));
    interaction.current = { kind: 'move', tileId: tile.id, startX: e.clientX, startY: e.clientY, tileX: tile.x, tileY: tile.y, w: tile.w, h: tile.h, zoom: zoomRef.current, others };
    startTracking();
  };

  const beginResize = (tile: Tile) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const others = page.tiles.filter((t) => t.id !== tile.id).map((t) => ({ x: t.x, y: t.y, w: t.w, h: t.h }));
    interaction.current = { kind: 'resize', tileId: tile.id, startX: e.clientX, startY: e.clientY, tileX: tile.x, tileY: tile.y, w: tile.w, h: tile.h, zoom: zoomRef.current, others };
    startTracking();
  };

  /** Drag a group frame by its title bar: every member tile moves with it. */
  const beginGroupDrag = (group: TileGroup) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const startTiles: Record<string, { x: number; y: number }> = {};
    for (const t of page.tiles) if (group.tileIds.includes(t.id)) startTiles[t.id] = { x: t.x, y: t.y };
    interaction.current = { kind: 'group', groupId: group.id, startX: e.clientX, startY: e.clientY, zoom: zoomRef.current, moved: false, startTiles };
    startTracking();
  };

  // Stop tracking if the canvas unmounts mid-drag.
  useEffect(
    () => () => {
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
    },
    [onWindowMove, onWindowUp],
  );

  // ---- wheel: ctrl = zoom, otherwise pan ----
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        setZoom((z) => {
          const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z * (e.deltaY < 0 ? 1.08 : 0.92)));
          setView((v) => ({ x: px - ((px - v.x) * next) / z, y: py - ((py - v.y) * next) / z }));
          return next;
        });
      } else {
        e.preventDefault();
        setView((v) => ({ x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Persist pan position shortly after it settles.
  useEffect(() => {
    if (panning) return;
    const t = setTimeout(() => persistView(view), 400);
    return () => clearTimeout(t);
  }, [view, panning, persistView]);

  // ---- zoom helpers ----
  const zoomAtCenter = (factor: number) => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = rect.width / 2;
    const py = rect.height / 2;
    setZoom((z) => {
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z * factor));
      setView((v) => ({ x: px - ((px - v.x) * next) / z, y: py - ((py - v.y) * next) / z }));
      return next;
    });
  };

  /** Jump straight to a zoom level (clamped), keeping the viewport centre fixed. */
  const zoomTo = (target: number) => {
    const el = wrapRef.current;
    if (!el || !Number.isFinite(target)) return;
    const rect = el.getBoundingClientRect();
    const px = rect.width / 2;
    const py = rect.height / 2;
    setZoom((z) => {
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, target));
      setView((v) => ({ x: px - ((px - v.x) * next) / z, y: py - ((py - v.y) * next) / z }));
      return next;
    });
  };

  const commitZoomInput = () => {
    const raw = zoomInput.trim().replace(/%$/, '').trim();
    const pct = Number(raw);
    if (raw !== '' && Number.isFinite(pct) && pct > 0) zoomTo(pct / 100);
    setEditingZoom(false);
  };

  const fitToContent = () => {
    const el = wrapRef.current;
    if (!el || page.tiles.length === 0) return;
    const rect = el.getBoundingClientRect();
    const minX = Math.min(...page.tiles.map((t) => t.x));
    const minY = Math.min(...page.tiles.map((t) => t.y));
    const maxX = Math.max(...page.tiles.map((t) => t.x + t.w));
    const maxY = Math.max(...page.tiles.map((t) => t.y + t.h));
    const pad = 48;
    const z = Math.min(1.1, Math.max(MIN_ZOOM, Math.min((rect.width - pad * 2) / (maxX - minX), (rect.height - pad * 2) / (maxY - minY))));
    setZoom(z);
    setView({ x: (rect.width - (maxX - minX) * z) / 2 - minX * z, y: (rect.height - (maxY - minY) * z) / 2 - minY * z });
  };

  // ---- add tile at the centre of the viewport ----
  const handleAdd = (type: TileType) => {
    const el = wrapRef.current;
    let x = 40;
    let y = 40;
    if (el) {
      const rect = el.getBoundingClientRect();
      const cx = (rect.width / 2 - view.x) / zoom;
      const cy = (rect.height / 2 - view.y) / zoom;
      // Offset slightly so repeated additions don't stack exactly.
      const n = page.tiles.length;
      x = Math.round(cx - 170 + (n % 5) * 24);
      y = Math.round(cy - 110 + (n % 5) * 24);
    }
    const id = addTile(page.id, type, x, y);
    setAddOpen(false);
    if (type === 'note' || type === 'callout' || type === 'flowchart') setEditingTile(id);
  };

  // ---- keyboard shortcuts ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
      if (typing) return;
      const state = useStore.getState();
      if (!state.selectedTileId) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        state.removeTile(page.id, state.selectedTileId);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        state.setEditingTile(state.selectedTileId);
      } else if (e.key === 'Escape') {
        state.selectTile(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        state.duplicateTile(page.id, state.selectedTileId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [page.id]);

  const ordered = useMemo(() => sortByLayer(page.tiles), [page.tiles]);

  // Popout tabs: compute where each tab and its expanded panel sit.
  const popoutLayouts = useMemo(() => layoutPopouts(page.tiles, popoutLabel), [page.tiles]);
  const popoutById = useMemo(() => new Map(popoutLayouts.map((l) => [l.id, l])), [popoutLayouts]);

  // ---- groups, connectors and minimap ----
  const groups = showGroups ? (page.groups ?? []) : [];
  const groupBoxes = useMemo(
    () => groups.map((g) => ({ group: g, box: groupBounds(page.tiles, g) })).filter((x): x is { group: TileGroup; box: Box } => !!x.box),
    [groups, page.tiles],
  );
  const tileById = useMemo(() => new Map(page.tiles.map((t) => [t.id, t])), [page.tiles]);
  const connectors = showConnectors ? (page.connectors ?? []) : [];
  const connectorPaths = useMemo(
    () =>
      connectors
        .map((c) => {
          const from = tileById.get(c.from);
          const to = tileById.get(c.to);
          if (!from || !to) return null;
          return { connector: c, geo: connectorGeometry(from, to, c) };
        })
        .filter((x): x is { connector: (typeof connectors)[number]; geo: ReturnType<typeof connectorGeometry> } => !!x),
    [connectors, tileById],
  );
  const minimap = useMemo(() => {
    if (!showMinimap || !minimapOpen || viewportSize.w === 0) return null;
    const vp = viewportWorldRect(view, zoom, viewportSize.w, viewportSize.h);
    return minimapView(page.tiles, vp, MINIMAP_W, MINIMAP_H);
  }, [showMinimap, minimapOpen, page.tiles, view, zoom, viewportSize]);

  /**
   * Pressing the minimap starts a drag: the viewport box follows the pointer
   * (the canvas pans opposite to the drag). A press without movement is a
   * click and centres the viewport on that world point.
   */
  const onMinimapPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!minimap || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const p = minimapToWorld(minimap, e.clientX - rect.left, e.clientY - rect.top);
    // Where the viewport would be if this press were a click (centred on p).
    const clickView = { x: viewportSize.w / 2 - p.x * zoom, y: viewportSize.h / 2 - p.y * zoom };
    // If the press lands inside the viewport box, grab it and pan relative to
    // the current view; otherwise jump to the point first, then drag from there.
    const vp = viewportWorldRect(view, zoom, viewportSize.w, viewportSize.h);
    const inside = p.x >= vp.x && p.x <= vp.x + vp.w && p.y >= vp.y && p.y <= vp.y + vp.h;
    const base = inside ? view : clickView;
    if (!inside) setView(clickView);
    interaction.current = {
      kind: 'minimap',
      startX: e.clientX,
      startY: e.clientY,
      viewX: base.x,
      viewY: base.y,
      scale: minimap.scale * zoom,
      moved: false,
    };
    setMinimapDragging(true);
    startTracking();
  };

  /** Clicking a tile while drawing an arrow completes the connection. */
  const finishConnect = (targetId: string) => {
    if (!connectFrom) return;
    if (connectFrom === targetId) {
      setConnectFrom(null);
      return;
    }
    const id = addConnector(page.id, connectFrom, targetId);
    setConnectFrom(null);
    if (id) pushToast('Arrow added — click it to label or remove it');
  };

  const beginPopoutDrag = (tile: Tile) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const layout = popoutById.get(tile.id);
    if (!layout) return;
    interaction.current = {
      kind: 'popout',
      tileId: tile.id,
      startX: e.clientX,
      startY: e.clientY,
      tabX: layout.tab.x,
      tabY: layout.tab.y,
      tabH: layout.tab.h,
      zoom: zoomRef.current,
      moved: false,
    };
    startTracking();
  };

  const flowTile = editingTileId ? page.tiles.find((t) => t.id === editingTileId && t.type === 'flowchart') : undefined;
  const flowChart = useMemo(
    () => (flowTile ? parseFlowchartTile(flowTile.content, flowTile.id, flowTile.title) : null),
    [flowTile?.id, flowTile?.content, flowTile?.title],
  );

  const renderTile = (tile: Tile, i: number) => {
    const layout = popoutById.get(tile.id);
    const dragging = popoutDrag?.tileId === tile.id;
    const open = !!tile.popout?.open;
    // While dragging, the tab follows the pointer; its panel stays hidden.
    const placed: Tile = layout
      ? dragging && popoutDrag
        ? { ...tile, x: popoutDrag.x, y: popoutDrag.y, w: POPOUT_TAB_W, h: layout.tab.h }
        : open
          ? { ...tile, x: layout.panel.x, y: layout.panel.y, w: layout.panel.w, h: layout.panel.h }
          : { ...tile, x: layout.tab.x, y: layout.tab.y, w: POPOUT_TAB_W, h: layout.tab.h }
      : tile;
    return (
      <TileView
        key={tile.id}
        page={page}
        tile={placed}
        selected={selectedTileId === tile.id}
        editing={editingTileId === tile.id}
        zIndex={layout ? (open ? 60 : 40) + i : i + 1}
        layerIndex={i}
        layerCount={ordered.length}
        onSelect={() => selectTile(tile.id)}
        onStartEdit={() => setEditingTile(tile.id)}
        onStopEdit={() => setEditingTile(null)}
        onDragStart={layout ? (open ? () => {} : beginPopoutDrag(tile)) : beginMove(tile)}
        onResizeStart={beginResize(tile)}
        onTogglePopout={layout ? () => setPopoutOpen(page.id, tile.id, !open) : undefined}
        onPopoutDragStart={layout ? beginPopoutDrag(tile) : undefined}
        onUnpopout={
          layout
            ? () => {
                const x = layout.side === 'right' ? layout.tab.x + POPOUT_TAB_W + 8 : layout.tab.x - tile.w - 8;
                unpopout(page.id, tile.id, x, layout.tab.y);
              }
            : undefined
        }
        popoutDragging={dragging}
        connecting={connectFrom === tile.id}
        connectTarget={!!connectFrom && connectFrom !== tile.id}
        onConnectClick={() => finishConnect(tile.id)}
      />
    );
  };

  return (
    <EditorBarSlotContext.Provider value={barSlot}>
    <div
      ref={wrapRef}
      className={`canvas-wrap${panning ? ' panning' : ''}`}
      onPointerDown={beginPan}
      style={{
        // The dot grid lives in world space: it pans and zooms with the tiles so
        // snapped tiles line up with the dots.
        backgroundSize: `${GRID_SIZE * zoom}px ${GRID_SIZE * zoom}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
    >
      <div className="canvas-editor-bar" ref={setBarSlot} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} />
      <div className="canvas-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${zoom})` }}>
        {groupBoxes.map(({ group, box }) => (
          <div
            key={group.id}
            className={`tile-group${editingGroup === group.id ? ' editing' : ''}`}
            style={{ left: box.x, top: box.y, width: box.w, height: box.h, ...(group.color ? ({ '--group-color': group.color } as React.CSSProperties) : {}) }}
            data-group-id={group.id}
          >
            <div
              className="tile-group-head"
              onPointerDown={beginGroupDrag(group)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditingGroup(group.id);
                setGroupDraft(group.title);
              }}
              title="Drag to move the group · double-click to rename"
            >
              <Frame size={12} />
              {editingGroup === group.id ? (
                <input
                  className="tile-group-input"
                  autoFocus
                  value={groupDraft}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) => setGroupDraft(e.target.value)}
                  onBlur={() => {
                    updateGroup(page.id, group.id, { title: groupDraft.trim() || 'Group' });
                    setEditingGroup(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setEditingGroup(null);
                  }}
                />
              ) : (
                <span className="tile-group-title">{group.title}</span>
              )}
              <span className="tile-group-count">{group.tileIds.length}</span>
              <button
                type="button"
                className="tile-group-btn"
                title="Remove group (tiles stay)"
                aria-label="Remove group"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  removeGroup(page.id, group.id);
                }}
              >
                <X size={12} />
              </button>
            </div>
          </div>
        ))}
        {ordered.map((tile, i) => renderTile(tile, i))}
        {connectorPaths.length > 0 && (
          <svg className="tile-connectors" aria-hidden="true">
            <defs>
              <marker id="cn-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
              </marker>
            </defs>
            {connectorPaths.map(({ connector, geo }) => {
              const active = selectedConnector === connector.id;
              const color = connector.color ?? 'var(--accent)';
              return (
                <g key={connector.id} className={`tile-connector${active ? ' selected' : ''}`} style={{ color }}>
                  <path className="tile-connector-hit" d={geo.d} onPointerDown={(e) => { e.stopPropagation(); setSelectedConnector(active ? null : connector.id); }} />
                  <path className="tile-connector-line" d={geo.d} markerEnd="url(#cn-arrow)" />
                  {connector.label && (
                    <g transform={`translate(${geo.mid.x}, ${geo.mid.y})`} className="tile-connector-label" onPointerDown={(e) => { e.stopPropagation(); setSelectedConnector(connector.id); }}>
                      <rect x={-connector.label.length * 3.6 - 8} y={-11} width={connector.label.length * 7.2 + 16} height={22} rx={11} />
                      <text textAnchor="middle" dominantBaseline="central">{connector.label}</text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>
        )}
        {popoutDrag && popoutDrag.hostId && (() => {
          const host = page.tiles.find((t) => t.id === popoutDrag.hostId);
          if (!host) return null;
          return (
            <div
              className="popout-drop-hint"
              style={{ left: host.x + host.w - POPOUT_TUCK, top: host.y + popoutDrag.offset, width: POPOUT_TAB_W, height: popoutTabHeight(popoutLabel(page.tiles.find((t) => t.id === popoutDrag.tileId) ?? host)) }}
            />
          );
        })()}
        {guides.map((g, i) =>
          g.axis === 'x' ? (
            <div key={`gx${i}`} className="snap-guide snap-guide-x" style={{ left: g.pos, top: g.from - 12, height: g.to - g.from + 24 }} />
          ) : (
            <div key={`gy${i}`} className="snap-guide snap-guide-y" style={{ top: g.pos, left: g.from - 12, width: g.to - g.from + 24 }} />
          ),
        )}
      </div>

      {page.tiles.length === 0 && (
        <div className="canvas-empty">
          <div className="canvas-empty-card">
            <StickyNote size={28} color="var(--accent)" />
            <h2>This canvas is empty</h2>
            <p>Add a note, flashcards, a checklist or a diagram — then drag them anywhere. Use the Add tile button to drop a new tile.</p>
            <button className="btn btn-primary" onClick={() => handleAdd('note')}>
              <Plus size={14} /> Add a note tile
            </button>
          </div>
        </div>
      )}

      {connectFrom && (
        <div className="canvas-connect-banner" role="status">
          <Waypoints size={14} />
          <span>Click another tile to draw an arrow to it</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConnectFrom(null)}>
            Cancel
          </button>
        </div>
      )}

      {selectedConnector && (() => {
        const c = connectors.find((x) => x.id === selectedConnector);
        if (!c) return null;
        return (
          <div className="canvas-connector-bar" onPointerDown={(e) => e.stopPropagation()}>
            <Waypoints size={13} />
            <input
              className="canvas-connector-input"
              placeholder="Arrow label…"
              value={c.label ?? ''}
              onChange={(e) => updateConnector(page.id, c.id, { label: e.target.value || undefined })}
              aria-label="Arrow label"
            />
            <input
              type="color"
              className="canvas-connector-color"
              value={c.color ?? '#5b5bd6'}
              onChange={(e) => updateConnector(page.id, c.id, { color: e.target.value })}
              title="Arrow colour"
              aria-label="Arrow colour"
            />
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                removeConnector(page.id, c.id);
                setSelectedConnector(null);
              }}
              title="Remove this arrow"
            >
              <X size={12} /> Remove
            </button>
          </div>
        );
      })()}

      {showMinimap && (
        <div className={`canvas-minimap${minimapOpen ? ' open' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="canvas-minimap-toggle"
            onClick={() => setMinimapOpen((o) => !o)}
            title={minimapOpen ? 'Hide minimap' : 'Show minimap'}
            aria-label={minimapOpen ? 'Hide minimap' : 'Show minimap'}
            aria-expanded={minimapOpen}
          >
            <MapIcon size={13} />
          </button>
          {minimap && (
            <div
              className={`canvas-minimap-map${minimapDragging ? ' dragging' : ''}`}
              style={{ width: MINIMAP_W, height: MINIMAP_H }}
              onPointerDown={onMinimapPointerDown}
              title="Click to jump there, or drag to pan the canvas"
            >
              {page.tiles.map((t) => {
                const p = worldToMinimap(minimap, t.x, t.y);
                return (
                  <span
                    key={t.id}
                    className={`canvas-minimap-tile${t.id === selectedTileId ? ' selected' : ''}`}
                    style={{ left: p.x, top: p.y, width: Math.max(2, t.w * minimap.scale), height: Math.max(2, t.h * minimap.scale) }}
                  />
                );
              })}
              {(() => {
                const vp = viewportWorldRect(view, zoom, viewportSize.w, viewportSize.h);
                const p = worldToMinimap(minimap, vp.x, vp.y);
                return <span className="canvas-minimap-view" style={{ left: p.x, top: p.y, width: vp.w * minimap.scale, height: vp.h * minimap.scale }} />;
              })()}
            </div>
          )}
        </div>
      )}

      <div className="canvas-hint">
        <span>Drag canvas to pan</span>
        <span>·</span>
        <span>
          <kbd>Ctrl</kbd> + scroll to zoom
        </span>
        <span>·</span>
        <span>Double-click a tile to edit</span>
      </div>

      <div className="canvas-zoom">
        <button className="icon-btn" onClick={() => zoomAtCenter(0.9)} title="Zoom out">
          <ZoomOut size={15} />
        </button>
        {editingZoom ? (
          <input
            className="canvas-zoom-input"
            type="text"
            inputMode="numeric"
            aria-label="Zoom percentage"
            value={zoomInput}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setZoomInput(e.target.value)}
            onBlur={commitZoomInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitZoomInput();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditingZoom(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="canvas-zoom-value"
            title="Click to type a zoom level"
            aria-label={`Zoom ${Math.round(zoom * 100)}% — click to type a zoom level`}
            onClick={() => {
              setZoomInput(String(Math.round(zoom * 100)));
              setEditingZoom(true);
            }}
          >
            {Math.round(zoom * 100)}%
          </button>
        )}
        <button className="icon-btn" onClick={() => zoomAtCenter(1.1)} title="Zoom in">
          <ZoomIn size={15} />
        </button>
        <button className="icon-btn" onClick={fitToContent} title="Fit all tiles">
          <Maximize size={14} />
        </button>
        <button className="icon-btn" onClick={() => zoomTo(1)} title="Reset zoom to 100%" aria-label="Reset zoom to 100%">
          <RotateCcw size={14} />
        </button>
      </div>

      {flowTile && flowChart && (
        <FlowchartEditor
          pageId={page.id}
          chart={flowChart}
          onChange={(next) => updateTile(page.id, flowTile.id, { content: JSON.stringify(next), title: next.title ?? flowTile.title })}
          onClose={() => setEditingTile(null)}
          onDelete={() => {
            removeTile(page.id, flowTile.id);
            setEditingTile(null);
          }}
        />
      )}

      <div ref={addRef} className="canvas-add" style={{ position: 'absolute', right: 14, top: 14, zIndex: 3 }}>
        <button className="btn btn-primary" onClick={() => setAddOpen((o) => !o)} style={{ boxShadow: 'var(--shadow-md)' }}>
          <Plus size={15} /> Add tile
        </button>
        {addOpen && (
          <div
            style={{
              position: 'absolute',
              right: 0,
              top: 'calc(100% + 6px)',
              background: '#fff',
              border: '1px solid var(--border)',
              borderRadius: 12,
              boxShadow: 'var(--shadow-lg)',
              padding: 5,
              width: 250,
            }}
          >
            {addMenu.map((m) => (
              <button key={m.type} className="wl-option" onClick={() => handleAdd(m.type)} style={{ alignItems: 'flex-start', padding: '7px 8px' }}>
                <span style={{ marginTop: 2, color: 'var(--accent)' }}>{m.icon}</span>
                <span style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{m.label}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>{m.hint}</div>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
    </EditorBarSlotContext.Provider>
  );
}

export { Minus };
