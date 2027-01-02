import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  ExternalLink,
  ImagePlus,
  Link2,
  ListChecks,
  Pencil,
  Plus,
  Quote,
  StickyNote,
  Trash2,
  X,
  Layers,
  Clock,
  CheckCircle2,
  Tag,
  FileCode2,
  Palette,
  ChevronDown,
  Sparkles,
  PanelRightOpen,
  PanelRightClose,
  PanelLeftOpen,
  PanelLeftClose,
  GripVertical,
  ChevronsUp,
  ChevronsDown,
  ArrowUp,
  ArrowDown,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  MoreHorizontal,
  Waypoints,
  Frame,
  Braces,
  ScanEye,
  GitBranch,
  ZoomIn,
  ZoomOut,
  MoveDiagonal,
} from 'lucide-react';
import { IMAGE_HANDLE_SIZE, MAX_IMAGE_SCALE, MIN_IMAGE_SCALE, imageAlignOf, imageHandlePoint, normalizeImageScale, scaleFromDrag, stepImageScale } from '../lib/imageTile';
import { imageAlignments, setImageAlign, type ImageAlign } from '../lib/align';
import type { Accent, Flashcard, OcclusionRect, OcclusionStyle, Page, Tile, TileStyle, TileStylePreset } from '../lib/types';
import { applyPresetPatch, describePreset, presetFromTile, removePreset, upsertPreset } from '../lib/tileStyles';
import { POPOUT_TAB_W, popoutTabHeight } from '../lib/popouts';
import { useStore, getSettings } from '../store/store';
import { MarkdownView } from '../lib/markdown';
import { termsForPage } from '../lib/glossary';
import { useGlossaryHover } from '../store/glossaryHover';
import { citationRenderProps } from '../lib/citations';
import { PdfViewer } from './PdfViewer';
import type { PdfAnchor } from '../lib/types';
import { WikiLinkTextarea, clipboardImage } from './WikiLinkTextarea';
import { EditorBarPortal } from './EditorBar';
import { TagInput } from './TagInput';
import { tagColor, tagSettingsOf, tagStyle } from '../lib/tags';
import { LiveEditor } from './LiveEditor';
import { FrontmatterEditor } from './FrontmatterEditor';
import { parseProperties } from '../lib/frontmatter';
import { clozeNumbers, renderClozeQuestion } from '../lib/cloze';
import { generateStudySet, type GeneratedStudySet } from '../lib/ai';
import { findAttachment } from '../lib/attachments';
import { describeInterval, isDue } from '../lib/srs';
import { buildOcclusionCards, isLabelRect, rectStyle } from '../lib/occlusion';
import { OcclusionPicture } from './OcclusionPicture';
import { uid } from '../lib/id';
import { usePlugins } from '../plugins/registry';
import { resolveEmbed as resolveBlockEmbed } from '../lib/blockrefs';
import { FlowchartPreview } from './FlowchartEditor';
import { parseFlowchartTile } from '../lib/flowchart';

interface Props {
  page: Page;
  tile: Tile;
  selected: boolean;
  editing: boolean;
  zIndex: number;
  /** Position in the page's back-to-front stack (0 = back). */
  layerIndex?: number;
  /** Total number of tiles in the stack. */
  layerCount?: number;
  onSelect: () => void;
  onStartEdit: () => void;
  onStopEdit: () => void;
  onDragStart: (e: React.PointerEvent) => void;
  onResizeStart: (e: React.PointerEvent) => void;
  /** Popout tabs: toggle the expanded panel. */
  onTogglePopout?: () => void;
  /** Popout tabs: drag the tab to re-clip it onto another tile or move it freely. */
  onPopoutDragStart?: (e: React.PointerEvent) => void;
  /** Popout tabs: turn the tab back into a normal tile. */
  onUnpopout?: () => void;
  /** Popout tabs: true while this tab is being dragged. */
  popoutDragging?: boolean;
  /** True while an arrow is being drawn from this tile. */
  connecting?: boolean;
  /** True when this tile is a valid target for the arrow being drawn. */
  connectTarget?: boolean;
  /** Called when the tile is clicked while drawing an arrow. */
  onConnectClick?: () => void;
}

const TILE_META: Record<Tile['type'], { label: string; icon: React.ReactNode; dot: string }> = {
  note: { label: 'Note', icon: <StickyNote size={14} />, dot: 'indigo' },
  callout: { label: 'Callout', icon: <Quote size={14} />, dot: 'amber' },
  flashcards: { label: 'Flashcards', icon: <Layers size={14} />, dot: 'violet' },
  checklist: { label: 'Checklist', icon: <ListChecks size={14} />, dot: 'teal' },
  link: { label: 'Link', icon: <Link2 size={14} />, dot: 'slate' },
  image: { label: 'Image', icon: <ImagePlus size={14} />, dot: 'rose' },
  mcq: { label: 'MCQs', icon: <ListChecks size={14} />, dot: 'amber' },
  occlusion: { label: 'Labelled image', icon: <ImagePlus size={14} />, dot: 'teal' },
  flowchart: { label: 'Flowchart', icon: <GitBranch size={14} />, dot: 'teal' },
  pdf: { label: 'PDF', icon: <FileCode2 size={14} />, dot: 'rose' },
};

const TONES: Accent[] = ['indigo', 'teal', 'amber', 'rose', 'violet', 'slate'];

const TINTS = ['#e0e7ff', '#cffafe', '#dcfce7', '#fef3c7', '#ffe4e6', '#f3e8ff', '#e2e8f0'];

const STYLE_OPTIONS: { id: TileStyle; label: string }[] = [
  { id: 'glass', label: 'Glass' },
  { id: 'paper', label: 'Paper' },
  { id: 'outline', label: 'Outline' },
  { id: 'tinted', label: 'Tinted' },
];

const ALIGN_OPTIONS: { id: NonNullable<Tile['textAlign']>; label: string; icon: React.ReactNode }[] = [
  { id: 'left', label: 'Align left', icon: <AlignLeft size={14} /> },
  { id: 'center', label: 'Align centre', icon: <AlignCenter size={14} /> },
  { id: 'right', label: 'Align right', icon: <AlignRight size={14} /> },
  { id: 'justify', label: 'Justify', icon: <AlignJustify size={14} /> },
];

