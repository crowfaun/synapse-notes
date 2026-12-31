import React, { useEffect, useMemo, useState } from 'react';
import { BookA, BookMarked, Brain, ChevronDown, ChevronRight, Clock, Folder as FolderIcon, FolderOpen, Layers, ListChecks, Play, Shuffle, Sparkles, X } from 'lucide-react';
import { GlossaryView } from './GlossaryView';
import { ReferencesView } from './ReferencesView';
import { StudyStats } from './StudyStats';
import { useStore, getSettings } from '../store/store';
import { buildStudyTree, pageIdsInFolder, type FolderDeck, type PageDeck } from '../lib/study';
import { describeInterval, getStudySettings } from '../lib/srs';
import { getCitationStyle } from '../lib/citationStyles';
import type { Flashcard } from '../lib/types';

interface Props {
  onClose: () => void;
}

/** Full-page study dashboard: flashcard stacks by folder → subfolder → page. */
export function StudyView({ onClose }: Props) {
  const ws = useStore((s) => s.ws);
  const startQuiz = useStore((s) => s.startQuiz);
  const openPage = useStore((s) => s.openPage);
  const tab = useStore((s) => s.studyTab);
  const setTab = useStore((s) => s.setStudyTab);
  const glossaryCount = ws.glossary?.length ?? 0;
  const referenceCount = ws.references?.length ?? 0;
  const settings = getSettings(ws.settings);
  const study = getStudySettings(settings.study);
  const now = Date.now();
  const tree = useMemo(() => buildStudyTree(ws.folders, ws.pages, ws.cards, ws.questions ?? [], now), [ws.folders, ws.pages, ws.cards, ws.questions, now]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [cram, setCram] = useState(false);

  // Escape closes the overlay, unless a modal or popover inside it is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.glossary-modal-backdrop')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const studySet = (pageIds: string[] | undefined, label: string, includeMcqs = true) => {
    startQuiz(null, includeMcqs ? 'all' : 'cards', { pageIds, cram, label });
    onClose();
  };

  const renderPage = (pd: PageDeck) => {
    const hasCards = pd.cards.length > 0;
    const hasQs = pd.questions.length > 0;
    if (!hasCards && !hasQs) return null;
    const dueCount = pd.due + (study.includeMcqs ? pd.questions.filter((q) => q.reps > 0 && q.due <= now).length : 0);
    const newCount = pd.new + (study.includeMcqs ? pd.questions.filter((q) => q.reps === 0).length : 0);
    const available = cram ? pd.total + pd.questions.length : dueCount + Math.min(newCount, study.newPerDay);
    return (
      <div key={pd.page.id} className="study-page-row">
        <button className="study-page-name" onClick={() => openPage(pd.page.id)} title={`Open ${pd.page.title}`}>
          <Layers size={13} />
          <span>{pd.page.title}</span>
        </button>
        <div className="study-pills">
          {pd.due > 0 && <span className="study-pill due">{pd.due} due</span>}
          {pd.new > 0 && <span className="study-pill new">{pd.new} new</span>}
          {pd.learning > 0 && <span className="study-pill">{pd.learning} learning</span>}
          {hasQs && (
            <span className="study-pill mcq">
              <ListChecks size={10} /> {pd.questions.length} MCQ
            </span>
          )}
        </div>
        <button className="btn btn-sm study-study-btn" disabled={available === 0} onClick={() => studySet([pd.page.id], pd.page.title)} title={available === 0 ? 'Nothing due on this page' : `Study ${pd.page.title}`}>
          <Play size={12} /> Study {available > 0 ? `(${available})` : ''}
        </button>
      </div>
    );
  };

  const renderFolder = (fd: FolderDeck, depth: number): React.ReactNode => {
    const isCollapsed = collapsed.has(fd.folder.id);
    const pageIds = pageIdsInFolder(ws.folders, ws.pages, fd.folder.id);
    const available = cram ? fd.total : fd.due + Math.min(fd.new, study.newPerDay);
    const hasContent = fd.total > 0 || fd.children.some((c) => c.total > 0);
    return (
      <div key={fd.folder.id} className="study-folder" style={{ marginLeft: depth * 16 }}>
        <div className="study-folder-head">
          <button className="study-folder-toggle" onClick={() => toggle(fd.folder.id)} aria-expanded={!isCollapsed} title={isCollapsed ? 'Expand' : 'Collapse'}>
            {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          </button>
          <span className="study-folder-icon">{isCollapsed ? <FolderIcon size={15} /> : <FolderOpen size={15} />}</span>
          <span className="study-folder-name">{fd.folder.name}</span>
          <div className="study-pills">
            {fd.due > 0 && <span className="study-pill due">{fd.due} due</span>}
            {fd.new > 0 && <span className="study-pill new">{fd.new} new</span>}
            {fd.total > 0 && <span className="study-pill">{fd.total} cards</span>}
          </div>
          <button className="btn btn-sm study-study-btn" disabled={available === 0} onClick={() => studySet(pageIds, fd.folder.name)} title={available === 0 ? 'Nothing due in this folder' : `Study ${fd.folder.name}`}>
            <Play size={12} /> Study {available > 0 ? `(${available})` : ''}
          </button>
        </div>
        {!isCollapsed && (
          <div className="study-folder-body">
            {fd.ownPages.map(renderPage)}
            {fd.children.map((c) => renderFolder(c, depth + 1))}
            {!hasContent && fd.children.length === 0 && <div className="study-empty-folder">No flashcards in this folder yet.</div>}
          </div>
        )}
      </div>
    );
  };

  const totalAvailable = cram ? tree.totals.total : tree.totals.due + Math.min(tree.totals.new, study.newPerDay);
  const recentCards = useMemo(() => {
    return [...ws.cards]
      .filter((c) => c.reps > 0)
      .sort((a, b) => b.due - a.due)
      .slice(0, 6);
  }, [ws.cards]);

  return (
    <div className="study-view" role="dialog" aria-label="Study dashboard">
      <div className="study-head">
        <Brain size={20} color="var(--accent)" />
        <div>
          <h2>Study</h2>
          <div className="study-sub">
            {tab === 'glossary'
              ? `${glossaryCount} glossary term${glossaryCount === 1 ? '' : 's'}`
              : tab === 'references'
                ? `${referenceCount} reference${referenceCount === 1 ? '' : 's'} · ${getCitationStyle(getSettings(ws.settings).citations?.style).name}`
                : `${ws.cards.length} flashcard${ws.cards.length === 1 ? '' : 's'} · ${(ws.questions ?? []).length} MCQ${(ws.questions ?? []).length === 1 ? '' : 's'} · ${tree.totals.due} due · ${tree.totals.new} new`}
          </div>
        </div>
        <div className="study-tabs" role="tablist" aria-label="Study sections">
          <button type="button" role="tab" aria-selected={tab === 'study'} className={`study-tab${tab === 'study' ? ' active' : ''}`} onClick={() => setTab('study')}>
            <Layers size={14} /> Flashcards &amp; quizzes
          </button>
          <button type="button" role="tab" aria-selected={tab === 'glossary'} className={`study-tab${tab === 'glossary' ? ' active' : ''}`} onClick={() => setTab('glossary')}>
            <BookA size={14} /> Glossary <span className="study-tab-count">{glossaryCount}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'references'} className={`study-tab${tab === 'references' ? ' active' : ''}`} onClick={() => setTab('references')}>
            <BookMarked size={14} /> References <span className="study-tab-count">{referenceCount}</span>
          </button>
        </div>
        <div className="spacer" />
        {tab === 'study' && (
          <>
            <label className={`study-cram${cram ? ' active' : ''}`} title="Study every card in the set, ignoring due dates">
              <input type="checkbox" checked={cram} onChange={(e) => setCram(e.target.checked)} />
              <Shuffle size={13} /> Cram all
            </label>
            <button className="btn btn-sm btn-primary" disabled={totalAvailable === 0} onClick={() => studySet(undefined, 'All notes')} title="Study everything that is due">
              <Play size={13} /> Study all {totalAvailable > 0 ? `(${totalAvailable})` : ''}
            </button>
          </>
        )}
        <button className="icon-btn" onClick={onClose} title="Close study view (Esc)" aria-label="Close study view">
          <X size={18} />
        </button>
      </div>

      {tab === 'glossary' ? (
        <GlossaryView />
      ) : tab === 'references' ? (
        <ReferencesView />
      ) : (
      <div className="study-body">
        <div className="study-tree">
          {tree.folders.length === 0 && tree.rootPages.length === 0 && (
            <div className="study-empty">
              <Sparkles size={22} />
              <p>No flashcards yet. Add cards in a Flashcards tile, or generate some from a note with AI.</p>
            </div>
          )}
          {tree.rootPages.length > 0 && (
            <div className="study-folder">
              <div className="study-folder-head">
                <span className="study-folder-toggle" />
                <span className="study-folder-icon">
                  <FolderOpen size={15} />
                </span>
                <span className="study-folder-name">Unfiled</span>
                <div className="study-pills">
                  {tree.rootPages.reduce((n, p) => n + p.due, 0) > 0 && <span className="study-pill due">{tree.rootPages.reduce((n, p) => n + p.due, 0)} due</span>}
                  {tree.rootPages.reduce((n, p) => n + p.new, 0) > 0 && <span className="study-pill new">{tree.rootPages.reduce((n, p) => n + p.new, 0)} new</span>}
                </div>
              </div>
              <div className="study-folder-body">{tree.rootPages.map(renderPage)}</div>
            </div>
          )}
          {tree.folders.map((fd) => renderFolder(fd, 0))}
        </div>

        <aside className="study-side">
          <div className="study-side-card">
            <div className="study-side-title">Today</div>
            <div className="study-stat-row">
              <span>Due reviews</span>
              <strong>{tree.totals.due}</strong>
            </div>
            <div className="study-stat-row">
              <span>New cards</span>
              <strong>{tree.totals.new}</strong>
            </div>
            <div className="study-stat-row">
              <span>New per day</span>
              <strong>{study.newPerDay}</strong>
            </div>
            <div className="study-stat-row">
              <span>Reviews per day</span>
              <strong>{study.reviewsPerDay > 0 ? study.reviewsPerDay : '∞'}</strong>
            </div>
            <div className="study-stat-row">
              <span>Again returns in</span>
              <strong>{study.againMinutes} min</strong>
            </div>
          </div>
          <StudyStats />
          {recentCards.length > 0 && (
            <div className="study-side-card">
              <div className="study-side-title">Upcoming reviews</div>
              {recentCards.map((c: Flashcard) => {
                const page = ws.pages.find((p) => p.id === c.pageId);
                const days = Math.max(1, Math.ceil((c.due - now) / 86400000));
                return (
                  <div key={c.id} className="study-upcoming">
                    <Clock size={11} />
                    <span className="study-upcoming-title">{c.front || c.back || 'Card'}</span>
                    <span className="study-upcoming-when">{describeInterval(days)}</span>
                    {page && <span className="study-upcoming-page">{page.title}</span>}
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>
      )}
    </div>
  );
}
