import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  CircleAlert,
  Copy,
  Database,
  Eraser,
  ExternalLink,
  Globe,
  History,
  LoaderCircle,
  Plus,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { useStore, getSettings } from '../store/store';
import { DEFAULT_CHAT_SETTINGS, type ChatCitation, type ChatSession, type ChatSettings, type ChatTurn } from '../lib/types';
import { MarkdownView } from '../lib/markdown';
import { findAttachment } from '../lib/attachments';
import { normalizeTitle } from '../lib/wikilinks';
import { buildIndex } from '../lib/kb';
import { providerInfo } from '../lib/ai';

const SUGGESTIONS = [
  'Explain the pathophysiology of heart failure',
  'Make a table comparing loop and thiazide diuretics',
  'Quiz me on beta blockers',
  'What are the high-yield causes of this presentation?',
];

function timeLabel(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function sessionWhen(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** Render an assistant answer with [n] markers turned into clickable citation chips. */
function AnswerBody({ turn, onCite }: { turn: ChatTurn; onCite: (c: ChatCitation) => void }) {
  const pages = useStore((s) => s.ws.pages);
  const attachments = useStore((s) => s.ws.attachments);
  const openPageByTitle = useStore((s) => s.openPageByTitle);
  const resolve = (title: string) => {
    const key = normalizeTitle(title);
    return pages.find((p) => normalizeTitle(p.title) === key)?.id ?? null;
  };
  const resolveAttachment = (path: string) => findAttachment(attachments, path);
  const byN = new Map((turn.citations ?? []).map((c) => [c.n, c]));
  const cite = (n: number) => {
    const c = byN.get(n);
    if (c) onCite(c);
  };

  return (
    <div className="chat-answer">
      <MarkdownView
        source={turn.content}
        compact
        resolve={resolve}
        resolveAttachment={resolveAttachment}
        onWikiLink={(title, heading, _r, tile) => openPageByTitle(title, heading, tile)}
        onCite={cite}
      />
      {turn.pending && !turn.content && (
        <div className="chat-thinking">
          <LoaderCircle size={13} className="spin" /> Thinking…
        </div>
      )}
      {turn.pending && turn.content && <span className="chat-caret" aria-hidden="true" />}
      {turn.error && (
        <div className="chat-error">
          <CircleAlert size={13} /> {turn.error}
        </div>
      )}
      {!turn.pending && turn.citations && turn.citations.length > 0 && (
        <div className="chat-sources">
          {turn.citations.map((c) => (
            <button
              key={`${c.kind}-${c.n}`}
              type="button"
              className={`chat-source${c.kind === 'web' ? ' web' : ''}`}
              title={c.kind === 'web' ? c.ref : `Open ${c.title}`}
              onClick={() => onCite(c)}
            >
              {c.kind === 'web' ? <Globe size={11} /> : <BookOpen size={11} />}
              <span className="chat-source-n">{c.n}</span>
              <span className="chat-source-title">{c.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ChatSettingsPopover({ chat, onClose }: { chat: ChatSettings; onClose: () => void }) {
  const setChatSettings = useStore((s) => s.setChatSettings);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const setRightPanel = useStore((s) => s.setRightPanel);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div className="chat-settings-pop" ref={ref} role="dialog" aria-label="Chat settings">
      <div className="chat-settings-title">Chat settings</div>
      <label className="chat-setting-row">
        <span className="chat-setting-text">
          <strong>Use my notes</strong>
          <small>Search indexed vault notes and cite them in answers.</small>
        </span>
        <input type="checkbox" className="chat-switch" checked={chat.useNotes} onChange={(e) => setChatSettings({ useNotes: e.target.checked })} />
      </label>
      <label className="chat-setting-row">
        <span className="chat-setting-text">
          <strong>Web search</strong>
          <small>Look up current information online and cite the sources.</small>
        </span>
        <input type="checkbox" className="chat-switch" checked={chat.useWeb} onChange={(e) => setChatSettings({ useWeb: e.target.checked })} />
      </label>
      <div className="chat-setting-slider">
        <span>
          Note passages per question <b>{chat.topK}</b>
        </span>
        <input type="range" min={2} max={12} step={1} value={chat.topK} disabled={!chat.useNotes} onChange={(e) => setChatSettings({ topK: Number(e.target.value) })} />
      </div>
      <div className="chat-setting-slider">
        <span>
          Web results per question <b>{chat.webResults}</b>
        </span>
        <input type="range" min={1} max={8} step={1} value={chat.webResults} disabled={!chat.useWeb} onChange={(e) => setChatSettings({ webResults: Number(e.target.value) })} />
      </div>
      <button
        type="button"
        className="btn btn-sm chat-settings-link"
        onClick={() => {
          onClose();
          setRightPanel(null);
          setSettingsOpen(true);
        }}
      >
        <Settings2 size={13} /> Provider &amp; model settings
      </button>
    </div>
  );
}

function ChatHistory({ sessions, activeId, onPick, onDelete, onClose }: { sessions: ChatSession[]; activeId: string | null; onPick: (id: string) => void; onDelete: (id: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div className="chat-history-pop" ref={ref} role="dialog" aria-label="Chat history">
      <div className="chat-settings-title">Chat history</div>
      {sessions.length === 0 && <div className="panel-empty">No conversations yet.</div>}
      {sessions.map((s) => (
        <div key={s.id} className={`chat-history-row${s.id === activeId ? ' active' : ''}`}>
          <button type="button" className="chat-history-main" onClick={() => onPick(s.id)}>
            <span className="chat-history-title">{s.title}</span>
            <span className="chat-history-meta">
              {s.turns.filter((t) => t.role === 'user').length} question{s.turns.filter((t) => t.role === 'user').length === 1 ? '' : 's'} · {sessionWhen(s.updatedAt)}
            </span>
          </button>
          <button type="button" className="icon-btn chat-history-del" title="Delete chat" onClick={() => onDelete(s.id)}>
            <Trash2 size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function ChatPanel() {
  const ws = useStore((s) => s.ws);
  const sessions = useStore((s) => s.chatSessions);
  const activeId = useStore((s) => s.chatActiveId);
  const busy = useStore((s) => s.chatBusy);
  const chatWeb = useStore((s) => s.chatWeb);
  const newChat = useStore((s) => s.newChat);
  const selectChat = useStore((s) => s.selectChat);
  const deleteChat = useStore((s) => s.deleteChat);
  const sendChat = useStore((s) => s.sendChat);
  const stopChat = useStore((s) => s.stopChat);
  const openPage = useStore((s) => s.openPage);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const setRightPanel = useStore((s) => s.setRightPanel);
  const pushToast = useStore((s) => s.pushToast);

  const settings = getSettings(ws.settings);
  const ai = settings.ai;
  const info = providerInfo(ai.provider);
  const chat: ChatSettings = { ...DEFAULT_CHAT_SETTINGS, ...(settings.chat ?? {}) };
  const session = sessions.find((s) => s.id === activeId) ?? null;
  const turns = session?.turns ?? [];

  const [draft, setDraft] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [kbOpen, setKbOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Indexed notes: rebuilt only when the pages change.
  const index = useMemo(() => buildIndex(ws.pages), [ws.pages]);
  const indexedPages = useMemo(() => new Set(index.map((c) => c.pageId)).size, [index]);

  // Keep the newest message in view while streaming.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length, turns[turns.length - 1]?.content, busy]);

  // Grow the composer with its content.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(160, el.scrollHeight)}px`;
  }, [draft]);

  const submit = (text?: string) => {
    const q = (text ?? draft).trim();
    if (!q || busy) return;
    setDraft('');
    void sendChat(q);
  };

  const onCite = (c: ChatCitation) => {
    if (c.kind === 'note') {
      openPage(c.ref);
      return;
    }
    window.open(c.ref, '_blank', 'noopener,noreferrer');
  };

  const copyTurn = async (t: ChatTurn) => {
    try {
      await navigator.clipboard.writeText(t.content);
      setCopiedId(t.id);
      setTimeout(() => setCopiedId((id) => (id === t.id ? null : id)), 1400);
    } catch {
      pushToast('Could not copy to clipboard');
    }
  };

  const clearChat = () => {
    if (!session) return;
    deleteChat(session.id);
    setShowHistory(false);
  };

  const providerReady = !info.needsKey || !!ai.apiKey;

  return (
    <div className="chat-panel">
      <div className="chat-toolbar">
        <button type="button" className="chat-tool-btn" onClick={() => newChat()} title="New chat">
          <Plus size={14} /> New
        </button>
        <button type="button" className={`chat-tool-btn${showHistory ? ' active' : ''}`} onClick={() => setShowHistory((v) => !v)} title="Chat history">
          <History size={14} /> History
          {sessions.length > 0 && <span className="chat-tool-count">{sessions.length}</span>}
        </button>
        <div className="spacer" />
        <button type="button" className={`chat-tool-btn icon-only${showSettings ? ' active' : ''}`} onClick={() => setShowSettings((v) => !v)} title="Chat settings">
          <Settings2 size={14} />
        </button>
        {session && turns.length > 0 && (
          <button type="button" className="chat-tool-btn icon-only" onClick={clearChat} title="Clear this chat">
            <Eraser size={14} />
          </button>
        )}
        {showHistory && <ChatHistory sessions={sessions} activeId={activeId} onPick={(id) => { selectChat(id); setShowHistory(false); }} onDelete={(id) => deleteChat(id)} onClose={() => setShowHistory(false)} />}
        {showSettings && <ChatSettingsPopover chat={chat} onClose={() => setShowSettings(false)} />}
      </div>

      <div className="chat-context-bar">
        <button
          type="button"
          className={`chat-context-chip${chat.useNotes ? ' on' : ''}`}
          onClick={() => useStore.getState().setChatSettings({ useNotes: !chat.useNotes })}
          title={chat.useNotes ? 'Notes knowledge base is on — click to turn off' : 'Index your notes as a knowledge base for answers'}
          aria-pressed={chat.useNotes}
        >
          <Database size={12} /> Notes {chat.useNotes ? `· ${indexedPages}` : 'off'}
        </button>
        <button
          type="button"
          className={`chat-context-chip${chat.useWeb ? ' on' : ''}`}
          onClick={() => useStore.getState().setChatSettings({ useWeb: !chat.useWeb })}
          title={chat.useWeb ? 'Web search is on — click to turn off' : 'Let the assistant search the web'}
          aria-pressed={chat.useWeb}
        >
          <Globe size={12} /> Web {chat.useWeb ? 'on' : 'off'}
        </button>
        <div className="spacer" />
        <button type="button" className="chat-model-chip" onClick={() => { setRightPanel(null); setSettingsOpen(true); }} title={`${info.label} · ${ai.model || info.defaultModel} — change in settings`}>
          {ai.model || info.defaultModel}
        </button>
      </div>

      {chat.useNotes && (
        <div className="chat-kb-strip">
          <button type="button" className="chat-kb-toggle" onClick={() => setKbOpen((v) => !v)} aria-expanded={kbOpen}>
            <ChevronDown size={12} className={kbOpen ? '' : 'rot'} />
            <span>
              Knowledge base · <b>{indexedPages}</b> notes · <b>{index.length}</b> passages indexed
            </span>
          </button>
          {kbOpen && (
            <div className="chat-kb-list">
              {indexedPages === 0 && <div className="panel-empty">No notes to index yet. Create a page and it will be indexed automatically.</div>}
              {ws.pages
                .filter((p) => index.some((c) => c.pageId === p.id))
                .map((p) => (
                  <button key={p.id} type="button" className="chat-kb-page" onClick={() => openPage(p.id)} title={`Open ${p.title}`}>
                    <BookOpen size={11} /> {p.title}
                  </button>
                ))}
            </div>
          )}
        </div>
      )}

      <div className="chat-scroll" ref={scrollRef}>
        {turns.length === 0 && (
          <div className="chat-empty">
            <div className="chat-empty-mark">
              <Sparkles size={20} />
            </div>
            <h3>Ask Synapse AI</h3>
            <p>
              {chat.useNotes || chat.useWeb
                ? `Answers will draw on ${[chat.useNotes ? 'your indexed notes' : '', chat.useWeb ? 'the web' : ''].filter(Boolean).join(' and ')}.`
                : 'Ask anything about your study notes. Turn on Notes or Web above to ground answers in your vault or online sources.'}
            </p>
            <div className="chat-suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" className="chat-suggestion" onClick={() => submit(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t) =>
          t.role === 'user' ? (
            <div key={t.id} className="chat-msg user">
              <div className="chat-bubble">{t.content}</div>
              <div className="chat-meta">{timeLabel(t.createdAt)}</div>
            </div>
          ) : (
            <div key={t.id} className="chat-msg assistant">
              <div className="chat-avatar">
                <Bot size={14} />
              </div>
              <div className="chat-msg-body">
                <AnswerBody turn={t} onCite={onCite} />
                {!t.pending && t.content && (
                  <div className="chat-msg-actions">
                    <button type="button" className="chat-mini-btn" onClick={() => void copyTurn(t)} title="Copy answer">
                      {copiedId === t.id ? <Check size={12} /> : <Copy size={12} />} {copiedId === t.id ? 'Copied' : 'Copy'}
                    </button>
                    <span className="chat-meta">{timeLabel(t.createdAt)}</span>
                  </div>
                )}
              </div>
            </div>
          ),
        )}

        {chatWeb && chatWeb.results.length > 0 && (
          <div className="chat-web-results">
            <div className="chat-web-title">
              <Globe size={12} /> Web results for “{chatWeb.query}”
            </div>
            {chatWeb.results.map((r) => (
              <a key={r.url} className="chat-web-result" href={r.url} target="_blank" rel="noreferrer noopener">
                <span className="chat-web-result-title">
                  {r.title} <ExternalLink size={11} />
                </span>
                <span className="chat-web-result-src">{r.source}</span>
                {r.snippet && <span className="chat-web-result-snip">{r.snippet}</span>}
              </a>
            ))}
          </div>
        )}
      </div>

      {!providerReady && (
        <div className="chat-provider-warn">
          <CircleAlert size={13} />
          <span>
            Add a {info.label} API key to chat.
            <button type="button" className="chat-link-btn" onClick={() => { setRightPanel(null); setSettingsOpen(true); }}>
              Open AI settings
            </button>
          </span>
        </div>
      )}

      <div className="chat-composer">
        <textarea
          ref={inputRef}
          className="chat-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={busy ? 'Waiting for the reply…' : 'Ask about your notes… (Enter to send, Shift+Enter for a new line)'}
          rows={1}
          disabled={busy}
          aria-label="Message the AI assistant"
        />
        {busy ? (
          <button type="button" className="chat-send stop" onClick={() => stopChat()} title="Stop generating">
            <Square size={13} fill="currentColor" />
          </button>
        ) : (
          <button type="button" className="chat-send" onClick={() => submit()} disabled={!draft.trim()} title="Send (Enter)">
            <Send size={14} />
          </button>
        )}
      </div>
      <div className="chat-footnote">
        {chat.useNotes && chat.useWeb ? 'Grounded in your notes and the web' : chat.useNotes ? 'Grounded in your notes' : chat.useWeb ? 'Grounded in web results' : 'General knowledge — turn on Notes or Web to ground answers'}
      </div>
    </div>
  );
}
