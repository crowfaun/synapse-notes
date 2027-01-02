import { create } from 'zustand';
import type { Accent, CanvasSettings, ChatSession, ChatSettings, ChatTurn, CitationSettings, ConnectorSide, Flashcard, Flowchart, Folder, GlossarySettings, GlossaryTerm, McqQuestion, Page, PageTemplate, PdfAnchor, PdfBookmark, PdfDoc, PdfHighlight, PdfNote, PdfOutlineItem, PdfRect, PdfSplitState, Reference, Settings, Tile, TileConnector, TileGroup, TileType, WebResult, Workspace } from '../lib/types';
import { DEFAULT_CHAT_SETTINGS, DEFAULT_CITATION_SETTINGS, DEFAULT_GLOSSARY_SETTINGS, DEFAULT_SETTINGS } from '../lib/types';
import { createReference, fetchZoteroItems, lookupDoi, mergeZoteroReferences, normalizeDoi, normalizeKey, patchReference, renameCitationKey, type NewReference, type ZoteroSyncResult } from '../lib/citations';
import { attachmentDir, dataUrlToBase64, readFileAsDataUrl, uniqueAttachmentPath } from '../lib/attachments';
import { backendByteReader, bytesToBase64, dataUrlByteReader, pdfDisplayTitle, type ByteReader } from '../lib/pdf';
import { createEmptyWorkspace, createSeedWorkspace, MAIN_TILE_ID } from '../lib/seed';
import { uid } from '../lib/id';
import { convertFirstFakeLink, normalizeTitle } from '../lib/wikilinks';
import { renameLinksInPages } from '../lib/graph';
import { scheduleCard, type Grade } from '../lib/srs';
import { buildStudyQueue, interleave, type StudyScope } from '../lib/study';
import { appendReview } from '../lib/stats';
import { buildOcclusionCards, occlusionCardsToFlashcards } from '../lib/occlusion';
import { noteClozeSpecs } from '../lib/cloze';
import { DEFAULT_TEMPLATES, templateTiles } from '../lib/templates';
import { emptyFlowchart } from '../lib/flowchart';
import { browserBackend, clearHandle, folderBackend, loadHandle, saveHandle, supportsFolderVault, type VaultBackend } from '../lib/vaultFs';
import { DesktopBackend, desktopApi } from '../lib/vaultDesktop';
import { loadVault, syncVault } from '../lib/vaultSync';
import { setCalloutRegistry, upsertCallout, removeCallout, type CalloutDef } from '../lib/callouts';
import { moveLayerToEdge, setLayer, stepLayer } from '../lib/layers';
import { chat, chatStream } from '../lib/ai';
import { buildGlossaryPrompt, createGlossaryTerm, findDuplicateTerm, parseGlossaryDefinition, patchGlossaryTerm, removeGlossaryTerm, type NewGlossaryTerm } from '../lib/glossary';
import { buildChatPrompt, sessionTitle, usedCitations, webQuery } from '../lib/chat';
import { buildIndex } from '../lib/kb';
import { webSearch } from '../lib/websearch';
import { addTagToGroup, createTagGroup, deleteTagInWorkspace, nextGroupColor, removeTagFromGroups, renameTagInWorkspace, setTagColor, setTagNote, tagSettingsOf, type TagGroup, type TagSettings } from '../lib/tags';
import { BUILTIN_PLUGINS } from '../plugins/builtin';
import { definitionFromRecord, parseCommunityPlugin, type CommunityPluginRecord } from '../plugins/community';
import { getPluginSnapshot, reloadPlugin, setPluginDefinitions, setPluginHost, syncPlugins } from '../plugins/registry';
import { enabledPluginIds, pluginSettingsOf, resolvePluginConfig } from '../plugins/settings';
import type { PluginDefinition } from '../plugins/api';
import { APP_VERSION, isNewerVersion, parseManifest, toUpdateInfo, type UpdateInfo, type UpdateStatus } from '../lib/updates';

/** Abort controller for the reply currently streaming in the chat sidebar. */
let chatAbort: AbortController | null = null;

/** Layer operations accepted by `setTileLayer`. */
export type LayerAction = { kind: 'front' } | { kind: 'back' } | { kind: 'forward' } | { kind: 'backward' } | { kind: 'set'; layer: number };

const STORAGE_KEY = 'synapse.workspace.v1';
const VAULT_PREF_KEY = 'synapse.vault.pref';
const CHAT_KEY = 'synapse.chat.v1';
/** PDFs up to this size also keep a data URL in the workspace (fast reopening without disk reads). */
const PDF_INLINE_LIMIT = 1_500_000;

/** Find a PDF attachment by exact path or unique suffix (mirrors `findAttachment`). */
function findPdfAttachment(attachments: Record<string, string> | undefined, path: string): string | undefined {
  if (!attachments) return undefined;
  const clean = path.replace(/^\.?\//, '').toLowerCase();
  for (const [k, v] of Object.entries(attachments)) {
    const lk = k.toLowerCase();
    if (lk === clean || lk.endsWith('/' + clean)) return v;
  }
  return undefined;
}

import type { PdfGoto } from '../lib/types';

/** PDF reader state: where the split window or a page/tile should jump. */
export type PdfGotoState = PdfGoto;

/** Right-hand sidebar views. */
/** Built-in right-panel tabs, or plugin:<id> for a panel contributed by a plugin. */
export type RightPanelTab = 'links' | 'outline' | 'glossary' | 'references' | 'chat' | 'pdf' | 'pdfnotes' | `plugin:${string}`;

/** Tabs of the full-page study view. */
export type StudyTab = 'study' | 'glossary' | 'references';

/** Load persisted chat sessions (kept out of the vault so chats stay private to this device). */
function loadChatSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(CHAT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as ChatSession[]).filter((s) => s && typeof s.id === 'string' && Array.isArray(s.turns));
  } catch {
    return [];
  }
}

function persistChatSessions(sessions: ChatSession[]) {
  try {
    localStorage.setItem(CHAT_KEY, JSON.stringify(sessions));
  } catch {
    // Storage full or unavailable — the in-memory chat still works.
  }
}

/** Non-reactive vault runtime (handles, paths, debounce timer). */
const vaultRuntime: {
  backend: VaultBackend | null;
  handle: FileSystemDirectoryHandle | null;
  paths: Record<string, string>;
  fingerprints: Record<string, string>;
  timer: ReturnType<typeof setTimeout> | null;
  syncing: Promise<void> | null;
  dirty: boolean;
} = { backend: null, handle: null, paths: {}, fingerprints: {}, timer: null, syncing: null, dirty: false };

function scheduleVaultSync() {
  if (!vaultRuntime.backend) return;
  vaultRuntime.dirty = true;
  if (vaultRuntime.timer) clearTimeout(vaultRuntime.timer);
  vaultRuntime.timer = setTimeout(() => {
    void flushVaultNow();
  }, 600);
}

async function flushVaultNow(): Promise<void> {
  if (vaultRuntime.timer) {
    clearTimeout(vaultRuntime.timer);
    vaultRuntime.timer = null;
  }
  if (!vaultRuntime.backend) return;
  if (vaultRuntime.syncing) {
    await vaultRuntime.syncing;
    if (!vaultRuntime.dirty) return;
  }
  const backend = vaultRuntime.backend;
  const ws = useStore.getState().ws;
  vaultRuntime.dirty = false;
  useStore.setState((s) => (s.vault ? { vault: { ...s.vault, saving: true, error: null } } : {}));
  const run = (async () => {
    try {
      const { result, fingerprints } = await syncVault(backend, ws, vaultRuntime.paths, vaultRuntime.fingerprints);
      vaultRuntime.paths = result.paths;
      vaultRuntime.fingerprints = fingerprints;
      useStore.setState((s) => (s.vault ? { vault: { ...s.vault, saving: false, lastSaved: Date.now(), error: null } } : {}));
    } catch (e) {
      vaultRuntime.dirty = true;
      useStore.setState((s) => (s.vault ? { vault: { ...s.vault, saving: false, error: e instanceof Error ? e.message : String(e) } } : {}));
    }
  })();
  vaultRuntime.syncing = run;
  await run;
  vaultRuntime.syncing = null;
  if (vaultRuntime.dirty && vaultRuntime.backend) scheduleVaultSync();
}

async function activateBackend(backend: VaultBackend, handle: FileSystemDirectoryHandle | null, kind: 'folder' | 'browser') {
  const snapshot = await loadVault(backend);
  vaultRuntime.backend = backend;
  vaultRuntime.handle = handle;
  vaultRuntime.paths = snapshot.paths;
  vaultRuntime.fingerprints = {};
  vaultRuntime.dirty = false;
  try {
    localStorage.setItem(VAULT_PREF_KEY, kind);
  } catch {
    // ignore
  }
  // A vault is always loaded as-is: a new/empty vault starts fresh with no
  // pages, and an existing vault keeps whatever files it already has.
  const ws = migrateWorkspace(snapshot.ws);
  setCalloutRegistry(getSettings(ws.settings).callouts);
  syncPluginsFromWorkspace(ws);
  useStore.setState({
    ws,
    activePageId: ws.activePageId,
    selectedTileId: null,
    editingTileId: null,
    review: null,
    reviewOpen: false,
    vault: { kind, name: backend.name, connected: true, needsPermission: false, lastSaved: null, saving: false, error: null },
  });
  // Write back once so fingerprints are populated and any normalisation
  // (folder ids, missing meta) is persisted.
  await flushVaultNow();
  const desktop = desktopApi();
  if (desktop && backend instanceof DesktopBackend) await desktop.rememberVault(backend.root);
}

/**
 * Fold the old "Mermaid diagram" plugin tile into the single Flowchart tile.
 * Its Mermaid source becomes the flowchart's content, which the flowchart
 * parser reads directly.
 */
function migrateWorkspace(ws: Workspace): Workspace {
  let changed = false;
  const pages = ws.pages.map((p) => {
    if (!p.tiles.some((t) => t.type === 'mermaid')) return p;
    changed = true;
    return {
      ...p,
      tiles: p.tiles.map((t) => (t.type === 'mermaid' ? { ...t, type: 'flowchart', title: t.title || 'Flowchart' } : t)),
    };
  });
  return changed ? { ...ws, pages } : ws;
}

function loadWorkspace(): Workspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Workspace;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.pages)) return migrateWorkspace(parsed);
    }
  } catch {
    // Corrupt storage — fall through to the seed workspace.
  }
  return createSeedWorkspace();
}

function persist(ws: Workspace) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws));
  } catch {
    // Storage full or unavailable — the in-memory state still works.
  }
}

export interface Toast {
  id: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

/** Views that can be shown in the left sidebar. */
export type LeftPanel = 'files' | 'search' | 'tags' | 'starred' | 'graph' | 'review' | 'pdfs';

/** Settings with defaults filled in. */
export function getSettings(raw: Settings | undefined): Settings {
  return { ...DEFAULT_SETTINGS, ...(raw ?? {}) };
}

export interface ReviewSession {
  /** Card ids in the order they will be shown. */
  queue: string[];
  index: number;
  revealed: boolean;
  /** Number of cards answered in this session. */
  answered: number;
  /** Number of cards graded "Again". */
  again: number;
  /** Page the session was started from, if any. */
  pageId: string | null;
}

export interface QuizItem {
  kind: 'card' | 'mcq';
  id: string;
}

export interface QuizSession {
  queue: QuizItem[];
  index: number;
  /** Flashcard: answer revealed. MCQ: option chosen (or null). */
  revealed: boolean;
  /** MCQ: selected option indices. */
  selected: number[];
  /** MCQ: whether the current question has been submitted. */
  submitted: boolean;
  answered: number;
  correct: number;
  again: number;
  pageId: string | null;
  /** Human label for the studied set (e.g. "Cardiovascular"), when scoped. */
  label?: string | null;
}

export interface VaultState {
  /** Where the vault lives. */
  kind: 'folder' | 'browser';
  /** Display name (folder name or "Browser vault"). */
  name: string;
  /** True while the folder permission is granted and writes are flowing. */
  connected: boolean;
  /** True when the folder must be re-authorised after a reload. */
  needsPermission: boolean;
  /** ISO timestamp of the last successful write. */
  lastSaved: number | null;
  /** True while a sync is in flight. */
  saving: boolean;
  /** Last error message, if any. */
  error: string | null;
}

export interface AppState {
  ws: Workspace;
  /** Active vault, or null when working in the browser-only workspace. */
  vault: VaultState | null;
  /** Page currently open in the canvas. */
  activePageId: string | null;
  /** Tile currently selected on the canvas. */
  selectedTileId: string | null;
  /** Tile currently being edited (double-clicked). */
  editingTileId: string | null;
  /** Unified review session: flashcards and MCQs together. */
  quiz: QuizSession | null;
  /** Sidebar search query. */
  query: string;
  /** Right-hand panel: backlinks, outline or AI chat. */
  rightPanel: RightPanelTab | null;
  /** AI chat sessions (persisted locally, not in the vault). */
  chatSessions: ChatSession[];
  /** Session currently shown in the chat sidebar. */
  chatActiveId: string | null;
  /** True while an assistant reply is streaming. */
  chatBusy: boolean;
  /** Web results fetched for the latest question, shown as sources. */
  chatWeb: { query: string; results: WebResult[] } | null;
  /** Left sidebar: which view is open, or null when collapsed to the icon rail. */
  leftPanel: LeftPanel | null;
  /** Whether the graph overlay is open. */
  graphOpen: boolean;
  /** Whether the full-page study dashboard is open. */
  studyOpen: boolean;
  /** Which tab the study view shows. */
  studyTab: StudyTab;
  /** Id of the glossary term currently being edited (so the form allows saving it unchanged). */
  glossaryEditingId: string | null;
  /** Whether the settings modal is open. */
  settingsOpen: boolean;
  /** Tab the settings modal should open on next. */
  settingsTab: string | null;
  /** Whether the review overlay is open. */
  reviewOpen: boolean;
  review: ReviewSession | null;
  toasts: Toast[];
  /** Bumped whenever a page should scroll to a heading. */
  pendingHeading: { pageId: string; heading: string; nonce: number } | null;
  /** Tile to scroll to and highlight after following a [[Page^tile]] link. */
  pendingTile: { pageId: string; tileId: string; nonce: number } | null;
  /** Tile an arrow is being drawn from (click another tile to connect). */
  connectFrom: string | null;
  setConnectFrom: (id: string | null) => void;
    /** PDF open beside the canvas in the split window, or null. */
    pdfSplit: PdfSplitState | null;
    /** Highlights browser: open state and the PDF paths it is filtered to (empty = all). */
    pdfHighlightsOpen: boolean;
    pdfHighlightsPaths: string[];
    /** Pending jump inside a PDF page or PDF tile (set by excerpt link-backs). */
    pdfGoto: (PdfGotoState) | null;
    /** Read PDF bytes for a stored PDF: from the attachment data URL, or lazily from the vault. */
    readPdfBytes: (path: string) => { length: number; read: ByteReader; bytes?: Uint8Array } | null;

