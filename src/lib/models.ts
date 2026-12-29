/**
 * Model discovery for the AI settings: lists the models a provider offers
 * (Ollama's downloaded models, OpenRouter's catalogue, OpenAI/Gemini/Anthropic
 * model lists) and groups them into tabs for the model picker.
 */
import type { AiSettings } from './types';

export interface ModelOption {
  id: string;
  /** Human-friendly name when the provider supplies one. */
  name?: string;
  contextLength?: number;
  free?: boolean;
}

export interface ModelTab {
  id: string;
  label: string;
  models: ModelOption[];
}

// ---------------------------------------------------------------------------
// Parsers (pure, unit-tested)
// ---------------------------------------------------------------------------

/** Parse Ollama's `GET /api/tags` response. */
export function parseOllamaTags(data: unknown): ModelOption[] {
  const list = (data as { models?: unknown })?.models;
  if (!Array.isArray(list)) return [];
  const out: ModelOption[] = [];
  for (const item of list) {
    const m = item as { name?: unknown; model?: unknown };
    const id = typeof m.name === 'string' ? m.name : typeof m.model === 'string' ? m.model : '';
    if (id) out.push({ id });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** True when an OpenRouter model is free (zero prompt and completion price, or a `:free` variant). */
export function isFreeOpenRouterModel(m: { id?: string; pricing?: { prompt?: string | number; completion?: string | number } }): boolean {
  if (typeof m.id === 'string' && m.id.endsWith(':free')) return true;
  const p = m.pricing;
  if (!p) return false;
  const num = (v: unknown) => (typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN);
  return num(p.prompt) === 0 && num(p.completion) === 0;
}

/** Parse OpenRouter's `GET /models` response. */
export function parseOpenRouterModels(data: unknown): ModelOption[] {
  const list = (data as { data?: unknown })?.data;
  if (!Array.isArray(list)) return [];
  const out: ModelOption[] = [];
  for (const item of list) {
    const m = item as { id?: unknown; name?: unknown; context_length?: unknown; pricing?: { prompt?: string; completion?: string } };
    if (typeof m.id !== 'string' || !m.id) continue;
    out.push({
      id: m.id,
      name: typeof m.name === 'string' ? m.name : undefined,
      contextLength: typeof m.context_length === 'number' ? m.context_length : undefined,
      free: isFreeOpenRouterModel({ id: m.id, pricing: m.pricing }),
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Parse an OpenAI-compatible `GET /models` response. */
export function parseOpenAiModels(data: unknown): ModelOption[] {
  const list = (data as { data?: unknown })?.data;
  if (!Array.isArray(list)) return [];
  const out: ModelOption[] = [];
  for (const item of list) {
    const m = item as { id?: unknown };
    if (typeof m.id === 'string' && m.id) out.push({ id: m.id });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Parse Gemini's `GET /models` response, keeping models that can generate content. */
export function parseGeminiModels(data: unknown): ModelOption[] {
  const list = (data as { models?: unknown })?.models;
  if (!Array.isArray(list)) return [];
  const out: ModelOption[] = [];
  for (const item of list) {
    const m = item as { name?: unknown; displayName?: unknown; supportedGenerationMethods?: unknown };
    if (typeof m.name !== 'string') continue;
    const methods = Array.isArray(m.supportedGenerationMethods) ? (m.supportedGenerationMethods as unknown[]) : [];
    if (methods.length && !methods.includes('generateContent')) continue;
    const id = m.name.replace(/^models\//, '');
    if (id) out.push({ id, name: typeof m.displayName === 'string' ? m.displayName : undefined });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Parse Anthropic's `GET /models` response. */
export function parseAnthropicModels(data: unknown): ModelOption[] {
  const list = (data as { data?: unknown })?.data;
  if (!Array.isArray(list)) return [];
  const out: ModelOption[] = [];
  for (const item of list) {
    const m = item as { id?: unknown; display_name?: unknown };
    if (typeof m.id === 'string' && m.id) out.push({ id: m.id, name: typeof m.display_name === 'string' ? m.display_name : undefined });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------------------
// Categorisation into tabs
// ---------------------------------------------------------------------------

const OPENROUTER_VENDORS: Record<string, string> = {
  google: 'Gemini',
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  'meta-llama': 'Meta',
  qwen: 'Qwen',
  mistralai: 'Mistral',
  'x-ai': 'xAI',
  nvidia: 'NVIDIA',
  cohere: 'Cohere',
  perplexity: 'Perplexity',
  microsoft: 'Microsoft',
  amazon: 'Amazon',
  moonshotai: 'Moonshot',
  'z-ai': 'Z.AI',
  minimax: 'MiniMax',
  baidu: 'Baidu',
  'bytedance-seed': 'ByteDance',
  stepfun: 'StepFun',
  ai21: 'AI21',
  inflection: 'Inflection',
  allenai: 'AllenAI',
  tngtech: 'TNG',
  openrouter: 'OpenRouter',
  thudm: 'THUDM',
  '01-ai': '01.AI',
  liquid: 'Liquid',
  inclusionai: 'InclusionAI',
  'arcee-ai': 'Arcee',
  sao10k: 'Sao10k',
  'aion-labs': 'Aion Labs',
};

/** Tab order for OpenRouter vendor groups. */
const OPENROUTER_ORDER = ['Gemini', 'DeepSeek', 'OpenAI', 'Anthropic', 'Meta', 'Qwen', 'Mistral', 'xAI'];

function openRouterVendor(id: string): string {
  const vendor = id.split('/')[0] ?? '';
  return OPENROUTER_VENDORS[vendor] ?? 'Other';
}

function openAiFamily(id: string): string {
  if (/^gpt-5/.test(id)) return 'GPT-5';
  if (/^gpt-4\.1/.test(id)) return 'GPT-4.1';
  if (/^gpt-4o/.test(id)) return 'GPT-4o';
  if (/^o\d/.test(id)) return 'o-series';
  if (/^gpt-4/.test(id)) return 'GPT-4';
  if (/^gpt-3\.5/.test(id)) return 'GPT-3.5';
  return 'Other';
}

function geminiFamily(id: string): string {
  if (/^gemini-2\.5/.test(id)) return 'Gemini 2.5';
  if (/^gemini-2\.0/.test(id)) return 'Gemini 2.0';
  if (/^gemini-1\.5/.test(id)) return 'Gemini 1.5';
  if (/^gemma/.test(id)) return 'Gemma';
  return 'Other';
}

function anthropicFamily(id: string): string {
  if (/^claude-(opus|sonnet|haiku)-4/.test(id)) return 'Claude 4';
  if (/^claude-3-7/.test(id)) return 'Claude 3.7';
  if (/^claude-3-5/.test(id)) return 'Claude 3.5';
  if (/^claude-3-/.test(id)) return 'Claude 3';
  return 'Other';
}

function groupBy(models: ModelOption[], key: (m: ModelOption) => string, order: string[]): ModelTab[] {
  const groups = new Map<string, ModelOption[]>();
  for (const m of models) {
    const k = key(m);
    const list = groups.get(k);
    if (list) list.push(m);
    else groups.set(k, [m]);
  }
  const labels = [...groups.keys()].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    return a.localeCompare(b);
  });
  return labels.map((label) => ({ id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label, models: groups.get(label)! }));
}

/**
 * Group a provider's models into tabs. Returns an empty array when the
 * provider has no meaningful grouping (the picker then shows a flat list).
 */
export function categorizeModels(provider: AiSettings['provider'], models: ModelOption[]): ModelTab[] {
  if (!models.length) return [];
  if (provider === 'openrouter') {
    const tabs: ModelTab[] = [];
    const free = models.filter((m) => m.free);
    if (free.length) tabs.push({ id: 'free', label: 'Free', models: free });
    const groups = groupBy(models, (m) => openRouterVendor(m.id), OPENROUTER_ORDER);
    // Merge every vendor that isn't one of the headline groups into a single "Other" tab.
    const headline = groups.filter((g) => OPENROUTER_ORDER.includes(g.label));
    const rest = groups.filter((g) => !OPENROUTER_ORDER.includes(g.label)).flatMap((g) => g.models);
    tabs.push(...headline);
    if (rest.length) tabs.push({ id: 'other', label: 'Other', models: rest });
    return tabs;
  }
  if (provider === 'openai') return groupBy(models, (m) => openAiFamily(m.id), ['GPT-5', 'GPT-4.1', 'GPT-4o', 'o-series', 'GPT-4', 'GPT-3.5']);
  if (provider === 'gemini') return groupBy(models, (m) => geminiFamily(m.id), ['Gemini 2.5', 'Gemini 2.0', 'Gemini 1.5', 'Gemma']);
  if (provider === 'anthropic') return groupBy(models, (m) => anthropicFamily(m.id), ['Claude 4', 'Claude 3.7', 'Claude 3.5', 'Claude 3']);
  return [];
}

/** Filter models by a free-text query (matches id or name). */
export function filterModels(models: ModelOption[], query: string): ModelOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return models;
  return models.filter((m) => m.id.toLowerCase().includes(q) || (m.name ?? '').toLowerCase().includes(q));
}

/** Compact context-length label, e.g. 128000 → "128k". */
export function formatContext(n: number | undefined): string | undefined {
  if (!n || !Number.isFinite(n)) return undefined;
  if (n >= 1_000_000) return `${Math.round(n / 100_000) / 10}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

// ---------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------

/** Fetch the list of models available for the given AI settings. */
export async function fetchModels(ai: AiSettings, signal?: AbortSignal): Promise<ModelOption[]> {
  const info = providerInfoFor(ai.provider);
  const base = (ai.baseUrl || info.defaultBaseUrl).replace(/\/+$/, '');
  if (ai.provider === 'ollama') {
    const res = await fetch(`${base}/api/tags`, { signal });
    if (!res.ok) throw new Error(`Ollama error ${res.status}`);
    return parseOllamaTags(await res.json());
  }
  if (ai.provider === 'openrouter') {
    const headers: Record<string, string> = {};
    if (ai.apiKey) headers.Authorization = `Bearer ${ai.apiKey}`;
    const res = await fetch(`${base}/models`, { headers, signal });
    if (!res.ok) throw new Error(`OpenRouter error ${res.status}`);
    return parseOpenRouterModels(await res.json());
  }
  if (ai.provider === 'gemini') {
    if (!ai.apiKey) throw new Error('Add a Gemini API key to list models');
    const res = await fetch(`${base}/models?key=${encodeURIComponent(ai.apiKey)}&pageSize=200`, { signal });
    if (!res.ok) throw new Error(`Gemini error ${res.status}`);
    return parseGeminiModels(await res.json());
  }
  if (ai.provider === 'anthropic') {
    if (!ai.apiKey) throw new Error('Add an Anthropic API key to list models');
    const res = await fetch(`${base}/models?limit=100`, {
      headers: { 'x-api-key': ai.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      signal,
    });
    if (!res.ok) throw new Error(`Anthropic error ${res.status}`);
    return parseAnthropicModels(await res.json());
  }
  // openai + custom (OpenAI-compatible)
  const headers: Record<string, string> = {};
  if (ai.apiKey) headers.Authorization = `Bearer ${ai.apiKey}`;
  const res = await fetch(`${base}/models`, { headers, signal });
  if (!res.ok) throw new Error(`${info.label} error ${res.status}`);
  return parseOpenAiModels(await res.json());
}

function providerInfoFor(id: AiSettings['provider']): { label: string; defaultBaseUrl: string } {
  switch (id) {
    case 'ollama':
      return { label: 'Ollama', defaultBaseUrl: 'http://localhost:11434' };
    case 'openai':
      return { label: 'OpenAI', defaultBaseUrl: 'https://api.openai.com/v1' };
    case 'openrouter':
      return { label: 'OpenRouter', defaultBaseUrl: 'https://openrouter.ai/api/v1' };
    case 'gemini':
      return { label: 'Gemini', defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta' };
    case 'anthropic':
      return { label: 'Anthropic', defaultBaseUrl: 'https://api.anthropic.com/v1' };
    default:
      return { label: 'Custom', defaultBaseUrl: 'http://localhost:1234/v1' };
  }
}
