import { describe, expect, it } from 'vitest';
import { categorizeModels, filterModels, formatContext, isFreeOpenRouterModel, parseAnthropicModels, parseGeminiModels, parseOllamaTags, parseOpenAiModels, parseOpenRouterModels } from './models';

describe('model parsers', () => {
  it('parses Ollama tags', () => {
    expect(parseOllamaTags({ models: [{ name: 'llama3.1:8b' }, { model: 'qwen2.5:7b' }, { name: '' }] })).toEqual([{ id: 'llama3.1:8b' }, { id: 'qwen2.5:7b' }]);
    expect(parseOllamaTags({})).toEqual([]);
  });

  it('detects free OpenRouter models', () => {
    expect(isFreeOpenRouterModel({ id: 'deepseek/deepseek-r1:free' })).toBe(true);
    expect(isFreeOpenRouterModel({ id: 'x/y', pricing: { prompt: '0', completion: '0' } })).toBe(true);
    expect(isFreeOpenRouterModel({ id: 'x/y', pricing: { prompt: '0.000001', completion: '0.000002' } })).toBe(false);
    expect(isFreeOpenRouterModel({ id: 'x/y' })).toBe(false);
  });

  it('parses OpenRouter models with pricing and context', () => {
    const out = parseOpenRouterModels({
      data: [
        { id: 'openai/gpt-4o', name: 'GPT-4o', context_length: 128000, pricing: { prompt: '0.000005', completion: '0.000015' } },
        { id: 'google/gemini-2.0-flash:free', name: 'Gemini 2.0 Flash (free)', context_length: 1000000, pricing: { prompt: '0', completion: '0' } },
      ],
    });
    expect(out).toEqual([
      { id: 'google/gemini-2.0-flash:free', name: 'Gemini 2.0 Flash (free)', contextLength: 1000000, free: true },
      { id: 'openai/gpt-4o', name: 'GPT-4o', contextLength: 128000, free: false },
    ]);
  });

  it('parses OpenAI-compatible, Gemini and Anthropic lists', () => {
    expect(parseOpenAiModels({ data: [{ id: 'gpt-4o-mini' }, { id: 'gpt-4o' }] })).toEqual([{ id: 'gpt-4o' }, { id: 'gpt-4o-mini' }]);
    expect(
      parseGeminiModels({
        models: [
          { name: 'models/gemini-2.0-flash', displayName: 'Gemini 2.0 Flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
        ],
      }),
    ).toEqual([{ id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' }]);
    expect(parseAnthropicModels({ data: [{ id: 'claude-3-5-haiku-latest', display_name: 'Claude 3.5 Haiku' }] })).toEqual([{ id: 'claude-3-5-haiku-latest', name: 'Claude 3.5 Haiku' }]);
  });
});

describe('model categorisation', () => {
  const orModels = parseOpenRouterModels({
    data: [
      { id: 'google/gemini-2.0-flash:free', pricing: { prompt: '0', completion: '0' } },
      { id: 'google/gemini-2.5-pro', pricing: { prompt: '1', completion: '1' } },
      { id: 'deepseek/deepseek-r1:free', pricing: { prompt: '0', completion: '0' } },
      { id: 'deepseek/deepseek-chat', pricing: { prompt: '1', completion: '1' } },
      { id: 'openai/gpt-4o', pricing: { prompt: '1', completion: '1' } },
      { id: 'meta-llama/llama-3.3-70b-instruct', pricing: { prompt: '1', completion: '1' } },
      { id: 'somevendor/unknown-model', pricing: { prompt: '1', completion: '1' } },
    ],
  });

  it('groups OpenRouter models into Free, vendor tabs and Other', () => {
    const tabs = categorizeModels('openrouter', orModels);
    expect(tabs.map((t) => t.label)).toEqual(['Free', 'Gemini', 'DeepSeek', 'OpenAI', 'Meta', 'Other']);
    expect(tabs[0].models.map((m) => m.id)).toEqual(['deepseek/deepseek-r1:free', 'google/gemini-2.0-flash:free']);
    expect(tabs[1].models.map((m) => m.id)).toEqual(['google/gemini-2.0-flash:free', 'google/gemini-2.5-pro']);
    expect(tabs[5].models.map((m) => m.id)).toEqual(['somevendor/unknown-model']);
  });

  it('groups OpenAI, Gemini and Anthropic models by family', () => {
    expect(categorizeModels('openai', [{ id: 'gpt-4o' }, { id: 'gpt-4o-mini' }, { id: 'o3-mini' }, { id: 'gpt-4.1' }]).map((t) => t.label)).toEqual(['GPT-4.1', 'GPT-4o', 'o-series']);
    expect(categorizeModels('gemini', [{ id: 'gemini-2.5-pro' }, { id: 'gemini-2.0-flash' }, { id: 'gemma-3-27b-it' }]).map((t) => t.label)).toEqual(['Gemini 2.5', 'Gemini 2.0', 'Gemma']);
    expect(categorizeModels('anthropic', [{ id: 'claude-3-5-haiku-latest' }, { id: 'claude-sonnet-4-20250514' }]).map((t) => t.label)).toEqual(['Claude 4', 'Claude 3.5']);
  });

  it('returns no tabs for Ollama and custom providers', () => {
    expect(categorizeModels('ollama', [{ id: 'llama3.1:8b' }])).toEqual([]);
    expect(categorizeModels('custom', [{ id: 'local-model' }])).toEqual([]);
    expect(categorizeModels('openrouter', [])).toEqual([]);
  });

  it('filters and formats', () => {
    expect(filterModels(orModels, 'gemini').map((m) => m.id)).toEqual(['google/gemini-2.0-flash:free', 'google/gemini-2.5-pro']);
    expect(filterModels(orModels, '')).toHaveLength(orModels.length);
    expect(formatContext(128000)).toBe('128k');
    expect(formatContext(1000000)).toBe('1M');
    expect(formatContext(undefined)).toBeUndefined();
  });
});
