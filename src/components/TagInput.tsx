import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store/store';
import { collectTags, normalizeTag, tagSettingsOf, tagSuggestions } from '../lib/tags';

interface Props {
  /** Tags already applied to the target, so they aren't suggested again. */
  existing: string[];
  onCommit: (tag: string) => void;
  onCancel?: () => void;
  variant?: 'page' | 'tile';
}

/**
 * Tag entry with autocomplete over tags already in use or configured in groups.
 * Enter / comma commits the highlighted suggestion or the typed text; Escape cancels.
 */
export function TagInput({ existing, onCommit, onCancel, variant = 'page' }: Props) {
  const ws = useStore((s) => s.ws);
  const [draft, setDraft] = useState('');
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [drop, setDrop] = useState<{ left: number; top: number; minWidth: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLSpanElement>(null);

  const used = useMemo(() => collectTags(ws.pages), [ws.pages]);
  const settings = tagSettingsOf(ws.settings);
  const suggestions = useMemo(
    () => (dismissed ? [] : tagSuggestions(used, settings, existing, draft)),
    [used, settings, existing, draft, dismissed],
  );
  const showList = suggestions.length > 0;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // The list renders in a portal so a tile's overflow:hidden can't clip it; keep it anchored to the input.
  useLayoutEffect(() => {
    if (!showList) {
      setDrop(null);
      return;
    }
    const place = () => {
      const el = inputRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setDrop({ left: r.left, top: r.bottom + 3, minWidth: Math.max(r.width, 128) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [showList, draft]);

  const commit = (raw: string) => {
    const t = normalizeTag(raw);
    if (t) onCommit(t);
    setDraft('');
    setIndex(0);
    setDismissed(false);
  };

  const commitAndClose = (raw: string) => {
    commit(raw);
    onCancel?.();
  };

  return (
    <span className="tag-entry" ref={boxRef}>
      <input
        ref={inputRef}
        className={variant === 'tile' ? 'tile-tag-input' : 'tag-input'}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setIndex(0);
          setDismissed(false);
        }}
        onBlur={(e) => {
          // Ignore blurs that land on the suggestion list (rendered in a portal outside boxRef).
          if (e.relatedTarget instanceof Node) {
            if (boxRef.current?.contains(e.relatedTarget)) return;
            if ((e.relatedTarget as HTMLElement).closest?.('.tag-suggest')) return;
          }
          commitAndClose(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && suggestions.length) {
            e.preventDefault();
            setIndex((i) => (i + 1) % suggestions.length);
          } else if (e.key === 'ArrowUp' && suggestions.length) {
            e.preventDefault();
            setIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
          } else if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            const picked = e.key === 'Enter' ? suggestions[index] : undefined;
            commit(picked ?? draft);
            // Stay open after accepting a suggestion so several tags can be added in a row.
            if (picked) setDismissed(true);
          } else if (e.key === 'Tab' && suggestions[index]) {
            e.preventDefault();
            setDraft(suggestions[index]);
            setDismissed(true);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel?.();
          }
        }}
        placeholder="tag…"
        aria-label="Tag name"
        autoComplete="off"
        spellCheck={false}
      />
      {showList &&
        drop &&
        createPortal(
          <span className="tag-suggest" role="listbox" aria-label="Tag suggestions" style={{ left: drop.left, top: drop.top, minWidth: drop.minWidth }}>
            {suggestions.map((t, i) => (
              <button
                key={t}
                type="button"
                role="option"
                aria-selected={i === index}
                className={`tag-suggest-item${i === index ? ' active' : ''}`}
                onMouseEnter={() => setIndex(i)}
                // mousedown keeps focus in the input so blur doesn't commit the raw draft first.
                onMouseDown={(e) => {
                  e.preventDefault();
                  commit(t);
                }}
              >
                #{t}
              </button>
            ))}
          </span>,
          document.body,
        )}
    </span>
  );
}
