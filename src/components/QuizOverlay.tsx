import { useEffect, useMemo } from 'react';
import { Brain, CheckCircle2, Eye, ListChecks, RotateCcw, X } from 'lucide-react';
import { useStore } from '../store/store';
import { MarkdownView } from '../lib/markdown';
import { previewIntervals, type Grade } from '../lib/srs';
import { normalizeTitle } from '../lib/wikilinks';
import { renderClozeAnswer, renderClozeQuestion } from '../lib/cloze';
import { findAttachment } from '../lib/attachments';
import { hiddenBoxes, isTargetBox, revealedBoxes } from '../lib/occlusion';
import { getStudySettings } from '../lib/srs';
import { getSettings } from '../store/store';

const GRADES: { grade: Grade; label: string; cls: string; key: string }[] = [
  { grade: 0, label: 'Again', cls: 'grade-again', key: '1' },
  { grade: 1, label: 'Hard', cls: 'grade-hard', key: '2' },
  { grade: 2, label: 'Good', cls: 'grade-good', key: '3' },
  { grade: 3, label: 'Easy', cls: 'grade-easy', key: '4' },
];

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** Unified review overlay: flashcards (basic, cloze, occlusion) and MCQs in one session. */
export function QuizOverlay() {
  const quiz = useStore((s) => s.quiz);
  const cards = useStore((s) => s.ws.cards);
  const questions = useStore((s) => s.ws.questions) ?? [];
  const pages = useStore((s) => s.ws.pages);
  const attachments = useStore((s) => s.ws.attachments);
  const revealCard = useStore((s) => s.revealQuizCard);
  const gradeCard = useStore((s) => s.gradeQuizCard);
  const toggleOption = useStore((s) => s.toggleOption);
  const submitAnswer = useStore((s) => s.submitAnswer);
  const nextQuizItem = useStore((s) => s.nextQuizItem);
  const endQuiz = useStore((s) => s.endQuiz);
  const openPage = useStore((s) => s.openPage);
  const openPageByTitle = useStore((s) => s.openPageByTitle);
  const item = quiz ? quiz.queue[quiz.index] : undefined;
  const card = item?.kind === 'card' ? cards.find((c) => c.id === item.id) : undefined;
  const question = item?.kind === 'mcq' ? questions.find((q) => q.id === item.id) : undefined;
  const pageId = card?.pageId ?? question?.pageId;
  const page = pageId ? pages.find((p) => p.id === pageId) : undefined;

  const study = getStudySettings(getSettings(useStore((s) => s.ws.settings)).study);
  const previews = useMemo(() => (card ? previewIntervals(card, Date.now(), study) : null), [card, study]);

  useEffect(() => {
    if (!quiz) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        endQuiz();
        return;
      }
      if (item?.kind === 'card') {
        if (!quiz.revealed) {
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
      } else if (item?.kind === 'mcq') {
        if (!quiz.submitted) {
          const n = Number(e.key);
          if (n >= 1 && n <= (question?.options.length ?? 0)) {
            e.preventDefault();
            toggleOption(n - 1);
          }
          if (e.key === 'Enter' && quiz.selected.length) {
            e.preventDefault();
            submitAnswer();
          }
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          nextQuizItem();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quiz, item, question, revealCard, gradeCard, toggleOption, submitAnswer, nextQuizItem, endQuiz]);

  if (!quiz) return null;

  const resolve = (title: string) => {
    const key = normalizeTitle(title);
    return pages.find((p) => normalizeTitle(p.title) === key)?.id ?? null;
  };
  const resolveAttachment = (path: string) => findAttachment(attachments, path);

  const total = quiz.queue.length;
  const progress = total ? Math.min(100, Math.round((quiz.index / total) * 100)) : 0;
  const done = quiz.index >= total || (!card && !question);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && endQuiz()}>
      <div className="review-modal quiz-modal" role="dialog" aria-label="Review session">
        <div className="review-head">
          {item?.kind === 'mcq' ? <ListChecks size={18} color="var(--amber)" /> : <Brain size={18} color="var(--accent)" />}
          <h2>{item?.kind === 'mcq' ? 'Multiple choice' : 'Flashcard review'}</h2>
          <span style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
            {quiz.label ?? (quiz.pageId ? 'This page' : 'All notes')} · item {Math.min(quiz.index + 1, total)} of {total}
          </span>
          <div className="spacer" />
          <button className="icon-btn" onClick={endQuiz} title="End session (Esc)">
            <X size={18} />
          </button>
        </div>
        <div className="review-progress">
          <div style={{ width: `${progress}%` }} />
        </div>

        {done ? (
          <div className="review-done">
            <CheckCircle2 size={44} color="var(--green)" />
            <h3>Session complete</h3>
            <p>
              You answered {quiz.answered} item{quiz.answered === 1 ? '' : 's'}
              {quiz.correct > 0 ? ` · ${quiz.correct} MCQ${quiz.correct === 1 ? '' : 's'} correct` : ''}
              {quiz.again > 0 ? ` · ${quiz.again} to revisit` : ' · no lapses'}.
            </p>
            <button className="btn btn-primary" onClick={endQuiz}>
              Back to notes
            </button>
          </div>
        ) : card ? (
          <>
            <div className="review-body">
              {page && (
                <div className="review-source">
                  <RotateCcw size={12} /> From{' '}
                  <button
                    onClick={() => {
                      endQuiz();
                      openPage(page.id);
                    }}
                  >
                    {page.title}
                  </button>
                  {card.kind === 'cloze' && <span className="quiz-kind-pill">Cloze</span>}
                  {card.kind === 'occlusion' && <span className="quiz-kind-pill">Image occlusion</span>}
                  {card.deck && <span className="quiz-kind-pill">{card.deck}</span>}
                </div>
              )}

              {card.kind === 'cloze' && card.clozeText ? (
                <>
                  <div className="review-front quiz-cloze">{renderClozeQuestion(card.clozeText, card.clozeIndex ?? 1)}</div>
                  {quiz.revealed && (
                    <>
                      <div className="review-divider" />
                      <div className="review-back">
                        <MarkdownView source={renderClozeAnswer(card.clozeText)} resolve={resolve} onWikiLink={(t, h) => { endQuiz(); openPageByTitle(t, h); }} />
                      </div>
                    </>
                  )}
                </>
              ) : card.kind === 'occlusion' && card.image ? (
                (() => {
                  const hidden = hiddenBoxes(card);
                  const revealed = revealedBoxes(card);
                  const targets = (card.occlusions ?? []).filter((o) => isTargetBox(card, o.id));
                  return (
                    <>
                      <div className="occlusion-stage">
                        <img src={resolveAttachment(card.image) ?? card.image} alt="Occlusion" draggable={false} />
                        {(card.occlusions ?? []).map((o) => {
                          const isHidden = hidden.includes(o.id);
                          const isRevealed = quiz.revealed && revealed.includes(o.id);
                          if (!isHidden && !isRevealed) return null;
                          return (
                            <div
                              key={o.id}
                              className={`occlusion-box${isRevealed ? ' revealed' : ''}${isTargetBox(card, o.id) ? ' target' : ''}`}
                              style={{ left: `${o.x}%`, top: `${o.y}%`, width: `${o.w}%`, height: `${o.h}%` }}
                            >
                              {isRevealed && <span>{o.label}</span>}
                            </div>
                          );
                        })}
                      </div>
                      {quiz.revealed && (
                        <div className="review-back" style={{ marginTop: 10 }}>
                          {targets.map((o) => o.label).filter(Boolean).join(' · ') || card.back}
                        </div>
                      )}
                    </>
                  );
                })()
              ) : (
                <>
                  <div className="review-front">{card.front}</div>
                  {quiz.revealed && (
                    <>
                      <div className="review-divider" />
                      <div className="review-back">
                        <MarkdownView source={card.back} resolve={resolve} onWikiLink={(t, h) => { endQuiz(); openPageByTitle(t, h); }} />
                      </div>
                    </>
                  )}
                </>
              )}
              {!quiz.revealed && <div className="review-reveal-hint">Think of the answer, then reveal it.</div>}
            </div>

            {quiz.revealed ? (
              <div className="review-actions">
                {GRADES.map((g, i) => (
                  <button key={g.grade} className={`grade-btn ${g.cls}`} onClick={() => gradeCard(g.grade)} title={`Press ${g.key}`}>
                    {g.label}
                    <small>{previews?.[i]}</small>
                  </button>
                ))}
              </div>
            ) : (
              <button
                className="review-reveal-btn"
                onClick={revealCard}
              >
                <Eye size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                Show answer <kbd>Space</kbd>
              </button>
            )}
          </>
        ) : question ? (
          <>
            <div className="review-body">
              {page && (
                <div className="review-source">
                  <RotateCcw size={12} /> From{' '}
                  <button
                    onClick={() => {
                      endQuiz();
                      openPage(page.id);
                    }}
                  >
                    {page.title}
                  </button>
                  {question.topic && <span className="quiz-kind-pill">{question.topic}</span>}
                  {question.correct.length > 1 && <span className="quiz-kind-pill">Select all that apply</span>}
                </div>
              )}
              <div className="mcq-stem">{question.stem}</div>
              <div className="mcq-options">
                {question.options.map((opt, i) => {
                  const chosen = quiz.selected.includes(i);
                  const isCorrect = question.correct.includes(i);
                  const cls = quiz.submitted ? (isCorrect ? ' correct' : chosen ? ' wrong' : '') : chosen ? ' chosen' : '';
                  return (
                    <button key={i} className={`mcq-option${cls}`} onClick={() => toggleOption(i)} disabled={quiz.submitted}>
                      <span className="mcq-letter">{LETTERS[i] ?? i + 1}</span>
                      <span className="mcq-option-text">{opt}</span>
                      {quiz.submitted && isCorrect && <CheckCircle2 size={16} className="mcq-mark" />}
                      {quiz.submitted && chosen && !isCorrect && <X size={16} className="mcq-mark" />}
                    </button>
                  );
                })}
              </div>
              {quiz.submitted && (
                <div className={`mcq-explanation${quiz.selected.length === question.correct.length && quiz.selected.every((i) => question.correct.includes(i)) ? ' correct' : ' wrong'}`}>
                  <div className="mcq-explanation-title">
                    {quiz.selected.length === question.correct.length && quiz.selected.every((i) => question.correct.includes(i)) ? 'Correct' : 'Incorrect'} — answer: {question.correct.map((i) => LETTERS[i] ?? i + 1).join(', ')}
                  </div>
                  {question.explanation && <MarkdownView source={question.explanation} resolve={resolve} onWikiLink={(t, h) => { endQuiz(); openPageByTitle(t, h); }} />}
                </div>
              )}
            </div>
            {quiz.submitted ? (
              <button className="review-reveal-btn" onClick={nextQuizItem}>
                Next <kbd>Enter</kbd>
              </button>
            ) : (
              <button className="review-reveal-btn" onClick={submitAnswer} disabled={quiz.selected.length === 0}>
                Submit answer <kbd>Enter</kbd>
              </button>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
