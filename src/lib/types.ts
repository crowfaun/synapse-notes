import type { CalloutDef } from './callouts';
import type { TagSettings } from './tags';
import type { CommunityPluginRecord } from '../plugins/community';

/** Tile types that ship with Synapse. Plugins can add more via egisterTileType. */
export type BuiltinTileType = 'note' | 'flashcards' | 'image' | 'checklist' | 'link' | 'callout' | 'mcq' | 'occlusion' | 'flowchart' | 'pdf';

export type TileType = BuiltinTileType | (string & {});

export type Accent = 'indigo' | 'teal' | 'amber' | 'rose' | 'violet' | 'slate';

export interface Tile {
  id: string;
  type: TileType;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Note tile: markdown body. */
  content?: string;
  /** Note tile: optional title override (defaults to the page title). */
  title?: string;
  /** Flashcards tile: ids of cards owned by this tile. */
  cardIds?: string[];
  /** Image tile. */
  src?: string;
  caption?: string;
  /** Image tile: hide the header so only the image (and optional caption) shows. */
  hideHeader?: boolean;
  /** Image tile: show the caption under the image (default true). */
  showCaption?: boolean;
  /** Image tile: zoom factor for the picture inside the tile (1 = fit, default). */
  imageScale?: number;
  /** Checklist tile. */
  items?: { id: string; text: string; done: boolean }[];
  /** Link tile. */
  url?: string;
  label?: string;
  /** Callout tile. */
  tone?: Accent;
  /** Per-tile colour override for the header dot. */
  accent?: Accent;
  /** Custom hex colour for the header dot (overrides `accent`). */
  dotColor?: string;
  /** Custom border style for the tile (overrides the style preset). */
  borderStyle?: 'solid' | 'dashed' | 'dotted' | 'none';
  /** Custom border colour (hex). */
  borderColor?: string;
  /** Custom border width in px. */
  borderWidth?: number;
  /** Custom corner radius in px. */
  borderRadius?: number;
  /** Explicit stacking layer. Higher numbers sit in front; unset uses the tile's order. */
  layer?: number;
  /** When true, clicking the tile does not bring it to the front. */
  lockedLayer?: boolean;
  /** Text and image alignment inside the tile. */
  textAlign?: 'left' | 'center' | 'right' | 'justify';
  /** Tags that apply only to this tile (page tags are inherited by every tile). */
  tags?: string[];
  /** Raw YAML lines of frontmatter that belongs to this tile only. */
  frontmatter?: string;
  /** Visual style of the tile header (default glass). */
  headerStyle?: TileStyle;
  /** Visual style of the tile body (default glass). */
  bodyStyle?: TileStyle;
  /** Tint colour (hex) used by the tinted style. */
  tint?: string;
  /** Custom callout gradient colour (hex). Overrides the preset tone. */
  toneColor?: string;
  /** MCQ tile: ids of questions owned by this tile. */
  questionIds?: string[];
  /** Image occlusion tile: attachment path or data URL of the image. */
  image?: string;
  /** Image occlusion tile: rectangles (percent of image) that hide labels. */
  occlusions?: OcclusionRect[];
  /** Image occlusion tile: how boxes are turned into cards. */
  occlusionMode?: OcclusionMode;
  /** Image occlusion tile: custom card groups (used when mode is "custom"). */
  occlusionGroups?: OcclusionGroup[];
  /** Image occlusion tile: reveal every label on flip, or only the asked ones. */
  occlusionReveal?: 'all' | 'targets';
  /** Image occlusion tile: how each box is shown on the picture (default "cover"). */
  occlusionStyle?: OcclusionStyle;
  /** Image occlusion tile: show the labels on the picture while editing (default true). */
  occlusionShowLabels?: boolean;
  /** When set, the tile is shown as a horizontal popout tab instead of a normal tile. */
  popout?: PopoutState;
    /** PDF tile: vault-relative path of the PDF file. */
    pdfPath?: string;
    /** PDF tile: page currently shown (1-based). */
    pdfPage?: number;
    /** PDF tile: zoom multiplier on top of fit-width (1 = fit width). */
    pdfZoom?: number;
    /** Excerpt tile: where in a PDF this tile came from (for the jump-back link). */
    pdfAnchor?: PdfAnchor;
  }

  /** Points at a location in a PDF: the file, the page (1-based) and an optional region. */
  export interface PdfAnchor {
    path: string;
    page: number;
    rect?: PdfRect;
  }

  /** A PDF stored in the vault, registered so it can be reopened and cited. */
  export interface PdfDoc {
    /** Vault-relative path (e.g. "attachments/Guyton.pdf"). */
    path: string;
    /** Original file name. */
    name: string;
    /** Optional display title (defaults to the file name without extension). */
    title?: string;
    addedAt: number;
    /** Total pages, once known. */
    pageCount?: number;
    /** Last page the user was reading. */
    lastPage?: number;
    /** Reference in the citation library assigned to this PDF. */
    referenceId?: string;
    /** Original file size in bytes. */
    size?: number;
    /** True when the bytes are also kept inline in the workspace as a data URL. */
    inline?: boolean;
    /** Outline (bookmarks) embedded in the PDF, cached when the file was first opened. */
    outline?: PdfOutlineItem[];
  }

  /** One entry of a PDF's embedded outline (table of contents). */
  export interface PdfOutlineItem {
    title: string;
    /** 1-based page the entry points at. */
    page: number;
    /** Nesting depth (0 = top level). */
    depth: number;
  }

  /** A rectangle on a PDF page in normalised page coordinates (0..1, origin top-left). */
  export type PdfRect = [number, number, number, number];

  /** A text highlight in a PDF, with an optional title, colour and note. */
  export interface PdfHighlight {
    id: string;
    /** Vault-relative path of the PDF. */
    path: string;
    /** 1-based page number. */
    page: number;
    /** Highlighted text (whitespace-collapsed). */
    text: string;
    /** Normalised rectangles (0..1) covering the highlighted text, one per line. */
    rects: PdfRect[];
    /** Highlight colour (hex). */
    color: string;
    /** Optional title for the highlight (e.g. "Definition", "Exam pearl"). */
    title?: string;
    /** Optional note attached to the highlight. */
    note?: string;
    /** Free-form tags for searching. */
    tags?: string[];
    createdAt: number;
    updatedAt: number;
  }

  /** A user bookmark inside a PDF: a single page, a page span, or an excerpt. */
  export interface PdfBookmark {
    id: string;
    /** Vault-relative path of the PDF. */
    path: string;
    /** Display label. */
    title: string;
    /** First page (1-based). */
    page: number;
    /** Last page for a page span (inclusive); omitted for a single page. */
    endPage?: number;
    /** Excerpt text when the bookmark points at a highlighted passage. */
    excerpt?: string;
    /** Highlight the bookmark was made from, if any. */
    highlightId?: string;
    /** Optional note. */
    note?: string;
    /** Optional colour (hex) for the bookmark marker. */
    color?: string;
    createdAt: number;
  }

  /** A free-form summary note the user wrote while reading a PDF, tied to a page. */
  export interface PdfNote {
    id: string;
    /** Vault-relative path of the PDF. */
    path: string;
    /** 1-based page the note was written on. */
    page: number;
    /** Optional short heading. */
    title?: string;
    /** Note body (Markdown). */
    text: string;
    createdAt: number;
    updatedAt: number;
  }

  /** A PDF open in the split window beside the canvas. */
  export interface PdfSplitState {
    path: string;
    page: number;
    rect?: PdfRect;
    nonce: number;
    /**
     * Where the pane is docked: `left` sits between the canvas and the right
     * sidebar (the default); `right` lives inside the right sidebar as a tab.
     */
    side?: 'left' | 'right';
  }

  /** A one-off request to jump a PDF view to a location (citation / excerpt link-back). */
  export interface PdfGoto extends PdfAnchor {
    nonce: number;
    mode: 'split' | 'own' | 'tile';
    tileId?: string;
    pageId?: string;
    }

