import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookA, Sparkles } from 'lucide-react';
import type { Folder, GlossaryScope, Page } from '../lib/types';
import { scopeKindLabel, scopeLabel } from '../lib/glossary';

export interface GlossaryHoverInfo {
  term: string;
  definition?: string;
  scope?: GlossaryScope;
  aiGenerated?: boolean;
}

interface Props {
  info: GlossaryHoverInfo | null;
  /** Element the card is anchored to (the hovered term). */
  anchor: HTMLElement | null;
  /** Folders/pages for human-readable scope labels. */
  folders: Folder[];
  pages?: Pick<Page, 'id' | 'title'>[];
  /** Called when the pointer enters the card (keeps it open while reading). */
  onEnter?: () => void;
  onLeave?: () => void;
}

const CARD_W = 300;
const GAP = 8;

/**
 * Styled hover card for glossary terms: a small glass card with the term, its
 * definition and where it applies. Portalled to <body> so it is never clipped
 * by a tile's overflow, and flipped above the term when there is no room below.
 */
export function GlossaryHoverCard({ info, anchor, folders, pages, onEnter, onLeave }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; placement: 'above' | 'below' } | null>(null);

  const place = useCallback(() => {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const card = ref.current;
    const h = card?.offsetHeight ?? 120;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - CARD_W / 2, vw - CARD_W - 8));
    const below = r.bottom + GAP;
    const above = r.top - GAP - h;
    const placement: 'above' | 'below' = below + h > vh - 8 && above > 8 ? 'above' : 'below';
    setPos({ left, top: placement === 'above' ? above : below, placement });
  }, [anchor]);

  useLayoutEffect(() => {
    if (!info || !anchor) {
      setPos(null);
      return;
    }
    place();
    // Re-measure once the card has rendered so the flip decision uses its real height.
    const id = requestAnimationFrame(place);
    return () => cancelAnimationFrame(id);
  }, [info, anchor, place]);

  useEffect(() => {
    if (!info) return;
    const onScroll = () => place();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [info, place]);

  if (!info || !anchor || !pos) return null;
  const scope = info.scope;
  return createPortal(
    <div
      ref={ref}
      className={`glossary-tip${pos.placement === 'above' ? ' above' : ''}`}
      style={{ left: pos.left, top: pos.top, width: CARD_W }}
      role="tooltip"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="glossary-tip-head">
        <span className="glossary-tip-icon">
          <BookA size={13} />
        </span>
        <span className="glossary-tip-term">{info.term}</span>
        {scope && (
          <span className={`glossary-scope-badge scope-${scope.kind}`} title={scopeLabel(scope, folders, pages)}>
            {scopeKindLabel(scope)}
          </span>
        )}
      </div>
      {info.definition ? (
        <div className="glossary-tip-def">{info.definition}</div>
      ) : (
        <div className="glossary-tip-def empty">No definition yet — click the term to open the glossary.</div>
      )}
      <div className="glossary-tip-foot">
        {info.aiGenerated && (
          <span className="glossary-tip-ai">
            <Sparkles size={11} /> AI-drafted
          </span>
        )}
        <span className="glossary-tip-hint">Click to open in the glossary</span>
      </div>
    </div>,
    document.body,
  );
}