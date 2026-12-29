/**
 * AI provider layer: local Ollama, OpenAI, OpenRouter, Gemini, Anthropic and
 * any OpenAI-compatible custom endpoint. All calls are plain fetch requests
 * made from the renderer; keys stay in local settings.
 */
import type { AiSettings, ChatMessage } from './types';

export interface AiProviderInfo {
  id: AiSettings['provider'];
  label: string;
  /** Default base URL (empty for providers with a fixed endpoint). */
  defaultBaseUrl: string;
  defaultModel: string;
  needsKey: boolean;
  hint: string;
}

export const AI_PROVIDERS: AiProviderInfo[] = [
  { id: 'ollama', label: 'Ollama (local)', defaultBaseUrl: 'http://localhost:11434', defaultModel: 'llama3.1:8b', needsKey: false, hint: 'Runs on your machine. Start Ollama and pull a model first.' },
  { id: 'openai', label: 'OpenAI', defaultBaseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini', needsKey: true, hint: 'API key from platform.openai.com.' },
  { id: 'openrouter', label: 'OpenRouter', defaultBaseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-4o-mini', needsKey: true, hint: 'One key for many models at openrouter.ai.' },
  { id: 'gemini', label: 'Google Gemini', defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-2.0-flash', needsKey: true, hint: 'API key from Google AI Studio.' },
  { id: 'anthropic', label: 'Anthropic', defaultBaseUrl: 'https://api.anthropic.com/v1', defaultModel: 'claude-3-5-haiku-latest', needsKey: true, hint: 'API key from console.anthropic.com.' },
  { id: 'custom', label: 'Custom (OpenAI-compatible)', defaultBaseUrl: 'http://localhost:1234/v1', defaultModel: 'local-model', needsKey: false, hint: 'LM Studio, vLLM, llama.cpp server, etc.' },
];

export function providerInfo(id: AiSettings['provider']): AiProviderInfo {
  return AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0];
}

/** Send a chat completion and return the assistant's text. */
export async function chat(settings: AiSettings, messages: ChatMessage[], signal?: AbortSignal): Promise<string> {
  const info = providerInfo(settings.provider);
  const base = (settings.baseUrl || info.defaultBaseUrl).replace(/\/+$/, '');
  const model = settings.model || info.defaultModel;

  if (settings.provider === 'gemini') {
    const res = await fetch(`${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        contents: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        systemInstruction: { parts: [{ text: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n') }] },
        generationConfig: { temperature: 0.4 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  }

  if (settings.provider === 'anthropic') {
    const res = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': settings.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      signal,
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n'),
        messages: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content })),
      }),
    });
    if (!res.ok) throw new Error(`Anthropic error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { content?: { text?: string }[] };
    return data.content?.map((c) => c.text ?? '').join('') ?? '';
  }

  if (settings.provider === 'ollama') {
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ model, stream: false, messages, options: { temperature: 0.4 } }),
    });
    if (!res.ok) throw new Error(`Ollama error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { message?: { content?: string } };
    return data.message?.content ?? '';
  }

  // OpenAI-compatible: openai, openrouter, custom
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`;
  if (settings.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://synapse.local';
    headers['X-Title'] = 'Synapse';
  }
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({ model, messages, temperature: 0.4 }),
  });
  if (!res.ok) throw new Error(`${info.label} error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? '';
}

/** Read a server-sent-events body, calling `onData` for each `data:` payload. */
async function readSse(res: Response, onData: (data: string) => void): Promise<void> {
  if (!res.body) throw new Error('Streaming is not supported in this environment');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      if (line.startsWith('data:')) onData(line.slice(5).trim());
    }
  }
  if (buffer.startsWith('data:')) onData(buffer.slice(5).trim());
}

/**
 * Stream a chat completion, calling `onDelta` with each text fragment.
 * Resolves with the full assistant text once the stream ends.
 */
export async function chatStream(settings: AiSettings, messages: ChatMessage[], onDelta: (delta: string) => void, signal?: AbortSignal): Promise<string> {
  const info = providerInfo(settings.provider);
  const base = (settings.baseUrl || info.defaultBaseUrl).replace(/\/+$/, '');
  const model = settings.model || info.defaultModel;
  let full = '';

  if (settings.provider === 'gemini') {
    const res = await fetch(`${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(settings.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        contents: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        systemInstruction: { parts: [{ text: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n') }] },
        generationConfig: { temperature: 0.4 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    await readSse(res, (data) => {
      if (!data || data === '[DONE]') return;
      try {
        const json = JSON.parse(data) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
        if (text) {
          full += text;
          onDelta(text);
        }
      } catch {
        // Ignore keep-alive or malformed chunks.
      }
    });
    return full;
  }

  if (settings.provider === 'anthropic') {
    const res = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': settings.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      signal,
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        stream: true,
        system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n'),
        messages: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content })),
      }),
    });
    if (!res.ok) throw new Error(`Anthropic error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    await readSse(res, (data) => {
      if (!data) return;
      try {
        const json = JSON.parse(data) as { type?: string; delta?: { type?: string; text?: string } };
        if (json.type === 'content_block_delta' && json.delta?.text) {
          full += json.delta.text;
          onDelta(json.delta.text);
        }
      } catch {
        // Ignore ping events.
      }
    });
    return full;
  }

  if (settings.provider === 'ollama') {
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ model, stream: true, messages, options: { temperature: 0.4 } }),
    });
    if (!res.ok) throw new Error(`Ollama error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    // Ollama streams newline-delimited JSON objects.
    if (!res.body) throw new Error('Streaming is not supported in this environment');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        try {
          const json = JSON.parse(line) as { message?: { content?: string }; error?: string };
          if (json.error) throw new Error(`Ollama error: ${json.error}`);
          const text = json.message?.content ?? '';
          if (text) {
            full += text;
            onDelta(text);
          }
        } catch (e) {
          if (e instanceof Error && e.message.startsWith('Ollama error')) throw e;
        }
      }
    }
    return full;
  }

  // OpenAI-compatible: openai, openrouter, custom
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`;
  if (settings.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://synapse.local';
    headers['X-Title'] = 'Synapse';
  }
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({ model, messages, temperature: 0.4, stream: true }),
  });
  if (!res.ok) throw new Error(`${info.label} error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  await readSse(res, (data) => {
    if (!data || data === '[DONE]') return;
    try {
      const json = JSON.parse(data) as { choices?: { delta?: { content?: string } }[] };
      const text = json.choices?.[0]?.delta?.content ?? '';
      if (text) {
        full += text;
        onDelta(text);
      }
    } catch {
      // Ignore keep-alive chunks.
    }
  });
  return full;
}