export interface PopoutState {
  /** Host tile the tab is clipped onto, or null for a standalone tab. */
  hostId: string | null;
  /** Which side of the host the tab sits on (default right). */
  side?: 'right' | 'left';
  /** Vertical offset from the host's top edge, in world pixels. */
  offset?: number;
  /** Whether the panel is currently expanded. */
  open?: boolean;
  /** Label shown on the collapsed tab. */
  label?: string;
}

/**
 * How a labelled region is shown on the picture.
 *   cover  — a solid box hides the region; the label is revealed on flip (classic occlusion).
 *   label  — the label is written on the picture (a pointer label); it is hidden on the front of a card.
 */
export type OcclusionStyle = 'cover' | 'label';

/** A labelled region on an image occlusion card, in percent of the image size. */
export interface OcclusionRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Label revealed when the box is uncovered. */
  label: string;
  /** Cover box (default) or pointer label. */
  style?: OcclusionStyle;
  /** Pointer labels: where the label sits relative to the region (default "right"). */
  side?: 'left' | 'right' | 'top' | 'bottom';
}

/** How an occlusion tile's boxes become flashcards. */
export type OcclusionMode = 'per-label' | 'all' | 'custom';

/** A custom occlusion card: the boxes asked together on one card. */
export interface OcclusionGroup {
  id: string;
  rectIds: string[];
}