  // ---- app updates ----
  /** Running app version. */
  appVersion: string;
  /** Current update status. */
  updateStatus: UpdateStatus;
  /** Details of an available update, once found. */
  updateInfo: UpdateInfo | null;
  /** Error from the last update attempt. */
  updateError: string | null;
  /** Download progress 0..1 (or null when not downloading). */
  updateProgress: number | null;
  /** Bytes received / total while downloading. */
  updateBytes: { received: number; total: number } | null;

  // ---- navigation ----
  openPage: (id: string) => void;
  openPageByTitle: (title: string, heading?: string, tile?: string) => void;
  /** Turn the first plain-text mention of `title` in a tile into a real [[wikilink]]. */
  convertFakeLink: (pageId: string, tileId: string, title: string) => void;
  createPageFromLink: (title: string) => void;
  setQuery: (q: string) => void;
  setRightPanel: (p: RightPanelTab | null) => void;
  /** Start a fresh chat session and focus it. */
  newChat: () => void;
  /** Switch to an existing chat session. */
  selectChat: (id: string) => void;
  /** Delete a chat session. */
  deleteChat: (id: string) => void;
  /** Update the chat knowledge-base / web preferences. */
  setChatSettings: (patch: Partial<ChatSettings>) => void;
  /** Ask the assistant a question, optionally grounded in notes and/or the web. */
  sendChat: (question: string) => Promise<void>;
  /** Stop the reply that is currently streaming. */
  stopChat: () => void;
  /** Open a left sidebar view, or collapse the sidebar when it is already open. */
  toggleLeftPanel: (p: LeftPanel) => void;
  setGraphOpen: (open: boolean) => void;
  setStudyOpen: (open: boolean) => void;
  /** Open the study view on a specific tab. */
  openStudy: (tab?: StudyTab) => void;
  setStudyTab: (tab: StudyTab) => void;
  setGlossaryEditingId: (id: string | null) => void;
  setSettingsOpen: (open: boolean) => void;
  setSettingsTab: (tab: string | null) => void;
  setPendingHeading: (h: { pageId: string; heading: string; nonce: number } | null) => void;
  setPendingTile: (t: { pageId: string; tileId: string; nonce: number } | null) => void;
  toggleStar: (id: string) => void;
  togglePin: (id: string) => void;

  // ---- pages ----
  createPage: (folderId: string | null, title?: string) => string;
  renamePage: (id: string, title: string) => void;
  deletePage: (id: string) => void;
  movePage: (id: string, folderId: string | null) => void;
  setPageTags: (id: string, tags: string[]) => void;
  setTileTags: (pageId: string, tileId: string, tags: string[]) => void;
  setPageView: (id: string, viewX: number, viewY: number) => void;
  setPageFrontmatter: (id: string, text: string) => void;
  setPageBanner: (id: string, banner: string | undefined) => void;
  setTileFrontmatter: (pageId: string, tileId: string, text: string) => void;

  // ---- settings & attachments ----
  updateSettings: (patch: Partial<Settings>) => void;
  setTagSettings: (patch: Partial<TagSettings>) => void;
  /** Add a glossary term. Returns the new term's id, or the existing id when a duplicate exists. */
  addGlossaryTerm: (input: NewGlossaryTerm) => string;
  updateGlossaryTerm: (id: string, patch: Partial<Omit<GlossaryTerm, 'id' | 'createdAt'>>) => void;
  deleteGlossaryTerm: (id: string) => void;
  /** Ask the configured AI provider for a definition. Throws when the provider fails. */
  generateGlossaryDefinition: (term: string, context?: { pageTitle?: string; snippet?: string }) => Promise<string>;
  setGlossarySettings: (patch: Partial<GlossarySettings>) => void;
  /** Save citation style / Zotero preferences. */
  setCitationSettings: (patch: Partial<CitationSettings>) => void;
  /** Add a reference to the library. Returns the stored reference (with its generated key). */
  addReference: (input: NewReference) => Reference;
  /** Update a reference. Renaming its key rewrites `[@key]` citations across notes. */
  updateReference: (id: string, patch: Partial<Reference>) => void;
  deleteReference: (id: string) => void;
  /** Import references (BibTeX, RIS, CSL-JSON or parsed drafts); duplicates by DOI / Zotero key are updated. Returns counts. */
  importReferences: (drafts: NewReference[]) => { added: number; updated: number; references: Reference[] };
  /** Pull the library from Zotero (local API or Web API). */
  syncFromZotero: () => Promise<ZoteroSyncResult>;
  /** Look up a DOI on Crossref and add it to the library. */
  addReferenceFromDoi: (doi: string) => Promise<Reference>;
  createTagGroup: (name: string, tags?: string[]) => string;
  updateTagGroup: (id: string, patch: Partial<TagGroup>) => void;
  deleteTagGroup: (id: string) => void;
  assignTagToGroup: (groupId: string, tag: string) => void;
  unassignTag: (tag: string) => void;
  setTagColor: (tag: string, color: string | null) => void;
  setTagNote: (tag: string, note: string) => void;
  renameTag: (from: string, to: string) => void;
  deleteTag: (tag: string) => void;
  /** Create or update a callout definition (built-in overrides or new callouts). */
  saveCallout: (def: CalloutDef) => void;
  /** Remove a custom callout, or reset a built-in to its default style. */
  deleteCallout: (id: string) => void;
  /** Store a file in the vault's attachments folder and return its vault-relative path. */
  addAttachment: (pageId: string, file: File) => Promise<string>;
    /**
     * Store a PDF file: write its bytes to the vault (or, in a browser-only
     * workspace, keep them as a data URL) and register it in `ws.pdfs`.
     */
    addPdf: (file: File, pageId?: string | null) => Promise<PdfDoc>;
    /** Update a registered PDF's metadata (title, page count, last page, …). */
    updatePdf: (path: string, patch: Partial<Omit<PdfDoc, 'path'>>) => void;
    /** Open a PDF as its own full page (creating the page if needed). */
    openPdfPage: (path: string, at?: { page?: number; rect?: PdfRect }) => string | null;
    /** Open a PDF in the split window beside the canvas. */
    openPdfSplit: (path: string, at?: { page?: number; rect?: PdfRect; side?: 'left' | 'right' }) => void;
    closePdfSplit: () => void;
    /** Jump a PDF tile on a page to an anchored location. */
    gotoPdfTile: (pageId: string, tileId: string, anchor: PdfAnchor) => void;
    /** Follow an excerpt's jump-back link: jump in the open split, or the PDF's own page, or open the split. */
    followPdfAnchor: (anchor: PdfAnchor, from?: { pageId?: string; tileId?: string }) => void;
    /** Append an excerpt block (quote or picture + jump-back link) to a page's main note. */
    addPdfExcerpt: (pageId: string, markdown: string) => void;
    /** Assign (or clear) the reference a PDF cites. */
    assignPdfReference: (path: string, referenceId: string | null) => void;
    /** Add a summary note written while reading a PDF. Returns the new note's id. */
    addPdfNote: (input: Omit<PdfNote, 'id' | 'createdAt' | 'updatedAt'>) => string;
    updatePdfNote: (id: string, patch: Partial<Pick<PdfNote, 'title' | 'text' | 'page'>>) => void;
    deletePdfNote: (id: string) => void;
    /** Add a text highlight to a PDF. Returns the new highlight's id. */
    addPdfHighlight: (input: Omit<PdfHighlight, 'id' | 'createdAt' | 'updatedAt'>) => string;
    /** Update a highlight's colour, title, note or tags. */
    updatePdfHighlight: (id: string, patch: Partial<Pick<PdfHighlight, 'color' | 'title' | 'note' | 'tags'>>) => void;
    /** Remove a highlight (and any bookmark made from it). */
    deletePdfHighlight: (id: string) => void;
    /** Add a user bookmark (page, page span or excerpt). Returns its id. */
    addPdfBookmark: (input: Omit<PdfBookmark, 'id' | 'createdAt'>) => string;
    /** Update a bookmark's title, page range, note or colour. */
    updatePdfBookmark: (id: string, patch: Partial<Pick<PdfBookmark, 'title' | 'page' | 'endPage' | 'note' | 'color' | 'excerpt'>>) => void;
    /** Remove a user bookmark. */
    deletePdfBookmark: (id: string) => void;
    /** Cache the outline embedded in a PDF (no-op when unchanged). */
    setPdfOutline: (path: string, outline: PdfOutlineItem[]) => void;
    /** Open the PDF highlights browser (optionally filtered to one PDF). */
    openPdfHighlights: (path?: string) => void;
    /** Close the PDF highlights browser. */
    closePdfHighlights: () => void;

  // ---- plugins ----
  /** Switch a plugin on or off. */
  setPluginEnabled: (id: string, enabled: boolean) => void;
  /** Save one config value for a plugin. */
  setPluginConfig: (pluginId: string, key: string, value: unknown) => void;
  /** Install (or replace) a community plugin from source. Returns its id. */
  installCommunityPlugin: (source: string, origin?: CommunityPluginRecord['origin']) => string;
  /** Remove an installed community plugin. */
  uninstallCommunityPlugin: (id: string) => void;

  // ---- folders ----
  createFolder: (parentId: string | null, name?: string) => string;
  renameFolder: (id: string, name: string) => void;
  deleteFolder: (id: string) => void;
  toggleFolder: (id: string) => void;
  moveFolder: (id: string, parentId: string | null) => void;

  // ---- tiles ----
  selectTile: (id: string | null) => void;
  setEditingTile: (id: string | null) => void;
  addTile: (pageId: string, type: TileType, x?: number, y?: number) => string;
  updateTile: (pageId: string, tileId: string, patch: Partial<Tile>) => void;
  moveTile: (pageId: string, tileId: string, x: number, y: number) => void;
  resizeTile: (pageId: string, tileId: string, w: number, h: number) => void;
  removeTile: (pageId: string, tileId: string) => void;
  duplicateTile: (pageId: string, tileId: string) => void;
  bringToFront: (pageId: string, tileId: string) => void;
  /** Change a tile's stacking layer: bring forward/back, to front/back, or set an explicit layer. */
  setTileLayer: (pageId: string, tileId: string, action: LayerAction) => void;
  /** Turn a tile into a popout tab, optionally clipped onto a host tile. */
  makePopout: (pageId: string, tileId: string, hostId?: string | null, offset?: number) => void;
  /** Turn a popout tab back into a normal tile at its current position. */
  unpopout: (pageId: string, tileId: string, x?: number, y?: number) => void;
  /** Expand or collapse a popout tab. */
  setPopoutOpen: (pageId: string, tileId: string, open: boolean) => void;
  /** Move a popout tab onto a host (or detach it) and/or change its offset. */
  attachPopout: (pageId: string, tileId: string, hostId: string | null, offset?: number, side?: 'right' | 'left') => void;
  /** Detach a popout tab from its host and place it standalone at (x, y). */
  detachPopout: (pageId: string, tileId: string, x: number, y: number) => void;

  // ---- canvas extras: groups, connectors, minimap ----
  /** Create a group frame around the given tiles (defaults to the selected tile). */
  addGroup: (pageId: string, tileIds: string[], title?: string) => string;
  updateGroup: (pageId: string, groupId: string, patch: Partial<Pick<TileGroup, 'title' | 'color'>>) => void;
  /** Remove a group frame (the tiles stay on the canvas). */
  removeGroup: (pageId: string, groupId: string) => void;
  /** Add a tile to a group, or remove it when it is already a member. */
  toggleGroupMember: (pageId: string, groupId: string, tileId: string) => void;
  /** Move a group frame and every tile inside it by (dx, dy). */
  moveGroup: (pageId: string, groupId: string, dx: number, dy: number) => void;
  /** Draw an arrow between two tiles. Returns the connector id. */
  addConnector: (pageId: string, from: string, to: string, opts?: { label?: string; color?: string; fromSide?: ConnectorSide; toSide?: ConnectorSide }) => string;
  updateConnector: (pageId: string, connectorId: string, patch: Partial<Pick<TileConnector, 'label' | 'color' | 'fromSide' | 'toSide'>>) => void;
  removeConnector: (pageId: string, connectorId: string) => void;
  /** Update canvas display preferences (minimap, connectors, groups). */
  setCanvasSettings: (patch: Partial<CanvasSettings>) => void;

  // ---- flowcharts ----
  /** Add a flowchart to a page. Returns its id. */
  addFlowchart: (pageId: string, chart: Flowchart) => string;
  /** Replace a flowchart on a page. */
  updateFlowchart: (pageId: string, chart: Flowchart) => void;
  /** Remove a flowchart from a page. */
  removeFlowchart: (pageId: string, chartId: string) => void;

  // ---- cloze in notes ----
  /** Create or refresh the cloze flashcards generated from a note tile. */
  syncNoteClozeCards: (pageId: string, tileId: string) => void;

  // ---- page templates ----
  /** Create a page from a template. Returns the new page id. */
  createPageFromTemplate: (templateId: string, folderId: string | null, title?: string) => string;
  /** Save the tiles of an existing page as a reusable template. */
  savePageAsTemplate: (pageId: string, name: string, description?: string) => string;
  deleteTemplate: (templateId: string) => void;

