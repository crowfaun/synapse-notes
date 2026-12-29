/**
 * Chat orchestration for the AI sidebar: builds the system prompt, grounds
 * the question in indexed notes and/or web results, and turns the model's
 * reply into a list of citations the UI can render as chips.
 */
import type { ChatCitation, ChatMessage, ChatSettings, KbChunk, WebResult } from './types';
import { passagePreview, searchIndex } from './kb';

export interface ChatContext {
  /** Indexed note passages (already built from the workspace). */
  chunks: KbChunk[];
  /** Web results for the question, when web search is enabled. */
  web: WebResult[];
  /** The page the user is currently looking at, if any. */
  activePage?: { id: string; title: string };
}

export interface ChatPrompt {
  messages: ChatMessage[];
  citations: ChatCitation[];
}

const BASE_PROMPT = `You are Synapse AI, a study assistant inside a medical student's notes app.
Answer clearly and accurately. Use markdown: short paragraphs, bullet lists, bold for key terms, and tables when comparing things.
When the user's notes or web results are provided, ground your answer in them and cite them with bracketed numbers like [1] or [2] that match the numbered sources. If the sources do not contain the answer, say so and answer from general medical knowledge, clearly marking it as such.
Be concise but complete. For clinical topics, include high-yield exam points (mechanism, presentation, investigations, management) when relevant.`;

/** Build the numbered source list and the messages to send to the model. */
export function buildChatPrompt(question: string, history: ChatMessage[], settings: ChatSettings, context: ChatContext): ChatPrompt {
  const citations: ChatCitation[] = [];
  const sections: string[] = [];

  if (settings.useNotes && context.chunks.length) {
    const hits = searchIndex(context.chunks, question, settings.topK);
    if (hits.length) {
      const lines: string[] = [];
      for (const hit of hits) {
        const n = citations.length + 1;
        citations.push({ n, kind: 'note', title: hit.chunk.pageTitle, ref: hit.chunk.pageId, snippet: passagePreview(hit.chunk.text) });
        const where = hit.chunk.heading ? ` › ${hit.chunk.heading}` : '';
        lines.push(`[${n}] ${hit.chunk.pageTitle}${where}\n${hit.chunk.text}`);
      }
      sections.push(`## Notes from the student's vault\nCite these as [n].\n\n${lines.join('\n\n')}`);
    }
  }

  if (settings.useWeb && context.web.length) {
    const lines: string[] = [];
    for (const r of context.web) {
      const n = citations.length + 1;
      citations.push({ n, kind: 'web', title: r.title, ref: r.url, snippet: r.snippet });
      lines.push(`[${n}] ${r.title} (${r.source})\n${r.url}\n${r.snippet}`);
    }
    sections.push(`## Web search results\nCite these as [n].\n\n${lines.join('\n\n')}`);
  }

  let system = BASE_PROMPT;
  if (context.activePage) system += `\nThe student is currently viewing the note "${context.activePage.title}".`;
  if (sections.length) system += `\n\n${sections.join('\n\n')}`;

  const messages: ChatMessage[] = [{ role: 'system', content: system }, ...history, { role: 'user', content: question }];
  return { messages, citations };
}

/** Extract the citation numbers referenced in an answer, in order of first use. */
export function citedNumbers(answer: string): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  const re = /\[(\d{1,2})\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(answer))) {
    const n = Number(m[1]);
    if (!seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

/** Keep only the citations the answer actually references (or all when it cites none). */
export function usedCitations(answer: string, citations: ChatCitation[]): ChatCitation[] {
  const used = citedNumbers(answer);
  if (!used.length) return citations;
  const byN = new Map(citations.map((c) => [c.n, c]));
  return used.map((n) => byN.get(n)).filter((c): c is ChatCitation => !!c);
}

/** Turn a question into a short web search query (drops filler words). */
export function webQuery(question: string): string {
  const cleaned = question
    .replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, '$1')
    .replace(/[?!.]+$/g, '')
    .replace(/\b(please|can you|could you|tell me|explain|what is|what are|how does|how do|why is|why do|the|a|an|about|of|for|to|in|on|and|or)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || question.trim();
}

/** Derive a short session title from the first question. */
export function sessionTitle(question: string, max = 42): string {
  const flat = question.replace(/\s+/g, ' ').trim();
  if (!flat) return 'New chat';
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}