export interface Page {
  id: string;
  title: string;
  folderId: string | null;
  /** Free-form tags, e.g. "pharm", "high-yield". */
  tags: string[];
  /** Tiles on the page canvas. The main note is the tile with id "main". */
  tiles: Tile[];
  /** Canvas pan offset. */
  viewX: number;
  viewY: number;
  createdAt: number;
  updatedAt: number;
  /** Spaced-repetition review log (epoch ms). */
  reviewedAt?: number[];
  /** Raw YAML lines of custom frontmatter for the page. */
  frontmatter?: string;
  /** Optional header banner image (attachment path or data URL). */
  banner?: string;
  /** Labelled frames grouping tiles on the canvas. */
  groups?: TileGroup[];
  /** Arrows drawn between tiles on the canvas. */
  connectors?: TileConnector[];
  /** Flowcharts drawn on the page (the flowchart editor's data). */
  flowcharts?: Flowchart[];
    /** When set, the page is a full-page PDF reader for that vault-relative PDF path. */
    pdfPath?: string;
}

/** A node in a flowchart. */
export interface FlowNode {
  id: string;
  /** Label text; `\n` starts a new line. */
  text: string;
  /** Shape of the node. */
  shape: FlowShape;
  /** Position in flowchart world coordinates. */
  x: number;
  y: number;
  /** Optional accent colour (hex). */
  color?: string;
}

export type FlowShape = 'process' | 'decision' | 'terminator' | 'data' | 'note';

/** A directed edge between two flowchart nodes. */
export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  /** Label shown on the edge, e.g. "Yes" / "No". */
  label?: string;
  /** Dashed line for optional / secondary paths. */
  dashed?: boolean;
}

