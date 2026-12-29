import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FilePlus2, FileText, Hash } from 'lucide-react';
import { useStore } from '../store/store';
import { extractHeadings, normalizeTitle } from '../lib/wikilinks';
import { tileLabel } from '../lib/graph';
import { applyFormat, formatShortcut } from '../lib/format';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  /** Page whose title should be excluded from suggestions. */
  excludePageId?: string;
  onBlur?: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  ariaLabel?: string;
  /** Receives the underlying textarea so toolbars can read the selection. */
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  /** When set, typing `^` after a page name suggests that page's tiles. */
  tilePageTitle?: string;
  /** Extra inline styles for the textarea (e.g. list indentation while editing). */
  style?: React.CSSProperties;
  /** Called when an image is pasted from the clipboard; returns the markdown to insert. */
  onPasteImage?: (file: File) => Promise<string | null>;
}

interface Trigger {
  /** Index of the opening "[[" in the value. */
  start: number;
  /** Caret index. */
  end: number;
  /** Page part of the link (before `#` / `^`). */
  query: string;
  /** Set when the caret is after a `#` inside the link: the heading query. */
  headingQuery?: string;
  /** Set when the caret is after a `^` inside the link: the tile query. */
  tileQuery?: string;
  /** True when the trigger follows `!` (an embed / block reference). */
  embed?: boolean;
}

/** The first image file on a clipboard payload, if any. */
export function clipboardImage(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) return f;
    }
  }
  for (const f of Array.from(data.files ?? [])) {
    if (f.type.startsWith('image/')) return f;
  }
  return null;
}

/** Find an open wikilink trigger immediately before the caret. */
function findTrigger(value: string, caret: number): Trigger | null {
  const before = value.slice(0, caret);
  const open = before.lastIndexOf('[[');
  if (open === -1) return null;
  const between = before.slice(open + 2);
  if (between.includes(']]') || between.includes('\n') || between.includes('[')) return null;
  // `![[…` is an embed / block reference rather than a plain link.
  const embed = open > 0 && before[open - 1] === '!';
  const caretIdx = between.indexOf('^');
  if (caretIdx !== -1) {
    const head = between.slice(0, caretIdx);
    const hash = head.indexOf('#');
    return {
      start: open,
      end: caret,
      query: hash === -1 ? head : head.slice(0, hash),
      headingQuery: hash === -1 ? undefined : head.slice(hash + 1),
      tileQuery: between.slice(caretIdx + 1),
      embed,
    };
  }
  const hash = between.indexOf('#');
  if (hash !== -1) return { start: open, end: caret, query: between.slice(0, hash), headingQuery: between.slice(hash + 1), embed };
  return { start: open, end: caret, query: between, embed };
}