/** Quick connectivity check used by the settings "Test" button. */
export async function testConnection(settings: AiSettings): Promise<string> {
  const reply = await chat(settings, [
    { role: 'system', content: 'Reply with the single word OK.' },
    { role: 'user', content: 'ping' },
  ]);
  return reply.trim().slice(0, 40) || '(empty reply)';
}

export interface GeneratedCard {
  front: string;
  back: string;
}

export interface GeneratedMcq {
  stem: string;
  options: string[];
  correct: number[];
  explanation: string;
  topic?: string;
}

export interface GeneratedStudySet {
  flashcards: GeneratedCard[];
  mcqs: GeneratedMcq[];
}

const STUDY_PROMPT = `You are a medical school exam writer. From the study note below, create high-yield revision material.
Return ONLY valid JSON with this shape:
{"flashcards":[{"front":"question","back":"concise answer"}],"mcqs":[{"stem":"clinical vignette or progress-test style question","options":["A","B","C","D","E"],"correct":[0],"explanation":"why the answer is right and the distractors are wrong","topic":"short topic"}]}
Rules: flashcards are one fact each; MCQs are single-best-answer with 4-5 options and exactly one correct index; use the note's facts only; no markdown fences.`;

/** Ask the model for flashcards and MCQs from a note. */
export async function generateStudySet(settings: AiSettings, noteTitle: string, noteText: string, signal?: AbortSignal): Promise<GeneratedStudySet> {
  const reply = await chat(
    settings,
    [
      { role: 'system', content: STUDY_PROMPT },
      { role: 'user', content: `Note title: ${noteTitle}\n\n${noteText.slice(0, 12000)}` },
    ],
    signal,
  );
  return parseStudySet(reply);
}

/** Extract the JSON object from a model reply (tolerates code fences and prose). */
export function parseStudySet(reply: string): GeneratedStudySet {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) throw new Error('The model did not return JSON');
  let raw = reply.slice(start, end + 1);
  raw = raw.replace(/,\s*([}\]])/g, '$1');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('The model returned invalid JSON');
  }
  const obj = data as { flashcards?: unknown; mcqs?: unknown };
  const flashcards: GeneratedCard[] = [];
  if (Array.isArray(obj.flashcards)) {
    for (const f of obj.flashcards) {
      const c = f as { front?: unknown; back?: unknown };
      if (typeof c.front === 'string' && typeof c.back === 'string' && c.front.trim() && c.back.trim()) {
        flashcards.push({ front: c.front.trim(), back: c.back.trim() });
      }
    }
  }
  const mcqs: GeneratedMcq[] = [];
  if (Array.isArray(obj.mcqs)) {
    for (const q of obj.mcqs) {
      const m = q as { stem?: unknown; options?: unknown; correct?: unknown; explanation?: unknown; topic?: unknown };
      if (typeof m.stem !== 'string' || !Array.isArray(m.options)) continue;
      const options = m.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0);
      if (options.length < 2) continue;
      const correct = Array.isArray(m.correct)
        ? m.correct.map((c) => (typeof c === 'number' ? c : Number(c))).filter((c) => Number.isInteger(c) && c >= 0 && c < options.length)
        : [];
      if (!correct.length) continue;
      mcqs.push({
        stem: m.stem.trim(),
        options,
        correct: [...new Set(correct)],
        explanation: typeof m.explanation === 'string' ? m.explanation.trim() : '',
        topic: typeof m.topic === 'string' ? m.topic.trim() : undefined,
      });
    }
  }
  return { flashcards, mcqs };
}