/** A flowchart: nodes, edges and the direction it flows in. */
export interface Flowchart {
  id: string;
  title?: string;
  /** Layout direction: top-down or left-right. */
  direction: 'TD' | 'LR';
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export interface Settings {
  /** Folder name used for attachments. */
  attachmentsFolder: string;
  /** Where attachments are stored relative to the vault. */
  attachmentsMode: 'top' | 'perFolder' | 'perSubfolder';
  /** Pastel highlight colours offered in the editing bar. */
  highlightColors: string[];
  /** Show a live rendered preview next to the editor. */
  livePreview: boolean;
  /** Show folders as tab groups on the canvas. */
  tabGroups: boolean;
  /** Folder whose children are shown as tab groups (null = vault root). */
  tabGroupRoot: string | null;
  /** AI provider configuration. */
  ai: AiSettings;
  /** Custom callout definitions and overrides of the built-in callouts. */
  callouts?: CalloutDef[];
  /** Theme and appearance customisation. */
  appearance?: AppearanceSettings;
  /** Spaced-repetition scheduling and session limits. */
  study?: StudySettings;
  /** Saved tile appearance presets that can be applied to any tile. */
  tileStyles?: TileStylePreset[];
  /** AI chat assistant preferences. */
  chat?: ChatSettings;
  /** Tag groups, colours and descriptions. */
  tags?: TagSettings;
  /** Plugin enablement and per-plugin configuration. */
  plugins?: PluginSettings;
  /** Update feed and automatic update checks. */
  updates?: UpdateSettings;
  /** Glossary highlighting preferences. */
  glossary?: GlossarySettings;
  /** Canvas extras: minimap, connectors and tile groups. */
  canvas?: CanvasSettings;
  /** Citation style and Zotero integration. */
  citations?: CitationSettings;
}

/** A person or organisation credited on a reference. */
export interface RefName {
  /** Family name (or the full name of an organisation). */
  family: string;
  given?: string;
  /** Organisation author (rendered as-is, never inverted). */
  literal?: boolean;
}

/** CSL-style item types supported by the citation formatters. */
export const REF_TYPES = [
  'article-journal',
  'article-magazine',
  'article-newspaper',
  'book',
  'chapter',
  'report',
  'thesis',
  'webpage',
  'dataset',
  'software',
  'manuscript',
  'other',
] as const;
export type RefType = (typeof REF_TYPES)[number];

/** A bibliographic reference in the built-in citation library. */
export interface Reference {
  id: string;
  /** Stable citation key written in notes as `[@key]`. */
  key: string;
  type: RefType;
  title: string;
  authors?: RefName[];
  /** Book or chapter editors. */
  editors?: RefName[];
  /** Publication year. */
  year?: number;
  /** Free-text date (e.g. "2024-03-12") when known. */
  date?: string;
  /** Journal, book title or website name. */
  container?: string;
  /** Edition or volume title for books. */
  edition?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  publisher?: string;
  place?: string;
  doi?: string;
  url?: string;
  accessed?: string;
  abstract?: string;
  tags?: string[];
  notes?: string;
  /** Zotero item key when the reference came from Zotero. */
  zoteroKey?: string;
  /** Zotero library id (user id or "0" for the local library). */
  zoteroLibrary?: string;
    /** Vault-relative path of a PDF assigned to this reference. */
    pdfPath?: string;
  source: 'manual' | 'zotero' | 'import' | 'crossref' | 'ai';
  createdAt: number;
  updatedAt: number;
}

/** Citation formatting preferences. */
export interface CitationSettings {
  /** Id of the built-in output style (see `CITATION_STYLES`). */
  style: string;
  /** Zotero local API base URL (Zotero 7 with "Allow other applications…" enabled). */
  zoteroLocalUrl?: string;
  /** Optional Zotero Web API key (read-only library access). */
  zoteroApiKey?: string;
  /** Zotero user id for the Web API (numeric). */
  zoteroUserId?: string;
}

export const DEFAULT_CITATION_SETTINGS: CitationSettings = {
  style: 'vancouver',
  zoteroLocalUrl: 'http://127.0.0.1:23119',
};

/** Canvas display and interaction preferences. */
export interface CanvasSettings {
  /** Show the minimap in the corner of the canvas. */
  minimap?: boolean;
  /** Show arrows drawn between tiles. */
  connectors?: boolean;
  /** Show labelled frames around groups of tiles. */
  groups?: boolean;
}

/** A labelled frame drawn behind a set of tiles. */
export interface TileGroup {
  id: string;
  title: string;
  /** Hex colour of the frame's accent. */
  color?: string;
  /** Tiles that belong to the group. Moving the frame moves them all. */
  tileIds: string[];
}

/** A directed arrow drawn between two tiles on a page. */
export interface TileConnector {
  id: string;
  from: string;
  to: string;
  /** Optional label shown on the arrow. */
  label?: string;
  /** Hex colour of the arrow. */
  color?: string;
  /** Which side of each tile the arrow leaves from / arrives at. */
  fromSide?: ConnectorSide;
  toSide?: ConnectorSide;
}

export type ConnectorSide = 'top' | 'right' | 'bottom' | 'left';

/** A reusable page template: a title, optional tags and the tiles to create. */
export interface PageTemplate {
  id: string;
  name: string;
  description?: string;
  tags?: string[];
  /** Tiles to place on a new page. The first note tile becomes the main note. */
  tiles: Tile[];
}

/** Where a glossary term is visible. */
export type GlossaryScope =
  | { kind: 'page'; pageId: string }
  | { kind: 'folders'; folderIds: string[] }
  | { kind: 'vault' };

/** A glossary term with a short definition, scoped to a page, folders or the whole vault. */
export interface GlossaryTerm {
  id: string;
  term: string;
  /** Alternative spellings or abbreviations that also match this term. */
  aliases?: string[];
  definition: string;
  scope: GlossaryScope;
  /** Page the term was created from. */
  sourcePageId?: string;
  createdAt: number;
  updatedAt: number;
  /** True when the definition was drafted by AI. */
  aiGenerated?: boolean;
}

export interface GlossarySettings {
  /** Highlight glossary terms in rendered notes. */
  highlight: boolean;
  /** Match terms regardless of case. */
  caseSensitive?: boolean;
}

export const DEFAULT_GLOSSARY_SETTINGS: GlossarySettings = {
  highlight: true,
  caseSensitive: false,
};

/** Where to look for app updates and whether to check automatically. */
export interface UpdateSettings {
  /** URL of the update manifest (latest.json). Empty means updates are not configured. */
  feedUrl: string;
  /** Check for updates quietly when the app starts. */
  autoCheck: boolean;
  /** Epoch ms of the last successful check. */
  lastChecked?: number;
  /** Version the user chose to skip. */
  skippedVersion?: string;
}

/** Which plugins are switched on, plus each plugin's own saved settings. */
export interface PluginSettings {
  /** Explicit on/off choice per plugin id. Missing ids fall back to the plugin's default. */
  enabled: Record<string, boolean>;
  /** Free-form configuration per plugin id. */
  config: Record<string, Record<string, unknown>>;
  /** Installed community plugins (source text lives here so it travels with the vault). */
  community?: { plugins: CommunityPluginRecord[] };
}

/** Preferences for the AI chat sidebar. */
export interface ChatSettings {
  /** Include indexed vault notes as a knowledge base in answers. */
  useNotes: boolean;
  /** Let the assistant search the web for current information. */
  useWeb: boolean;
  /** Maximum number of note passages to send with each question. */
  topK: number;
  /** Maximum number of web results to send with each question. */
  webResults: number;
}

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  useNotes: false,
  useWeb: false,
  topK: 6,
  webResults: 4,
};

