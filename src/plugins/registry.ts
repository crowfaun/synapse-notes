/**
 * Plugin registry: the single place that knows which plugins exist, which are
 * enabled, and what each enabled plugin has contributed (tile types, panels,
 * code-block renderers, top-bar actions).
 *
 * React components subscribe with `usePlugins()`; the store calls
 * `syncPlugins()` whenever the enabled set or a plugin's config changes.
 */
import { useSyncExternalStore } from 'react';
import type { AiSettings, Workspace } from '../lib/types';
import type {
  PluginCodeBlock,
  PluginContext,
  PluginDefinition,
  PluginPanel,
  PluginTileType,
  PluginTopBarAction,
} from './api';

export interface PluginSnapshot {
  /** Every known plugin, built-in and community. */
  all: PluginDefinition[];
  /** Ids of plugins that are currently active. */
  enabled: string[];
  /** Tile types contributed by active plugins, in registration order. */
  tileTypes: PluginTileType[];
  /** Right-sidebar panels contributed by active plugins. */
  panels: PluginPanel[];
  /** Code-block renderers contributed by active plugins. */
  codeBlocks: PluginCodeBlock[];
  /** Top-bar actions contributed by active plugins. */
  topBarActions: PluginTopBarAction[];
  /** Last activation error per plugin id, if any. */
  errors: Record<string, string>;
}

/** Hooks the registry needs from the host app (the store wires these up). */
export interface PluginHost {
  getWorkspace(): Workspace;
  getConfig(pluginId: string, key: string): unknown;
  setConfig(pluginId: string, key: string, value: unknown): void;
  toast(message: string, actionLabel?: string, onAction?: () => void): void;
}

const EMPTY: PluginSnapshot = { all: [], enabled: [], tileTypes: [], panels: [], codeBlocks: [], topBarActions: [], errors: {} };

let host: PluginHost | null = null;
let definitions: PluginDefinition[] = [];
let snapshot: PluginSnapshot = EMPTY;
const listeners = new Set<() => void>();
/** Cleanup callbacks returned by activate() or registered via ctx.onDispose. */
const disposers = new Map<string, (() => void)[]>();
/** Contributions per plugin id, so disabling removes exactly that plugin's items. */
const owned = new Map<string, { tileTypes: PluginTileType[]; panels: PluginPanel[]; codeBlocks: PluginCodeBlock[]; topBarActions: PluginTopBarAction[] }>();

function emit() {
  for (const l of listeners) l();
}

function rebuild() {
  const tileTypes: PluginTileType[] = [];
  const panels: PluginPanel[] = [];
  const codeBlocks: PluginCodeBlock[] = [];
  const topBarActions: PluginTopBarAction[] = [];
  const enabled: string[] = [];
  for (const def of definitions) {
    const o = owned.get(def.id);
    if (!o) continue;
    enabled.push(def.id);
    tileTypes.push(...o.tileTypes);
    panels.push(...o.panels);
    codeBlocks.push(...o.codeBlocks);
    topBarActions.push(...o.topBarActions);
  }
  snapshot = { ...snapshot, all: definitions, enabled, tileTypes, panels, codeBlocks, topBarActions };
  emit();
}

/** Wire the registry to the host app. Called once from the store module. */
export function setPluginHost(h: PluginHost) {
  host = h;
}

/** Replace the set of known plugins (built-ins + installed community plugins). */
export function setPluginDefinitions(defs: PluginDefinition[]) {
  definitions = defs;
  snapshot = { ...snapshot, all: defs };
  emit();
}

export function getPluginDefinitions(): PluginDefinition[] {
  return definitions;
}

export function getPluginSnapshot(): PluginSnapshot {
  return snapshot;
}

