/**
 * Pure helpers for plugin settings: which plugins are enabled, and what a
 * plugin's config values resolve to (saved value → schema default → fallback).
 */
import type { PluginSettings, Settings } from '../lib/types';
import type { PluginDefinition, PluginSettingDef } from './api';
import type { CommunityPluginRecord } from './community';

export const DEFAULT_PLUGIN_SETTINGS: PluginSettings = { enabled: {}, config: {} };

export function getPluginSettings(raw: PluginSettings | undefined): PluginSettings {
  return {
    enabled: raw?.enabled ?? {},
    config: raw?.config ?? {},
    ...(raw?.community ? { community: raw.community } : {}),
  };
}

export function pluginSettingsOf(settings: Settings | undefined): PluginSettings {
  return getPluginSettings(settings?.plugins);
}

/** Whether a plugin is on: explicit choice → definition default → off. */
export function isPluginEnabled(ps: PluginSettings, def: Pick<PluginDefinition, 'id' | 'defaultEnabled' | 'source'>): boolean {
  const explicit = ps.enabled[def.id];
  if (typeof explicit === 'boolean') return explicit;
  if (def.defaultEnabled !== undefined) return def.defaultEnabled;
  return def.source === 'builtin';
}

/** Ids of every plugin that should be active for these settings. */
export function enabledPluginIds(ps: PluginSettings, defs: PluginDefinition[]): string[] {
  return defs.filter((d) => isPluginEnabled(ps, d)).map((d) => d.id);
}

/** The default value declared in a plugin's settings schema, if any. */
export function settingDefault(def: PluginSettingDef): unknown {
  return 'default' in def ? def.default : undefined;
}

/** Resolve one config value: saved → schema default → fallback. */
export function resolvePluginConfig(ps: PluginSettings, pluginId: string, key: string, schema: PluginSettingDef[] | undefined, fallback?: unknown): unknown {
  const saved = ps.config[pluginId]?.[key];
  if (saved !== undefined) return saved;
  const def = schema?.find((s) => s.key === key);
  if (def) {
    const d = settingDefault(def);
    if (d !== undefined) return d;
  }
  return fallback;
}

/** All config values for a plugin with defaults filled in. */
export function resolveAllPluginConfig(ps: PluginSettings, def: PluginDefinition): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const s of def.settings ?? []) {
    const d = settingDefault(s);
    if (d !== undefined) out[s.key] = d;
  }
  return { ...out, ...(ps.config[def.id] ?? {}) };
}

/** Community plugin records stored in settings (under `plugins.community`). */
export interface CommunityStore {
  plugins: CommunityPluginRecord[];
}

export function getCommunityRecords(ps: PluginSettings): CommunityPluginRecord[] {
  const raw = (ps as PluginSettings & { community?: CommunityStore }).community;
  return Array.isArray(raw?.plugins) ? raw.plugins : [];
}