  // ---- flashcards ----
  addCard: (pageId: string, tileId: string, front: string, back: string, extra?: Partial<Flashcard>) => void;
  updateCard: (cardId: string, patch: Partial<Pick<Flashcard, 'front' | 'back' | 'clozeText' | 'image' | 'occlusions'>>) => void;
  deleteCard: (cardId: string) => void;
  /** Import Anki notes as cards on a page (into a flashcards tile). */
  importCards: (pageId: string, cards: Flashcard[]) => void;
  startReview: (pageId?: string | null) => void;
  revealCard: () => void;
  gradeCard: (grade: Grade) => void;
  endReview: () => void;

  // ---- MCQs & unified quiz ----
  addQuestion: (pageId: string, tileId: string, q: Omit<McqQuestion, 'id' | 'pageId' | 'ease' | 'interval' | 'reps' | 'lapses' | 'due' | 'createdAt'>) => void;
  updateQuestion: (id: string, patch: Partial<Pick<McqQuestion, 'stem' | 'options' | 'correct' | 'explanation' | 'topic'>>) => void;
  deleteQuestion: (id: string) => void;
  /** Start a mixed review of flashcards and MCQs. `mode` picks what to include. */
  startQuiz: (pageId?: string | null, mode?: 'all' | 'cards' | 'mcqs', scope?: StudyScope) => void;
  /** Replace the cards generated from an occlusion tile with a fresh set. */
  syncOcclusionCards: (pageId: string, tileId: string) => void;
  /** Flashcard in the quiz: reveal the answer. */
  revealQuizCard: () => void;
  /** Flashcard in the quiz: grade it and advance. */
  gradeQuizCard: (grade: Grade) => void;
  /** MCQ: toggle an option before submitting. */
  toggleOption: (index: number) => void;
  /** MCQ: lock in the answer and reveal the explanation. */
  submitAnswer: () => void;
  /** Advance to the next item in the quiz. */
  nextQuizItem: () => void;
  endQuiz: () => void;

  // ---- workspace ----
  resetWorkspace: () => void;
  clearWorkspace: () => void;
  importWorkspace: (json: string) => boolean;
  exportWorkspace: () => string;
  pushToast: (message: string, actionLabel?: string, onAction?: () => void) => void;
  dismissToast: (id: string) => void;

  // ---- app updates ----
  /** Check the configured update feed for a newer version. */
  checkForUpdate: (opts?: { silent?: boolean }) => Promise<void>;
  /** Download the available update installer. */
  downloadUpdate: () => Promise<void>;
  /** Cancel an in-progress download. */
  cancelUpdate: () => void;
  /** Run the downloaded installer and restart into the new version. */
  installUpdate: () => Promise<void>;
  /** Dismiss the available-update banner for this session. */
  dismissUpdate: () => void;

