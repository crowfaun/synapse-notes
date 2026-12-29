/**
 * Synapse plugin API.
 *
 * A plugin is a plain object with an `id`, a `name` and an `activate(ctx)`
 * function. Everything a plugin can do goes through the `PluginContext` it is
 * handed on activation: register a tile type, a right-sidebar panel, a
 * markdown code-block renderer, a top-bar button, a settings schema, or read
 * and write the vault through the store.
 *
 * Built-in plugins live in `src/plugins/builtin/`. Community plugins are
 * single JavaScript files (see `src/plugins/community.ts` for the format) and
 * use the same API.
 */
import type { ReactNode } from 'react';
import type { AiSettings, Page, Tile, Workspace } from '../lib/types';

/** A plugin's static description. */
export interface PluginDefinition {
  /** Unique, stable id, e.g. "mermaid-ai". Used in settings and saved data. */
  id: string;
  name: string;
  version: string;
  author?: string;
  description: string;
  /** Where the plugin came from. Built-ins ship with the app. */
  source?: 'builtin' | 'community';
  /** Whether the plugin is on for a fresh workspace. Defaults to true for built-ins, false for community plugins. */
  defaultEnabled?: boolean;
  /** Settings the user can change, rendered automatically in the plugin's settings page. */
  settings?: PluginSettingDef[];
  /** Called once when the plugin is enabled. Register contributions on `ctx`. */
  activate(ctx: PluginContext): void | (() => void);
}

export type PluginSettingDef =
  | { key: string; label: string; description?: string; type: 'text'; placeholder?: string; default?: string }
  | { key: string; label: string; description?: string; type: 'password'; placeholder?: string; default?: string }
  | { key: string; label: string; description?: string; type: 'number'; min?: number; max?: number; step?: number; default?: number }
  | { key: string; label: string; description?: string; type: 'toggle'; default?: boolean }
  | { key: string; label: string; description?: string; type: 'select'; options: { value: string; label: string }[]; default?: string };

/** A tile type contributed by a plugin. */
export interface PluginTileType {
  /** Unique type id, e.g. "calendar". Stored on tiles as `tile.type`. */
  type: string;
  label: string;
  /** Short hint shown in the Add tile menu. */
  hint?: string;
  /** Icon shown in the tile header and Add tile menu. */
  icon?: ReactNode;
  /** Header dot colour (an accent name or hex). */
  dot?: string;
  /** Default size for a new tile of this type. */
  defaultSize?: { w: number; h: number };
  /** Initial fields for a new tile. */
  create?: () => Partial<Tile>;
  /** Render the tile body. */
  render(props: PluginTileProps): ReactNode;
}

export interface PluginTileProps {
  page: Page;
  tile: Tile;
  /** Merge fields into this tile (persists to the vault). */
  update(patch: Partial<Tile>): void;
  /** True while the tile is in edit mode (double-clicked). */
  editing: boolean;
  /** Leave edit mode. */
  stopEdit(): void;
  /** Open a page by title (creating it if needed). */
  openPageByTitle(title: string, heading?: string): void;
  /** Show a toast. */
  toast(message: string, actionLabel?: string, onAction?: () => void): void;
}

/** A right-sidebar panel contributed by a plugin. */
export interface PluginPanel {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Render the panel body. */
  render(props: PluginPanelProps): ReactNode;
}

export interface PluginPanelProps {
  page: Page | null;
  /** Open a page by id. */
  openPage(id: string): void;
  /** Open a page by title (creating it if needed). */
  openPageByTitle(title: string, heading?: string): void;
  toast(message: string, actionLabel?: string, onAction?: () => void): void;
}

/** A renderer for fenced code blocks with a given language, e.g. ```mermaid. */
export interface PluginCodeBlock {
  /** Language tag (case-insensitive), e.g. "mermaid". */
  language: string;
  render(props: PluginCodeBlockProps): ReactNode;
}

export interface PluginCodeBlockProps {
  code: string;
  /** The page the block lives on, when known. */
  pageId?: string;
  /** The tile the block lives on, when known. */
  tileId?: string;
  /** Replace the block's source (only when the block is editable). */
  onChange?: (code: string) => void;
}

/** A button contributed to the top bar. */
export interface PluginTopBarAction {
  id: string;
  label: string;
  icon?: ReactNode;
  title?: string;
  onClick(): void;
}

/** What a plugin receives when it is activated. */
export interface PluginContext {
  /** The plugin's own id. */
  readonly id: string;
  /** Read the current workspace (pages, settings, …). */
  getWorkspace(): Workspace;
  /** Read this plugin's saved config value. */
  getConfig<T = unknown>(key: string, fallback?: T): T;
  /** Save one of this plugin's config values. */
  setConfig(key: string, value: unknown): void;
  /** Show a toast. */
  toast(message: string, actionLabel?: string, onAction?: () => void): void;
  /** Register a tile type. Returns an unregister function. */
  registerTileType(def: PluginTileType): () => void;
  /** Register a right-sidebar panel. Returns an unregister function. */
  registerPanel(def: PluginPanel): () => void;
  /** Register a fenced-code-block renderer. Returns an unregister function. */
  registerCodeBlock(def: PluginCodeBlock): () => void;
  /** Register a top-bar action button. Returns an unregister function. */
  registerTopBarAction(def: PluginTopBarAction): () => void;
  /** Register a cleanup to run when the plugin is disabled. */
  onDispose(fn: () => void): void;
  /** The AI provider settings from the workspace, for plugins that call a model. */
  getAiSettings(): AiSettings;
}