export function WikiLinkTextarea({ value, onChange, placeholder, className, autoFocus, excludePageId, onBlur, onKeyDown, ariaLabel, textareaRef, tilePageTitle, style, onPasteImage }: Props) {
  const pages = useStore((s) => s.ws.pages);
  const innerRef = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? innerRef;
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const tileMode = !!trigger && trigger.tileQuery !== undefined;
  const headingMode = !!trigger && !tileMode && trigger.headingQuery !== undefined;
  /** The page a `#heading` or `^tile` suffix refers to (empty page part = this page). */
  const targetPage = useMemo(() => {
    if (!trigger || (!tileMode && !headingMode)) return null;
    const q = normalizeTitle(trigger.query);
    if (q) return pages.find((p) => normalizeTitle(p.title) === q) ?? null;
    return tilePageTitle ? (pages.find((p) => normalizeTitle(p.title) === normalizeTitle(tilePageTitle)) ?? null) : null;
  }, [tileMode, headingMode, trigger, pages, tilePageTitle]);

  const tileSuggestions = useMemo(() => {
    if (!tileMode || !targetPage) return [];
    const q = (trigger!.tileQuery ?? '').trim().toLowerCase();
    return targetPage.tiles
      .filter((t) => t.id !== 'main')
      .filter((t) => !q || t.id.toLowerCase().includes(q) || tileLabel(t).toLowerCase().includes(q))
      .slice(0, 7);
  }, [tileMode, targetPage, trigger]);

  const headingSuggestions = useMemo(() => {
    if (!headingMode || !targetPage) return [];
    const q = (trigger!.headingQuery ?? '').trim().toLowerCase();
    const seen = new Set<string>();
    const out: { text: string; level: number }[] = [];
    for (const t of targetPage.tiles) {
      if (t.type !== 'note' && t.type !== 'callout') continue;
      for (const h of extractHeadings(t.content ?? '')) {
        const key = h.text.toLowerCase();
        if (seen.has(key)) continue;
        if (q && !key.includes(q)) continue;
        seen.add(key);
        out.push({ text: h.text, level: h.level });
      }
    }
    return out.slice(0, 8);
  }, [headingMode, targetPage, trigger]);

  const suggestions = useMemo(() => {
    if (!trigger || tileMode || headingMode) return [];
    const q = normalizeTitle(trigger.query);
    return pages
      .filter((p) => p.id !== excludePageId)
      .filter((p) => !q || normalizeTitle(p.title).includes(q))
      .sort((a, b) => {
        const aStarts = normalizeTitle(a.title).startsWith(q) ? 0 : 1;
        const bStarts = normalizeTitle(b.title).startsWith(q) ? 0 : 1;
        return aStarts - bStarts || a.title.localeCompare(b.title);
      })
      .slice(0, 7);
  }, [pages, trigger, excludePageId, tileMode, headingMode]);

  const exact = useMemo(
    () => !!trigger && pages.some((p) => normalizeTitle(p.title) === normalizeTitle(trigger.query)),
    [pages, trigger],
  );
  const canCreate = !!trigger && !tileMode && !headingMode && !trigger.embed && trigger.query.trim().length > 0 && !exact;
  const optionCount = tileMode ? tileSuggestions.length : headingMode ? headingSuggestions.length : suggestions.length + (canCreate ? 1 : 0);

  const sync = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const t = findTrigger(el.value, el.selectionStart ?? 0);
    setTrigger(t);
    setActive(0);
  }, []);

  useLayoutEffect(() => {
    if (!trigger) {
      setPos(null);
      return;
    }
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popupHeight = 260;
    const below = rect.bottom + 6;
    const top = below + popupHeight > window.innerHeight ? Math.max(8, rect.top - popupHeight - 6) : below;
    setPos({ left: Math.min(rect.left + 8, window.innerWidth - 350), top });
  }, [trigger]);

  const accept = (title: string) => {
    const el = ref.current;
    if (!el || !trigger) return;
    const before = value.slice(0, trigger.start);
    const after = value.slice(trigger.end);
    const inserted = `${trigger.embed ? '!' : ''}[[${title}]]`;
    const next = before + inserted + after;
    onChange(next);
    setTrigger(null);
    const caret = before.length + inserted.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  /** Complete the tile part of a [[Page^tile]] or [[Page#Heading^tile]] link. */
  const acceptTile = (tileId: string) => {
    const el = ref.current;
    if (!el || !trigger || !targetPage) return;
    const before = value.slice(0, trigger.start);
    const after = value.slice(trigger.end);
    const heading = trigger.headingQuery?.trim();
    const inserted = `${trigger.embed ? '!' : ''}[[${targetPage.title}${heading ? `#${heading}` : ''}^${tileId}]]`;
    onChange(before + inserted + after);
    setTrigger(null);
    const caret = before.length + inserted.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  /** Complete the heading part of a [[Page#Heading]] link. */
  const acceptHeading = (heading: string) => {
    const el = ref.current;
    if (!el || !trigger || !targetPage) return;
    const before = value.slice(0, trigger.start);
    const after = value.slice(trigger.end);
    const inserted = `${trigger.embed ? '!' : ''}[[${targetPage.title}#${heading}]]`;
    onChange(before + inserted + after);
    setTrigger(null);
    const caret = before.length + inserted.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Formatting shortcuts (Ctrl+B, Ctrl+I, …) work on the current selection
    // or insert empty markers so the next typed text is formatted.
    const fmt = formatShortcut(e);
    if (fmt) {
      e.preventDefault();
      const el = ref.current;
      const s = el?.selectionStart ?? value.length;
      const en = el?.selectionEnd ?? s;
      const r = applyFormat(value, s, en, fmt);
      onChange(r.value);
      requestAnimationFrame(() => {
        el?.focus();
        el?.setSelectionRange(r.start, r.end);
      });
      return;
    }
    if (trigger && optionCount > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((a) => (a + 1) % optionCount);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((a) => (a - 1 + optionCount) % optionCount);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        if (tileMode) {
          if (tileSuggestions[active]) acceptTile(tileSuggestions[active].id);
        } else if (headingMode) {
          if (headingSuggestions[active]) acceptHeading(headingSuggestions[active].text);
        } else if (active < suggestions.length) accept(suggestions[active].title);
        else if (canCreate) accept(trigger.query.trim());
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setTrigger(null);
        return;
      }
    }
    onKeyDown?.(e);
  };

  useEffect(() => {
    if (autoFocus) {
      const el = ref.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }
  }, [autoFocus]);

  return (
    <>
      <textarea
        ref={ref}
        className={className ?? 'tile-editor'}
        style={style}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        spellCheck
        onChange={(e) => {
          onChange(e.target.value);
          sync();
        }}
        onKeyDown={handleKeyDown}
        onPaste={(e) => {
          if (!onPasteImage) return;
          const file = clipboardImage(e.clipboardData);
          if (!file) return;
          e.preventDefault();
          const el = ref.current;
          const s = el?.selectionStart ?? value.length;
          const en = el?.selectionEnd ?? s;
          void onPasteImage(file).then((token) => {
            if (!token) return;
            const next = value.slice(0, s) + token + value.slice(en);
            onChange(next);
            const caret = s + token.length;
            requestAnimationFrame(() => {
              el?.focus();
              el?.setSelectionRange(caret, caret);
            });
          });
        }}
        onClick={sync}
        onKeyUp={(e) => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) sync();
        }}
        onBlur={() => {
          // Delay so a click on a suggestion still registers.
          setTimeout(() => setTrigger(null), 120);
          onBlur?.();
        }}
      />
      {trigger && pos && optionCount > 0 && (
        <div className="wl-popup" style={{ left: pos.left, top: pos.top }} onMouseDown={(e) => e.preventDefault()}>
          <div className="wl-popup-label">
            {tileMode
              ? `${trigger.embed ? 'Embed' : 'Link to'} a tile in ${targetPage?.title ?? 'this page'}`
              : headingMode
                ? `${trigger.embed ? 'Embed' : 'Link to'} a heading in ${targetPage?.title ?? 'this page'}`
                : trigger.embed
                  ? 'Embed a page'
                  : 'Link to page'}
          </div>
          {tileMode
            ? tileSuggestions.map((t, i) => (
                <button key={t.id} type="button" className={`wl-option${i === active ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => acceptTile(t.id)}>
                  <FileText size={14} />
                  <span className="wl-option-title">{tileLabel(t)}</span>
                  <span className="wl-option-hint">^{t.id}</span>
                </button>
              ))
            : headingMode
            ? headingSuggestions.map((h, i) => (
                <button key={h.text} type="button" className={`wl-option${i === active ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => acceptHeading(h.text)}>
                  <Hash size={14} />
                  <span className="wl-option-title">{h.text}</span>
                  <span className="wl-option-hint">H{h.level}</span>
                </button>
              ))
            : suggestions.map((p, i) => (
                <button key={p.id} type="button" className={`wl-option${i === active ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => accept(p.title)}>
                  <FileText size={14} />
                  <span className="wl-option-title">{p.title}</span>
                  <span className="wl-option-hint">↵</span>
                </button>
              ))}
          {!tileMode && canCreate && (
            <button
              type="button"
              className={`wl-option create${active === suggestions.length ? ' active' : ''}`}
              onMouseEnter={() => setActive(suggestions.length)}
              onClick={() => accept(trigger.query.trim())}
            >
              <FilePlus2 size={14} />
              <span className="wl-option-title">Create “{trigger.query.trim()}”</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}