export function subscribePlugins(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React hook: re-renders when plugins are enabled, disabled or contribute something new. */
export function usePlugins(): PluginSnapshot {
  return useSyncExternalStore(subscribePlugins, getPluginSnapshot, getPluginSnapshot);
}

function makeContext(def: PluginDefinition): PluginContext {
  const id = def.id;
  const own = () => {
    let o = owned.get(id);
    if (!o) {
      o = { tileTypes: [], panels: [], codeBlocks: [], topBarActions: [] };
      owned.set(id, o);
    }
    return o;
  };
  const addDisposer = (fn: () => void) => {
    const list = disposers.get(id) ?? [];
    list.push(fn);
    disposers.set(id, list);
  };
  return {
    id,
    getWorkspace: () => host!.getWorkspace(),
    getConfig: <T,>(key: string, fallback?: T) => {
      const v = host!.getConfig(id, key);
      return (v === undefined ? fallback : v) as T;
    },
    setConfig: (key, value) => host!.setConfig(id, key, value),
    toast: (message, actionLabel, onAction) => host!.toast(message, actionLabel, onAction),
    registerTileType: (t) => {
      own().tileTypes.push(t);
      rebuild();
      return () => {
        const o = owned.get(id);
        if (!o) return;
        o.tileTypes = o.tileTypes.filter((x) => x !== t);
        rebuild();
      };
    },
    registerPanel: (p) => {
      own().panels.push(p);
      rebuild();
      return () => {
        const o = owned.get(id);
        if (!o) return;
        o.panels = o.panels.filter((x) => x !== p);
        rebuild();
      };
    },
    registerCodeBlock: (c) => {
      own().codeBlocks.push(c);
      rebuild();
      return () => {
        const o = owned.get(id);
        if (!o) return;
        o.codeBlocks = o.codeBlocks.filter((x) => x !== c);
        rebuild();
      };
    },
    registerTopBarAction: (a) => {
      own().topBarActions.push(a);
      rebuild();
      return () => {
        const o = owned.get(id);
        if (!o) return;
        o.topBarActions = o.topBarActions.filter((x) => x !== a);
        rebuild();
      };
    },
    onDispose: addDisposer,
    getAiSettings: () => aiSettingsOf(host!.getWorkspace()),
  };
}

/** Activate one plugin. Safe to call repeatedly; a no-op if already active. */
export function activatePlugin(def: PluginDefinition) {
  if (owned.has(def.id)) return;
  owned.set(def.id, { tileTypes: [], panels: [], codeBlocks: [], topBarActions: [] });
  const errors = { ...snapshot.errors };
  delete errors[def.id];
  snapshot = { ...snapshot, errors };
  try {
    const cleanup = def.activate(makeContext(def));
    if (typeof cleanup === 'function') {
      const list = disposers.get(def.id) ?? [];
      list.push(cleanup);
      disposers.set(def.id, list);
    }
  } catch (e) {
    errors[def.id] = e instanceof Error ? e.message : String(e);
    snapshot = { ...snapshot, errors };
    // Roll back anything the plugin registered before it threw.
    owned.delete(def.id);
  }
  rebuild();
}

/** Deactivate one plugin and remove everything it contributed. */
export function deactivatePlugin(id: string) {
  const list = disposers.get(id) ?? [];
  for (const fn of list) {
    try {
      fn();
    } catch {
      // A failing cleanup must not block disabling the plugin.
    }
  }
  disposers.delete(id);
  owned.delete(id);
  rebuild();
}

/** Re-run a plugin's activate() so it picks up changed config (e.g. conditional contributions). */
export function reloadPlugin(def: PluginDefinition) {
  deactivatePlugin(def.id);
  activatePlugin(def);
}

/** Bring the active set in line with the workspace's plugin settings. */
export function syncPlugins(enabledIds: string[]) {
  const want = new Set(enabledIds);
  for (const id of [...owned.keys()]) {
    if (!want.has(id)) deactivatePlugin(id);
  }
  for (const def of definitions) {
    if (want.has(def.id) && !owned.has(def.id)) activatePlugin(def);
  }
  rebuild();
}

/** True when a plugin id is currently active. */
export function isPluginActive(id: string): boolean {
  return owned.has(id);
}

/** Reset everything (used by tests). */
export function resetPlugins() {
  for (const id of [...owned.keys()]) deactivatePlugin(id);
  definitions = [];
  snapshot = EMPTY;
  emit();
}

/** Convenience for plugins: the AI settings from the workspace. */
export function aiSettingsOf(ws: Workspace): AiSettings {
  return ws.settings?.ai ?? { provider: 'ollama', baseUrl: 'http://localhost:11434', model: 'llama3.1:8b', apiKey: '' };
}