function StyleRow({ label, value, onChange }: { label: string; value: TileStyle; onChange: (v: TileStyle) => void }) {
  return (
    <div className="tile-style-row">
      <span className="tile-style-row-label">{label}</span>
      <div className="tile-style-seg">
        {STYLE_OPTIONS.map((o) => (
          <button key={o.id} type="button" className={`tile-style-seg-btn${value === o.id ? ' active' : ''}`} onClick={() => onChange(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function TileView({ page, tile, selected, editing, zIndex, layerIndex, layerCount, onSelect, onStartEdit, onStopEdit, onDragStart, onResizeStart, onTogglePopout, onPopoutDragStart, onUnpopout, popoutDragging, connecting, connectTarget, onConnectClick }: Props) {
  const updateTile = useStore((s) => s.updateTile);
  const removeTile = useStore((s) => s.removeTile);
  const duplicateTile = useStore((s) => s.duplicateTile);
  const bringToFront = useStore((s) => s.bringToFront);
  const makePopout = useStore((s) => s.makePopout);
  const openPageByTitle = useStore((s) => s.openPageByTitle);
  const pages = useStore((s) => s.ws.pages);
  const cards = useStore((s) => s.ws.cards);
  const addCard = useStore((s) => s.addCard);
  const updateCard = useStore((s) => s.updateCard);
  const deleteCard = useStore((s) => s.deleteCard);
  const startQuiz = useStore((s) => s.startQuiz);
  const settings = getSettings(useStore((s) => s.ws.settings));
  const attachments = useStore((s) => s.ws.attachments);
  const setTileFrontmatter = useStore((s) => s.setTileFrontmatter);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const [fmOpen, setFmOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPos, setAiPos] = useState<{ left: number; top: number } | null>(null);
  const aiRef = useRef<HTMLDivElement>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<GeneratedStudySet | null>(null);
  const [aiSelected, setAiSelected] = useState<{ cards: boolean[]; mcqs: boolean[] }>({ cards: [], mcqs: [] });
  const [styleOpen, setStyleOpen] = useState(false);
  const [stylePos, setStylePos] = useState<{ left: number; top: number } | null>(null);
  const styleRef = useRef<HTMLDivElement>(null);
  const [toneOpen, setToneOpen] = useState(false);
  const [tonePos, setTonePos] = useState<{ left: number; top: number } | null>(null);
  const toneRef = useRef<HTMLDivElement>(null);
  const [layerOpen, setLayerOpen] = useState(false);
  const [layerPos, setLayerPos] = useState<{ left: number; top: number } | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  // Inline image alignment: clicking a picture in a note opens a small toolbar under it.
  const [imgMenu, setImgMenu] = useState<{ index: number; left: number; top: number } | null>(null);
  const imgMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!imgMenu) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (imgMenuRef.current?.contains(t) || t.closest('.md-img-menu') || t.closest('.md-img')) return;
      setImgMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setImgMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [imgMenu]);
  // Close the toolbar when the note is edited or the tile changes.
  useEffect(() => setImgMenu(null), [editing, tile.id]);

  useEffect(() => {
    if (!layerOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (layerRef.current?.contains(t) || t.closest('.layer-pop')) return;
      setLayerOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [layerOpen]);
  const updateSettings = useStore((s) => s.updateSettings);
  const setTileLayer = useStore((s) => s.setTileLayer);
  const addAttachment = useStore((s) => s.addAttachment);
  const pushToast = useStore((s) => s.pushToast);
  const addGroup = useStore((s) => s.addGroup);
  const setConnectFrom = useStore((s) => s.setConnectFrom);
  const syncNoteClozeCards = useStore((s) => s.syncNoteClozeCards);
  const [moreOpen, setMoreOpen] = useState(false);
  const [morePos, setMorePos] = useState<{ left: number; top: number } | null>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (moreRef.current?.contains(t) || t.closest('.tile-more-pop')) return;
      setMoreOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [moreOpen]);
  /** Save a pasted image as an attachment and return the markdown embed for it. */
  const pasteImage = async (file: File): Promise<string | null> => {
    try {
      const path = await addAttachment(page.id, file);
      return `![[${path}]]`;
    } catch (e) {
      pushToast(`Couldn’t paste image: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };
  const savedStyles: TileStylePreset[] = settings.tileStyles ?? [];
  const [presetName, setPresetName] = useState('');
  const [presetError, setPresetError] = useState<string | null>(null);

  const savePreset = () => {
    const name = presetName.trim();
    if (!name) {
      setPresetError('Give the style a name first');
      return;
    }
    const existing = savedStyles.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const preset = presetFromTile(tile, name, existing?.id ?? `ts-${Date.now().toString(36)}`);
    updateSettings({ tileStyles: upsertPreset(savedStyles, preset) });
    setPresetName('');
    setPresetError(null);
  };
  const applyPreset = (preset: TileStylePreset) => {
    patch(applyPresetPatch(preset));
    setStyleOpen(false);
  };
  const deletePreset = (id: string) => updateSettings({ tileStyles: removePreset(savedStyles, id) });

  useEffect(() => {
    if (!toneOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (toneRef.current?.contains(t) || t.closest('.tone-pop')) return;
      setToneOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [toneOpen]);
  const resolveAttachment = (path: string) => findAttachment(attachments, path);

  useEffect(() => {
    if (!aiOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (aiRef.current?.contains(t) || t.closest('.ai-pop')) return;
      setAiOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [aiOpen]);

  useEffect(() => {
    if (!styleOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (styleRef.current?.contains(t) || t.closest('.tile-style-pop')) return;
      setStyleOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [styleOpen]);

  const openFrontmatter = () => setFmOpen((o) => !o);

  // ---------- AI generation from this note tile ----------
  const aiSettings = getSettings(useStore((s) => s.ws.settings)).ai;
  const addQuestion = useStore((s) => s.addQuestion);
  const addTile = useStore((s) => s.addTile);

  const runAi = async () => {
    setAiBusy(true);
    setAiError(null);
    setAiResult(null);
    try {
      const result = await generateStudySet(aiSettings, tile.title ?? page.title, tile.content ?? '');
      if (!result.flashcards.length && !result.mcqs.length) throw new Error('The model returned no cards or questions');
      setAiResult(result);
      setAiSelected({ cards: result.flashcards.map(() => true), mcqs: result.mcqs.map(() => true) });
    } catch (e) {
      setAiError(e instanceof Error ? e.message : String(e));
    } finally {
      setAiBusy(false);
    }
  };

  const acceptAi = () => {
    if (!aiResult) return;
    const cards = aiResult.flashcards.filter((_, i) => aiSelected.cards[i]);
    const mcqs = aiResult.mcqs.filter((_, i) => aiSelected.mcqs[i]);
    if (cards.length) {
      let fcTile = page.tiles.find((t) => t.type === 'flashcards');
      if (!fcTile) {
        const id = addTile(page.id, 'flashcards', 620, 40);
        fcTile = { id, type: 'flashcards', x: 620, y: 40, w: 340, h: 260 };
      }
      for (const c of cards) addCard(page.id, fcTile.id, c.front, c.back);
    }
    if (mcqs.length) {
      let mcqTile = page.tiles.find((t) => t.type === 'mcq');
      if (!mcqTile) {
        const id = addTile(page.id, 'mcq', 620, 340);
        mcqTile = { id, type: 'mcq', x: 620, y: 340, w: 380, h: 300 };
      }
      for (const q of mcqs) addQuestion(page.id, mcqTile.id, { stem: q.stem, options: q.options, correct: q.correct, explanation: q.explanation, topic: q.topic });
    }
    pushToast(`Added ${cards.length} flashcard${cards.length === 1 ? '' : 's'} and ${mcqs.length} MCQ${mcqs.length === 1 ? '' : 's'}`);
    setAiOpen(false);
    setAiResult(null);
  };
  const knownKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const p of pages) {
      for (const prop of parseProperties(p.frontmatter)) keys.add(prop.key);
      for (const t of p.tiles) for (const prop of parseProperties(t.frontmatter)) keys.add(prop.key);
    }
    return [...keys];
  }, [pages]);

  const plugins = usePlugins();
  const pluginTile = plugins.tileTypes.find((pt) => pt.type === tile.type);
  const meta = TILE_META[tile.type] ?? { label: pluginTile?.label ?? 'Tile', icon: pluginTile?.icon ?? <StickyNote size={14} />, dot: pluginTile?.dot ?? 'slate' };
  const dot = tile.accent ?? (tile.type === 'callout' ? tile.tone ?? 'indigo' : meta.dot);
  const dotStyle: React.CSSProperties | undefined = tile.dotColor ? { background: tile.dotColor, boxShadow: 'none' } : undefined;

  const patch = (p: Partial<Tile>) => updateTile(page.id, tile.id, p);
  const noteImages = tile.type === 'note' || tile.type === 'callout' ? imageAlignments(tile.content ?? '') : [];
  const setNoteImageAlign = (index: number, align: ImageAlign) => {
    const next = setImageAlign(tile.content ?? '', index, align);
    if (next !== (tile.content ?? '')) patch({ content: next });
  };
  const openImageMenu = (index: number, anchor: HTMLElement) => {
    if (imgMenu?.index === index) {
      setImgMenu(null);
      return;
    }
    const r = anchor.getBoundingClientRect();
    setImgMenu({ index, left: Math.max(8, Math.min(r.left + r.width / 2 - 66, window.innerWidth - 140)), top: Math.min(r.bottom + 6, window.innerHeight - 52) });
  };

  // ---------- tags ----------
  // Page tags apply to every tile; tile tags are additional and only on this tile.
  const tagSettings = tagSettingsOf(useStore((s) => s.ws.settings));
  const setTileTags = useStore((s) => s.setTileTags);
  const [tagDraft, setTagDraft] = useState<string | null>(null);
  const ownTags = tile.tags ?? [];
  const inheritedTags = page.tags.filter((t) => !ownTags.includes(t));
  // Tags start collapsed so tiles stay compact; the chevron expands them.
  const [tagsCollapsed, setTagsCollapsed] = useState(true);
  const hasTags = ownTags.length > 0 || inheritedTags.length > 0 || tagDraft !== null;
  const resolve = (title: string) => {
    const key = title.trim().toLowerCase();
    return pages.find((p) => p.title.trim().toLowerCase() === key)?.id ?? null;
  };

  const onWikiLink = (target: string, heading: string | undefined, _resolved?: boolean, tileRef?: string) => openPageByTitle(target, heading, tileRef);
  const convertFakeLink = useStore((s) => s.convertFakeLink);
  const fakeLinkTitles = useMemo(() => pages.filter((p) => p.id !== page.id).map((p) => p.title), [pages, page.id]);
  const onConvertFakeLink = (title: string) => convertFakeLink(page.id, tile.id, title);
  const fakeLinkProps = { fakeLinkTitles, onConvertFakeLink };
  // Glossary terms visible on this page (page, folder and vault scopes).
  const glossaryAll = useStore((s) => s.ws.glossary);
  const glossaryFolders = useStore((s) => s.ws.folders);
  const glossarySettings = getSettings(useStore((s) => s.ws.settings)).glossary;
  const setRightPanel = useStore((s) => s.setRightPanel);
  const glossaryTerms = useMemo(
    () => (glossarySettings?.highlight === false ? [] : termsForPage(glossaryAll, page, glossaryFolders)),
    [glossaryAll, page, glossaryFolders, glossarySettings?.highlight],
  );
  const onGlossaryTerm = () => setRightPanel('glossary');
  const showGlossaryHover = useGlossaryHover((s) => s.show);
  const hideGlossaryHover = useGlossaryHover((s) => s.hide);
  const onGlossaryHover = useCallback((info: { term: string; definition?: string; scope?: import('../lib/types').GlossaryScope; aiGenerated?: boolean }, anchor: HTMLElement) => showGlossaryHover(info, anchor), [showGlossaryHover]);
  const onGlossaryHoverEnd = useCallback(() => hideGlossaryHover(), [hideGlossaryHover]);
  const glossaryProps = { glossaryTerms, onGlossaryTerm, onGlossaryHover, onGlossaryHoverEnd, glossaryCaseSensitive: glossarySettings?.caseSensitive };
  // Citation library: `[@key]` markers and the `:::bibliography` block.
  const citationRefs = useStore((s) => s.ws.references);
  const citationStyleId = getSettings(useStore((s) => s.ws.settings)).citations?.style;
  const onCitation = useCallback(() => setRightPanel('references'), [setRightPanel]);
  const followPdfAnchor = useStore((s) => s.followPdfAnchor);
  const tilePatch = useCallback((p: Partial<Tile>) => updateTile(page.id, tile.id, p), [page.id, tile.id]);
  /** PDF jump-back links: follow the excerpt to its place in the PDF. */
  const onPdfAnchor = useCallback((anchor: PdfAnchor) => followPdfAnchor(anchor, { pageId: page.id, tileId: tile.id }), [page.id, tile.id]);
  const citationProps = useMemo(() => citationRenderProps(page, citationRefs, citationStyleId, onCitation), [page, citationRefs, citationStyleId, onCitation]);
  /** Render `![[Page#Heading]]` / `![[Page^tile]]` block references inline. */
  const resolveEmbed = (targetPage: string, heading?: string, tileRef?: string): React.ReactNode | null => {
    const resolved = resolveBlockEmbed({ page: targetPage, heading, tile: tileRef }, pages, page.id);
    if (!resolved) return null;
    return (
      <span className="md-embed-card">
        <button
          type="button"
          className="md-embed-head"
          title={`Open ${resolved.pageTitle}${resolved.label ? ` → ${resolved.label}` : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            openPageByTitle(resolved.pageTitle, heading, tileRef);
          }}
        >
          {resolved.pageTitle}
          {resolved.label ? ` › ${resolved.label}` : ''}
        </button>
        <span className="md-embed-body">
          <MarkdownView
            source={resolved.markdown}
            compact
            bare
            resolve={resolve}
            onWikiLink={onWikiLink}
            resolveAttachment={resolveAttachment}
            fakeLinkTitles={fakeLinkTitles}
            onConvertFakeLink={onConvertFakeLink}
            pageId={resolved.pageId}
            {...glossaryProps}
            {...citationProps}
            onPdfAnchor={onPdfAnchor}
          />
        </span>
      </span>
    );
  };
  const embedProps = { resolveEmbed, currentPageId: page.id };

  // ---------- header ----------
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const titleDown = useRef<{ x: number; y: number } | null>(null);
  const isTextTile = tile.type === 'note' || tile.type === 'callout' || tile.type === 'checklist' || tile.type === 'flowchart' || tile.type === 'pdf';
  const headerTitle = isTextTile || pluginTile ? (tile.type === 'pdf' && !tile.title ? (tile.pdfPath?.split('/').pop()?.replace(/\.pdf$/i, '') || 'PDF') : tile.title ?? meta.label) : meta.label;
  const canRename = isTextTile || !!pluginTile;
  const startTitleEdit = () => {
    if (!canRename) return;
    setTitleDraft(tile.title ?? '');
  };
  const popoutLabel = tile.popout?.label || tile.title || tile.label || tile.caption || meta.label;
  // Keep the vertical tab label short enough to fit the tab height.
  const popoutShort = popoutLabel.length > 22 ? `${popoutLabel.slice(0, 21).trimEnd()}…` : popoutLabel;

  const bareImage = tile.type === 'image' && !!tile.hideHeader;
  const header = (
    <div className="tile-head-wrap" style={bareImage ? { display: 'none' } : undefined}>
    <div className="tile-head" onPointerDown={onDragStart} onDoubleClick={(e) => e.stopPropagation()}>
      <span
        className={`tile-dot ${dot}${editing ? ' tile-dot-drag' : ''}`}
        style={dotStyle}
        title={editing ? 'Drag to move this tile while editing' : undefined}
        aria-label={editing ? 'Drag to move tile' : undefined}
      />
      {titleDraft !== null ? (
        <input
          className="tile-title-input"
          autoFocus
          value={titleDraft}
          placeholder={meta.label}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => {
            patch({ title: titleDraft.trim() || undefined });
            setTitleDraft(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setTitleDraft(null);
          }}
        />
      ) : canRename ? (
        <button
          type="button"
          className="tile-title tile-title-btn"
          title="Rename tile"
          onPointerDown={(e) => {
            // Don't reorder the tile under the pointer (that would swallow the
            // click), but still let the header drag the tile.
            e.stopPropagation();
            titleDown.current = { x: e.clientX, y: e.clientY };
            onSelect();
            onDragStart(e);
          }}
          onClick={(e) => {
            e.stopPropagation();
            const down = titleDown.current;
            titleDown.current = null;
            // A drag that ended on the title shouldn't open the rename input.
            if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
            startTitleEdit();
          }}
        >
          {headerTitle}
        </button>
      ) : (
        <span className="tile-title">{headerTitle}</span>
      )}
      <div
        className="tile-head-actions"
        onPointerDown={(e) => {
          // Keep the tile from reordering under the pointer: a DOM move between
          // mousedown and mouseup swallows the click on these buttons.
          e.stopPropagation();
          if ((e.target as HTMLElement).closest('button')) e.preventDefault();
        }}
      >
        {hasTags && (
          <button
            className="icon-btn"
            title={tagsCollapsed ? 'Show tags' : 'Hide tags'}
            aria-label={tagsCollapsed ? 'Show tags' : 'Hide tags'}
            aria-expanded={!tagsCollapsed}
            onClick={() => setTagsCollapsed((c) => !c)}
          >
            <ChevronDown size={14} style={{ transform: tagsCollapsed ? 'rotate(-90deg)' : 'none', transition: 'transform 0.15s' }} />
          </button>
        )}
        <button className="icon-btn" title="Add a tag to this tile" onClick={() => { setTagDraft(''); setTagsCollapsed(false); }}>
          <Tag size={14} />
        </button>
        <button className={`icon-btn${tile.frontmatter ? ' active' : ''}`} title={tile.frontmatter ? 'Edit tile frontmatter' : 'Add frontmatter to this tile'} onClick={openFrontmatter}>
          <FileCode2 size={14} />
        </button>
        {(tile.type === 'note' || tile.type === 'callout') && (
          <div className="tile-style-anchor" ref={aiRef}>
            <button
              className={`icon-btn${aiOpen ? ' active' : ''}`}
              title="Generate flashcards & MCQs with AI"
              aria-label="Generate with AI"
              onClick={(e) => {
                if (aiOpen) {
                  setAiOpen(false);
                  return;
                }
                const r = e.currentTarget.getBoundingClientRect();
                setAiPos({ left: Math.max(8, Math.min(r.right - 348, window.innerWidth - 356)), top: r.bottom + 6 });
                setAiOpen(true);
              }}
            >
              <Sparkles size={14} />
            </button>
          </div>
        )}
        <div className="tile-style-anchor" ref={styleRef}>
          <button
            className={`icon-btn${styleOpen || tile.headerStyle || tile.bodyStyle || tile.tint ? ' active' : ''}`}
            title="Tile appearance"
            aria-label="Tile appearance"
            onClick={(e) => {
              if (styleOpen) {
                setStyleOpen(false);
                return;
              }
              const r = e.currentTarget.getBoundingClientRect();
              setStylePos({ left: Math.max(8, Math.min(r.right - 268, window.innerWidth - 276)), top: r.bottom + 6 });
              setStyleOpen(true);
            }}
          >
            <Palette size={14} />
          </button>
          {styleOpen && stylePos && createPortal(
            <div
              className="tile-style-pop"
              style={{ position: 'fixed', left: stylePos.left, top: stylePos.top }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <div className="tile-style-pop-title">Appearance</div>
              <div className="tile-preset-section">
                <div className="tile-style-pop-title">Saved styles</div>
                {savedStyles.length === 0 ? (
                  <div className="tile-preset-empty">No saved styles yet — set up a look below and save it.</div>
                ) : (
                  <div className="tile-preset-list">
                    {savedStyles.map((p) => (
                      <div key={p.id} className="tile-preset-row">
                        <button type="button" className="tile-preset-apply" onClick={() => applyPreset(p)} title={`Apply “${p.name}”`}>
                          <span className="tile-preset-name">{p.name}</span>
                          <span className="tile-preset-desc">{describePreset(p)}</span>
                        </button>
                        <button type="button" className="tile-preset-del" onClick={() => deletePreset(p.id)} title={`Delete “${p.name}”`} aria-label={`Delete ${p.name}`}>
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="tile-preset-save">
                  <input
                    className="tile-preset-input"
                    placeholder="Save current look as…"
                    value={presetName}
                    onChange={(e) => {
                      setPresetName(e.target.value);
                      setPresetError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        savePreset();
                      }
                    }}
                    aria-label="Style name"
                  />
                  <button type="button" className="btn btn-sm" onClick={savePreset} title="Save this tile's appearance as a reusable style">
                    Save
                  </button>
                </div>
                {presetError && <div className="tile-preset-error">{presetError}</div>}
              </div>
              <StyleRow label="Header" value={tile.headerStyle ?? 'glass'} onChange={(v) => patch({ headerStyle: v })} />
              <StyleRow label="Body" value={tile.bodyStyle ?? 'glass'} onChange={(v) => patch({ bodyStyle: v })} />
              <div className="tile-style-pop-title" style={{ marginTop: 4 }}>Tint colour</div>
              <div className="tile-tint-row">
                {TINTS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`tile-tint-swatch${(tile.tint ?? '') === c ? ' active' : ''}`}
                    style={{ background: c }}
                    title={c}
                    onClick={() => patch({ tint: tile.tint === c ? undefined : c })}
                  />
                ))}
                <input
                  type="color"
                  className="tile-tint-custom"
                  value={tile.tint ?? '#e0e7ff'}
                  onChange={(e) => patch({ tint: e.target.value })}
                  title="Custom tint colour"
                />
              </div>
              {tile.type === 'image' && (
                <>
                  <div className="tile-style-pop-title" style={{ marginTop: 4 }}>Image</div>
                  <label className="tile-style-check">
                    <input type="checkbox" checked={!!tile.hideHeader} onChange={(e) => patch({ hideHeader: e.target.checked })} />
                    <span>Show image only (hide header)</span>
                  </label>
                  <label className="tile-style-check">
                    <input type="checkbox" checked={tile.showCaption !== false} onChange={(e) => patch({ showCaption: e.target.checked })} />
                    <span>Show caption</span>
                  </label>
                  <div className="tile-border-row">
                    <span className="tile-border-label">Size</span>
                    <button type="button" className="tile-step-btn" title="Smaller image" aria-label="Smaller image" onClick={() => patch({ imageScale: stepImageScale(tile.imageScale, -0.1) })}>
                      <ZoomOut size={13} />
                    </button>
                    <input
                      type="range"
                      className="tile-border-range"
                      min={MIN_IMAGE_SCALE}
                      max={MAX_IMAGE_SCALE}
                      step={0.05}
                      value={tile.imageScale ?? 1}
                      onChange={(e) => patch({ imageScale: normalizeImageScale(Number(e.target.value)) })}
                      title="Image size"
                      aria-label="Image size"
                    />
                    <button type="button" className="tile-step-btn" title="Larger image" aria-label="Larger image" onClick={() => patch({ imageScale: stepImageScale(tile.imageScale, 0.1) })}>
                      <ZoomIn size={13} />
                    </button>
                    <span className="tile-border-unit">{Math.round((tile.imageScale ?? 1) * 100)}%</span>
                  </div>
                  {tile.imageScale !== undefined && (
                    <button type="button" className="btn btn-sm btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => patch({ imageScale: undefined })} title="Reset image to fit the tile">
                      Fit to tile
                    </button>
                  )}
                </>
              )}
              <div className="tile-style-pop-title" style={{ marginTop: 4 }}>Alignment</div>
              {tile.type === 'image' ? (
                <div className="tile-align-row tile-align-row-3" role="group" aria-label="Image alignment">
                  {ALIGN_OPTIONS.filter((o) => o.id !== 'justify').map((o) => {
                    const active = imageAlignOf(tile.textAlign) === o.id;
                    return (
                      <button
                        key={o.id}
                        type="button"
                        className={`tile-align-btn${active ? ' active' : ''}`}
                        title={o.label}
                        aria-label={o.label}
                        aria-pressed={active}
                        onClick={() => patch({ textAlign: o.id === 'center' ? undefined : o.id })}
                      >
                        {o.icon}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="tile-align-row" role="group" aria-label="Text alignment">
                  {ALIGN_OPTIONS.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      className={`tile-align-btn${(tile.textAlign ?? 'left') === o.id ? ' active' : ''}`}
                      title={o.label}
                      aria-label={o.label}
                      aria-pressed={(tile.textAlign ?? 'left') === o.id}
                      onClick={() => patch({ textAlign: o.id === 'left' ? undefined : o.id })}
                    >
                      {o.icon}
                    </button>
                  ))}
                </div>
              )}
              <div className="tile-style-pop-title" style={{ marginTop: 4 }}>Dot colour</div>
              <div className="tile-tint-row">
                {TONES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`tile-dot-swatch${!tile.dotColor && dot === t ? ' active' : ''}`}
                    style={{ background: `var(--${t === 'indigo' ? 'accent' : t})` }}
                    title={t}
                    onClick={() => patch({ dotColor: undefined, accent: t })}
                  />
                ))}
                <input
                  type="color"
                  className="tile-tint-custom"
                  value={tile.dotColor ?? '#5b5bd6'}
                  onChange={(e) => patch({ dotColor: e.target.value })}
                  title="Custom dot colour"
                />
                {tile.dotColor && (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => patch({ dotColor: undefined })}>
                    Clear
                  </button>
                )}
              </div>
              <div className="tile-style-pop-title" style={{ marginTop: 4 }}>Border</div>
              <div className="tile-border-row">
                <select
                  className="tile-border-select"
                  value={tile.borderStyle ?? 'solid'}
                  onChange={(e) => patch({ borderStyle: e.target.value as Tile['borderStyle'] })}
                  title="Border style"
                >
                  <option value="solid">Solid</option>
                  <option value="dashed">Dashed</option>
                  <option value="dotted">Dotted</option>
                  <option value="none">None</option>
                </select>
                <input
                  type="color"
                  className="tile-tint-custom"
                  value={tile.borderColor ?? '#b9bfd4'}
                  onChange={(e) => patch({ borderColor: e.target.value })}
                  title="Border colour"
                />
                <input
                  type="number"
                  className="tile-border-width"
                  min={0}
                  max={8}
                  step={0.5}
                  value={tile.borderWidth ?? 1}
                  onChange={(e) => patch({ borderWidth: Math.max(0, Math.min(8, Number(e.target.value) || 0)) })}
                  title="Border width (px)"
                />
                <span className="tile-border-unit">px</span>
              </div>
              <div className="tile-border-row">
                <span className="tile-border-label">Radius</span>
                <input
                  type="range"
                  className="tile-border-range"
                  min={0}
                  max={32}
                  step={1}
                  value={tile.borderRadius ?? 16}
                  onChange={(e) => patch({ borderRadius: Number(e.target.value) })}
                  title="Corner radius (px)"
                />
                <span className="tile-border-unit">{tile.borderRadius ?? 16}px</span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ marginTop: 6, alignSelf: 'flex-start' }}
                onClick={() => {
                  patch({ headerStyle: undefined, bodyStyle: undefined, tint: undefined, dotColor: undefined, accent: undefined, borderStyle: undefined, borderColor: undefined, borderWidth: undefined, borderRadius: undefined, textAlign: undefined, imageScale: undefined });
                  setStyleOpen(false);
                }}
              >
                Reset to default
              </button>
            </div>,
            document.body,
          )}
        </div>
        {tile.type === 'callout' && (
          <div className="tile-style-anchor" ref={toneRef}>
            <button
              className="icon-btn"
              title="Callout colour"
              aria-label="Callout colour"
              onClick={(e) => {
                if (toneOpen) {
                  setToneOpen(false);
                  return;
                }
                const r = e.currentTarget.getBoundingClientRect();
                setTonePos({ left: Math.max(8, Math.min(r.right - 236, window.innerWidth - 244)), top: r.bottom + 6 });
                setToneOpen(true);
              }}
            >
              <span className={`tile-dot ${tile.tone ?? 'indigo'}`} style={{ width: 11, height: 11, ...(tile.toneColor ? { background: tile.toneColor, boxShadow: 'none' } : {}) }} />
            </button>
            {toneOpen && tonePos && createPortal(
              <div
                className="tile-style-pop tone-pop"
                style={{ position: 'fixed', left: tonePos.left, top: tonePos.top }}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <div className="tile-style-pop-title">Callout colour</div>
                <div className="tone-grid">
                  {TONES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`tone-opt${!tile.toneColor && (tile.tone ?? 'indigo') === t ? ' active' : ''}`}
                      onClick={() => {
                        patch({ tone: t, toneColor: undefined });
                        setToneOpen(false);
                      }}
                      title={t}
                    >
                      <span className={`tone-swatch tone-${t}`} />
                      <span>{t[0].toUpperCase() + t.slice(1)}</span>
                    </button>
                  ))}
                </div>
                <div className="tile-style-pop-title" style={{ marginTop: 4 }}>Custom colour</div>
                <div className="tile-tint-row">
                  <input
                    type="color"
                    className="tile-tint-custom"
                    value={tile.toneColor ?? '#e0e7ff'}
                    onChange={(e) => patch({ toneColor: e.target.value })}
                    title="Pick a custom callout colour"
                  />
                  <span className="tone-custom-hex">{tile.toneColor ?? 'Pick a colour'}</span>
                  {tile.toneColor && (
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => patch({ toneColor: undefined })}>
                      Clear
                    </button>
                  )}
                </div>
              </div>,
              document.body,
            )}
          </div>
        )}
        {(tile.type === 'note' || tile.type === 'callout' || tile.type === 'flowchart' || pluginTile) && (
          <button className="icon-btn" title={editing ? 'Done editing' : 'Edit'} aria-label={editing ? 'Done editing' : 'Edit'} onClick={() => (editing ? onStopEdit() : onStartEdit())}>
            {editing ? <Check size={14} /> : <Pencil size={14} />}
          </button>
        )}
        {tile.id !== 'main' && !tile.popout && (
          <button className="icon-btn" title="Turn into a popout tab" aria-label="Turn into a popout tab" onClick={() => makePopout(page.id, tile.id)}>
            <PanelRightOpen size={14} />
          </button>
        )}
        <div className="tile-style-anchor" ref={layerRef}>
          <button
            className={`icon-btn${layerOpen ? ' active' : ''}`}
            title="Layer order"
            aria-label="Layer order"
            onClick={(e) => {
              if (layerOpen) {
                setLayerOpen(false);
                return;
              }
              const r = e.currentTarget.getBoundingClientRect();
              setLayerPos({ left: Math.max(8, Math.min(r.right - 236, window.innerWidth - 244)), top: r.bottom + 6 });
              setLayerOpen(true);
            }}
          >
            <Layers size={14} />
          </button>
          {layerOpen && layerPos && createPortal(
            <div
              className="tile-style-pop layer-pop"
              style={{ position: 'fixed', left: layerPos.left, top: layerPos.top }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <div className="tile-style-pop-title">Layer order</div>
              <div className="layer-pos">
                Layer {typeof tile.layer === 'number' ? tile.layer : (layerIndex ?? 0)} of {Math.max(0, (layerCount ?? 1) - 1)}
                <span className="layer-pos-hint">higher sits in front</span>
              </div>
              <div className="layer-grid">
                <button type="button" className="layer-btn" onClick={() => setTileLayer(page.id, tile.id, { kind: 'front' })} title="Bring to front">
                  <ChevronsUp size={13} /> Front
                </button>
                <button type="button" className="layer-btn" onClick={() => setTileLayer(page.id, tile.id, { kind: 'forward' })} title="Bring forward one layer">
                  <ArrowUp size={13} /> Forward
                </button>
                <button type="button" className="layer-btn" onClick={() => setTileLayer(page.id, tile.id, { kind: 'backward' })} title="Send backward one layer">
                  <ArrowDown size={13} /> Backward
                </button>
                <button type="button" className="layer-btn" onClick={() => setTileLayer(page.id, tile.id, { kind: 'back' })} title="Send to back">
                  <ChevronsDown size={13} /> Back
                </button>
              </div>
              <label className="tile-style-check">
                <input type="checkbox" checked={!!tile.lockedLayer} onChange={(e) => patch({ lockedLayer: e.target.checked || undefined })} />
                <span>Lock layer (clicking won’t bring it forward)</span>
              </label>
            </div>,
            document.body,
          )}
        </div>
        <button className="icon-btn" title="Duplicate tile" onClick={() => duplicateTile(page.id, tile.id)}>
          <Copy size={14} />
        </button>
        <div className="tile-style-anchor" ref={moreRef}>
          <button
            className={`icon-btn${moreOpen ? ' active' : ''}`}
            title="More actions"
            aria-label="More actions"
            aria-expanded={moreOpen}
            onClick={(e) => {
              if (moreOpen) {
                setMoreOpen(false);
                return;
              }
              const r = e.currentTarget.getBoundingClientRect();
              setMorePos({ left: Math.max(8, Math.min(r.right - 236, window.innerWidth - 244)), top: r.bottom + 6 });
              setMoreOpen(true);
            }}
          >
            <MoreHorizontal size={14} />
          </button>
          {moreOpen && morePos && createPortal(
            <div
              className="tile-style-pop tile-more-pop"
              style={{ position: 'fixed', left: morePos.left, top: morePos.top }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <div className="tile-style-pop-title">Tile actions</div>
              <button
                type="button"
                className="tile-more-item"
                onClick={() => {
                  setMoreOpen(false);
                  setConnectFrom(tile.id);
                }}
              >
                <Waypoints size={14} /> Draw arrow from this tile
              </button>
              <button
                type="button"
                className="tile-more-item"
                onClick={() => {
                  setMoreOpen(false);
                  addGroup(page.id, [tile.id], 'Group');
                  pushToast('Group created — drag its title bar to move it, or add tiles from the tile menu');
                }}
              >
                <Frame size={14} /> Group this tile
              </button>
              {tile.type === 'note' && (
                <button
                  type="button"
                  className="tile-more-item"
                  onClick={() => {
                    setMoreOpen(false);
                    syncNoteClozeCards(page.id, tile.id);
                    pushToast('Cloze cards updated from this note');
                  }}
                >
                  <Braces size={14} /> Make flashcards from {'{{c1::…}}'} clozes
                </button>
              )}
              {tile.type === 'image' && tile.src && (
                <button
                  type="button"
                  className="tile-more-item"
                  onClick={() => {
                    setMoreOpen(false);
                    const id = addTile(page.id, 'occlusion', tile.x + tile.w + 24, tile.y);
                    updateTile(page.id, id, { image: tile.src, title: tile.caption || 'Labelled image' });
                    pushToast('Labelled image tile created from this picture');
                  }}
                >
                  <ScanEye size={14} /> Label or occlude this image
                </button>
              )}
            </div>,
            document.body,
          )}
        </div>
        <button className="icon-btn" title="Delete tile" onClick={() => removeTile(page.id, tile.id)}>
          <Trash2 size={14} />
        </button>
      </div>
    </div>
    {hasTags && !tagsCollapsed && (
      <div className="tile-tags" onPointerDown={(e) => e.stopPropagation()}>
        {inheritedTags.map((t) => (
          <span
            key={`p-${t}`}
            className="tile-tag inherited tag-colored"
            style={tagStyle(tagColor(tagSettings, t))}
            title={tagSettings.notes[t] ?? `Inherited from the page tag #${t}`}
          >
            #{t}
          </span>
        ))}
        {ownTags.map((t) => (
          <span
            key={`o-${t}`}
            className="tile-tag own tag-colored"
            style={tagStyle(tagColor(tagSettings, t))}
            title={tagSettings.notes[t] ?? `Tag on this tile only: #${t}`}
          >
            #{t}
            <button onClick={() => setTileTags(page.id, tile.id, ownTags.filter((x) => x !== t))} title={`Remove tag ${t} from this tile`}>
              <X size={10} />
            </button>
          </span>
        ))}
        {tagDraft !== null && (
          <TagInput
            variant="tile"
            existing={[...inheritedTags, ...ownTags]}
            onCommit={(t) => {
              if (!ownTags.includes(t)) setTileTags(page.id, tile.id, [...ownTags, t]);
            }}
            onCancel={() => setTagDraft(null)}
          />
        )}
      </div>
    )}
    </div>
  );

  // ---------- bodies ----------
  let body: React.ReactNode = null;
  let noPad = false;

  if (tile.type === 'note' || tile.type === 'callout') {
    if (editing && settings.livePreview) {
      body = (
        <LiveEditor
          value={tile.content ?? ''}
          onChange={(v) => patch({ content: v })}
          pageId={page.id}
          excludePageId={page.id}
          onStopEdit={onStopEdit}
          onOpenFrontmatter={openFrontmatter}
          resolve={resolve}
          onWikiLink={onWikiLink}
          resolveAttachment={resolveAttachment}
          fakeLinkTitles={fakeLinkTitles}
          onConvertFakeLink={onConvertFakeLink}
          tilePageTitle={page.title}
          onPasteImage={pasteImage}
          {...glossaryProps}
          {...citationProps}
          onPdfAnchor={onPdfAnchor}
        />
      );
    } else if (editing) {
      const editor = (
        <WikiLinkTextarea
          value={tile.content ?? ''}
          onChange={(v) => patch({ content: v })}
          placeholder="Write in markdown… type [[ to link a page"
          autoFocus
          excludePageId={page.id}
          tilePageTitle={page.title}
          textareaRef={editorRef}
          onPasteImage={pasteImage}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onStopEdit();
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onStopEdit();
          }}
        />
      );
      body = (
        <div className="tile-edit-wrap">
          <EditorBarPortal value={tile.content ?? ''} onChange={(v) => patch({ content: v })} textareaRef={editorRef} pageId={page.id} onOpenFrontmatter={openFrontmatter} />
          <div className="tile-edit-split">
            <div className="tile-edit-pane">{editor}</div>
          </div>
        </div>
      );
    } else if (tile.type === 'callout') {
      body = (
        <div style={{ cursor: 'text' }}>
          <MarkdownView source={tile.content ?? ''} compact resolve={resolve} onWikiLink={onWikiLink} resolveAttachment={resolveAttachment} pageId={page.id} tileId={tile.id} {...fakeLinkProps} {...glossaryProps} {...embedProps} {...citationProps} onPdfAnchor={onPdfAnchor} onImageClick={openImageMenu} activeImage={imgMenu?.index ?? null} />
        </div>
      );
    } else {
      body = (
        <div style={{ cursor: 'text' }}>
          <MarkdownView source={tile.content ?? ''} compact resolve={resolve} onWikiLink={onWikiLink} resolveAttachment={resolveAttachment} pageId={page.id} tileId={tile.id} {...fakeLinkProps} {...glossaryProps} {...embedProps} {...citationProps} onPdfAnchor={onPdfAnchor} onImageClick={openImageMenu} activeImage={imgMenu?.index ?? null} />
        </div>
      );
    }
  } else if (tile.type === 'flashcards') {
    body = <FlashcardsBody page={page} tile={tile} cards={cards} addCard={addCard} updateCard={updateCard} deleteCard={deleteCard} startQuiz={startQuiz} />;
  } else if (tile.type === 'checklist') {
    body = <ChecklistBody tile={tile} patch={patch} />;
  } else if (tile.type === 'link') {
    body = <LinkBody tile={tile} editing={editing} patch={patch} onStartEdit={onStartEdit} onStopEdit={onStopEdit} />;
  } else if (tile.type === 'image') {
    body = <ImageBody tile={tile} patch={patch} onDragStart={onDragStart} selected={selected} />;
  } else if (tile.type === 'mcq') {
    body = <McqBody page={page} tile={tile} />;
  } else if (tile.type === 'occlusion') {
    body = <OcclusionBody page={page} tile={tile} patch={patch} />;
  } else if (tile.type === 'flowchart') {
    body = <FlowchartTileBody tile={tile} onStartEdit={onStartEdit} />;
  } else if (tile.type === 'pdf') {
    noPad = true;
    body = tile.pdfPath ? (
      <PdfTileBody pageId={page.id} tile={tile} patch={tilePatch} selected={selected} />
    ) : (
      <div className="pdf-tile-empty">
        <PdfIcon size={22} />
        <span>No PDF in this tile yet</span>
        <PdfPickButton pageId={page.id} onPicked={(path) => patch({ pdfPath: path, title: undefined, pdfPage: 1 })} label="Choose a PDF" primary />
      </div>
    );
  } else if (pluginTile) {
    body = pluginTile.render({ page, tile, update: patch, editing, stopEdit: onStopEdit, openPageByTitle: (title, heading) => openPageByTitle(title, heading), toast: pushToast });
  }

  const popout = tile.popout;
  const popoutSide = popout?.side ?? 'right';
  // While dragging, the tab is always shown collapsed even if it was open.
  const popoutOpen = !!popout?.open && !popoutDragging;
  const popoutCls = popout ? ` popout-tab${popoutOpen ? ' open' : ''}${popout.hostId ? ' attached' : ''} side-${popoutSide}${popoutDragging ? ' dragging' : ''}` : '';
  const popoutTabH = popout ? popoutTabHeight(popoutShort) : 0;
  const hasBorder = tile.borderStyle !== undefined || tile.borderColor !== undefined || tile.borderWidth !== undefined;
  const borderCss: React.CSSProperties = hasBorder
    ? {
        borderStyle: tile.borderStyle ?? 'solid',
        borderColor: tile.borderColor ?? 'var(--border-strong)',
        borderWidth: tile.borderWidth ?? 1,
        ...(tile.type === 'callout' ? ({ '--tile-border-left-width': `${tile.borderWidth ?? 1}px` } as React.CSSProperties) : {}),
      }
    : {};
  const radiusCss: React.CSSProperties = tile.borderRadius !== undefined ? ({ '--tile-radius': `${tile.borderRadius}px` } as React.CSSProperties) : {};

  return (
    <div
      className={`tile tile-${tile.type}${selected ? ' selected' : ''}${tile.type === 'callout' ? ` tone-${tile.tone ?? 'indigo'}` : ''} hs-${tile.headerStyle ?? 'glass'} bs-${tile.bodyStyle ?? 'glass'}${tile.tint ? ' has-tint' : ''}${tile.toneColor ? ' has-tone-color' : ''}${hasBorder ? ' has-custom-border' : ''}${popoutCls}${connecting ? ' connecting-source' : ''}${connectTarget ? ' connect-target' : ''}`}
      style={{
        left: tile.x,
        top: tile.y,
        width: tile.w,
        height: tile.h,
        zIndex,
        ...(tile.tint ? ({ '--tint': tile.tint } as React.CSSProperties) : {}),
        ...(tile.toneColor ? ({ '--tone': tile.toneColor } as React.CSSProperties) : {}),
        ...(popout ? ({ '--popout-tab-w': `${POPOUT_TAB_W}px`, '--popout-tab-h': `${popoutTabH}px` } as React.CSSProperties) : {}),
        ...radiusCss,
        ...borderCss,
      }}
      onPointerDownCapture={(e) => {
        // While drawing an arrow, any click on a tile picks it as the target —
        // capture phase so the header's drag/title handlers don't swallow it.
        if (connectTarget && onConnectClick) {
          e.preventDefault();
          e.stopPropagation();
          onConnectClick();
        }
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        // Clicking a fake link converts it; don't reorder the tile under the pointer.
        if ((e.target as HTMLElement).closest('.fakelink')) return;
        onSelect();
        // Popout tabs get their stacking from the canvas layout, not the layer order.
        if (!tile.popout) bringToFront(page.id, tile.id);
      }}
      data-tile-id={tile.id}
    >
      {popout && (
        <div
          className="popout-tab-rail"
          onPointerDown={(e) => {
            // Always stop here: letting the tile reorder itself on mousedown
            // moves the button in the DOM and swallows the click.
            e.stopPropagation();
            if ((e.target as HTMLElement).closest('button')) return;
            onPopoutDragStart?.(e);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onTogglePopout?.();
          }}
          title={popout.hostId ? `Drag to re-clip onto another tile, or double-click to ${popoutOpen ? 'collapse' : 'open'}` : `Drag to move, or double-click to ${popoutOpen ? 'collapse' : 'open'}`}
        >
          <button
            className="popout-tab-btn"
            title={popoutOpen ? 'Collapse popout' : 'Open popout'}
            aria-label={popoutOpen ? 'Collapse popout' : 'Open popout'}
            aria-expanded={popoutOpen}
            onClick={(e) => {
              e.stopPropagation();
              onTogglePopout?.();
            }}
          >
            {popoutOpen
              ? popoutSide === 'left' ? <PanelLeftClose size={13} /> : <PanelRightClose size={13} />
              : popoutSide === 'left' ? <PanelLeftOpen size={13} /> : <PanelRightOpen size={13} />}
          </button>
          <span className="popout-tab-label" title={popoutLabel}>{popoutShort}</span>
          <GripVertical size={12} className="popout-tab-grip" />
          <button
            className="popout-tab-btn popout-tab-close"
            title="Turn back into a normal tile"
            aria-label="Turn back into a normal tile"
            onClick={(e) => {
              e.stopPropagation();
              onUnpopout?.();
            }}
          >
            <X size={12} />
          </button>
        </div>
      )}
      {header}
      {bareImage && (
        <div className="tile-bare-bar" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="tile-bare-btn"
            title="Drag to move"
            aria-label="Drag to move"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              onDragStart(e);
            }}
          >
            <GripVertical size={13} />
          </button>
          <div className="spacer" />
          <button
            type="button"
            className="tile-bare-btn"
            title="Tile appearance"
            aria-label="Tile appearance"
            onClick={(e) => {
              if (styleOpen) {
                setStyleOpen(false);
                return;
              }
              const r = e.currentTarget.getBoundingClientRect();
              setStylePos({ left: Math.max(8, Math.min(r.right - 268, window.innerWidth - 276)), top: r.bottom + 6 });
              setStyleOpen(true);
            }}
          >
            <Palette size={13} />
          </button>
          <button type="button" className="tile-bare-btn" title="Duplicate tile" aria-label="Duplicate tile" onClick={() => duplicateTile(page.id, tile.id)}>
            <Copy size={13} />
          </button>
          <button type="button" className="tile-bare-btn" title="Delete tile" aria-label="Delete tile" onClick={() => removeTile(page.id, tile.id)}>
            <Trash2 size={13} />
          </button>
        </div>
      )}
      <div
        className={`tile-body${noPad ? ' no-pad' : ''}${bareImage ? ' image-bare' : ''}${editing && (tile.type === 'note' || tile.type === 'callout') ? ' editing' : ''} align-${tile.textAlign ?? 'left'}`}
        style={tile.textAlign ? { textAlign: tile.textAlign } : undefined}
        onDoubleClick={(e) => {
          // Double-clicking a note or callout still opens the editor; other tiles
          // use the Edit button in the header so double-clicks never interfere.
          if (editing) return;
          if (tile.type === 'note' || tile.type === 'callout' || tile.type === 'flowchart' || pluginTile) {
            e.stopPropagation();
            onStartEdit();
          }
        }}
      >
        {body}
      </div>
      {!popout && <div className="tile-resize" onPointerDown={onResizeStart} title="Drag to resize" />}
      {imgMenu && !editing && createPortal(
        <div
          ref={imgMenuRef}
          className="md-img-menu"
          style={{ position: 'fixed', left: imgMenu.left, top: imgMenu.top }}
          role="group"
          aria-label="Image alignment"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {ALIGN_OPTIONS.filter((o) => o.id !== 'justify').map((o) => {
            const active = (noteImages[imgMenu.index] ?? 'center') === o.id;
            return (
              <button
                key={o.id}
                type="button"
                className={`md-img-menu-btn${active ? ' active' : ''}`}
                title={o.label}
                aria-label={o.label}
                aria-pressed={active}
                onClick={() => setNoteImageAlign(imgMenu.index, o.id as ImageAlign)}
              >
                {o.icon}
              </button>
            );
          })}
        </div>,
        document.body,
      )}
      {aiOpen && aiPos && createPortal(
        <div
          className="ai-pop"
          style={{ position: 'fixed', left: aiPos.left, top: aiPos.top }}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <div className="fm-pop-head">
            <Sparkles size={13} />
            <span>Generate with AI</span>
            <button className="icon-btn" style={{ width: 22, height: 22, marginLeft: 'auto' }} onClick={() => setAiOpen(false)} title="Close">
              <X size={13} />
            </button>
          </div>
          <div className="ai-pop-model">
            {aiSettings.provider} · {aiSettings.model || 'default model'}
          </div>
          {!aiResult && (
            <button className="btn btn-sm btn-primary" onClick={() => void runAi()} disabled={aiBusy}>
              <Sparkles size={13} /> {aiBusy ? 'Generating…' : 'Generate flashcards & MCQs from this tile'}
            </button>
          )}
          {aiError && <div className="ai-pop-error">{aiError}</div>}
          {aiResult && (
            <>
              <div className="ai-pop-section">Flashcards · {aiResult.flashcards.length}</div>
              <div className="ai-pop-list">
                {aiResult.flashcards.map((c, i) => (
                  <label key={i} className="ai-pop-item">
                    <input type="checkbox" checked={!!aiSelected.cards[i]} onChange={(e) => setAiSelected((s) => ({ ...s, cards: s.cards.map((v, vi) => (vi === i ? e.target.checked : v)) }))} />
                    <span>
                      <strong>{c.front}</strong>
                      <small>{c.back}</small>
                    </span>
                  </label>
                ))}
                {aiResult.flashcards.length === 0 && <div className="ai-pop-empty">None</div>}
              </div>
              <div className="ai-pop-section">MCQs · {aiResult.mcqs.length}</div>
              <div className="ai-pop-list">
                {aiResult.mcqs.map((q, i) => (
                  <label key={i} className="ai-pop-item">
                    <input type="checkbox" checked={!!aiSelected.mcqs[i]} onChange={(e) => setAiSelected((s) => ({ ...s, mcqs: s.mcqs.map((v, vi) => (vi === i ? e.target.checked : v)) }))} />
                    <span>
                      <strong>{q.stem}</strong>
                      <small>
                        {q.options.length} options · answer {q.correct.map((c) => String.fromCharCode(65 + c)).join(', ')}
                      </small>
                    </span>
                  </label>
                ))}
                {aiResult.mcqs.length === 0 && <div className="ai-pop-empty">None</div>}
              </div>
              <div className="fm-pop-actions">
                <button className="btn btn-sm btn-ghost" onClick={() => setAiResult(null)}>
                  Regenerate
                </button>
                <button className="btn btn-sm btn-primary" onClick={acceptAi} disabled={!aiSelected.cards.some(Boolean) && !aiSelected.mcqs.some(Boolean)}>
                  Add selected
                </button>
              </div>
            </>
          )}
        </div>,
        document.body,
      )}
      {fmOpen && (
        <div className="fm-pop" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <div className="fm-pop-head">
            <FileCode2 size={13} />
            <span>Tile properties</span>
            <button className="icon-btn" style={{ width: 22, height: 22, marginLeft: 'auto' }} onClick={() => setFmOpen(false)} title="Close">
              <X size={13} />
            </button>
          </div>
          <FrontmatterEditor
            value={tile.frontmatter}
            onChange={(raw) => setTileFrontmatter(page.id, tile.id, raw)}
            knownKeys={knownKeys}
            onClose={() => setFmOpen(false)}
            autoFocus
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Flashcards tile
// ---------------------------------------------------------------------------
function FlashcardsBody({
  page,
  tile,
  cards,
  addCard,
  updateCard,
  deleteCard,
  startQuiz,
}: {
  page: Page;
  tile: Tile;
  cards: Flashcard[];
  addCard: (pageId: string, tileId: string, front: string, back: string, extra?: Partial<Flashcard>) => void;
  updateCard: (id: string, patch: Partial<Pick<Flashcard, 'front' | 'back'>>) => void;
  deleteCard: (id: string) => void;
  startQuiz: (pageId?: string | null, mode?: 'all' | 'cards' | 'mcqs') => void;
}) {
  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState<'basic' | 'cloze'>('basic');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [cloze, setCloze] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFront, setEditFront] = useState('');
  const [editBack, setEditBack] = useState('');
  const frontRef = useRef<HTMLTextAreaElement>(null);

  const own = (tile.cardIds ?? []).map((id) => cards.find((c) => c.id === id)).filter((c): c is Flashcard => !!c);
  const now = Date.now();
  const due = own.filter((c) => c.reps > 0 && isDue(c, now)).length;
  const fresh = own.filter((c) => c.reps === 0).length;

  useEffect(() => {
    if (adding) frontRef.current?.focus();
  }, [adding]);

  const submit = () => {
    if (mode === 'cloze') {
      const nums = clozeNumbers(cloze);
      if (!nums.length) return;
      for (const n of nums) addCard(page.id, tile.id, `Cloze ${n}`, '', { kind: 'cloze', clozeText: cloze.trim(), clozeIndex: n });
      setCloze('');
      frontRef.current?.focus();
      return;
    }
    if (!front.trim() || !back.trim()) return;
    addCard(page.id, tile.id, front, back);
    setFront('');
    setBack('');
    frontRef.current?.focus();
  };

  const startEdit = (c: Flashcard) => {
    setEditingId(c.id);
    setEditFront(c.front);
    setEditBack(c.back);
  };

  const saveEdit = () => {
    if (editingId && editFront.trim() && editBack.trim()) updateCard(editingId, { front: editFront.trim(), back: editBack.trim() });
    setEditingId(null);
  };

  return (
    <div>
      {own.length === 0 && !adding && <div className="tile-placeholder">No cards yet. Add your first question →</div>}
      <div className="fc-list">
        {own.map((c) => {
          if (editingId === c.id) {
            return (
              <div key={c.id} className="fc-form" onClick={(e) => e.stopPropagation()}>
                <label>Front</label>
                <textarea value={editFront} onChange={(e) => setEditFront(e.target.value)} autoFocus />
                <label>Back</label>
                <textarea value={editBack} onChange={(e) => setEditBack(e.target.value)} />
                <div className="fc-form-actions">
                  <button className="btn btn-sm btn-ghost" onClick={() => setEditingId(null)}>
                    Cancel
                  </button>
                  <button className="btn btn-sm btn-primary" onClick={saveEdit}>
                    Save
                  </button>
                </div>
              </div>
            );
          }
          const status = c.reps === 0 ? 'new' : isDue(c, now) ? 'due' : 'scheduled';
          return (
            <div key={c.id} className="fc-item" onClick={() => startEdit(c)} title="Click to edit">
              <div className="fc-item-front">
                {c.kind === 'cloze' && c.clozeText ? renderClozeQuestion(c.clozeText, c.clozeIndex ?? 1) : c.kind === 'occlusion' ? `🖼 ${c.front}` : c.front}
              </div>
              <div className="fc-item-meta">
                {status === 'new' && <span className="fc-pill new">New</span>}
                {status === 'due' && <span className="fc-pill due">Due</span>}
                {status === 'scheduled' && (
                  <span className="fc-pill">
                    <Clock size={10} style={{ verticalAlign: '-1px', marginRight: 3 }} />
                    {describeInterval(Math.max(1, Math.ceil((c.due - now) / 86400000)))}
                  </span>
                )}
                <span style={{ flex: 1 }} />
                <button
                  className="icon-btn"
                  style={{ width: 20, height: 20 }}
                  title="Delete card"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteCard(c.id);
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {adding ? (
        <div className="fc-form" onClick={(e) => e.stopPropagation()}>
          <div className="fc-mode-tabs">
            <button type="button" className={`fc-mode-tab${mode === 'basic' ? ' active' : ''}`} onClick={() => setMode('basic')}>
              Basic
            </button>
            <button type="button" className={`fc-mode-tab${mode === 'cloze' ? ' active' : ''}`} onClick={() => setMode('cloze')}>
              Cloze
            </button>
          </div>
          {mode === 'cloze' ? (
            <>
              <label>Cloze text — wrap deletions in {'{{c1::…}}'}</label>
              <textarea
                ref={frontRef}
                value={cloze}
                onChange={(e) => setCloze(e.target.value)}
                placeholder="The {{c1::left ventricle}} pumps blood to the {{c2::aorta}}."
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
                  if (e.key === 'Escape') setAdding(false);
                }}
              />
              <div className="fc-cloze-hint">Each cloze number becomes its own card. Add a hint with {'{{c1::answer::hint}}'}.</div>
            </>
          ) : (
            <>
              <label>Front — question</label>
              <textarea
                ref={frontRef}
                value={front}
                onChange={(e) => setFront(e.target.value)}
                placeholder="e.g. What is the most common cause of HFpEF?"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
                  if (e.key === 'Escape') setAdding(false);
                }}
              />
              <label>Back — answer</label>
              <textarea
                value={back}
                onChange={(e) => setBack(e.target.value)}
                placeholder="Supports **markdown** and [[wikilinks]]"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
                  if (e.key === 'Escape') setAdding(false);
                }}
              />
            </>
          )}
          <div className="fc-form-actions">
            <button className="btn btn-sm btn-ghost" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button className="btn btn-sm btn-primary" onClick={submit} disabled={mode === 'cloze' ? !/\{\{c\d+::/.test(cloze) : !front.trim() || !back.trim()}>
              <Plus size={13} /> Add card
            </button>
          </div>
        </div>
      ) : (
        <button className="fc-add" onClick={() => setAdding(true)}>
          <Plus size={14} /> Add card
        </button>
      )}

      {own.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
          <button className="btn btn-sm btn-primary" onClick={() => startQuiz(page.id, 'all')} disabled={due + fresh === 0} title={due + fresh === 0 ? 'Nothing due right now' : 'Review this page’s cards and MCQs'}>
            <CheckCircle2 size={13} /> Review {due + fresh > 0 ? `(${due + fresh})` : ''}
          </button>
          <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
            {due} due · {fresh} new
          </span>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Checklist tile
// ---------------------------------------------------------------------------
function ChecklistBody({ tile, patch }: { tile: Tile; patch: (p: Partial<Tile>) => void }) {
  const items = tile.items ?? [];
  const [draft, setDraft] = useState('');
  const done = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;

  const toggle = (id: string) => patch({ items: items.map((i) => (i.id === id ? { ...i, done: !i.done } : i)) });
  const remove = (id: string) => patch({ items: items.filter((i) => i.id !== id) });
  const add = () => {
    if (!draft.trim()) return;
    patch({ items: [...items, { id: uid('i-'), text: draft.trim(), done: false }] });
    setDraft('');
  };

  return (
    <div>
      {items.length > 0 && (
        <>
          <div className="check-progress">
            <div style={{ width: `${pct}%` }} />
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginBottom: 4 }}>
            {done} of {items.length} done
          </div>
        </>
      )}
      {items.map((it) => (
        <div key={it.id} className={`check-item${it.done ? ' done' : ''}`}>
          <button className="check-box" onClick={() => toggle(it.id)} aria-label={it.done ? 'Mark as not done' : 'Mark as done'}>
            {it.done && <Check size={12} strokeWidth={3} />}
          </button>
          <span className="check-text">{it.text}</span>
          <button className="check-del" onClick={() => remove(it.id)} title="Remove item">
            <X size={13} />
          </button>
        </div>
      ))}
      <div className="check-add">
        <Plus size={14} />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
          }}
          placeholder="Add an item…"
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Flowchart tile
// ---------------------------------------------------------------------------
function FlowchartTileBody({ tile, onStartEdit }: { tile: Tile; onStartEdit: () => void }) {
  const chart = useMemo(() => parseFlowchartTile(tile.content, tile.id, tile.title), [tile.content, tile.id, tile.title]);
  if (!chart.nodes.length) {
    return (
      <div className="flow-tile-empty">
        <GitBranch size={22} />
        <div>No flowchart yet</div>
        <small>Double-click to open the flowchart editor, or generate one with AI.</small>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onStartEdit();
          }}
        >
          <Pencil size={12} /> Open editor
        </button>
      </div>
    );
  }
  return (
    <div className="flow-tile-view" title="Double-click to edit this flowchart">
      <FlowchartPreview chart={chart} />
      <button
        type="button"
        className="btn btn-sm flow-tile-edit"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onStartEdit();
        }}
        title="Open the flowchart editor"
      >
        <Pencil size={12} /> Edit flowchart
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Link tile
// ---------------------------------------------------------------------------
function LinkBody({ tile, editing, patch, onStartEdit, onStopEdit }: { tile: Tile; editing: boolean; patch: (p: Partial<Tile>) => void; onStartEdit: () => void; onStopEdit: () => void }) {
  const [label, setLabel] = useState(tile.label ?? '');
  const [url, setUrl] = useState(tile.url ?? '');
  useEffect(() => {
    if (editing) {
      setLabel(tile.label ?? '');
      setUrl(tile.url ?? '');
    }
  }, [editing, tile.label, tile.url]);

  if (editing) {
    return (
      <div className="link-edit" onClick={(e) => e.stopPropagation()}>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label" autoFocus />
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        <div className="fc-form-actions">
          <button className="btn btn-sm btn-ghost" onClick={onStopEdit}>
            Cancel
          </button>
          <button
            className="btn btn-sm btn-primary"
            onClick={() => {
              patch({ label: label.trim() || 'Reference', url: url.trim() });
              onStopEdit();
            }}
          >
            Save
          </button>
        </div>
      </div>
    );
  }
  const href = /^https?:\/\//i.test(tile.url ?? '') ? tile.url! : `https://${tile.url ?? ''}`;
  return (
    <div className="link-card">
      <a href={href} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>
        {tile.label || 'Reference'} <ExternalLink size={12} style={{ verticalAlign: '-1px' }} />
      </a>
      <span className="link-url">{tile.url}</span>
      <button type="button" className="btn btn-sm btn-ghost link-edit-btn" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onStartEdit(); }} title="Edit link">
        <Pencil size={12} /> Edit
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// MCQ tile
// ---------------------------------------------------------------------------
function McqBody({ page, tile }: { page: Page; tile: Tile }) {
  const questions = useStore((s) => s.ws.questions) ?? [];
  const addQuestion = useStore((s) => s.addQuestion);
  const deleteQuestion = useStore((s) => s.deleteQuestion);
  const startQuiz = useStore((s) => s.startQuiz);
  const [adding, setAdding] = useState(false);
  const [stem, setStem] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [correct, setCorrect] = useState<number[]>([0]);
  const [explanation, setExplanation] = useState('');
  const [topic, setTopic] = useState('');

  const own = (tile.questionIds ?? []).map((id) => questions.find((q) => q.id === id)).filter((q): q is NonNullable<typeof q> => !!q);
  const now = Date.now();
  const due = own.filter((q) => q.reps > 0 && q.due <= now).length;
  const fresh = own.filter((q) => q.reps === 0).length;

  const toggleCorrect = (i: number) => {
    setCorrect((c) => (c.includes(i) ? c.filter((x) => x !== i) : [...c, i].sort((a, b) => a - b)));
  };

  const submit = () => {
    const opts = options.map((o) => o.trim()).filter(Boolean);
    if (!stem.trim() || opts.length < 2 || correct.some((c) => c >= opts.length) || correct.length === 0) return;
    addQuestion(page.id, tile.id, { stem, options: opts, correct, explanation, topic: topic || undefined });
    setStem('');
    setOptions(['', '', '', '']);
    setCorrect([0]);
    setExplanation('');
    setTopic('');
    setAdding(false);
  };

  return (
    <div>
      {own.length === 0 && !adding && <div className="tile-placeholder">No questions yet. Write a clinical vignette or generate some with AI →</div>}
      <div className="fc-list">
        {own.map((q) => (
          <div key={q.id} className="fc-item mcq-item" title="Click to delete">
            <div className="fc-item-front">{q.stem}</div>
            <div className="fc-item-meta">
              <span className="fc-pill">{q.options.length} options</span>
              {q.topic && <span className="fc-pill new">{q.topic}</span>}
              <span style={{ flex: 1 }} />
              <button
                className="icon-btn"
                style={{ width: 20, height: 20 }}
                title="Delete question"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteQuestion(q.id);
                }}
              >
                <X size={12} />
              </button>
            </div>
          </div>
        ))}
      </div>

      {adding ? (
        <div className="fc-form" onClick={(e) => e.stopPropagation()}>
          <label>Clinical vignette / stem</label>
          <textarea value={stem} onChange={(e) => setStem(e.target.value)} placeholder="A 68-year-old man presents with…" autoFocus />
          <label>Options — tick the correct one(s)</label>
          {options.map((o, i) => (
            <div key={i} className="mcq-opt-row">
              <button type="button" className={`mcq-correct-toggle${correct.includes(i) ? ' on' : ''}`} onClick={() => toggleCorrect(i)} title="Mark as correct">
                {correct.includes(i) ? <Check size={12} /> : String.fromCharCode(65 + i)}
              </button>
              <input value={o} onChange={(e) => setOptions(options.map((x, xi) => (xi === i ? e.target.value : x)))} placeholder={`Option ${String.fromCharCode(65 + i)}`} />
            </div>
          ))}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOptions([...options, ''])}>
            <Plus size={12} /> Add option
          </button>
          <label>Explanation</label>
          <textarea value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="Why the answer is right and the distractors are wrong" />
          <label>Topic (optional)</label>
          <input className="mcq-topic-input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. Cardiology" />
          <div className="fc-form-actions">
            <button className="btn btn-sm btn-ghost" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button className="btn btn-sm btn-primary" onClick={submit} disabled={!stem.trim() || options.filter((o) => o.trim()).length < 2 || correct.length === 0}>
              <Plus size={13} /> Add question
            </button>
          </div>
        </div>
      ) : (
        <button className="fc-add" onClick={() => setAdding(true)}>
          <Plus size={14} /> Add question
        </button>
      )}

      {own.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
          <button className="btn btn-sm btn-primary" onClick={() => startQuiz(page.id, 'mcqs')} disabled={due + fresh === 0} title="Review this page’s MCQs">
            <CheckCircle2 size={13} /> Review MCQs {due + fresh > 0 ? `(${due + fresh})` : ''}
          </button>
          <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
            {due} due · {fresh} new
          </span>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Image occlusion tile
// ---------------------------------------------------------------------------
function OcclusionBody({ page, tile, patch }: { page: Page; tile: Tile; patch: (p: Partial<Tile>) => void }) {
  const addAttachment = useStore((s) => s.addAttachment);
  const attachments = useStore((s) => s.ws.attachments);
  const syncOcclusionCards = useStore((s) => s.syncOcclusionCards);
  const pushToast = useStore((s) => s.pushToast);
  const inputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [labelDraft, setLabelDraft] = useState('');
  const [pending, setPending] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [pendingStyle, setPendingStyle] = useState<OcclusionStyle>('cover');
  const [saved, setSaved] = useState(false);

  const src = tile.image ? (tile.image.startsWith('data:') ? tile.image : findAttachment(attachments, tile.image)) : undefined;
  const rects = tile.occlusions ?? [];
  const mode = tile.occlusionMode ?? 'per-label';
  const reveal = tile.occlusionReveal ?? 'all';
  const groups = tile.occlusionGroups ?? [];
  const defaultStyle = tile.occlusionStyle ?? 'cover';
  const showLabels = tile.occlusionShowLabels !== false;
  const specs = buildOcclusionCards(rects, { mode, groups, reveal, style: defaultStyle });
  const cardCount = specs.length;
  const coverCount = rects.filter((r) => !isLabelRect(r, defaultStyle)).length;
  const labelCount = rects.length - coverCount;

  const setMode = (next: typeof mode) => {
    if (next === 'custom' && groups.length === 0 && rects.length) {
      // Start with one group per box so the user can merge them.
      patch({ occlusionMode: next, occlusionGroups: rects.map((r) => ({ id: uid('g-'), rectIds: [r.id] })) });
    } else {
      patch({ occlusionMode: next });
    }
  };

  const toggleGroupBox = (groupId: string, rectId: string) => {
    patch({
      occlusionGroups: groups.map((g) =>
        g.id === groupId ? { ...g, rectIds: g.rectIds.includes(rectId) ? g.rectIds.filter((x) => x !== rectId) : [...g.rectIds, rectId] } : g,
      ),
    });
  };

  const addGroup = () => patch({ occlusionGroups: [...groups, { id: uid('g-'), rectIds: [] }] });
  const removeGroup = (groupId: string) => patch({ occlusionGroups: groups.filter((g) => g.id !== groupId) });

  const onFile = async (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const path = await addAttachment(page.id, file);
      patch({ image: path, occlusions: [] });
    } catch {
      // ignore
    }
  };

  const pct = (e: React.PointerEvent) => {
    const el = stageRef.current!;
    const r = el.getBoundingClientRect();
    // Measure the padding box (inside the 1px border) so percentages match the absolutely positioned boxes.
    const left = r.left + el.clientLeft;
    const top = r.top + el.clientTop;
    return { x: Math.max(0, Math.min(100, ((e.clientX - left) / el.clientWidth) * 100)), y: Math.max(0, Math.min(100, ((e.clientY - top) / el.clientHeight) * 100)) };
  };

  const onDown = (e: React.PointerEvent) => {
    if (!src) return;
    // Pressing an existing box or label selects it instead of drawing a new one.
    if ((e.target as HTMLElement).closest('[data-occ-id]')) return;
    e.stopPropagation();
    const p = pct(e);
    setStart(p);
    setDrawing({ x: p.x, y: p.y, w: 0, h: 0 });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start) return;
    const p = pct(e);
    setDrawing({ x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) });
  };
  const onUp = () => {
    if (!start || !drawing) return;
    setStart(null);
    if (drawing.w < 2 || drawing.h < 2) {
      setDrawing(null);
      return;
    }
    setPending(drawing);
    setDrawing(null);
    setLabelDraft('');
    setPendingStyle(defaultStyle);
  };

  const addRect = () => {
    if (!pending) return;
    const rect: OcclusionRect = {
      id: uid('o-'),
      x: Math.round(pending.x * 10) / 10,
      y: Math.round(pending.y * 10) / 10,
      w: Math.round(pending.w * 10) / 10,
      h: Math.round(pending.h * 10) / 10,
      label: labelDraft.trim() || 'Label',
      ...(pendingStyle !== defaultStyle ? { style: pendingStyle } : {}),
    };
    patch({ occlusions: [...rects, rect] });
    setPending(null);
    setLabelDraft('');
  };

  const setRectStyle = (id: string, style: OcclusionStyle) => {
    patch({ occlusions: rects.map((r) => (r.id === id ? { ...r, style: style === defaultStyle ? undefined : style } : r)) });
  };

  const saveCards = () => {
    if (!tile.image || rects.length === 0) return;
    syncOcclusionCards(page.id, tile.id);
    setSaved(true);
    pushToast(`Saved ${cardCount} occlusion card${cardCount === 1 ? '' : 's'}`);
    setTimeout(() => setSaved(false), 1800);
  };

  if (!src) {
    return (
      <div className="image-drop" onClick={() => inputRef.current?.click()}>
        <ImagePlus size={22} />
        <span>
          Add a diagram to label or occlude
          <br />
          or click to browse
        </span>
        <input ref={inputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
    );
  }

  return (
    <div>
      <div ref={stageRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
        <OcclusionPicture
          src={src}
          rects={rects}
          defaultStyle={defaultStyle}
          editing
          showLabels={showLabels}
          onRemove={(id) => patch({ occlusions: rects.filter((x) => x.id !== id) })}
        />
        {drawing && <div className="occlusion-box drawing" style={{ position: 'absolute', left: `${drawing.x}%`, top: `${drawing.y}%`, width: `${drawing.w}%`, height: `${drawing.h}%` }} />}
      </div>
      {pending ? (
        <div className="occlusion-label-row" onPointerDown={(e) => e.stopPropagation()}>
          <input autoFocus value={labelDraft} onChange={(e) => setLabelDraft(e.target.value)} placeholder="Label for this region…" onKeyDown={(e) => { if (e.key === 'Enter') addRect(); if (e.key === 'Escape') setPending(null); }} />
          <div className="occlusion-seg" role="radiogroup" aria-label="Region style">
            {(
              [
                { id: 'cover', label: 'Cover box' },
                { id: 'label', label: 'Label' },
              ] as const
            ).map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={pendingStyle === s.id} className={`occlusion-seg-btn${pendingStyle === s.id ? ' active' : ''}`} onClick={() => setPendingStyle(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
          <button className="btn btn-sm btn-primary" onClick={addRect}>
            Add
          </button>
        </div>
      ) : (
        <div className="occlusion-hint">Drag on the image to draw a region, then type its label. Choose a cover box (hides the region) or a label (written on the picture).</div>
      )}
      {rects.length > 0 && (
        <div className="occlusion-options" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <div className="occlusion-opt-row">
            <span className="occlusion-opt-label">Regions</span>
            <div className="occlusion-seg" role="radiogroup" aria-label="Default region style">
              {(
                [
                  { id: 'cover', label: 'Cover boxes' },
                  { id: 'label', label: 'Labels' },
                ] as const
              ).map((s) => (
                <button key={s.id} type="button" role="radio" aria-checked={defaultStyle === s.id} className={`occlusion-seg-btn${defaultStyle === s.id ? ' active' : ''}`} onClick={() => patch({ occlusionStyle: s.id })}>
                  {s.label}
                </button>
              ))}
            </div>
            <label className="occlusion-check">
              <input type="checkbox" checked={showLabels} onChange={(e) => patch({ occlusionShowLabels: e.target.checked })} />
              <span>Show labels while editing</span>
            </label>
          </div>
          <div className="occlusion-region-list">
            {rects.map((r) => (
              <div key={r.id} className="occlusion-region-row">
                <span className="occlusion-region-name">{r.label || 'Label'}</span>
                <div className="occlusion-seg" role="radiogroup" aria-label={`Style for ${r.label || 'region'}`}>
                  {(
                    [
                      { id: 'cover', label: 'Cover' },
                      { id: 'label', label: 'Label' },
                    ] as const
                  ).map((s) => (
                    <button key={s.id} type="button" role="radio" aria-checked={rectStyle(r, defaultStyle) === s.id} className={`occlusion-seg-btn${rectStyle(r, defaultStyle) === s.id ? ' active' : ''}`} onClick={() => setRectStyle(r.id, s.id)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="occlusion-opt-row">
            <span className="occlusion-opt-label">Cards</span>
            <div className="occlusion-seg" role="radiogroup" aria-label="Occlusion card mode">
              {(
                [
                  { id: 'per-label', label: 'One per label' },
                  { id: 'all', label: 'One for all' },
                  { id: 'custom', label: 'Custom groups' },
                ] as const
              ).map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={`occlusion-seg-btn${mode === m.id ? ' active' : ''}`} onClick={() => setMode(m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <div className="occlusion-opt-row">
            <span className="occlusion-opt-label">On flip</span>
            <div className="occlusion-seg" role="radiogroup" aria-label="Occlusion reveal mode">
              {(
                [
                  { id: 'all', label: 'Reveal all labels' },
                  { id: 'targets', label: 'Reveal asked only' },
                ] as const
              ).map((r) => (
                <button key={r.id} type="button" role="radio" aria-checked={reveal === r.id} className={`occlusion-seg-btn${reveal === r.id ? ' active' : ''}`} onClick={() => patch({ occlusionReveal: r.id })}>
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          {mode === 'custom' && (
            <div className="occlusion-groups">
              {groups.map((g, gi) => (
                <div key={g.id} className="occlusion-group">
                  <div className="occlusion-group-head">
                    <strong>Card {gi + 1}</strong>
                    <span className="occlusion-group-count">{g.rectIds.length} box{g.rectIds.length === 1 ? '' : 'es'}</span>
                    <button type="button" className="icon-btn" style={{ width: 20, height: 20, marginLeft: 'auto' }} title="Remove this card" onClick={() => removeGroup(g.id)}>
                      <X size={11} />
                    </button>
                  </div>
                  <div className="occlusion-group-boxes">
                    {rects.map((r) => (
                      <label key={r.id} className={`occlusion-group-box${g.rectIds.includes(r.id) ? ' on' : ''}`}>
                        <input type="checkbox" checked={g.rectIds.includes(r.id)} onChange={() => toggleGroupBox(g.id, r.id)} />
                        <span>{r.label || 'Label'}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              <button type="button" className="btn btn-sm btn-ghost" onClick={addGroup}>
                <Plus size={12} /> Add card group
              </button>
            </div>
          )}
          <div className="occlusion-summary">
            {cardCount} card{cardCount === 1 ? '' : 's'} will be created
            {coverCount > 0 && ` · ${coverCount} cover box${coverCount === 1 ? '' : 'es'}`}
            {labelCount > 0 && ` · ${labelCount} label${labelCount === 1 ? '' : 's'}`}
            {mode === 'per-label' && ' — each region is asked on its own card'}
            {mode === 'all' && ' — every region is hidden on one card'}
            {mode === 'custom' && ' — each group is one card'}
            {reveal === 'targets' && '; only the asked labels are revealed on flip'}
          </div>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
        <button className="btn btn-sm btn-primary" onClick={saveCards} disabled={rects.length === 0 || cardCount === 0}>
          <CheckCircle2 size={13} /> {saved ? 'Saved' : `Save ${cardCount} card${cardCount === 1 ? '' : 's'}`}
        </button>
        <button className="btn btn-sm btn-ghost" onClick={() => inputRef.current?.click()}>
          Change image
        </button>
        <input ref={inputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Image tile
// ---------------------------------------------------------------------------
function ImageBody({ tile, patch, onDragStart, selected }: { tile: Tile; patch: (p: Partial<Tile>) => void; onDragStart: (e: React.PointerEvent) => void; selected: boolean }) {
  const [over, setOver] = useState(false);
  const [editingCaption, setEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingCaption) captionRef.current?.focus();
  }, [editingCaption]);

  const startCaption = () => {
    setCaptionDraft(tile.caption ?? '');
    setEditingCaption(true);
  };
  const commitCaption = () => {
    patch({ caption: captionDraft.trim() || undefined });
    setEditingCaption(false);
  };

  const readFile = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const base = file.name.replace(/\.[^.]+$/, '');
      patch({ src: String(reader.result), caption: tile.caption || (base && base !== 'image' ? base : 'Pasted image'), imageScale: undefined });
    };
    reader.readAsDataURL(file);
  };

  // Pasting while the image tile is selected replaces its picture.
  const captionRefLatest = useRef(tile.caption);
  captionRefLatest.current = tile.caption;
  const patchRef = useRef(patch);
  patchRef.current = patch;
  useEffect(() => {
    if (!selected) return;
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const file = clipboardImage(e.clipboardData);
      if (!file) return;
      e.preventDefault();
      const reader = new FileReader();
      reader.onload = () => {
        const base = file.name.replace(/\.[^.]+$/, '');
        patchRef.current({ src: String(reader.result), caption: captionRefLatest.current || (base && base !== 'image' ? base : 'Pasted image'), imageScale: undefined });
      };
      reader.readAsDataURL(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [selected]);

  const align = imageAlignOf(tile.textAlign);
  const scale = tile.imageScale ?? 1;
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [stage, setStage] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [handle, setHandle] = useState<{ x: number; y: number } | null>(null);
  const [resizing, setResizing] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => setImgFailed(false), [tile.src]);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const patchRefLatest = useRef(patch);
  patchRefLatest.current = patch;

  // Measure the picture area so the resize knob can hug the picture's corner.
  useEffect(() => {
    const el = stageRef.current;
    if (!el || !tile.src) return;
    const measure = () => setStage((prev) => (prev.w === el.clientWidth && prev.h === el.clientHeight ? prev : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tile.src, tile.hideHeader, tile.showCaption]);

  // Fitted size of the picture at 100% (contain inside the stage).
  const base = useMemo(() => {
    if (!natural || !stage.w || !stage.h) return null;
    const k = Math.min(stage.w / natural.w, stage.h / natural.h);
    return { w: natural.w * k, h: natural.h * k };
  }, [natural, stage.w, stage.h]);

  useEffect(() => {
    if (!base) {
      setHandle(null);
      return;
    }
    // Without a caption the picture reaches the tile's own resize corner, so keep clear of it.
    const inset = tile.showCaption === false ? 22 : 0;
    setHandle(imageHandlePoint(stage.w, stage.h, base.w * scale, base.h * scale, align, IMAGE_HANDLE_SIZE, inset));
  }, [base, scale, align, stage.w, stage.h, tile.showCaption]);

  const startImageResize = (e: React.PointerEvent) => {
    if (e.button !== 0 || !base) return;
    e.preventDefault();
    e.stopPropagation();
    const world = stageRef.current?.closest('.canvas-world') as HTMLElement | null;
    const zoom = world && world.offsetWidth ? world.getBoundingClientRect().width / world.offsetWidth : 1;
    const startX = e.clientX;
    const startY = e.clientY;
    const startScale = scaleRef.current;
    const { w: baseW, h: baseH } = base;
    setResizing(true);
    const onMove = (ev: PointerEvent) => {
      const next = scaleFromDrag(startScale, (ev.clientX - startX) / zoom, (ev.clientY - startY) / zoom, baseW, baseH, align);
      patchRefLatest.current({ imageScale: next });
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (!tile.src) {
    return (
      <div
        className={`image-drop${over ? ' over' : ''}`}
        onClick={() => inputRef.current?.click()}
        onPaste={(e) => {
          const file = clipboardImage(e.clipboardData);
          if (!file) return;
          e.preventDefault();
          readFile(file);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) readFile(f);
        }}
      >
        <ImagePlus size={22} />
        <span>
          Drop, paste or click to add an image
        </span>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) readFile(f);
            e.target.value = '';
          }}
        />
      </div>
    );
  }
  const showCaption = tile.showCaption !== false;
  const zoomed = scale !== 1;
  return (
    <div className={`image-tile align-${align}${tile.hideHeader ? ' bare' : ''}${zoomed ? ' zoomed' : ''}${resizing ? ' resizing' : ''}`}>
      <div className="image-stage" ref={stageRef}>
        <img
          ref={imgRef}
          src={tile.src}
          alt={tile.caption ?? 'Study image'}
          draggable={false}
          style={zoomed ? { width: `${scale * 100}%`, height: `${scale * 100}%` } : undefined}
          onLoad={(e) => {
            const el = e.currentTarget;
            setNatural(el.naturalWidth && el.naturalHeight ? { w: el.naturalWidth, h: el.naturalHeight } : null);
          }}
          onError={() => setImgFailed(true)}
          onPointerDown={(e) => {
            // In image-only mode the whole picture is the drag handle.
            if (tile.hideHeader && e.button === 0) onDragStart(e);
          }}
          onDoubleClick={(e) => {
            // Double-click the picture to toggle between fit and 2× zoom.
            e.stopPropagation();
            patch({ imageScale: scale === 1 ? 2 : undefined });
          }}
          title={zoomed ? `Image at ${Math.round(scale * 100)}% — double-click to fit` : 'Double-click to zoom to 200%'}
        />
        {handle && !imgFailed && (
          <button
            type="button"
            className="image-resize-handle"
            style={{ left: handle.x, top: handle.y, width: IMAGE_HANDLE_SIZE, height: IMAGE_HANDLE_SIZE }}
            title={`Drag to resize image (${Math.round(scale * 100)}%) — double-click to fit`}
            aria-label="Drag to resize image"
            onPointerDown={startImageResize}
            onDoubleClick={(e) => {
              e.stopPropagation();
              patch({ imageScale: undefined });
            }}
          >
            <MoveDiagonal size={11} />
          </button>
        )}
      </div>
      {!showCaption ? null : editingCaption ? (
        <input
          ref={captionRef}
          className="image-caption-input"
          value={captionDraft}
          placeholder="Add a caption…"
          onChange={(e) => setCaptionDraft(e.target.value)}
          onBlur={commitCaption}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitCaption();
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              setEditingCaption(false);
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      ) : (
        <button type="button" className={`image-caption${tile.caption ? '' : ' empty'}`} onClick={startCaption} title="Edit caption" onDoubleClick={(e) => e.stopPropagation()}>
          {tile.caption || 'Add a caption…'}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// PDF tile
// ---------------------------------------------------------------------------
/** Read the current PDF bytes for a goto effect inside the tile body. */
function PdfTileBody({ pageId, tile, patch, selected }: { pageId: string; tile: Tile; patch: (p: Partial<Tile>) => void; selected: boolean }) {
  const pdfGoto = useStore((s) => s.pdfGoto);
  const pdfDoc = useStore((s) => s.ws.pdfs?.find((d) => d.path === tile.pdfPath));
  const goto = pdfGoto && pdfGoto.mode === 'tile' && pdfGoto.tileId === tile.id && pdfGoto.pageId === pageId ? pdfGoto : null;
  // The header label shows the PDF's name.
  const title = pdfDoc?.title || pdfDoc?.name?.replace(/\.pdf$/i, '') || tile.pdfPath?.split('/').pop()?.replace(/\.pdf$/i, '') || 'PDF';
  useEffect(() => {
    if (tile.title !== title && tile.pdfPath) patch({ title });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title]);
  return (
    <div
      className={`pdf-tile-body${selected ? ' selected' : ''}`}
      onPointerDown={(e) => {
        // Clicks inside the reader shouldn't select/drag the tile, except on the header / frame.
        if ((e.target as HTMLElement).closest('.pdf-tool, .pdf-viewer')) {
          const tag = (e.target as HTMLElement).tagName;
          if (tag !== 'INPUT') e.stopPropagation();
        }
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <PdfViewer
        path={tile.pdfPath!}
        mode="tile"
        tilePageId={pageId}
        tileId={tile.id}
        tile={tile}
        initialPage={tile.pdfPage ?? 1}
        highlight={goto?.rect}
        gotoNonce={goto?.nonce}
      />
    </div>
  );
}

/** Button that opens a hidden file input and stores the chosen PDF, then reports its path. */
export function PdfPickButton({ pageId, onPicked, label, primary }: { pageId: string; onPicked: (path: string, doc: import('../lib/types').PdfDoc) => void; label: string; primary?: boolean }) {
  const addPdf = useStore((s) => s.addPdf);
  const pushToast = useStore((s) => s.pushToast);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      pushToast('Choose a PDF file');
      return;
    }
    setBusy(true);
    try {
      const doc = await addPdf(file, pageId);
      onPicked(doc.path, doc);
      pushToast(`Added “${doc.title ?? doc.name}” to the vault`);
    } catch (e) {
      pushToast(`Couldn’t add the PDF: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className={`btn btn-sm${primary ? ' btn-primary' : ''}`} onClick={() => inputRef.current?.click()} disabled={busy} title="Add a PDF from your computer">
        <PdfIcon size={13} /> {busy ? 'Adding…' : label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        style={{ display: 'none' }}
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </>
  );
}

/** Lucide's FileText with a red accent is enough as a PDF glyph. */
function PdfIcon({ size }: { size: number }) {
  return <FileCode2 size={size} color="var(--rose)" />;
}