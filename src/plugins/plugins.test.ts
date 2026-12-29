import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Workspace } from '../lib/types';
import type { PluginDefinition } from './api';
import { COMMUNITY_TEMPLATE, definitionFromRecord, idFromName, parseCommunityPlugin, validatePluginDefinition } from './community';
import { deactivatePlugin, getPluginSnapshot, isPluginActive, resetPlugins, setPluginDefinitions, setPluginHost, syncPlugins, usePlugins } from './registry';
import { enabledPluginIds, getPluginSettings, isPluginEnabled, pluginSettingsOf, resolveAllPluginConfig, resolvePluginConfig } from './settings';

function makeHost(ws: Partial<Workspace> = {}) {
  const config: Record<string, Record<string, unknown>> = {};
  const toasts: string[] = [];
  const host = {
    getWorkspace: () => ({ pages: [], folders: [], settings: {}, ...ws }) as unknown as Workspace,
    getConfig: (id: string, key: string) => config[id]?.[key],
    setConfig: (id: string, key: string, value: unknown) => {
      config[id] = { ...(config[id] ?? {}), [key]: value };
    },
    toast: (m: string) => toasts.push(m),
  };
  return { host, config, toasts };
}

function plugin(id: string, extra: Partial<PluginDefinition> = {}): PluginDefinition {
  return { id, name: id, version: '1.0.0', description: '', source: 'builtin', activate: () => {}, ...extra };
}

afterEach(() => {
  resetPlugins();
});

