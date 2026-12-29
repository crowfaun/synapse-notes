/**
 * Community plugins.
 *
 * A community plugin is a single JavaScript file. The simplest form is a
 * CommonJS-style module that exports a definition:
 *
 *   module.exports = {
 *     id: 'my-plugin',
 *     name: 'My Plugin',
 *     version: '1.0.0',
 *     description: 'Does a thing',
 *     activate(ctx) {
 *       ctx.registerTopBarAction({ id: 'hi', label: 'Hi', onClick: () => ctx.toast('Hello!') });
 *     },
 *   };
 *
 * The file is evaluated with a tiny `module`/`exports` shim and a `synapse`
 * helper object in scope (see `COMMUNITY_HELPERS`). It may also `return` the
 * definition directly. Plugins are stored in the workspace's plugin settings
 * (source text) so they travel with the vault and can be exported/imported.
 */
import type { PluginDefinition, PluginSettingDef } from './api';

/** A community plugin as stored in settings. */
export interface CommunityPluginRecord {
  id: string;
  name: string;
  version: string;
  author?: string;
  description: string;
  /** The JavaScript source the user installed. */
  source: string;
  /** Whether the user has switched it on. */
  enabled: boolean;
  /** Where it came from, for display. */
  origin?: 'paste' | 'file' | 'url';
  installedAt: number;
}

export interface ParsedCommunityPlugin {
  def: PluginDefinition;
  /** Non-fatal warnings (e.g. missing optional fields). */
  warnings: string[];
}

const ID_RE = /^[a-z0-9][a-z0-9-_]*$/i;

/** Validate a raw object as a plugin definition. Throws with a readable message. */
export function validatePluginDefinition(raw: unknown): PluginDefinition {
  if (!raw || typeof raw !== 'object') throw new Error('A plugin must export an object.');
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' ? o.id.trim() : '';
  if (!id) throw new Error('The plugin is missing an "id".');
  if (!ID_RE.test(id)) throw new Error('The plugin "id" may only contain letters, numbers, dashes and underscores.');
  if (typeof o.name !== 'string' || !o.name.trim()) throw new Error('The plugin is missing a "name".');
  if (typeof o.activate !== 'function') throw new Error('The plugin is missing an "activate(ctx)" function.');
  const settings = Array.isArray(o.settings) ? (o.settings as PluginSettingDef[]).filter((s) => s && typeof s.key === 'string' && typeof s.label === 'string') : undefined;
  return {
    id,
    name: o.name.trim(),
    version: typeof o.version === 'string' && o.version.trim() ? o.version.trim() : '0.0.0',
    author: typeof o.author === 'string' ? o.author : undefined,
    description: typeof o.description === 'string' ? o.description : '',
    source: 'community',
    defaultEnabled: false,
    settings,
    activate: o.activate as PluginDefinition['activate'],
  };
}

/**
 * Evaluate a community plugin's source and return its definition.
 * The source runs with `module`, `exports` and `synapse` in scope.
 */
export function parseCommunityPlugin(source: string): ParsedCommunityPlugin {
  const warnings: string[] = [];
  const code = source.trim();
  if (!code) throw new Error('The plugin source is empty.');
  const module = { exports: {} as unknown };
  const exports = module.exports;
  let result: unknown;
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const factory = new Function('module', 'exports', 'synapse', `"use strict";\n${code}\n;return module.exports;`);
    result = factory(module, exports, COMMUNITY_HELPERS);
  } catch (e) {
    throw new Error(`The plugin threw while loading: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Accept `module.exports = def`, `exports.default = def`, or a bare `return def`.
  let raw = module.exports as Record<string, unknown> | undefined;
  if (raw && typeof raw === 'object' && 'default' in raw && !('activate' in raw)) raw = raw.default as Record<string, unknown>;
  if ((!raw || typeof raw !== 'object' || Object.keys(raw).length === 0) && result && typeof result === 'object') raw = result as Record<string, unknown>;
  const def = validatePluginDefinition(raw);
  if (!def.description) warnings.push('No description provided.');
  return { def, warnings };
}

/** Turn a stored record into a live definition (re-parsing its source). */
export function definitionFromRecord(rec: CommunityPluginRecord): PluginDefinition {
  const { def } = parseCommunityPlugin(rec.source);
  // The record's id is authoritative so renaming the source can't orphan settings.
  return { ...def, id: rec.id, name: rec.name || def.name, version: rec.version || def.version, description: rec.description || def.description, author: rec.author ?? def.author };
}

/** A minimal, documented helper object available to community plugins as `synapse`. */
export const COMMUNITY_HELPERS = {
  version: '1.0.0',
  /** Build a simple element without JSX: synapse.h('div', { className: 'x' }, 'text'). */
  h: (tag: string, props: Record<string, unknown> | null, ...children: unknown[]) => ({ tag, props: props ?? {}, children }),
  /** Escape text for safe insertion into HTML strings. */
  escape: (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string),
};

/** A starter template shown in the "New plugin" dialog. */
export const COMMUNITY_TEMPLATE = `// Synapse community plugin
// Everything you need is on the \`ctx\` object passed to activate().
module.exports = {
  id: 'hello-synapse',
  name: 'Hello Synapse',
  version: '1.0.0',
  author: 'You',
  description: 'Adds a button to the top bar that shows a toast.',
  settings: [
    { key: 'greeting', label: 'Greeting', type: 'text', default: 'Hello from my plugin!' },
  ],
  activate(ctx) {
    ctx.registerTopBarAction({
      id: 'hello',
      label: 'Hello',
      title: 'Say hello',
      onClick: () => ctx.toast(ctx.getConfig('greeting', 'Hello!')),
    });
  },
};
`;

/** Suggested id from a display name. */
export function idFromName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'plugin';
}
