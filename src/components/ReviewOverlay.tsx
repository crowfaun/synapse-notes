import { useEffect, useMemo, useState } from 'react';
import { Brain, CheckCircle2, Eye, RotateCcw, X } from 'lucide-react';
import { useStore } from '../store/store';
import { MarkdownView } from '../lib/markdown';
import { previewIntervals, type Grade } from '../lib/srs';
import { normalizeTitle } from '../lib/wikilinks';

const GRADES: { grade: Grade; label: string; cls: string; key: string }[] = [
  { grade: 0, label: 'Again', cls: 'grade-again', key: '1' },
  { grade: 1, label: 'Hard', cls: 'grade-hard', key: '2' },
  { grade: 2, label: 'Good', cls: 'grade-good', key: '3' },
  { grade: 3, label: 'Easy', cls: 'grade-easy', key: '4' },
];

export function ReviewOverlay() {
  const review = useStore((s) => s.review);
  const cards = useStore((s) => s.ws.cards);
  const pages = useStore((s) => s.ws.pages);
  const revealCard = useStore((s) => s.revealCard);
  const gradeCard = useStore((s) => s.gradeCard);
  const endReview = useStore((s) => s.endReview);
  const openPage = useStore((s) => s.openPage);
  const openPageByTitle = useStore((s) => s.openPageByTitle);
  const [finished, setFinished] = useState(false);

  const card = review ? cards.find((c) => c.id === review.queue[review.index]) : undefined;
  const page = card ? pages.find((p) => p.id === card.pageId) : undefined;

  // Track completion for the summary screen.
  useEffect(() => {
    if (review && review.index >= review.queue.length) setFinished(true);
  }, [review]);

  useEffect(() => {
    if (!review) setFinished(false);
  }, [review]);

  const previews = useMemo(() => (card ? previewIntervals(card) : null), [card]);

  useEffect(() => {
    if (!review) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        endReview();
        return;
      }
      if (!review.revealed) {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          revealCard();
        }
        return;
      }
      const hit = GRADES.find((g) => g.key === e.key);
      if (hit) {
        e.preventDefault();
        gradeCard(hit.grade);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [review, revealCard, gradeCard, endReview]);

  if (!review) return null;

  const resolve = (title: string) => {
    const key = normalizeTitle(title);
    return pages.find((p) => normalizeTitle(p.title) === key)?.id ?? null;
  };

  const total = review.queue.length;
  const progress = total ? Math.min(100, Math.round((review.index / total) * 100)) : 0;

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && endReview()}>
      <div className="review-modal" role="dialog" aria-label="Flashcard review">
        <div className="review-head">
          <Brain size={18} color="var(--accent)" />
          <h2>Flashcard review</h2>
          <span style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
            {review.pageId ? 'This page' : 'All notes'} · card {Math.min(review.index + 1, total)} of {total}
          </span>
          <div className="spacer" />
          <button className="icon-btn" onClick={endReview} title="End review (Esc)">
            <X size={18} />
          </button>
        </div>
        <div className="review-progress">
          <div style={{ width: `${progress}%` }} />
        </div>

        {finished || !card ? (
          <div className="review-done">
            <CheckCircle2 size={44} color="var(--green)" />
            <h3>Session complete</h3>
            <p>
              You answered {review.answered} card{review.answered === 1 ? '' : 's'}
              {review.again > 0 ? ` · ${review.again} to revisit` : ' · no lapses'}.
            </p>
            <button className="btn btn-primary" onClick={endReview}>
              Back to notes
            </button>
          </div>
        ) : (
          <>
            <div className="review-body">
              {page && (
                <div className="review-source">
                  <RotateCcw size={12} /> From{' '}
                  <button
                    onClick={() => {
                      endReview();
                      openPage(page.id);
                    }}
                  >
                    {page.title}
                  </button>
                </div>
              )}
              <div className="review-front">{card.front}</div>
              {review.revealed ? (
                <>
                  <div className="review-divider" />
                  <div className="review-back">
                    <MarkdownView source={card.back} resolve={resolve} onWikiLink={(t, h) => { endReview(); openPageByTitle(t, h); }} />
                  </div>
                </>
              ) : (
                <div className="review-reveal-hint">Think of the answer, then reveal it.</div>
              )}
            </div>

            {review.revealed ? (
              <div className="review-actions">
                {GRADES.map((g, i) => (
                  <button key={g.grade} className={`grade-btn ${g.cls}`} onClick={() => gradeCard(g.grade)} title={`Press ${g.key}`}>
                    {g.label}
                    <small>{previews?.[i]}</small>
                  </button>
                ))}
              </div>
            ) : (
              <button className="review-reveal-btn" onClick={revealCard}>
                <Eye size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                Show answer <kbd>Space</kbd>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