/** A passage of a note stored in the local knowledge-base index. */
export interface KbChunk {
  pageId: string;
  pageTitle: string;
  /** Heading the passage sits under, if any. */
  heading?: string;
  /** Tile the passage came from. */
  tileId: string;
  text: string;
  /** Lower-cased search terms. */
  terms: string[];
}

/** A web search result shown to the user and offered to the model. */
export interface WebResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
}

export type ChatRole = 'user' | 'assistant';

/** A message sent to an AI provider. */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatCitation {
  /** 1-based marker number used in the answer text. */
  n: number;
  kind: 'note' | 'web';
  title: string;
  /** Page id for notes, URL for web results. */
  ref: string;
  snippet?: string;
}

export interface ChatTurn {
  id: string;
  role: ChatRole;
  content: string;
  /** Notes and web pages that grounded this answer. */
  citations?: ChatCitation[];
  /** True while the reply is still streaming in. */
  pending?: boolean;
  error?: string;
  createdAt: number;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  turns: ChatTurn[];
}

/** A named, reusable set of tile appearance options. */
export interface TileStylePreset {
  id: string;
  name: string;
  /** Header/body style, tint, dot colour and border settings. */
  style: TileStyleOptions;
}

/** The per-tile appearance fields a preset can store. */
export interface TileStyleOptions {
  headerStyle?: TileStyle;
  bodyStyle?: TileStyle;
  tint?: string;
  accent?: Accent;
  dotColor?: string;
  borderStyle?: 'solid' | 'dashed' | 'dotted' | 'none';
  borderColor?: string;
  borderWidth?: number;
  borderRadius?: number;
}

export interface StudySettings {
  /** Maximum new cards introduced per day. */
  newPerDay: number;
  /** Maximum reviews per day (0 = unlimited). */
  reviewsPerDay: number;
  /** Maximum new cards per session (0 = unlimited). */
  newPerSession: number;
  /** Minutes until a card graded Again comes back in the same session. */
  againMinutes: number;
  /** Days until a new card graded Hard is next due. */
  hardInterval: number;
  /** Days until a new card graded Good is next due. */
  goodInterval: number;
  /** Days until a new card graded Easy is next due. */
  easyInterval: number;
  /** Ease added on Easy / removed on Hard. */
  easyBonus: number;
  hardPenalty: number;
  /** Ease removed when a card lapses (graded Again). */
  lapsePenalty: number;
  /** Minimum ease factor. */
  minEase: number;
  /** Maximum interval in days (0 = unlimited). */
  maxInterval: number;
  /** Interval multiplier applied to overdue cards. */
  intervalModifier: number;
  /** Show the answer buttons' next-interval previews. */
  showPreviews: boolean;
  /** Shuffle the order of cards in a session. */
  shuffle: boolean;
  /** Include MCQs in mixed review sessions. */
  includeMcqs: boolean;
  /** Daily new-card limit for MCQs. */
  mcqNewPerDay: number;
}