describe('plugin registry', () => {
  it('activates a plugin and exposes its contributions', () => {
    const { host } = makeHost();
    setPluginHost(host);
    setPluginDefinitions([plugin('a', { activate: (ctx) => { ctx.registerTileType({ type: 'x', label: 'X', render: () => null }); } })]);
    syncPlugins(['a']);
    expect(isPluginActive('a')).toBe(true);
    expect(getPluginSnapshot().tileTypes.map((t) => t.type)).toEqual(['x']);
    expect(getPluginSnapshot().enabled).toEqual(['a']);
  });

  it('deactivating removes exactly that plugin’s contributions', () => {
    const { host } = makeHost();
    setPluginHost(host);
    setPluginDefinitions([
      plugin('a', { activate: (ctx) => { ctx.registerTileType({ type: 'x', label: 'X', render: () => null }); ctx.registerPanel({ id: 'pa', label: 'PA', render: () => null }); } }),
      plugin('b', { activate: (ctx) => { ctx.registerTileType({ type: 'y', label: 'Y', render: () => null }); } }),
    ]);
    syncPlugins(['a', 'b']);
    expect(getPluginSnapshot().tileTypes.map((t) => t.type)).toEqual(['x', 'y']);
    syncPlugins(['b']);
    expect(isPluginActive('a')).toBe(false);
    expect(getPluginSnapshot().tileTypes.map((t) => t.type)).toEqual(['y']);
    expect(getPluginSnapshot().panels).toEqual([]);
  });

  it('runs cleanup returned from activate and registered via onDispose', () => {
    const { host } = makeHost();
    setPluginHost(host);
    const cleanup = vi.fn();
    const dispose = vi.fn();
    setPluginDefinitions([plugin('a', { activate: (ctx) => { ctx.onDispose(dispose); return cleanup; } })]);
    syncPlugins(['a']);
    deactivatePlugin('a');
    expect(cleanup).toHaveBeenCalledOnce();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('captures activation errors without breaking other plugins', () => {
    const { host } = makeHost();
    setPluginHost(host);
    setPluginDefinitions([
      plugin('bad', { activate: () => { throw new Error('boom'); } }),
      plugin('good', { activate: (ctx) => { ctx.registerTopBarAction({ id: 't', label: 'T', onClick: () => {} }); } }),
    ]);
    syncPlugins(['bad', 'good']);
    expect(getPluginSnapshot().errors.bad).toBe('boom');
    expect(isPluginActive('bad')).toBe(false);
    expect(getPluginSnapshot().topBarActions.map((a) => a.id)).toEqual(['t']);
  });

  it('rolls back partial registrations when activate throws', () => {
    const { host } = makeHost();
    setPluginHost(host);
    setPluginDefinitions([plugin('bad', { activate: (ctx) => { ctx.registerTileType({ type: 'x', label: 'X', render: () => null }); throw new Error('late'); } })]);
    syncPlugins(['bad']);
    expect(getPluginSnapshot().tileTypes).toEqual([]);
  });

  it('gives plugins config and toast access through the host', () => {
    const { host, config, toasts } = makeHost();
    setPluginHost(host);
    setPluginDefinitions([
      plugin('a', {
        activate: (ctx) => {
          ctx.setConfig('greeting', 'hi');
          ctx.toast(ctx.getConfig('greeting', 'default'));
          ctx.toast(ctx.getConfig('missing', 'fallback'));
        },
      }),
    ]);
    syncPlugins(['a']);
    expect(config.a.greeting).toBe('hi');
    expect(toasts).toEqual(['hi', 'fallback']);
  });

  it('exposes AI settings from the workspace', () => {
    const { host } = makeHost({ settings: { ai: { provider: 'openai', baseUrl: 'x', model: 'm', apiKey: 'k' } } as never });
    setPluginHost(host);
    let seen: unknown;
    setPluginDefinitions([plugin('a', { activate: (ctx) => { seen = ctx.getAiSettings(); } })]);
    syncPlugins(['a']);
    expect(seen).toMatchObject({ provider: 'openai', model: 'm' });
  });

  it('is idempotent when syncing the same set twice', () => {
    const { host } = makeHost();
    setPluginHost(host);
    const activate = vi.fn();
    setPluginDefinitions([plugin('a', { activate })]);
    syncPlugins(['a']);
    syncPlugins(['a']);
    expect(activate).toHaveBeenCalledOnce();
  });

  it('usePlugins is a function (hook export)', () => {
    expect(typeof usePlugins).toBe('function');
  });
});

describe('plugin settings helpers', () => {
  it('fills defaults', () => {
    expect(getPluginSettings(undefined)).toEqual({ enabled: {}, config: {} });
    expect(pluginSettingsOf(undefined)).toEqual({ enabled: {}, config: {} });
  });

  it('resolves enabled state: explicit → default → builtin on / community off', () => {
    const ps = { enabled: { a: false }, config: {} };
    expect(isPluginEnabled(ps, { id: 'a', defaultEnabled: true, source: 'builtin' })).toBe(false);
    expect(isPluginEnabled(ps, { id: 'b', defaultEnabled: true, source: 'builtin' })).toBe(true);
    expect(isPluginEnabled(ps, { id: 'c', defaultEnabled: false, source: 'builtin' })).toBe(false);
    expect(isPluginEnabled(ps, { id: 'd', source: 'community' })).toBe(false);
    expect(isPluginEnabled(ps, { id: 'e', source: 'builtin' })).toBe(true);
  });

  it('lists enabled ids', () => {
    const defs = [plugin('a', { defaultEnabled: true }), plugin('b', { defaultEnabled: false }), plugin('c', { source: 'community' })];
    expect(enabledPluginIds({ enabled: { b: true }, config: {} }, defs)).toEqual(['a', 'b']);
  });

  it('resolves config: saved → schema default → fallback', () => {
    const schema = [
      { key: 'greeting', label: 'G', type: 'text' as const, default: 'hello' },
      { key: 'count', label: 'C', type: 'number' as const, default: 3 },
    ];
    const ps = { enabled: {}, config: { p: { count: 9 } } };
    expect(resolvePluginConfig(ps, 'p', 'greeting', schema)).toBe('hello');
    expect(resolvePluginConfig(ps, 'p', 'count', schema)).toBe(9);
    expect(resolvePluginConfig(ps, 'p', 'missing', schema, 'fb')).toBe('fb');
  });

  it('resolves all config with defaults filled in', () => {
    const def = plugin('p', {
      settings: [
        { key: 'a', label: 'A', type: 'text', default: 'x' },
        { key: 'b', label: 'B', type: 'toggle', default: true },
      ],
    });
    expect(resolveAllPluginConfig({ enabled: {}, config: { p: { a: 'y' } } }, def)).toEqual({ a: 'y', b: true });
  });
});

describe('community plugin loader', () => {
  it('parses the starter template', () => {
    const { def, warnings } = parseCommunityPlugin(COMMUNITY_TEMPLATE);
    expect(def.id).toBe('hello-synapse');
    expect(def.name).toBe('Hello Synapse');
    expect(def.source).toBe('community');
    expect(def.defaultEnabled).toBe(false);
    expect(def.settings?.[0]).toMatchObject({ key: 'greeting', type: 'text' });
    expect(warnings).toEqual([]);
  });

  it('accepts a bare return of the definition', () => {
    const { def } = parseCommunityPlugin(`return { id: 'bare', name: 'Bare', activate() {} };`);
    expect(def.id).toBe('bare');
  });

  it('accepts exports.default', () => {
    const { def } = parseCommunityPlugin(`exports.default = { id: 'esm', name: 'ESM', activate() {} };`);
    expect(def.id).toBe('esm');
  });

  it('rejects missing or invalid fields with readable messages', () => {
    expect(() => parseCommunityPlugin(`module.exports = {};`)).toThrow(/missing an "id"/);
    expect(() => parseCommunityPlugin(`module.exports = { id: 'bad id!', name: 'X', activate() {} };`)).toThrow(/may only contain/);
    expect(() => parseCommunityPlugin(`module.exports = { id: 'x', activate() {} };`)).toThrow(/missing a "name"/);
    expect(() => parseCommunityPlugin(`module.exports = { id: 'x', name: 'X' };`)).toThrow(/activate\(ctx\)/);
    expect(() => parseCommunityPlugin(`   `)).toThrow(/empty/);
  });

  it('reports syntax errors as load failures', () => {
    expect(() => parseCommunityPlugin(`module.exports = { id: 'x', name: 'X', activate() {`)).toThrow(/threw while loading/);
  });

  it('warns when the description is missing', () => {
    const { warnings } = parseCommunityPlugin(`module.exports = { id: 'x', name: 'X', activate() {} };`);
    expect(warnings).toContain('No description provided.');
  });

  it('validatePluginDefinition normalises optional fields', () => {
    const def = validatePluginDefinition({ id: 'x', name: '  X  ', activate: () => {} });
    expect(def).toMatchObject({ id: 'x', name: 'X', version: '0.0.0', source: 'community', defaultEnabled: false });
  });

  it('definitionFromRecord keeps the stored id and metadata', () => {
    const def = definitionFromRecord({
      id: 'stored-id',
      name: 'Stored',
      version: '2.0.0',
      description: 'desc',
      source: `module.exports = { id: 'other', name: 'Other', activate() {} };`,
      enabled: false,
      installedAt: 0,
    });
    expect(def.id).toBe('stored-id');
    expect(def.name).toBe('Stored');
    expect(def.version).toBe('2.0.0');
  });

  it('idFromName slugifies', () => {
    expect(idFromName('My Cool Plugin!')).toBe('my-cool-plugin');
    expect(idFromName('   ')).toBe('plugin');
  });

  it('a community plugin can register contributions when activated', () => {
    const { host } = makeHost();
    setPluginHost(host);
    const { def } = parseCommunityPlugin(`
      module.exports = {
        id: 'demo', name: 'Demo', description: 'd',
        activate(ctx) {
          ctx.registerTopBarAction({ id: 'demo-btn', label: 'Demo', onClick: () => ctx.toast('clicked') });
          ctx.registerCodeBlock({ language: 'demo', render: () => null });
        },
      };
    `);
    setPluginDefinitions([def]);
    syncPlugins(['demo']);
    expect(getPluginSnapshot().topBarActions.map((a) => a.id)).toEqual(['demo-btn']);
    expect(getPluginSnapshot().codeBlocks.map((c) => c.language)).toEqual(['demo']);
    getPluginSnapshot().topBarActions[0].onClick();
    expect(host.toast).toBeDefined();
  });
});