  // ---- vault ----
  /** Open a folder on disk as the vault (File System Access API). */
  openFolderVault: () => Promise<void>;
  /** Open the browser-managed vault (Origin Private File System). */
  openBrowserVault: () => Promise<void>;
  /** Re-open the last folder vault after a reload (may need permission). */
  reconnectVault: () => Promise<void>;
  /** Re-request permission for a vault that needs it. */
  grantVaultPermission: () => Promise<void>;
  /** Stop using the vault and return to the browser-only workspace. */
  closeVault: () => Promise<void>;
  /** Write any pending changes to the vault immediately. */
  flushVault: () => Promise<void>;
  /** Re-read the vault from disk, discarding in-memory changes. */
  reloadVault: () => Promise<void>;
  /** Open the vault folder in the OS file manager (desktop only). */
  revealVault: () => Promise<void>;
}

function touch(page: Page): Page {
  return { ...page, updatedAt: Date.now() };
}

function mapPage(ws: Workspace, pageId: string, fn: (p: Page) => Page): Workspace {
  return { ...ws, pages: ws.pages.map((p) => (p.id === pageId ? touch(fn(p)) : p)) };
}

function defaultTile(type: TileType, x: number, y: number): Tile {
  const id = uid('t-');
  switch (type) {
    case 'note':
      return { id, type, x, y, w: 340, h: 240, title: 'New note', content: 'Write something…' };
    case 'callout':
      return { id, type, x, y, w: 320, h: 160, tone: 'indigo', title: 'Key point', content: 'Add a high-yield pearl here.' };
    case 'flashcards':
      return { id, type, x, y, w: 340, h: 260, cardIds: [] };
    case 'checklist':
      return {
        id,
        type,
        x,
        y,
        w: 320,
        h: 220,
        title: 'Checklist',
        items: [{ id: uid('i-'), text: 'First item', done: false }],
      };
    case 'link':
      return { id, type, x, y, w: 300, h: 130, label: 'Reference', url: 'https://' };
    case 'image':
      return { id, type, x, y, w: 320, h: 240, caption: 'Caption', src: '' };
    case 'mcq':
      return { id, type, x, y, w: 380, h: 300, title: 'MCQs', questionIds: [] };
    case 'occlusion':
      return { id, type, x, y, w: 360, h: 300, title: 'Labelled image', occlusions: [] };
    case 'flowchart':
      return { id, type, x, y, w: 460, h: 360, title: 'Flowchart', content: JSON.stringify(emptyFlowchart(id, 'Flowchart')) };
    default: {
      // Plugin-contributed tile types: use the plugin's default size and initial fields.
      const def = getPluginSnapshot().tileTypes.find((t) => t.type === type);
      const size = def?.defaultSize ?? { w: 340, h: 260 };
      return { id, type, x, y, w: size.w, h: size.h, ...(def?.create?.() ?? {}) };
    }
  }
}

/** Built-in plugins plus every installed community plugin, parsed from its saved source. */
function allPluginDefinitions(ps: ReturnType<typeof pluginSettingsOf>): PluginDefinition[] {
  const out: PluginDefinition[] = [...BUILTIN_PLUGINS];
  for (const rec of ps.community?.plugins ?? []) {
    try {
      out.push(definitionFromRecord(rec));
    } catch {
      // A broken community plugin is skipped rather than breaking the app.
    }
  }
  return out;
}

/** Push the current plugin settings into the registry (activate/deactivate as needed). */
function syncPluginsFromWorkspace(ws: Workspace) {
  const ps = pluginSettingsOf(ws.settings);
  const defs = allPluginDefinitions(ps);
  setPluginDefinitions(defs);
  syncPlugins(enabledPluginIds(ps, defs));
}

/** Refresh the registry's definitions and active set after plugin settings change. */
function applyPluginSettings(ps: ReturnType<typeof pluginSettingsOf>, reloadId?: string) {
  const defs = allPluginDefinitions(ps);
  setPluginDefinitions(defs);
  syncPlugins(enabledPluginIds(ps, defs));
  // A config change can alter what a plugin registers, so re-run its activate().
  if (reloadId) {
    const def = defs.find((d) => d.id === reloadId);
    if (def && enabledPluginIds(ps, defs).includes(reloadId)) reloadPlugin(def);
  }
}

export const useStore = create<AppState>((set, get) => {
  setCalloutRegistry(getSettings(loadWorkspace().settings).callouts);
  const commit = (ws: Workspace) => {
    persist(ws);
    set({ ws });
    scheduleVaultSync();
  };

  return {
    ws: loadWorkspace(),
    vault: null,
    activePageId: loadWorkspace().activePageId,
    selectedTileId: null,
    editingTileId: null,
    quiz: null,
    query: '',
    rightPanel: 'links',
    chatSessions: loadChatSessions(),
    chatActiveId: null,
    chatBusy: false,
    chatWeb: null,
    leftPanel: 'files',
    graphOpen: false,
    studyOpen: false,
    studyTab: 'study',
    glossaryEditingId: null,
    settingsOpen: false,
  settingsTab: null,
    reviewOpen: false,
    review: null,
    toasts: [],
    pendingHeading: null,
    pendingTile: null,
    pdfSplit: null,
      pdfGoto: null,
    pdfHighlightsOpen: false,
    pdfHighlightsPaths: [],
        readPdfBytes: (path) => {
          const { ws } = get();
          const url = ws.attachments?.[path] ?? findPdfAttachment(ws.attachments, path);
          if (url && url.startsWith('data:')) return dataUrlByteReader(url);
          const backend = vaultRuntime.backend;
          const doc = ws.pdfs?.find((d) => d.path === path);
          const length = doc?.size ?? 0;
          if (backend?.readBinary && length > 0) return backendByteReader(backend, path, length);
          return null;
        },
        connectFrom: null,
    appVersion: APP_VERSION,
    updateStatus: 'idle',
    updateInfo: null,
    updateError: null,
    updateProgress: null,
    updateBytes: null,

    // ---- navigation ----
    openPage: (id) => {
      const { ws } = get();
      if (!ws.pages.some((p) => p.id === id)) return;
      const next: Workspace = {
        ...ws,
        activePageId: id,
        recent: [id, ...ws.recent.filter((r) => r !== id)].slice(0, 8),
      };
      persist(next);
      set({ ws: next, activePageId: id, selectedTileId: null, editingTileId: null, graphOpen: false, connectFrom: null });
      scheduleVaultSync();
    },

    openPageByTitle: (title, heading, tile) => {
      const { ws, openPage } = get();
      const key = normalizeTitle(title);
      // An empty page part (`[[#Heading]]`, `[[^tile]]`) targets the current page.
      const hit = key ? ws.pages.find((p) => normalizeTitle(p.title) === key) : ws.pages.find((p) => p.id === ws.activePageId);
      if (hit) {
        openPage(hit.id);
        if (heading) set({ pendingHeading: { pageId: hit.id, heading, nonce: Date.now() } });
        if (tile) {
          const ref = tile.trim().toLowerCase();
          const target = hit.tiles.find((t) => t.id.toLowerCase() === ref) ?? hit.tiles.find((t) => (t.title ?? '').trim().toLowerCase() === ref);
          if (target) set({ pendingTile: { pageId: hit.id, tileId: target.id, nonce: Date.now() } });
        }
      } else {
        get().createPageFromLink(title);
      }
    },

    convertFakeLink: (pageId, tileId, title) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      const tile = page?.tiles.find((t) => t.id === tileId);
      if (!page || !tile || !tile.content) return;
      const content = convertFirstFakeLink(tile.content, title);
      if (content === tile.content) return;
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) => (t.id === tileId ? { ...t, content } : t)),
        })),
      );
      get().pushToast(`Linked “${title}”`);
    },

    createPageFromLink: (title) => {
      const { ws } = get();
      const active = ws.pages.find((p) => p.id === ws.activePageId);
      const id = uid('p-');
      const newPage: Page = {
        id,
        title: title.trim() || 'Untitled',
        folderId: active?.folderId ?? null,
        tags: [],
        tiles: [
          {
            id: 'main',
            type: 'note',
            x: 0,
            y: 0,
            w: 560,
            h: 320,
            content: `# ${title.trim() || 'Untitled'}\n\nStart writing…`,
          },
        ],
        viewX: 0,
        viewY: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      const next: Workspace = {
        ...ws,
        pages: [...ws.pages, newPage],
        activePageId: id,
        recent: [id, ...ws.recent].slice(0, 8),
      };
      persist(next);
      set({ ws: next, activePageId: id, selectedTileId: null, editingTileId: null });
      scheduleVaultSync();
      get().pushToast(`Created “${newPage.title}”`);
    },

    setQuery: (q) => set({ query: q }),
    setRightPanel: (p) => {
      const { pdfSplit } = get();
      // Closing the right sidebar (or switching away from the PDF tab) while a PDF is docked there closes the docked pane too.
      if (pdfSplit?.side === 'right' && p !== 'pdf') set({ rightPanel: p, pdfSplit: null });
      else set({ rightPanel: p });
    },
    toggleLeftPanel: (p) => set({ leftPanel: get().leftPanel === p ? null : p }),

    // ---- AI chat ----
    newChat: () => {
      const id = uid('chat-');
      const session: ChatSession = { id, title: 'New chat', createdAt: Date.now(), updatedAt: Date.now(), turns: [] };
      const chatSessions = [session, ...get().chatSessions];
      persistChatSessions(chatSessions);
      set({ chatSessions, chatActiveId: id, chatWeb: null });
    },

    selectChat: (id) => {
      if (!get().chatSessions.some((s) => s.id === id)) return;
      set({ chatActiveId: id, chatWeb: null });
    },

    deleteChat: (id) => {
      const chatSessions = get().chatSessions.filter((s) => s.id !== id);
      persistChatSessions(chatSessions);
      set({ chatSessions, chatActiveId: get().chatActiveId === id ? null : get().chatActiveId });
    },

    setChatSettings: (patch) => {
      const { ws } = get();
      const settings = getSettings(ws.settings);
      const chat: ChatSettings = { ...DEFAULT_CHAT_SETTINGS, ...(settings.chat ?? {}), ...patch };
      commit({ ...ws, settings: { ...settings, chat } });
    },

    stopChat: () => {
      chatAbort?.abort();
      chatAbort = null;
    },

    sendChat: async (question) => {
      const q = question.trim();
      if (!q || get().chatBusy) return;
      const { ws } = get();
      const settings = getSettings(ws.settings);
      const chatSettings: ChatSettings = { ...DEFAULT_CHAT_SETTINGS, ...(settings.chat ?? {}) };
      const ai = settings.ai;

      // Make sure there is a session to append to.
      let sessionId = get().chatActiveId;
      let sessions = get().chatSessions;
      if (!sessionId || !sessions.some((s) => s.id === sessionId)) {
        sessionId = uid('chat-');
        const fresh: ChatSession = { id: sessionId, title: 'New chat', createdAt: Date.now(), updatedAt: Date.now(), turns: [] };
        sessions = [fresh, ...sessions];
      }
      const session = sessions.find((s) => s.id === sessionId)!;
      const history = session.turns.filter((t) => !t.error && t.content.trim());
      const userTurn: ChatTurn = { id: uid('turn-'), role: 'user', content: q, createdAt: Date.now() };
      const replyId = uid('turn-');
      const replyTurn: ChatTurn = { id: replyId, role: 'assistant', content: '', pending: true, createdAt: Date.now() };

      const updateSession = (fn: (s: ChatSession) => ChatSession) => {
        const next = get().chatSessions.map((s) => (s.id === sessionId ? fn(s) : s));
        persistChatSessions(next);
        set({ chatSessions: next });
      };
      // The session may have been created just above; make sure it is in the store before updating it.
      if (!get().chatSessions.some((s) => s.id === sessionId)) set({ chatSessions: sessions });
      updateSession((s) => ({
        ...s,
        title: s.turns.length === 0 ? sessionTitle(q) : s.title,
        updatedAt: Date.now(),
        turns: [...s.turns, userTurn, replyTurn],
      }));
      set({ chatActiveId: sessionId, chatBusy: true, chatWeb: null });

      const controller = new AbortController();
      chatAbort = controller;

      try {
        // 1. Optional web search for the question.
        let web: WebResult[] = [];
        if (chatSettings.useWeb) {
          try {
            web = await webSearch(webQuery(q), chatSettings.webResults, controller.signal);
          } catch (e) {
            if (controller.signal.aborted) throw e;
            // A failed web search should not block the answer; note it in the reply.
            web = [];
          }
          if (web.length) set({ chatWeb: { query: webQuery(q), results: web } });
        }

        // 2. Optional knowledge-base retrieval over the indexed notes.
        const chunks = chatSettings.useNotes ? buildIndex(ws.pages) : [];
        const active = ws.pages.find((p) => p.id === ws.activePageId);
        const { messages, citations } = buildChatPrompt(
          q,
          history.map((t) => ({ role: t.role, content: t.content })),
          chatSettings,
          { chunks, web, activePage: active ? { id: active.id, title: active.title } : undefined },
        );

        // 3. Stream the reply.
        let full = '';
        const onDelta = (delta: string) => {
          full += delta;
          updateSession((s) => ({ ...s, turns: s.turns.map((t) => (t.id === replyId ? { ...t, content: full } : t)) }));
        };
        const text = await chatStream(ai, messages, onDelta, controller.signal);
        const finalText = text || full;
        const used = usedCitations(finalText, citations);
        updateSession((s) => ({
          ...s,
          updatedAt: Date.now(),
          turns: s.turns.map((t) => (t.id === replyId ? { ...t, content: finalText, pending: false, citations: used.length ? used : undefined } : t)),
        }));
      } catch (e) {
        const aborted = controller.signal.aborted;
        const message = e instanceof Error ? e.message : String(e);
        updateSession((s) => ({
          ...s,
          updatedAt: Date.now(),
          turns: s.turns.map((t) =>
            t.id === replyId
              ? aborted
                ? { ...t, pending: false, content: t.content || '_Stopped._' }
                : { ...t, pending: false, error: message, content: t.content || '' }
              : t,
          ),
        }));
      } finally {
        if (chatAbort === controller) chatAbort = null;
        set({ chatBusy: false });
      }
    },
    setGraphOpen: (open) => set({ graphOpen: open }),
    setStudyOpen: (open) => set({ studyOpen: open }),
    openStudy: (tab = 'study') => set({ studyOpen: true, studyTab: tab }),
    setStudyTab: (tab) => set({ studyTab: tab }),
    setGlossaryEditingId: (id) => set({ glossaryEditingId: id }),
    setSettingsOpen: (open) => set({ settingsOpen: open }),
    setSettingsTab: (tab) => set({ settingsTab: tab }),
    setPendingHeading: (h) => set({ pendingHeading: h }),
    setPendingTile: (t) => set({ pendingTile: t }),
    setConnectFrom: (id) => set({ connectFrom: id }),

    toggleStar: (id) => {
      const { ws } = get();
      const starred = ws.starred.includes(id) ? ws.starred.filter((s) => s !== id) : [...ws.starred, id];
      commit({ ...ws, starred });
    },

    togglePin: (id) => {
      const { ws } = get();
      const pinned = ws.pinned.includes(id) ? ws.pinned.filter((s) => s !== id) : [...ws.pinned, id];
      commit({ ...ws, pinned });
    },

    // ---- pages ----
    createPage: (folderId, title) => {
      const { ws } = get();
      const id = uid('p-');
      const name = title?.trim() || 'Untitled';
      const newPage: Page = {
        id,
        title: name,
        folderId,
        tags: [],
        tiles: [
          {
            id: 'main',
            type: 'note',
            x: 0,
            y: 0,
            w: 560,
            h: 320,
            content: `# ${name}\n\n`,
          },
        ],
        viewX: 0,
        viewY: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      const next: Workspace = {
        ...ws,
        pages: [...ws.pages, newPage],
        activePageId: id,
        recent: [id, ...ws.recent].slice(0, 8),
      };
      persist(next);
      set({ ws: next, activePageId: id, selectedTileId: null, editingTileId: null });
      scheduleVaultSync();
      return id;
    },

    renamePage: (id, title) => {
      const { ws } = get();
      const clean = title.trim() || 'Untitled';
      const old = ws.pages.find((p) => p.id === id);
      if (!old || old.title === clean) return;
      // Keep every [[wikilink]] pointing at this page working after a rename.
      const pages = renameLinksInPages(ws.pages, old.title, clean);
      commit({ ...ws, pages: pages.map((p) => (p.id === id ? touch({ ...p, title: clean }) : p)) });
    },

    deletePage: (id) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === id);
      if (!page) return;
      const cardIds = new Set(ws.cards.filter((c) => c.pageId === id).map((c) => c.id));
      const pages = ws.pages.filter((p) => p.id !== id);
      const next: Workspace = {
        ...ws,
        pages,
        cards: ws.cards.filter((c) => c.pageId !== id),
        questions: (ws.questions ?? []).filter((q) => q.pageId !== id),
        activePageId: ws.activePageId === id ? (pages[0]?.id ?? null) : ws.activePageId,
        recent: ws.recent.filter((r) => r !== id),
        pinned: ws.pinned.filter((r) => r !== id),
        starred: ws.starred.filter((r) => r !== id),
      };
      persist(next);
      set({ ws: next, activePageId: next.activePageId, selectedTileId: null, editingTileId: null });
      scheduleVaultSync();
      get().pushToast(`Deleted “${page.title}” (${cardIds.size} cards removed)`);
    },

    movePage: (id, folderId) => {
      const { ws } = get();
      commit(mapPage(ws, id, (p) => ({ ...p, folderId })));
    },

    setPageTags: (id, tags) => {
      const { ws } = get();
      commit(mapPage(ws, id, (p) => ({ ...p, tags })));
    },

    setTileTags: (pageId, tileId, tags) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) => (t.id === tileId ? { ...t, tags: tags.length ? tags : undefined } : t)),
        })),
      );
    },

    setPageView: (id, viewX, viewY) => {
      const { ws } = get();
      // Panning only changes the frontmatter, so skip the vault sync here —
      // the position is written with the next real edit or on flush.
      const next = { ...ws, pages: ws.pages.map((p) => (p.id === id ? { ...p, viewX, viewY } : p)) };
      persist(next);
      set({ ws: next });
    },

    setPageFrontmatter: (id, text) => {
      const { ws } = get();
      const clean = text.replace(/\r\n/g, '\n').replace(/^---\n?/, '').replace(/\n?---\s*$/, '');
      commit(mapPage(ws, id, (p) => ({ ...p, frontmatter: clean.trim() ? clean : undefined })));
    },

    setPageBanner: (id, banner) => {
      const { ws } = get();
      commit(mapPage(ws, id, (p) => ({ ...p, banner })));
    },

    setTileFrontmatter: (pageId, tileId, text) => {
      const { ws } = get();
      const clean = text.replace(/\r\n/g, '\n').replace(/^---\n?/, '').replace(/\n?---\s*$/, '');
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) => (t.id === tileId ? { ...t, frontmatter: clean.trim() ? clean : undefined } : t)),
        })),
      );
    },

    // ---- settings & attachments ----
    saveCallout: (def) => {
      const ws = get().ws;
      const settings = getSettings(ws.settings);
      const callouts = upsertCallout(settings.callouts, def);
      setCalloutRegistry(callouts);
      commit({ ...ws, settings: { ...settings, callouts } });
    },

    deleteCallout: (id) => {
      const ws = get().ws;
      const settings = getSettings(ws.settings);
      const callouts = removeCallout(settings.callouts, id);
      setCalloutRegistry(callouts);
      commit({ ...ws, settings: { ...settings, callouts } });
    },

    updateSettings: (patch) => {
      const { ws } = get();
      const settings = { ...getSettings(ws.settings), ...patch };
      if ('callouts' in patch) setCalloutRegistry(settings.callouts);
      commit({ ...ws, settings });
    },

    setTagSettings: (patch) => {
      const { ws } = get();
      const tags = { ...tagSettingsOf(ws.settings), ...patch };
      commit({ ...ws, settings: { ...getSettings(ws.settings), tags } });
    },

    addGlossaryTerm: (input) => {
      const { ws } = get();
      const existing = findDuplicateTerm(ws.glossary, input.term, input.scope);
      if (existing) return existing.id;
      const term = createGlossaryTerm(input, uid('g'));
      commit({ ...ws, glossary: [...(ws.glossary ?? []), term] });
      return term.id;
    },

    updateGlossaryTerm: (id, patch) => {
      const { ws } = get();
      if (!ws.glossary?.some((t) => t.id === id)) return;
      commit({ ...ws, glossary: patchGlossaryTerm(ws.glossary, id, patch) });
    },

    deleteGlossaryTerm: (id) => {
      const { ws } = get();
      if (!ws.glossary?.some((t) => t.id === id)) return;
      commit({ ...ws, glossary: removeGlossaryTerm(ws.glossary, id) });
    },

    generateGlossaryDefinition: async (term, context) => {
      const settings = getSettings(get().ws.settings);
      const reply = await chat(settings.ai, buildGlossaryPrompt(term, context));
      const definition = parseGlossaryDefinition(reply);
      if (!definition) throw new Error('The model returned an empty definition');
      return definition;
    },

    setGlossarySettings: (patch) => {
      const { ws } = get();
      const settings = getSettings(ws.settings);
      const glossary: GlossarySettings = { ...DEFAULT_GLOSSARY_SETTINGS, ...(settings.glossary ?? {}), ...patch };
      commit({ ...ws, settings: { ...settings, glossary } });
    },

    setCitationSettings: (patch) => {
      const { ws } = get();
      const settings = getSettings(ws.settings);
      const citations: CitationSettings = { ...DEFAULT_CITATION_SETTINGS, ...(settings.citations ?? {}), ...patch };
      commit({ ...ws, settings: { ...settings, citations } });
    },

    addReference: (input) => {
      const { ws } = get();
      const existing = ws.references ?? [];
      const used = new Set(existing.map((r) => r.key));
      let key = input.key?.trim() ? normalizeKey(input.key) : '';
      if (key && used.has(key)) {
        let n = 2;
        while (used.has(`${key}${n}`)) n++;
        key = `${key}${n}`;
      }
      const ref = createReference({ ...input, ...(key ? { key } : {}) }, uid('ref-'), used);
      commit({ ...ws, references: [...existing, ref] });
      return ref;
    },

    updateReference: (id, patch) => {
      const { ws } = get();
      const existing = ws.references ?? [];
      const cur = existing.find((r) => r.id === id);
      if (!cur) return;
      const others = existing.filter((r) => r.id !== id).map((r) => r.key);
      const next = patchReference(cur, patch, others);
      let pages = ws.pages;
      if (next.key !== cur.key) {
        const renamed = renameCitationKey(ws.pages, cur.key, next.key);
        pages = renamed.pages;
      }
      commit({ ...ws, references: existing.map((r) => (r.id === id ? next : r)), pages });
    },

    deleteReference: (id) => {
      const { ws } = get();
      const existing = ws.references ?? [];
      if (!existing.some((r) => r.id === id)) return;
      commit({ ...ws, references: existing.filter((r) => r.id !== id) });
    },

    importReferences: (drafts) => {
      const { ws } = get();
      const existing = ws.references ?? [];
      const refs = [...existing];
      let added = 0;
      let updated = 0;
      const used = new Set(refs.map((r) => r.key));
      const now = Date.now();
      for (const d of drafts) {
        // Match an existing entry by DOI, Zotero key or (as a fallback) identical title + year.
        const doi = d.doi ? normalizeDoi(d.doi).toLowerCase() : '';
        const titleYear = `${(d.title ?? '').trim().toLowerCase()}|${d.year ?? ''}`;
        const idx = refs.findIndex(
          (r) =>
            (doi && r.doi && normalizeDoi(r.doi).toLowerCase() === doi) ||
            (d.zoteroKey && r.zoteroKey === d.zoteroKey) ||
            (titleYear.length > 3 && `${r.title.trim().toLowerCase()}|${r.year ?? ''}` === titleYear),
        );
        if (idx !== -1) {
          const cur = refs[idx];
          const merged: Reference = { ...cur, ...d, key: cur.key, id: cur.id, createdAt: cur.createdAt, updatedAt: now };
          if (JSON.stringify({ ...cur, updatedAt: 0 }) !== JSON.stringify({ ...merged, updatedAt: 0 })) {
            refs[idx] = merged;
            updated++;
          }
          continue;
        }
        let key = d.key?.trim() ? normalizeKey(d.key) : '';
        if (key && used.has(key)) {
          let n = 2;
          while (used.has(`${key}${n}`)) n++;
          key = `${key}${n}`;
        }
        const ref = createReference({ ...d, ...(key ? { key } : {}) }, uid('ref-'), used, now);
        used.add(ref.key);
        refs.push(ref);
        added++;
      }
      if (added || updated) commit({ ...ws, references: refs });
      return { added, updated, references: refs };
    },

    syncFromZotero: async () => {
      const { ws } = get();
      const citations = { ...DEFAULT_CITATION_SETTINGS, ...(getSettings(ws.settings).citations ?? {}) };
      const result = await fetchZoteroItems({
        localUrl: citations.zoteroLocalUrl,
        apiKey: citations.zoteroApiKey?.trim() || undefined,
        userId: citations.zoteroUserId?.trim() || undefined,
      });
      const latest = get().ws;
      const merged = mergeZoteroReferences(latest.references ?? [], result.refs, () => uid('ref-'));
      if (merged.added || merged.updated) commit({ ...latest, references: merged.references });
      return { added: merged.added, updated: merged.updated, total: result.refs.length };
    },

    addReferenceFromDoi: async (doi) => {
      const draft = await lookupDoi(normalizeDoi(doi));
      const { ws } = get();
      const existing = ws.references ?? [];
      const clean = normalizeDoi(doi).toLowerCase();
      const found = existing.find((r) => r.doi && normalizeDoi(r.doi).toLowerCase() === clean);
      if (found) return found;
      return get().addReference(draft);
    },

    createTagGroup: (name, initial = []) => {
      const { ws } = get();
      const current = tagSettingsOf(ws.settings);
      const group = { ...createTagGroup(name, current.groups, nextGroupColor(current.groups)) };
      let tags: TagSettings = { ...current, groups: [...current.groups, group] };
      for (const t of initial) tags = addTagToGroup(tags, group.id, t);
      commit({ ...ws, settings: { ...getSettings(ws.settings), tags } });
      return group.id;
    },

    updateTagGroup: (id, patch) => {
      const { ws } = get();
      const current = tagSettingsOf(ws.settings);
      const tags = { ...current, groups: current.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) };
      commit({ ...ws, settings: { ...getSettings(ws.settings), tags } });
    },

    deleteTagGroup: (id) => {
      const { ws } = get();
      const current = tagSettingsOf(ws.settings);
      // Tags keep their own colours; only the group membership goes away.
      const tags = { ...current, groups: current.groups.filter((g) => g.id !== id) };
      commit({ ...ws, settings: { ...getSettings(ws.settings), tags } });
    },

    assignTagToGroup: (groupId, tag) => {
      const { ws } = get();
      const tags = addTagToGroup(tagSettingsOf(ws.settings), groupId, tag);
      commit({ ...ws, settings: { ...getSettings(ws.settings), tags } });
    },

    unassignTag: (tag) => {
      const { ws } = get();
      const tags = removeTagFromGroups(tagSettingsOf(ws.settings), tag);
      commit({ ...ws, settings: { ...getSettings(ws.settings), tags } });
    },

    setTagColor: (tag, color) => {
      const { ws } = get();
      const tags = setTagColor(tagSettingsOf(ws.settings), tag, color);
      commit({ ...ws, settings: { ...getSettings(ws.settings), tags } });
    },

    setTagNote: (tag, note) => {
      const { ws } = get();
      const tags = setTagNote(tagSettingsOf(ws.settings), tag, note);
      commit({ ...ws, settings: { ...getSettings(ws.settings), tags } });
    },

    renameTag: (from, to) => {
      const { ws } = get();
      const res = renameTagInWorkspace(ws, from, to);
      if (!res.changed && res.settings === tagSettingsOf(ws.settings)) return;
      commit(res.ws);
    },

    deleteTag: (tag) => {
      const { ws } = get();
      commit(deleteTagInWorkspace(ws, tag));
    },

    // ---- plugins ----
    setPluginEnabled: (id, enabled) => {
      const { ws } = get();
      const ps = pluginSettingsOf(ws.settings);
      const next = { ...ps, enabled: { ...ps.enabled, [id]: enabled } };
      commit({ ...ws, settings: { ...getSettings(ws.settings), plugins: next } });
      applyPluginSettings(next);
    },

    setPluginConfig: (pluginId, key, value) => {
      const { ws } = get();
      const ps = pluginSettingsOf(ws.settings);
      const next = { ...ps, config: { ...ps.config, [pluginId]: { ...(ps.config[pluginId] ?? {}), [key]: value } } };
      commit({ ...ws, settings: { ...getSettings(ws.settings), plugins: next } });
      // Re-run the plugin so contributions that depend on config (e.g. toggles) update.
      applyPluginSettings(next, pluginId);
    },

    installCommunityPlugin: (source, origin = 'paste') => {
      const { ws } = get();
      const { def } = parseCommunityPlugin(source);
      const ps = pluginSettingsOf(ws.settings);
      const existing = ps.community?.plugins ?? [];
      if (existing.some((p) => p.id === def.id)) throw new Error(`A plugin with the id "${def.id}" is already installed.`);
      if (BUILTIN_PLUGINS.some((b) => b.id === def.id)) throw new Error(`"${def.id}" is a built-in plugin id. Choose another id.`);
      const rec: CommunityPluginRecord = {
        id: def.id,
        name: def.name,
        version: def.version,
        author: def.author,
        description: def.description,
        source,
        enabled: false,
        origin,
        installedAt: Date.now(),
      };
      const next = { ...ps, community: { plugins: [...existing, rec] } };
      commit({ ...ws, settings: { ...getSettings(ws.settings), plugins: next } });
      applyPluginSettings(next);
      return def.id;
    },

    uninstallCommunityPlugin: (id) => {
      const { ws } = get();
      const ps = pluginSettingsOf(ws.settings);
      const existing = ps.community?.plugins ?? [];
      const next = { ...ps, community: { plugins: existing.filter((p) => p.id !== id) } };
      commit({ ...ws, settings: { ...getSettings(ws.settings), plugins: next } });
      applyPluginSettings(next);
    },
    addAttachment: async (pageId, file) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      const settings = getSettings(ws.settings);
      const dir = attachmentDir(settings, ws.folders, page?.folderId ?? null);
      const path = uniqueAttachmentPath(dir, file.name, Object.keys(ws.attachments ?? {}));
      const dataUrl = await readFileAsDataUrl(file);
      const next: Workspace = { ...ws, attachments: { ...(ws.attachments ?? {}), [path]: dataUrl } };
      commit(next);
      const backend = vaultRuntime.backend;
      if (backend) {
        try {
          await backend.writeBinary(path, dataUrlToBase64(dataUrl));
        } catch {
          // The data URL is still kept in the workspace; the next sync retries nothing.
        }
      }
      return path;
    },

          addPdf: async (file, pageId) => {
            const { ws } = get();
            const page = pageId ? ws.pages.find((p) => p.id === pageId) : undefined;
            const settings = getSettings(ws.settings);
            const dir = attachmentDir(settings, ws.folders, page?.folderId ?? null);
            const path = uniqueAttachmentPath(dir, file.name.toLowerCase().endsWith('.pdf') ? file.name : `${file.name}.pdf`, Object.keys(ws.attachments ?? {}));
            const backend = vaultRuntime.backend;
            const size = file.size;
            const bytes = new Uint8Array(await file.arrayBuffer());
            // In a real vault the bytes are written to the folder and read lazily from disk;
            // only small PDFs (and browser-only workspaces) also keep a data URL in memory.
            let dataUrl: string | undefined = !backend || size <= PDF_INLINE_LIMIT ? await readFileAsDataUrl(file) : undefined;
            if (backend) {
              try {
                await backend.writeBinary(path, dataUrl ? dataUrlToBase64(dataUrl) : bytesToBase64(bytes));
              } catch {
                // If the write failed, fall back to keeping the bytes inline so the PDF still opens.
                dataUrl ??= await readFileAsDataUrl(file);
              }
            }
            const now = Date.now();
            const doc: PdfDoc = {
              path,
              name: path.split('/').pop() ?? file.name,
              title: file.name.replace(/\.pdf$/i, ''),
              addedAt: now,
              size,
              ...(dataUrl ? { inline: true } : {}),
            };
            const latest = get().ws;
            const attachments = dataUrl ? { ...(latest.attachments ?? {}), [path]: dataUrl } : latest.attachments;
            commit({ ...latest, ...(attachments ? { attachments } : {}), pdfs: [...(latest.pdfs ?? []).filter((p) => p.path !== path), doc] });
            return doc;
          },

          updatePdf: (path, patch) => {
            const { ws } = get();
            const existing = ws.pdfs ?? [];
            if (!existing.some((p) => p.path === path)) {
              // A PDF opened from an attachment that was never registered: add it now.
              const name = path.split('/').pop() ?? path;
              commit({ ...ws, pdfs: [...existing, { path, name, addedAt: Date.now(), ...patch }] });
              return;
            }
            commit({ ...ws, pdfs: existing.map((p) => (p.path === path ? { ...p, ...patch } : p)) });
          },

          openPdfPage: (path, at) => {
            const { ws, openPage } = get();
            // Reuse the PDF's own page if one already exists.
            const existing = ws.pages.find((p) => p.pdfPath === path);
            let targetId: string;
            if (existing) {
              targetId = existing.id;
            } else {
              const doc = ws.pdfs?.find((d) => d.path === path);
              const title = doc ? pdfDisplayTitle(doc) : (path.split('/').pop() ?? 'PDF').replace(/\.pdf$/i, '');
              targetId = uid('p-');
              const now = Date.now();
              const page: Page = { id: targetId, title, folderId: null, tags: [], tiles: [], viewX: 0, viewY: 0, createdAt: now, updatedAt: now, pdfPath: path };
              commit({ ...ws, pages: [...ws.pages, page] });
            }
            openPage(targetId);
            if (at) set({ pdfGoto: { path, page: at.page ?? 1, ...(at.rect ? { rect: at.rect } : {}), nonce: Date.now(), mode: 'own', pageId: targetId } });
            return targetId;
          },

          openPdfSplit: (path, at) => {
                      const side = at?.side ?? 'left';
                      const { rightPanel } = get();
                      set({
                        pdfSplit: { path, page: at?.page ?? 1, ...(at?.rect ? { rect: at.rect } : {}), nonce: Date.now(), side },
                        // Docking right shows the PDF tab; moving the pane to the left split closes that tab
                        // so the right sidebar doesn't stay open on an empty PDF panel.
                        ...(side === 'right' ? { rightPanel: 'pdf' as RightPanelTab } : rightPanel === 'pdf' ? { rightPanel: null } : {}),
                      });
          },

          closePdfSplit: () => set((s) => ({ pdfSplit: null, ...(s.rightPanel === 'pdf' ? { rightPanel: null } : {}) })),

          gotoPdfTile: (pageId, tileId, anchor) => {
            set({ pdfGoto: { ...anchor, nonce: Date.now(), mode: 'tile', pageId, tileId } });
          },

          followPdfAnchor: (anchor, from) => {
            const { ws, pdfSplit, activePageId } = get();
            // 1. The excerpt still exists in a PDF tile somewhere: jump that tile in place.
            if (from?.pageId && from.tileId) {
              const src = ws.pages.find((p) => p.id === from.pageId)?.tiles.find((t) => t.id === from.tileId);
              if (src && src.type === 'pdf' && src.pdfPath === anchor.path) {
                get().gotoPdfTile(from.pageId, from.tileId, anchor);
                return;
              }
            }
            // 2. A PDF is open in the split window: jump it there (keeping whichever side it is docked on).
            if (pdfSplit && pdfSplit.path === anchor.path) {
              set({ pdfSplit: { ...pdfSplit, path: anchor.path, page: anchor.page, ...(anchor.rect ? { rect: anchor.rect } : {}), nonce: Date.now() } });
              return;
            }
            // 3. The PDF's own page already exists: jump it.
            const own = ws.pages.find((p) => p.pdfPath === anchor.path);
            if (own) {
              if (own.id !== activePageId) get().openPage(own.id);
              set({ pdfGoto: { ...anchor, nonce: Date.now(), mode: 'own', pageId: own.id } });
              return;
            }
            // 4. Otherwise open the PDF in the split window beside the current notes.
            get().openPdfSplit(anchor.path, { page: anchor.page, rect: anchor.rect });
          },

          addPdfExcerpt: (pageId, markdown) => {
            const { ws } = get();
            const page = ws.pages.find((p) => p.id === pageId);
            if (!page || !markdown.trim()) return;
            const main = page.tiles.find((t) => t.id === MAIN_TILE_ID) ?? page.tiles.find((t) => t.type === 'note');
            const block = markdown.trim();
            if (main) {
              const cur = main.content ?? '';
              const sep = cur.trim() ? '\n\n' : '';
              commit(mapPage(ws, pageId, (p) => ({ ...p, tiles: p.tiles.map((t) => (t.id === main.id ? { ...t, content: `${cur}${sep}${block}\n` } : t)) })));
            } else {
              // A PDF's own page has no note tile: add one beside the viewer to hold excerpts.
              const tile: Tile = { id: uid('t-'), type: 'note', x: 40, y: 40, w: 420, h: 300, title: 'Excerpts', content: `${block}\n` };
              commit(mapPage(ws, pageId, (p) => ({ ...p, tiles: [...p.tiles, tile] })));
            }
          },

          assignPdfReference: (path, referenceId) => {
            const { ws } = get();
            const refs = ws.references ?? [];
            const ref = referenceId ? refs.find((r) => r.id === referenceId) : undefined;
            // Keep both sides in step: the PDF points at the reference, and the reference lists the PDF.
            const existing = ws.pdfs ?? [];
            const pdfs: PdfDoc[] = existing.some((d) => d.path === path)
              ? existing.map((d) => {
                  if (d.path === path) return { ...d, referenceId: referenceId ?? undefined };
                  if (referenceId && d.referenceId === referenceId) return { ...d, referenceId: undefined };
                  return d;
                })
              : [...existing, { path, name: path.split('/').pop() ?? path, addedAt: Date.now(), referenceId: referenceId ?? undefined }];
            const nextRefs = refs.map((r) => {
              if (ref && r.id === ref.id) return { ...r, pdfPath: path };
              if (r.pdfPath === path) return { ...r, pdfPath: undefined };
              return r;
            });
            commit({ ...ws, pdfs, references: nextRefs });
          },

          addPdfNote: (input) => {
            const { ws } = get();
            const now = Date.now();
            const id = uid('pn-');
            const note: PdfNote = { ...input, id, createdAt: now, updatedAt: now };
            commit({ ...ws, pdfNotes: [...(ws.pdfNotes ?? []), note] });
            return id;
          },

          updatePdfNote: (id, patch) => {
            const { ws } = get();
            const existing = ws.pdfNotes ?? [];
            if (!existing.some((n) => n.id === id)) return;
            commit({ ...ws, pdfNotes: existing.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)) });
          },

          deletePdfNote: (id) => {
            const { ws } = get();
            const existing = ws.pdfNotes ?? [];
            if (!existing.some((n) => n.id === id)) return;
            commit({ ...ws, pdfNotes: existing.filter((n) => n.id !== id) });
          },

          addPdfHighlight: (input) => {
            const { ws } = get();
            const now = Date.now();
            const id = uid('hl-');
            const highlight: PdfHighlight = { ...input, id, createdAt: now, updatedAt: now };
            commit({ ...ws, pdfHighlights: [...(ws.pdfHighlights ?? []), highlight] });
            return id;
          },

          updatePdfHighlight: (id, patch) => {
            const { ws } = get();
            const existing = ws.pdfHighlights ?? [];
            if (!existing.some((h) => h.id === id)) return;
            commit({ ...ws, pdfHighlights: existing.map((h) => (h.id === id ? { ...h, ...patch, updatedAt: Date.now() } : h)) });
          },

          deletePdfHighlight: (id) => {
            const { ws } = get();
            const existing = ws.pdfHighlights ?? [];
            if (!existing.some((h) => h.id === id)) return;
            commit({
              ...ws,
              pdfHighlights: existing.filter((h) => h.id !== id),
              ...(ws.pdfBookmarks?.some((b) => b.highlightId === id) ? { pdfBookmarks: ws.pdfBookmarks.filter((b) => b.highlightId !== id) } : {}),
            });
          },

          addPdfBookmark: (input) => {
            const { ws } = get();
            const id = uid('bm-');
            const bookmark: PdfBookmark = { ...input, id, createdAt: Date.now() };
            commit({ ...ws, pdfBookmarks: [...(ws.pdfBookmarks ?? []), bookmark] });
            return id;
          },

          updatePdfBookmark: (id, patch) => {
            const { ws } = get();
            const existing = ws.pdfBookmarks ?? [];
            if (!existing.some((b) => b.id === id)) return;
            commit({ ...ws, pdfBookmarks: existing.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
          },

          deletePdfBookmark: (id) => {
            const { ws } = get();
            const existing = ws.pdfBookmarks ?? [];
            if (!existing.some((b) => b.id === id)) return;
            commit({ ...ws, pdfBookmarks: existing.filter((b) => b.id !== id) });
          },

          setPdfOutline: (path, outline) => {
            const { ws } = get();
            const existing = ws.pdfs ?? [];
            const doc = existing.find((d) => d.path === path);
            if (!doc) return;
            const same = JSON.stringify(doc.outline ?? []) === JSON.stringify(outline);
            if (same) return;
            commit({ ...ws, pdfs: existing.map((d) => (d.path === path ? { ...d, outline } : d)) });
          },

          openPdfHighlights: (path) => set({ pdfHighlightsOpen: true, pdfHighlightsPaths: path ? [path] : [] }),
          closePdfHighlights: () => set({ pdfHighlightsOpen: false }),

    // ---- folders ----
    createFolder: (parentId, name) => {
      const { ws } = get();
      const id = uid('f-');
      const folder: Folder = { id, name: name?.trim() || 'New folder', parentId };
      commit({ ...ws, folders: [...ws.folders, folder] });
      return id;
    },

    renameFolder: (id, name) => {
      const { ws } = get();
      commit({ ...ws, folders: ws.folders.map((f) => (f.id === id ? { ...f, name: name.trim() || 'Untitled folder' } : f)) });
    },

    deleteFolder: (id) => {
      const { ws } = get();
      // Collect the folder and all descendants.
      const doomed = new Set<string>([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const f of ws.folders) {
          if (f.parentId && doomed.has(f.parentId) && !doomed.has(f.id)) {
            doomed.add(f.id);
            grew = true;
          }
        }
      }
      const pages = ws.pages.map((p) => (p.folderId && doomed.has(p.folderId) ? { ...p, folderId: null } : p));
      const folders = ws.folders.filter((f) => !doomed.has(f.id));
      commit({ ...ws, folders, pages });
      get().pushToast('Folder deleted — its pages moved to Unfiled');
    },

    toggleFolder: (id) => {
      const { ws } = get();
      commit({ ...ws, folders: ws.folders.map((f) => (f.id === id ? { ...f, collapsed: !f.collapsed } : f)) });
    },

    moveFolder: (id, parentId) => {
      const { ws } = get();
      if (id === parentId) return;
      // Prevent moving a folder into its own descendant.
      let cursor = parentId;
      while (cursor) {
        if (cursor === id) return;
        cursor = ws.folders.find((f) => f.id === cursor)?.parentId ?? null;
      }
      commit({ ...ws, folders: ws.folders.map((f) => (f.id === id ? { ...f, parentId } : f)) });
    },

    // ---- tiles ----
    selectTile: (id) => set({ selectedTileId: id, editingTileId: id === get().editingTileId ? get().editingTileId : null }),
    setEditingTile: (id) => set({ editingTileId: id, selectedTileId: id ?? get().selectedTileId }),

    addTile: (pageId, type, x, y) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      if (!page) return '';
      const tile = defaultTile(type, x ?? 40, y ?? 40);
      commit(mapPage(ws, pageId, (p) => ({ ...p, tiles: [...p.tiles, tile] })));
      set({ selectedTileId: tile.id, editingTileId: null });
      return tile.id;
    },

    updateTile: (pageId, tileId, patch) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) => (t.id === tileId ? { ...t, ...patch } : t)),
        })),
      );
    },

    moveTile: (pageId, tileId, x, y) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) => (t.id === tileId ? { ...t, x: Math.round(x), y: Math.round(y) } : t)),
        })),
      );
    },

    resizeTile: (pageId, tileId, w, h) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) => (t.id === tileId ? { ...t, w: Math.max(220, Math.round(w)), h: Math.max(120, Math.round(h)) } : t)),
        })),
      );
    },

    removeTile: (pageId, tileId) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      const tile = page?.tiles.find((t) => t.id === tileId);
      if (!page || !tile) return;
      const cardIds = new Set(tile.cardIds ?? []);
      const questionIds = new Set(tile.questionIds ?? []);
      const next = mapPage(ws, pageId, (p) => ({
        ...p,
        tiles: p.tiles
          .filter((t) => t.id !== tileId)
          // Popouts clipped onto the removed tile become standalone tabs.
          .map((t) => (t.popout?.hostId === tileId ? { ...t, popout: { ...t.popout, hostId: null, offset: 0 } } : t)),
        // Drop the tile from any group and remove arrows attached to it.
        groups: (p.groups ?? []).map((g) => ({ ...g, tileIds: g.tileIds.filter((id) => id !== tileId) })).filter((g) => g.tileIds.length > 0),
        connectors: (p.connectors ?? []).filter((c) => c.from !== tileId && c.to !== tileId),
      }));
      // Cloze cards generated from a removed note tile go with it.
      const clozeIds = new Set(ws.cards.filter((c) => c.sourceTileId === tileId).map((c) => c.id));
      if (clozeIds.size) {
        next.pages = next.pages.map((p) =>
          p.id === pageId ? { ...p, tiles: p.tiles.map((t) => (t.cardIds?.some((id) => clozeIds.has(id)) ? { ...t, cardIds: t.cardIds.filter((id) => !clozeIds.has(id)) } : t)) } : p,
        );
      }
      next.cards = next.cards.filter((c) => !cardIds.has(c.id) && c.sourceTileId !== tileId);
      if (questionIds.size) next.questions = (next.questions ?? []).filter((q) => !questionIds.has(q.id));
      commit(next);
      set({ selectedTileId: null, editingTileId: null });
    },

    duplicateTile: (pageId, tileId) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      const tile = page?.tiles.find((t) => t.id === tileId);
      if (!page || !tile) return;
      const copy: Tile = { ...tile, id: uid('t-'), x: tile.x + 28, y: tile.y + 28 };
      if (copy.popout) copy.popout = { ...copy.popout, open: false, offset: (copy.popout.offset ?? 0) + 24 };
      // A duplicated tile joins the same groups as the original.
      const groups = (page.groups ?? []).filter((g) => g.tileIds.includes(tileId)).map((g) => ({ ...g, tileIds: [...g.tileIds, copy.id] }));
      if (tile.type === 'flashcards') {
        // Duplicated flashcard tiles get their own copies of the cards.
        const newIds: string[] = [];
        const newCards: Flashcard[] = [];
        for (const cid of tile.cardIds ?? []) {
          const c = ws.cards.find((x) => x.id === cid);
          if (!c) continue;
          const nc: Flashcard = { ...c, id: uid('c-'), due: Date.now(), reps: 0, interval: 0, lapses: 0, ease: 2.5, createdAt: Date.now() };
          newIds.push(nc.id);
          newCards.push(nc);
        }
        copy.cardIds = newIds;
        const next = mapPage(ws, pageId, (p) => ({ ...p, tiles: [...p.tiles, copy], groups: [...(p.groups ?? []), ...groups] }));
        next.cards = [...next.cards, ...newCards];
        commit(next);
      } else {
        commit(mapPage(ws, pageId, (p) => ({ ...p, tiles: [...p.tiles, copy], groups: [...(p.groups ?? []), ...groups] })));
      }
      set({ selectedTileId: copy.id });
    },

    bringToFront: (pageId, tileId) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      if (!page) return;
      const tile = page.tiles.find((x) => x.id === tileId);
      // Locked tiles keep their layer when clicked.
      if (!tile || tile.lockedLayer) return;
      // Already on top: skip the state update so the DOM isn't reordered
      // between the two clicks of a double-click.
      if (page.tiles[page.tiles.length - 1]?.id === tileId) return;
      commit(
        mapPage(ws, pageId, (p) => {
          const t = p.tiles.find((x) => x.id === tileId);
          if (!t) return p;
          return { ...p, tiles: [...p.tiles.filter((x) => x.id !== tileId), t] };
        }),
      );
    },

    setTileLayer: (pageId, tileId, action) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      if (!page) return;
      let tiles = page.tiles;
      if (action.kind === 'front') tiles = moveLayerToEdge(tiles, tileId, 'front');
      else if (action.kind === 'back') tiles = moveLayerToEdge(tiles, tileId, 'back');
      else if (action.kind === 'forward') tiles = stepLayer(tiles, tileId, 1);
      else if (action.kind === 'backward') tiles = stepLayer(tiles, tileId, -1);
      else if (action.kind === 'set') tiles = setLayer(tiles, tileId, action.layer);
      if (tiles === page.tiles) return;
      commit(mapPage(ws, pageId, (p) => ({ ...p, tiles })));
    },

    makePopout: (pageId, tileId, hostId = null, offset = 0) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      const tile = page?.tiles.find((t) => t.id === tileId);
      if (!page || !tile || tile.id === 'main') return;
      const host = hostId ? page.tiles.find((t) => t.id === hostId && t.id !== tileId && !t.popout) : undefined;
      const label = tile.title || tile.label || tile.caption || undefined;
      const popout = { hostId: host ? host.id : null, side: 'right' as const, offset: host ? Math.max(0, Math.round(offset)) : 0, open: false, label };
      commit(mapPage(ws, pageId, (p) => ({ ...p, tiles: p.tiles.map((t) => (t.id === tileId ? { ...t, popout } : t)) })));
    },

    unpopout: (pageId, tileId, x, y) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) => {
            if (t.id !== tileId || !t.popout) return t;
            const { popout: _drop, ...rest } = t;
            return { ...rest, ...(x !== undefined ? { x: Math.round(x) } : {}), ...(y !== undefined ? { y: Math.round(y) } : {}) };
          }),
        })),
      );
    },

    setPopoutOpen: (pageId, tileId, open) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) => (t.id === tileId && t.popout ? { ...t, popout: { ...t.popout, open } } : t)),
        })),
      );
    },

    attachPopout: (pageId, tileId, hostId, offset, side) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) => {
            if (t.id !== tileId || !t.popout) return t;
            const host = hostId ? p.tiles.find((h) => h.id === hostId && h.id !== tileId && !h.popout) : undefined;
            return {
              ...t,
              popout: {
                ...t.popout,
                hostId: host ? host.id : null,
                offset: host ? Math.max(0, Math.round(offset ?? t.popout.offset ?? 0)) : 0,
                side: side ?? t.popout.side ?? 'right',
              },
            };
          }),
        })),
      );
    },

    detachPopout: (pageId, tileId, x, y) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) =>
            t.id === tileId && t.popout ? { ...t, x: Math.round(x), y: Math.round(y), popout: { ...t.popout, hostId: null, offset: 0 } } : t,
          ),
        })),
      );
    },

    // ---- canvas extras: groups, connectors, minimap ----
    addGroup: (pageId, tileIds, title) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      if (!page) return '';
      const ids = tileIds.filter((id) => page.tiles.some((t) => t.id === id));
      if (!ids.length) return '';
      const group: TileGroup = { id: uid('grp-'), title: title?.trim() || 'Group', tileIds: ids };
      commit(mapPage(ws, pageId, (p) => ({ ...p, groups: [...(p.groups ?? []), group] })));
      return group.id;
    },

    updateGroup: (pageId, groupId, patch) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          groups: (p.groups ?? []).map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
        })),
      );
    },

    removeGroup: (pageId, groupId) => {
      const { ws } = get();
      commit(mapPage(ws, pageId, (p) => ({ ...p, groups: (p.groups ?? []).filter((g) => g.id !== groupId) })));
    },

    toggleGroupMember: (pageId, groupId, tileId) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          groups: (p.groups ?? []).map((g) =>
            g.id === groupId ? { ...g, tileIds: g.tileIds.includes(tileId) ? g.tileIds.filter((id) => id !== tileId) : [...g.tileIds, tileId] } : g,
          ),
        })),
      );
    },

    moveGroup: (pageId, groupId, dx, dy) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      const group = page?.groups?.find((g) => g.id === groupId);
      if (!page || !group) return;
      const members = new Set(group.tileIds);
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          tiles: p.tiles.map((t) => (members.has(t.id) ? { ...t, x: Math.round(t.x + dx), y: Math.round(t.y + dy) } : t)),
        })),
      );
    },

    addConnector: (pageId, from, to, opts) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      if (!page || from === to) return '';
      if (!page.tiles.some((t) => t.id === from) || !page.tiles.some((t) => t.id === to)) return '';
      const existing = page.connectors ?? [];
      if (existing.some((c) => c.from === from && c.to === to)) return '';
      const connector: TileConnector = { id: uid('cn-'), from, to, ...(opts ?? {}) };
      commit(mapPage(ws, pageId, (p) => ({ ...p, connectors: [...(p.connectors ?? []), connector] })));
      return connector.id;
    },

    updateConnector: (pageId, connectorId, patch) => {
      const { ws } = get();
      commit(
        mapPage(ws, pageId, (p) => ({
          ...p,
          connectors: (p.connectors ?? []).map((c) => (c.id === connectorId ? { ...c, ...patch } : c)),
        })),
      );
    },

    removeConnector: (pageId, connectorId) => {
      const { ws } = get();
      commit(mapPage(ws, pageId, (p) => ({ ...p, connectors: (p.connectors ?? []).filter((c) => c.id !== connectorId) })));
    },

    setCanvasSettings: (patch) => {
      const { ws } = get();
      const settings = getSettings(ws.settings);
      const canvas: CanvasSettings = { ...(settings.canvas ?? {}), ...patch };
      commit({ ...ws, settings: { ...settings, canvas } });
    },

    // ---- flowcharts ----
    addFlowchart: (pageId, chart) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      if (!page) return '';
      commit(mapPage(ws, pageId, (p) => ({ ...p, flowcharts: [...(p.flowcharts ?? []), chart] })));
      return chart.id;
    },

    updateFlowchart: (pageId, chart) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      if (!page?.flowcharts?.some((c) => c.id === chart.id)) return;
      commit(mapPage(ws, pageId, (p) => ({ ...p, flowcharts: (p.flowcharts ?? []).map((c) => (c.id === chart.id ? chart : c)) })));
    },

    removeFlowchart: (pageId, chartId) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      if (!page?.flowcharts?.some((c) => c.id === chartId)) return;
      commit(mapPage(ws, pageId, (p) => ({ ...p, flowcharts: (p.flowcharts ?? []).filter((c) => c.id !== chartId) })));
    },

    // ---- cloze in notes ----
    syncNoteClozeCards: (pageId, tileId) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      const tile = page?.tiles.find((t) => t.id === tileId);
      if (!page || !tile) return;
      const specs = noteClozeSpecs(tileId, tile.content ?? '');
      const now = Date.now();
      const existing = new Map(ws.cards.filter((c) => c.sourceTileId === tileId).map((c) => [c.id, c]));
      const fresh: Flashcard[] = specs.map((s) => {
        const prev = existing.get(s.id);
        return {
          id: s.id,
          pageId,
          front: `Cloze ${s.n}`,
          back: s.answer,
          ease: prev?.ease ?? 2.5,
          interval: prev?.interval ?? 0,
          reps: prev?.reps ?? 0,
          lapses: prev?.lapses ?? 0,
          due: prev?.due ?? now,
          createdAt: prev?.createdAt ?? now,
          kind: 'cloze' as const,
          clozeText: s.text,
          clozeIndex: s.n,
          sourceTileId: tileId,
          sourceText: s.text,
        };
      });
      const freshIds = new Set(fresh.map((c) => c.id));
      // Drop cards for clozes that were removed from the note; keep the rest.
      const cards = [...ws.cards.filter((c) => c.sourceTileId !== tileId || freshIds.has(c.id)), ...fresh.filter((c) => !existing.has(c.id))];
      // Update the text of cards that already existed (the note may have changed).
      const byId = new Map(fresh.map((c) => [c.id, c]));
      const merged = cards.map((c) => {
        const f = byId.get(c.id);
        return f && c.sourceTileId === tileId ? { ...c, clozeText: f.clozeText, back: f.back, sourceText: f.sourceText } : c;
      });
      // Make sure the page has a flashcards tile that owns these cards.
      let tiles = page.tiles;
      let fcTile = tiles.find((t) => t.type === 'flashcards');
      if (fresh.length) {
        if (!fcTile) {
          fcTile = { id: uid('t-'), type: 'flashcards', x: 620, y: 40, w: 340, h: 260, cardIds: [] };
          tiles = [...tiles, fcTile];
        }
        const owned = new Set(fcTile.cardIds ?? []);
        for (const c of fresh) owned.add(c.id);
        const ownedIds = [...owned].filter((id) => merged.some((c) => c.id === id));
        tiles = tiles.map((t) => (t.id === fcTile!.id ? { ...t, cardIds: ownedIds } : t));
      }
      const pages = ws.pages.map((p) => (p.id === pageId ? touch({ ...p, tiles }) : p));
      commit({ ...ws, pages, cards: merged });
    },

    // ---- page templates ----
    createPageFromTemplate: (templateId, folderId, title) => {
      const { ws } = get();
      const all = [...DEFAULT_TEMPLATES, ...(ws.templates ?? [])];
      const tpl = all.find((t) => t.id === templateId);
      if (!tpl) return '';
      const id = uid('p-');
      const name = title?.trim() || tpl.name;
      const tiles = templateTiles(tpl, name);
      const newPage: Page = {
        id,
        title: name,
        folderId,
        tags: [...(tpl.tags ?? [])],
        tiles,
        viewX: 0,
        viewY: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      const next: Workspace = {
        ...ws,
        pages: [...ws.pages, newPage],
        activePageId: id,
        recent: [id, ...ws.recent].slice(0, 8),
      };
      persist(next);
      set({ ws: next, activePageId: id, selectedTileId: null, editingTileId: null });
      scheduleVaultSync();
      return id;
    },

    savePageAsTemplate: (pageId, name, description) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      if (!page) return '';
      const clean = name.trim() || page.title;
      const tpl: PageTemplate = {
        id: uid('tpl-'),
        name: clean,
        description: description?.trim() || undefined,
        tags: [...page.tags],
        // Store the tiles without ids so each new page gets fresh ones.
        tiles: page.tiles.map((t) => ({ ...t, id: t.id === 'main' ? 'main' : uid('t-'), popout: undefined })),
      };
      commit({ ...ws, templates: [...(ws.templates ?? []), tpl] });
      return tpl.id;
    },

    deleteTemplate: (templateId) => {
      const { ws } = get();
      commit({ ...ws, templates: (ws.templates ?? []).filter((t) => t.id !== templateId) });
    },

    // ---- flashcards ----
    addCard: (pageId, tileId, front, back, extra) => {
      const { ws } = get();
      const card: Flashcard = {
        id: uid('c-'),
        pageId,
        front: front.trim(),
        back: back.trim(),
        ease: 2.5,
        interval: 0,
        reps: 0,
        lapses: 0,
        due: Date.now(),
        createdAt: Date.now(),
        ...extra,
      };
      const next = mapPage(ws, pageId, (p) => ({
        ...p,
        tiles: p.tiles.map((t) => (t.id === tileId ? { ...t, cardIds: [...(t.cardIds ?? []), card.id] } : t)),
      }));
      next.cards = [...next.cards, card];
      commit(next);
    },

    importCards: (pageId, cards) => {
      const { ws } = get();
      if (!cards.length) return;
      const page = ws.pages.find((p) => p.id === pageId);
      if (!page) return;
      let tile = page.tiles.find((t) => t.type === 'flashcards');
      let tiles = page.tiles;
      if (!tile) {
        tile = { id: uid('t-'), type: 'flashcards', x: 620, y: 40, w: 360, h: 300, cardIds: [] };
        tiles = [...tiles, tile];
      }
      const ids = cards.map((c) => c.id);
      const next: Workspace = {
        ...ws,
        pages: ws.pages.map((p) =>
          p.id === pageId
            ? { ...p, updatedAt: Date.now(), tiles: tiles.map((t) => (t.id === tile!.id ? { ...t, cardIds: [...(t.cardIds ?? []), ...ids] } : t)) }
            : p,
        ),
        cards: [...ws.cards, ...cards.map((c) => ({ ...c, pageId }))],
      };
      commit(next);
    },

    updateCard: (cardId, patch) => {
      const { ws } = get();
      commit({ ...ws, cards: ws.cards.map((c) => (c.id === cardId ? { ...c, ...patch } : c)) });
    },


    deleteCard: (cardId) => {
      const { ws } = get();
      const pages = ws.pages.map((p) => ({
        ...p,
        tiles: p.tiles.map((t) => (t.cardIds?.includes(cardId) ? { ...t, cardIds: t.cardIds.filter((c) => c !== cardId) } : t)),
      }));
      commit({ ...ws, pages, cards: ws.cards.filter((c) => c.id !== cardId) });
    },

    startReview: (pageId) => {
      const { ws } = get();
      const now = Date.now();
      const pool = ws.cards.filter((c) => (pageId ? c.pageId === pageId : true));
      const due = pool.filter((c) => c.reps > 0 && c.due <= now).sort((a, b) => a.due - b.due);
      const fresh = pool.filter((c) => c.reps === 0).slice(0, ws.dailyNewLimit);
      const queue = [...due, ...fresh].map((c) => c.id);
      if (queue.length === 0) {
        get().pushToast('Nothing due — you’re all caught up!');
        return;
      }
      set({
        reviewOpen: true,
        review: { queue, index: 0, revealed: false, answered: 0, again: 0, pageId: pageId ?? null },
      });
    },

    revealCard: () => {
      const r = get().review;
      if (r) set({ review: { ...r, revealed: true } });
    },

    gradeCard: (grade) => {
      const { ws, review } = get();
      if (!review) return;
      const cardId = review.queue[review.index];
      const card = ws.cards.find((c) => c.id === cardId);
      if (!card) return;
      const now = Date.now();
      const sched = scheduleCard(card, grade, now, getSettings(ws.settings).study);
      const cards = ws.cards.map((c) => (c.id === cardId ? { ...c, ...sched } : c));
      const page = ws.pages.find((p) => p.id === card.pageId);
      const pages = page
        ? ws.pages.map((p) => (p.id === page.id ? { ...p, reviewedAt: [...(p.reviewedAt ?? []), now] } : p))
        : ws.pages;
      const reviewLog = appendReview(ws.reviewLog, { t: now, pageId: card.pageId, cardId: card.id, kind: 'card', grade });
      commit({ ...ws, cards, pages, reviewLog });

      let queue = review.queue;
      let index = review.index + 1;
      let again = review.again;
      if (grade === 0) {
        // Re-queue the card a few positions later in this session.
        const insertAt = Math.min(queue.length, index + 3);
        queue = [...queue.slice(0, insertAt), cardId, ...queue.slice(insertAt)];
        again += 1;
      }
      if (index >= queue.length) {
        set({ review: { ...review, queue, index, revealed: false, answered: review.answered + 1, again } });
        return;
      }
      set({ review: { ...review, queue, index, revealed: false, answered: review.answered + 1, again } });
    },

    endReview: () => set({ review: null, reviewOpen: false }),

    // ---- MCQs & unified quiz ----
    addQuestion: (pageId, tileId, q) => {
      const { ws } = get();
      const now = Date.now();
      const question: McqQuestion = {
        id: uid('q-'),
        pageId,
        stem: q.stem.trim(),
        options: q.options.map((o) => o.trim()).filter(Boolean),
        correct: q.correct,
        explanation: q.explanation.trim(),
        topic: q.topic?.trim() || undefined,
        ease: 2.5,
        interval: 0,
        reps: 0,
        lapses: 0,
        due: now,
        createdAt: now,
      };
      const next = mapPage(ws, pageId, (p) => ({
        ...p,
        tiles: p.tiles.map((t) => (t.id === tileId ? { ...t, questionIds: [...(t.questionIds ?? []), question.id] } : t)),
      }));
      next.questions = [...(next.questions ?? []), question];
      commit(next);
    },

    updateQuestion: (id, patch) => {
      const { ws } = get();
      commit({ ...ws, questions: (ws.questions ?? []).map((q) => (q.id === id ? { ...q, ...patch } : q)) });
    },

    deleteQuestion: (id) => {
      const { ws } = get();
      const pages = ws.pages.map((p) => ({
        ...p,
        tiles: p.tiles.map((t) => (t.questionIds?.includes(id) ? { ...t, questionIds: t.questionIds.filter((x) => x !== id) } : t)),
      }));
      commit({ ...ws, pages, questions: (ws.questions ?? []).filter((q) => q.id !== id) });
    },

    startQuiz: (pageId, mode = 'all', scope) => {
      const { ws } = get();
      const settings = getSettings(ws.settings);
      const study = settings.study;
      const pageIds = scope?.pageIds ?? (pageId ? [pageId] : undefined);
      const { cards, questions } = buildStudyQueue(ws.cards, ws.questions ?? [], study, {
        pageIds,
        includeCards: mode !== 'mcqs',
        includeMcqs: mode !== 'cards',
        cram: scope?.cram,
      });
      const mixed: QuizItem[] = interleave(
        cards.map((c) => ({ kind: 'card' as const, id: c.id })),
        questions.map((q) => ({ kind: 'mcq' as const, id: q.id })),
      );
      if (mixed.length === 0) {
        get().pushToast(scope?.cram ? 'No cards in this set yet.' : 'Nothing due — you’re all caught up!');
        return;
      }
      set({
        quiz: { queue: mixed, index: 0, revealed: false, selected: [], submitted: false, answered: 0, correct: 0, again: 0, pageId: pageId ?? null, label: scope?.label ?? null },
      });
    },

    syncOcclusionCards: (pageId, tileId) => {
      const { ws } = get();
      const page = ws.pages.find((p) => p.id === pageId);
      const tile = page?.tiles.find((t) => t.id === tileId);
      if (!page || !tile || tile.type !== 'occlusion' || !tile.image) return;
      const rects = tile.occlusions ?? [];
      const reveal = tile.occlusionReveal ?? 'all';
      const specs = buildOcclusionCards(rects, { mode: tile.occlusionMode ?? 'per-label', groups: tile.occlusionGroups, reveal, style: tile.occlusionStyle });
      const fresh = occlusionCardsToFlashcards(specs, { pageId, image: tile.image, rects, reveal, title: tile.title }, () => uid('c-'));
      const oldIds = new Set(tile.cardIds ?? []);
      const cards = [...ws.cards.filter((c) => !oldIds.has(c.id)), ...fresh];
      const pages = ws.pages.map((p) =>
        p.id === pageId ? { ...p, updatedAt: Date.now(), tiles: p.tiles.map((t) => (t.id === tileId ? { ...t, cardIds: fresh.map((c) => c.id) } : t)) } : p,
      );
      commit({ ...ws, pages, cards });
    },

    revealQuizCard: () => {
      const q = get().quiz;
      if (q) set({ quiz: { ...q, revealed: true } });
    },

    gradeQuizCard: (grade) => {
      const { quiz, ws } = get();
      if (!quiz) return;
      const item = quiz.queue[quiz.index];
      if (!item || item.kind !== 'card') return;
      const card = ws.cards.find((c) => c.id === item.id);
      if (!card) {
        get().nextQuizItem();
        return;
      }
      const now = Date.now();
      const sched = scheduleCard(card, grade, now, getSettings(ws.settings).study);
      const cards = ws.cards.map((c) => (c.id === card.id ? { ...c, ...sched } : c));
      const page = ws.pages.find((p) => p.id === card.pageId);
      const pages = page ? ws.pages.map((p) => (p.id === page.id ? { ...p, reviewedAt: [...(p.reviewedAt ?? []), now] } : p)) : ws.pages;
      const reviewLog = appendReview(ws.reviewLog, { t: now, pageId: card.pageId, cardId: card.id, kind: 'card', grade });
      commit({ ...ws, cards, pages, reviewLog });

      let queue = quiz.queue;
      let index = quiz.index + 1;
      let again = quiz.again;
      if (grade === 0) {
        // Re-queue the card a few positions later in this session.
        const insertAt = Math.min(queue.length, index + 3);
        queue = [...queue.slice(0, insertAt), item, ...queue.slice(insertAt)];
        again += 1;
      }
      set({ quiz: { ...quiz, queue, index, revealed: false, selected: [], submitted: false, answered: quiz.answered + 1, again } });
    },

    toggleOption: (index) => {
      const q = get().quiz;
      if (!q || q.submitted) return;
      const item = q.queue[q.index];
      if (!item || item.kind !== 'mcq') return;
      const question = (get().ws.questions ?? []).find((x) => x.id === item.id);
      if (!question) return;
      const multi = question.correct.length > 1;
      const selected = multi ? (q.selected.includes(index) ? q.selected.filter((i) => i !== index) : [...q.selected, index]) : [index];
      set({ quiz: { ...q, selected } });
    },

    submitAnswer: () => {
      const { quiz, ws } = get();
      if (!quiz || quiz.submitted) return;
      const item = quiz.queue[quiz.index];
      if (!item || item.kind !== 'mcq') return;
      const question = (ws.questions ?? []).find((x) => x.id === item.id);
      if (!question) return;
      const isCorrect = quiz.selected.length === question.correct.length && quiz.selected.every((i) => question.correct.includes(i));
      const now = Date.now();
      const sched = scheduleCard(question, isCorrect ? 2 : 0, now, getSettings(ws.settings).study);
      const questions = (ws.questions ?? []).map((x) => (x.id === question.id ? { ...x, ...sched } : x));
      const page = ws.pages.find((p) => p.id === question.pageId);
      const pages = page ? ws.pages.map((p) => (p.id === page.id ? { ...p, reviewedAt: [...(p.reviewedAt ?? []), now] } : p)) : ws.pages;
      const reviewLog = appendReview(ws.reviewLog, { t: now, pageId: question.pageId, cardId: question.id, kind: 'mcq', grade: isCorrect ? 2 : 0 });
      commit({ ...ws, questions, pages, reviewLog });
      set({ quiz: { ...quiz, submitted: true, revealed: true, correct: quiz.correct + (isCorrect ? 1 : 0), again: quiz.again + (isCorrect ? 0 : 1) } });
    },

    nextQuizItem: () => {
      const q = get().quiz;
      if (!q) return;
      const index = q.index + 1;
      set({ quiz: { ...q, index, revealed: false, selected: [], submitted: false, answered: q.answered + 1 } });
    },

    endQuiz: () => set({ quiz: null }),

    // ---- workspace ----
    resetWorkspace: () => {
      const ws = createSeedWorkspace();
      persist(ws);
      set({ ws, activePageId: ws.activePageId, selectedTileId: null, editingTileId: null, review: null, reviewOpen: false });
      scheduleVaultSync();
      get().pushToast('Sample workspace restored');
    },

    clearWorkspace: () => {
      const ws = createEmptyWorkspace();
      persist(ws);
      set({ ws, activePageId: null, selectedTileId: null, editingTileId: null, review: null, reviewOpen: false });
      scheduleVaultSync();
      get().pushToast('Workspace cleared');
    },

    importWorkspace: (json) => {
      try {
        const parsed = JSON.parse(json) as Workspace;
        if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.pages) || !Array.isArray(parsed.folders)) return false;
        const ws: Workspace = {
          ...createEmptyWorkspace(),
          ...parsed,
          cards: Array.isArray(parsed.cards) ? parsed.cards : [],
        };
        persist(ws);
        setCalloutRegistry(getSettings(ws.settings).callouts);
        syncPluginsFromWorkspace(ws);
        set({ ws, activePageId: ws.activePageId ?? ws.pages[0]?.id ?? null, selectedTileId: null, editingTileId: null });
        scheduleVaultSync();
        get().pushToast(`Imported ${ws.pages.length} pages`);
        return true;
      } catch {
        return false;
      }
    },

    exportWorkspace: () => JSON.stringify(get().ws, null, 2),

    pushToast: (message, actionLabel, onAction) => {
      const id = uid('toast-');
      set({ toasts: [...get().toasts, { id, message, actionLabel, onAction }] });
      setTimeout(() => get().dismissToast(id), 4200);
    },

    dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

    // ---- app updates ----
    checkForUpdate: async (opts) => {
      const silent = !!opts?.silent;
      const { ws } = get();
      const settings = getSettings(ws.settings);
      const feedUrl = (settings.updates?.feedUrl ?? '').trim();
      const desktop = desktopApi();
      if (!desktop) {
        if (!silent) set({ updateStatus: 'error', updateError: 'Updates are only available in the desktop app.' });
        return;
      }
      if (!feedUrl) {
        if (!silent) set({ updateStatus: 'error', updateError: 'No update feed URL is configured. Add one below to check for updates.' });
        return;
      }
      set({ updateStatus: 'checking', updateError: null });
      try {
        const raw = await desktop.checkForUpdate(feedUrl);
        const manifest = parseManifest(raw);
        const info = toUpdateInfo(manifest, feedUrl);
        // Remember when we last checked.
        const nextSettings = { ...settings, updates: { ...(settings.updates ?? { feedUrl: '', autoCheck: true }), lastChecked: Date.now() } };
        commit({ ...ws, settings: nextSettings });
        if (isNewerVersion(info.version, APP_VERSION)) {
          set({ updateStatus: 'available', updateInfo: info, updateError: null });
          if (!silent) get().pushToast(`Update available: v${info.version}`);
        } else {
          set({ updateStatus: 'up-to-date', updateInfo: null, updateError: null });
          if (!silent) get().pushToast(`You’re on the latest version (v${APP_VERSION})`);
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        set({ updateStatus: 'error', updateError: message });
        if (!silent) get().pushToast(`Update check failed: ${message}`);
      }
    },

    downloadUpdate: async () => {
      const desktop = desktopApi();
      const info = get().updateInfo;
      if (!desktop || !info) return;
      if (!info.url) {
        set({ updateStatus: 'error', updateError: 'The update feed did not include a download URL.' });
        return;
      }
      set({ updateStatus: 'downloading', updateError: null, updateProgress: 0, updateBytes: { received: 0, total: 0 } });
      const off = desktop.onUpdateProgress((p) => {
        if (p.phase === 'downloading') {
          set({ updateProgress: p.total > 0 ? Math.min(1, p.received / p.total) : null, updateBytes: { received: p.received, total: p.total } });
        }
      });
      try {
        await desktop.downloadUpdate();
        set({ updateStatus: 'ready', updateProgress: 1 });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (/cancel/i.test(message)) {
          // The user cancelled the download; cancelUpdate already reset the status.
          set({ updateStatus: 'available', updateError: null, updateProgress: null, updateBytes: null });
        } else {
          set({ updateStatus: 'error', updateError: message, updateProgress: null, updateBytes: null });
        }
      } finally {
        off();
      }
    },

    cancelUpdate: () => {
      const desktop = desktopApi();
      if (desktop) void desktop.cancelUpdate();
      set({ updateStatus: 'available', updateProgress: null, updateBytes: null });
    },

    installUpdate: async () => {
      const desktop = desktopApi();
      if (!desktop) return;
      set({ updateStatus: 'installing', updateError: null });
      try {
        await desktop.installUpdate();
      } catch (e) {
        set({ updateStatus: 'error', updateError: e instanceof Error ? e.message : String(e) });
      }
    },

    dismissUpdate: () => set({ updateStatus: 'idle', updateInfo: null }),
    // ---- vault ----
    openFolderVault: async () => {
      const desktop = desktopApi();
      if (desktop) {
        try {
          const root = await desktop.pickVaultFolder();
          if (!root) return;
          await desktop.setLastVault(root);
          await activateBackend(new DesktopBackend(root, desktop), null, 'folder');
          get().pushToast(`Vault “${new DesktopBackend(root, desktop).name}” opened — notes are saved as Markdown files`);
        } catch (e) {
          get().pushToast(`Couldn’t open folder: ${e instanceof Error ? e.message : String(e)}`);
        }
        return;
      }
      if (!supportsFolderVault()) {
        get().pushToast('This browser can’t open folders — using the browser vault instead');
        await get().openBrowserVault();
        return;
      }
      try {
        const picker = (window as unknown as { showDirectoryPicker: (opts?: { mode?: string; id?: string }) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
        const handle = await picker({ mode: 'readwrite', id: 'synapse-vault' });
        await saveHandle(handle);
        await activateBackend(folderBackend(handle), handle, 'folder');
        get().pushToast(`Vault “${handle.name}” opened — notes are saved as Markdown files`);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        get().pushToast(`Couldn’t open folder: ${e instanceof Error ? e.message : String(e)}`);
      }
    },

    openBrowserVault: async () => {
      try {
        const backend = await browserBackend();
        await activateBackend(backend, null, 'browser');
        get().pushToast('Browser vault opened — notes are stored as files in this browser');
      } catch (e) {
        get().pushToast(`Couldn’t open browser vault: ${e instanceof Error ? e.message : String(e)}`);
      }
    },

    reconnectVault: async () => {
      const desktop = desktopApi();
      if (desktop) {
        try {
          const root = await desktop.getLastVault();
          if (root) await activateBackend(new DesktopBackend(root, desktop), null, 'folder');
        } catch {
          // Last vault unavailable — stay in the local workspace.
        }
        return;
      }
      let pref: string | null = null;
      try {
        pref = localStorage.getItem(VAULT_PREF_KEY);
      } catch {
        // ignore
      }
      if (pref === 'browser') {
        try {
          const backend = await browserBackend();
          await activateBackend(backend, null, 'browser');
        } catch {
          // Browser vault unavailable — stay in local workspace.
        }
        return;
      }
      if (pref !== 'folder' || !supportsFolderVault()) return;
      const handle = await loadHandle();
      if (!handle) return;
      try {
        const perm = handle as unknown as { queryPermission?: (d: { mode: string }) => Promise<PermissionState> };
        const state = perm.queryPermission ? await perm.queryPermission({ mode: 'readwrite' }) : 'granted';
        if (state === 'granted') {
          await activateBackend(folderBackend(handle), handle, 'folder');
        } else {
          set({ vault: { kind: 'folder', name: handle.name, connected: false, needsPermission: true, lastSaved: null, saving: false, error: null } });
        }
      } catch {
        // Handle no longer valid — ignore.
      }
    },

    grantVaultPermission: async () => {
      const handle = vaultRuntime.handle ?? (await loadHandle());
      if (!handle) return;
      try {
        const perm = handle as unknown as { requestPermission?: (d: { mode: string }) => Promise<PermissionState> };
        const state = perm.requestPermission ? await perm.requestPermission({ mode: 'readwrite' }) : 'granted';
        if (state === 'granted') {
          await activateBackend(folderBackend(handle), handle, 'folder');
          get().pushToast(`Vault “${handle.name}” reconnected`);
        }
      } catch (e) {
        get().pushToast(`Couldn’t reconnect: ${e instanceof Error ? e.message : String(e)}`);
      }
    },

    closeVault: async () => {
      if (vaultRuntime.timer) clearTimeout(vaultRuntime.timer);
      vaultRuntime.timer = null;
      vaultRuntime.backend = null;
      vaultRuntime.handle = null;
      vaultRuntime.paths = {};
      vaultRuntime.fingerprints = {};
      vaultRuntime.dirty = false;
      const desktop = desktopApi();
      if (desktop) {
        await desktop.setLastVault(null);
      } else {
        try {
          localStorage.removeItem(VAULT_PREF_KEY);
        } catch {
          // ignore
        }
        await clearHandle();
      }
      set({ vault: null });
      get().pushToast('Vault closed — back to the browser workspace');
    },

    flushVault: async () => {
      await flushVaultNow();
    },

    reloadVault: async () => {
      const backend = vaultRuntime.backend;
      if (!backend) return;
      if (vaultRuntime.timer) clearTimeout(vaultRuntime.timer);
      vaultRuntime.timer = null;
      vaultRuntime.dirty = false;
      const snapshot = await loadVault(backend);
      vaultRuntime.paths = snapshot.paths;
      vaultRuntime.fingerprints = {};
      setCalloutRegistry(getSettings(snapshot.ws.settings).callouts);
      syncPluginsFromWorkspace(snapshot.ws);
      set({ ws: snapshot.ws, activePageId: snapshot.ws.activePageId, selectedTileId: null, editingTileId: null });
      await flushVaultNow();
      get().pushToast('Vault reloaded from disk');
    },

    revealVault: async () => {
      const desktop = desktopApi();
      const backend = vaultRuntime.backend;
      if (desktop && backend instanceof DesktopBackend) {
        await backend.reveal();
      }
    },
  };
});

// ---- plugin host wiring ----
// The registry reads the workspace and saves config through the store, so
// plugins never need a direct import of it.
setPluginHost({
  getWorkspace: () => useStore.getState().ws,
  getConfig: (pluginId, key) => {
    const ws = useStore.getState().ws;
    const ps = pluginSettingsOf(ws.settings);
    const def = allPluginDefinitions(ps).find((d) => d.id === pluginId);
    return resolvePluginConfig(ps, pluginId, key, def?.settings);
  },
  setConfig: (pluginId, key, value) => useStore.getState().setPluginConfig(pluginId, key, value),
  toast: (message, actionLabel, onAction) => useStore.getState().pushToast(message, actionLabel, onAction),
});

// Activate the plugins that are enabled for the workspace loaded at startup.
syncPluginsFromWorkspace(useStore.getState().ws);

export type { Accent };