export const DEFAULT_STUDY_SETTINGS: StudySettings = {
  newPerDay: 20,
  reviewsPerDay: 200,
  newPerSession: 0,
  againMinutes: 10,
  hardInterval: 1,
  goodInterval: 1,
  easyInterval: 4,
  easyBonus: 0.15,
  hardPenalty: 0.15,
  lapsePenalty: 0.2,
  minEase: 1.3,
  maxInterval: 365,
  intervalModifier: 1,
  showPreviews: true,
  shuffle: false,
  includeMcqs: true,
  mcqNewPerDay: 20,
};

export type ThemeId = 'default' | 'retro';

/** Colour aspects that can be overridden on top of a theme. */
export interface ThemeColorOverrides {
  /** App background behind panels. */
  bg?: string;
  /** Canvas background behind tiles. */
  canvas?: string;
  /** Surface colour for tiles, panels and popovers. */
  surface?: string;
  /** Primary text colour. */
  text?: string;
  /** Border colour. */
  border?: string;
  /** Semantic tone colours. */
  teal?: string;
  amber?: string;
  rose?: string;
  violet?: string;
  slate?: string;
  green?: string;
}

export interface AppearanceSettings {
  /** Premade theme. */
  theme: ThemeId;
  /** Custom accent colour (hex). Empty string uses the theme's default accent. */
  accent: string;
  /** Base font size for note content in px. */
  fontSize: number;
  /** Tile corner radius in px. null uses the theme's default radius. */
  radius: number | null;
  /** Spacing density. */
  density: 'comfortable' | 'compact';
  /** Show the dotted grid on the canvas. */
  canvasDots: boolean;
  /** Width of the left sidebar panel in px. undefined uses the default. */
  leftWidth?: number;
  /** Width of the right sidebar panel in px. undefined uses the default. */
  rightWidth?: number;
  /** CSS font-family stack for the interface. Empty uses the theme default. */
  uiFont?: string;
  /** CSS font-family stack for note content. Empty follows the interface font. */
  noteFont?: string;
  /** CSS font-family stack for code. Empty uses the theme default. */
  monoFont?: string;
  /** Per-aspect colour overrides. Unset aspects use the theme defaults. */
  colors?: ThemeColorOverrides;
}

export type AiProvider = 'ollama' | 'openai' | 'openrouter' | 'gemini' | 'anthropic' | 'custom';

export interface AiSettings {
  provider: AiProvider;
  /** Base URL for Ollama or a custom OpenAI-compatible endpoint. */
  baseUrl: string;
  /** Model name, e.g. "llama3.1:8b" or "gpt-4o-mini". */
  model: string;
  /** API key for cloud providers (stored locally only). */
  apiKey: string;
}

export type TileStyle = 'glass' | 'paper' | 'outline' | 'tinted';

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  color?: Accent;
  collapsed?: boolean;
}

export type CardKind = 'basic' | 'cloze' | 'occlusion';

export interface Flashcard {
  id: string;
  pageId: string;
  front: string;
  back: string;
  /** SM-2 scheduling state. */
  ease: number;
  interval: number;
  reps: number;
  lapses: number;
  due: number;
  createdAt: number;
  /** Card flavour; defaults to "basic". */
  kind?: CardKind;
  /** Cloze card: text with {{c1::answer}} deletions. */
  clozeText?: string;
  /** Which cloze number this card hides (defaults to 1). */
  clozeIndex?: number;
  /** Occlusion card: image source and hidden regions. */
  image?: string;
  occlusions?: OcclusionRect[];
  /** Occlusion card: ids of the boxes asked on this card (defaults to all boxes). */
  occlusionTargets?: string[];
  /** Occlusion card: reveal every label on flip, or only the asked ones. */
  occlusionReveal?: 'all' | 'targets';
  /** Source deck when imported from Anki. */
  deck?: string;
  /** Cloze card generated from a note tile: the tile it came from and the cloze number. */
  sourceTileId?: string;
  /** Cloze card generated from a note tile: the note text it was generated from. */
  sourceText?: string;
}

export interface McqQuestion {
  id: string;
  pageId: string;
  /** Clinical vignette / stem. */
  stem: string;
  /** Answer options; one or more may be correct. */
  options: string[];
  /** Indices of correct options. */
  correct: number[];
  /** Explanation shown after answering. */
  explanation: string;
  /** SM-2 scheduling state for spaced review. */
  ease: number;
  interval: number;
  reps: number;
  lapses: number;
  due: number;
  createdAt: number;
  /** Optional topic tag, e.g. "Cardiology". */
  topic?: string;
}

/** One graded review, recorded for study statistics. */
export interface ReviewLogEntry {
  /** Epoch ms when the card was graded. */
  t: number;
  pageId: string;
  cardId: string;
  kind: 'card' | 'mcq';
  /** 0 = Again, 1 = Hard, 2 = Good, 3 = Easy. */
  grade: 0 | 1 | 2 | 3;
}

export interface Workspace {
  version: 1;
  folders: Folder[];
  pages: Page[];
  cards: Flashcard[];
  /** Multiple-choice questions (separate from flashcards, reviewed together). */
  questions?: McqQuestion[];
  /** Graded reviews in chronological order, used for progress charts. */
  reviewLog?: ReviewLogEntry[];
  activePageId: string | null;
  /** Page ids opened recently, most recent first. */
  recent: string[];
  /** Page ids pinned to the top of the sidebar. */
  pinned: string[];
  /** Page ids marked as favourites. */
  starred: string[];
  /** Daily new-card limit for review sessions. */
  dailyNewLimit: number;
  /** User settings. */
  settings?: Settings;
  /** Attachments stored as data URLs, keyed by vault-relative path. */
  attachments?: Record<string, string>;
  /** Glossary terms defined for pages, folders or the whole vault. */
  glossary?: GlossaryTerm[];
  /** Reusable page templates. */
  templates?: PageTemplate[];
  /** Built-in citation library. */
  references?: Reference[];
    /** PDFs stored in the vault (metadata only; the bytes live in attachments). */
    pdfs?: PdfDoc[];
    /** Text highlights made in PDFs. */
    pdfHighlights?: PdfHighlight[];
    /** User bookmarks made in PDFs. */
    pdfBookmarks?: PdfBookmark[];
    /** Summary notes written while reading PDFs. */
    pdfNotes?: PdfNote[];
}

export const DEFAULT_SETTINGS: Settings = {
  attachmentsFolder: 'attachments',
  attachmentsMode: 'top',
  highlightColors: ['#fff176', '#ffb3c7', '#b3e5fc', '#c8e6c9', '#e1bee7', '#ffcc80'],
  livePreview: true,
  tabGroups: false,
  tabGroupRoot: null,
  ai: { provider: 'ollama', baseUrl: 'http://localhost:11434', model: 'llama3.1:8b', apiKey: '' },
  appearance: { theme: 'default', accent: '', fontSize: 14, radius: null, density: 'comfortable', canvasDots: true },
  study: DEFAULT_STUDY_SETTINGS,
  plugins: { enabled: {}, config: {} },
  updates: { feedUrl: '', autoCheck: true },
  glossary: DEFAULT_GLOSSARY_SETTINGS,
  canvas: { minimap: true, connectors: true, groups: true },
};

export interface Backlink {
  pageId: string;
  /** The raw link text as written, e.g. "Left Ventricular Hypertrophy". */
  raw: string;
  /** Short context around the link. */
  snippet: string;
}

export interface GraphNode {
  id: string;
  title: string;
  folderId: string | null;
  degree: number;
  /** True when the node is a wikilink target that has no page yet. */
  missing: boolean;
  /** Tags carried by the page (page tags + tile tags). */
  tags?: string[];
  /** Node flavour: a page, an unresolved link, or a tag hub. */
  kind?: 'page' | 'missing' | 'tag';
}

export interface GraphEdge {
  source: string;
  target: string;
}
