import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BookA, Bot, ChevronDown, ChevronLeft, ChevronRight, CornerDownRight, Hash, Link2, ListTree, NotebookPen, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { ChatPanel } from './ChatPanel';
import { getSettings, useStore } from '../store/store';
import type { Page } from '../lib/types';
import { backlinksFor, outgoingTitles, unlinkedMentions } from '../lib/graph';
import { normalizeTitle, resolveLink } from '../lib/wikilinks';
import { outlineGroups } from '../lib/outline';
import { MarkdownInline } from '../lib/markdown';
import { findAttachment } from '../lib/attachments';
import { usePlugins } from '../plugins/registry';
import { RIGHT_WIDTH_DEFAULT, RIGHT_WIDTH_MAX, RIGHT_WIDTH_MIN, clampSidebarWidth, getAppearance } from '../lib/themes';
import { scopeKindLabel, scopeLabel, termsForPage } from '../lib/glossary';
import { GlossaryTermModal } from './GlossaryForm';
import { ReferencesView } from './ReferencesView';
import { BookMarked, FileText } from 'lucide-react';
import { PdfSplitPane } from './PdfPanes';
import { PdfNotesPanel } from './PdfNotes';
import type { GlossaryTerm } from '../lib/types';

interface Props {
  page: Page;
}

export function RightPanel({ page }: Props) {
  const pages = useStore((s) => s.ws.pages);
  const attachments = useStore((s) => s.ws.attachments);
  const panel = useStore((s) => s.rightPanel);
  const setPanel = useStore((s) => s.setRightPanel);
  const pdfSplit = useStore((s) => s.pdfSplit);
  const closePdfSplit = useStore((s) => s.closePdfSplit);
  const pdfDockedRight = !!pdfSplit && pdfSplit.side === 'right';
  const pdfDocs = useStore((s) => s.ws.pdfs);
  const pdfDoc = pdfDockedRight ? pdfDocs?.find((d) => d.path === pdfSplit!.path) : undefined;
  const openPage = useStore((s) => s.openPage);
  const openPageByTitle = useStore((s) => s.openPageByTitle);
  const setPendingHeading = useStore((s) => s.setPendingHeading);
  const setPendingTile = useStore((s) => s.setPendingTile);
  const plugins = usePlugins();
  const pushToast = useStore((s) => s.pushToast);
  const [showMentions, setShowMentions] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [glEditing, setGlEditing] = useState<GlossaryTerm | null>(null);
  // Horizontal overflow state of the tab strip, so the ‹ › buttons only show when needed.
  const tabsRef = useRef<HTMLDivElement>(null);
  const [tabScroll, setTabScroll] = useState({ left: false, right: false });
  const updateTabScroll = useCallback(() => {
    const el = tabsRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const left = el.scrollLeft > 1;
    const right = max > 1 && el.scrollLeft < max - 1;
    setTabScroll((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);
  useEffect(() => {
    const el = tabsRef.current;
    if (!el) return;
    updateTabScroll();
    el.addEventListener('scroll', updateTabScroll, { passive: true });
    const ro = new ResizeObserver(updateTabScroll);
    ro.observe(el);
    // Tab labels/counts can change width without the strip itself resizing.
    const mo = new MutationObserver(updateTabScroll);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      el.removeEventListener('scroll', updateTabScroll);
      ro.disconnect();
      mo.disconnect();
    };
  }, [updateTabScroll]);
  const scrollTabs = (dir: -1 | 1) => {
    const el = tabsRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(80, Math.round(el.clientWidth * 0.6)), behavior: 'smooth' });
  };
  // Keep the active tab in view when the panel is switched from elsewhere (e.g. clicking a glossary term).
  useEffect(() => {
    const el = tabsRef.current?.querySelector<HTMLElement>('.right-tab.active');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [panel]);
  const [glAdding, setGlAdding] = useState(false);
  const [glExpanded, setGlExpanded] = useState<string | null>(null);
  const addGlossaryTerm = useStore((s) => s.addGlossaryTerm);
  const updateGlossaryTerm = useStore((s) => s.updateGlossaryTerm);
  const deleteGlossaryTerm = useStore((s) => s.deleteGlossaryTerm);
  const openStudy = useStore((s) => s.openStudy);
  const setGlossaryEditingId = useStore((s) => s.setGlossaryEditingId);
  const ws = useStore((s) => s.ws);
  const updateSettings = useStore((s) => s.updateSettings);
  const appearance = getAppearance(getSettings(ws.settings).appearance);
  const rightWidth = clampSidebarWidth(appearance.rightWidth, RIGHT_WIDTH_MIN, RIGHT_WIDTH_MAX, RIGHT_WIDTH_DEFAULT);
  const [resizing, setResizing] = useState(false);
  const resizeRef = useRef<{ startX: number; startW: number } | null>(null);
  const lastResizeDown = useRef<{ t: number; x: number; y: number } | null>(null);

  const beginResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // Double-click the handle to reset to the default width. Pointer events
    // don't carry a click count, so detect the second press ourselves.
    const now = Date.now();
    const last = lastResizeDown.current;
    lastResizeDown.current = { t: now, x: e.clientX, y: e.clientY };
    if (last && now - last.t < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 6) {
      lastResizeDown.current = null;
      updateSettings({ appearance: { ...appearance, rightWidth: undefined } });
      return;
    }
    resizeRef.current = { startX: e.clientX, startW: rightWidth };
    setResizing(true);
    document.body.classList.add('resizing-sidebar');
    const onMove = (ev: PointerEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      // The right panel grows as the pointer moves left.
      const next = clampSidebarWidth(r.startW - (ev.clientX - r.startX), RIGHT_WIDTH_MIN, RIGHT_WIDTH_MAX, RIGHT_WIDTH_DEFAULT);
      document.documentElement.style.setProperty('--right-panel-w', `${next}px`);
    };
    const onUp = (ev: PointerEvent) => {
      const r = resizeRef.current;
      resizeRef.current = null;
      setResizing(false);
      document.body.classList.remove('resizing-sidebar');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!r) return;
      const next = clampSidebarWidth(r.startW - (ev.clientX - r.startX), RIGHT_WIDTH_MIN, RIGHT_WIDTH_MAX, RIGHT_WIDTH_DEFAULT);
      if (next !== r.startW) updateSettings({ appearance: { ...appearance, rightWidth: next } });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const backlinks = useMemo(() => backlinksFor(page.id, pages), [page.id, pages]);
  const outgoing = useMemo(() => outgoingTitles(page), [page]);
  const mentions = useMemo(() => unlinkedMentions(page.id, pages), [page.id, pages]);
  const groups = useMemo(() => outlineGroups(page), [page]);
  const pageTerms = useMemo(() => termsForPage(ws.glossary, page, ws.folders), [ws.glossary, page, ws.folders]);

  // The PDF tab only exists while a PDF is docked on the right; never render an empty panel for it.
  if (!panel || (panel === 'pdf' && !pdfDockedRight)) return null;

  // Backlink snippets are rendered as inline markdown so links, emphasis and
  // highlights read the same as in the note itself.
  const resolve = (title: string) => {
    const key = normalizeTitle(title);
    return pages.find((p) => normalizeTitle(p.title) === key)?.id ?? null;
  };
  const resolveAttachment = (path: string) => findAttachment(attachments, path);
  const openWikiLink = (title: string, heading?: string, _resolved?: boolean, tile?: string) => openPageByTitle(title, heading, tile);

  const jumpToHeading = (heading: string, tileId: string) => {
    // Flash the tile the heading lives in, then scroll to the heading itself.
    setPendingTile({ pageId: page.id, tileId, nonce: Date.now() });
    setPendingHeading({ pageId: page.id, heading, nonce: Date.now() });
  };

  const toggleGroup = (tileId: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(tileId)) next.delete(tileId);
      else next.add(tileId);
      return next;
    });

  return (
    <aside className="right-panel">
      <div
        className={`sidebar-resize right${resizing ? ' dragging' : ''}`}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize right sidebar"
        aria-valuemin={RIGHT_WIDTH_MIN}
        aria-valuemax={RIGHT_WIDTH_MAX}
        aria-valuenow={rightWidth}
        title="Drag to resize sidebar"
        onPointerDown={beginResize}
      />
      <div className="right-panel-head">
        {tabScroll.left && (
          <button type="button" className="right-tabs-nav" onClick={() => scrollTabs(-1)} title="Scroll tabs left" aria-label="Scroll tabs left">
            <ChevronLeft size={15} />
          </button>
        )}
        <div className="right-tabs" role="tablist" aria-label="Right sidebar views" ref={tabsRef}>
          <button type="button" role="tab" aria-selected={panel === 'links'} className={`right-tab${panel === 'links' ? ' active' : ''}`} onClick={() => setPanel('links')} title={`Links · ${backlinks.length} backlink${backlinks.length === 1 ? '' : 's'}`}>
            <Link2 size={14} /> <span className="right-tab-label">Links</span> <span className="count">{backlinks.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={panel === 'outline'} className={`right-tab${panel === 'outline' ? ' active' : ''}`} onClick={() => setPanel('outline')} title="Outline of this page">
            <ListTree size={14} /> <span className="right-tab-label">Outline</span>
          </button>
          <button type="button" role="tab" aria-selected={panel === 'glossary'} className={`right-tab${panel === 'glossary' ? ' active' : ''}`} onClick={() => setPanel('glossary')} title={`Glossary · ${pageTerms.length} term${pageTerms.length === 1 ? '' : 's'} on this page`}>
            <BookA size={14} /> <span className="right-tab-label">Glossary</span> <span className="count">{pageTerms.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={panel === 'references'} className={`right-tab${panel === 'references' ? ' active' : ''}`} onClick={() => setPanel('references')} title={`References · ${ws.references?.length ?? 0} in library`}>
            <BookMarked size={14} /> <span className="right-tab-label">Citations</span> <span className="count">{ws.references?.length ?? 0}</span>
          </button>
          <button type="button" role="tab" aria-selected={panel === 'chat'} className={`right-tab${panel === 'chat' ? ' active' : ''}`} onClick={() => setPanel('chat')} title="AI chat assistant">
            <Bot size={14} /> <span className="right-tab-label">AI</span>
          </button>
          <button type="button" role="tab" aria-selected={panel === 'pdfnotes'} className={`right-tab${panel === 'pdfnotes' ? ' active' : ''}`} onClick={() => setPanel('pdfnotes')} title={`PDF notes · ${ws.pdfNotes?.length ?? 0} summary note${(ws.pdfNotes?.length ?? 0) === 1 ? '' : 's'} written while reading`}>
            <NotebookPen size={14} /> <span className="right-tab-label">Notes</span> <span className="count">{ws.pdfNotes?.length ?? 0}</span>
          </button>
          {pdfDockedRight && (
            <button type="button" role="tab" aria-selected={panel === 'pdf'} className={`right-tab${panel === 'pdf' ? ' active' : ''}`} onClick={() => setPanel('pdf')} title={`PDF · ${pdfDoc?.title || pdfDoc?.name || pdfSplit?.path.split('/').pop() || 'reader'}`}>
              <FileText size={14} /> <span className="right-tab-label">PDF</span>
            </button>
          )}
          {plugins.panels.map((pp) => (
            <button key={pp.id} type="button" role="tab" aria-selected={panel === `plugin:${pp.id}`} className={`right-tab${panel === `plugin:${pp.id}` ? ' active' : ''}`} onClick={() => setPanel(`plugin:${pp.id}`)} title={pp.label}>
              {pp.icon} <span className="right-tab-label">{pp.label}</span>
            </button>
          ))}
        </div>
        {tabScroll.right && (
          <button type="button" className="right-tabs-nav" onClick={() => scrollTabs(1)} title="Scroll tabs right" aria-label="Scroll tabs right">
            <ChevronRight size={15} />
          </button>
        )}
        <button className="icon-btn right-panel-close" onClick={() => setPanel(null)} title="Close panel" aria-label="Close panel">
          <X size={15} />
        </button>
      </div>

      {panel === 'chat' ? (
        <ChatPanel />
      ) : panel === 'pdfnotes' ? (
        <div className="right-panel-body pdf-notes-panel-body">
          <PdfNotesPanel path={pdfSplit?.path ?? ''} page={pdfSplit?.page ?? 1} variant="panel" />
        </div>
      ) : panel === 'pdf' && pdfDockedRight && pdfSplit ? (
        <PdfSplitPane split={pdfSplit} onClose={closePdfSplit} />
      ) : panel === 'references' ? (
        <ReferencesView compact pageId={page.id} />
      ) : panel.startsWith('plugin:') ? (
        <div className="right-panel-body plugin-panel-body">
          {(() => {
            const pp = plugins.panels.find((x) => `plugin:${x.id}` === panel);
            if (!pp) return <div className="panel-empty">This plugin panel is no longer available. It may have been disabled.</div>;
            return pp.render({ page, openPage, openPageByTitle, toast: pushToast });
          })()}
        </div>
      ) : (
      <div className="right-panel-body">
        {panel === 'links' && (
          <>
            <div className="panel-section-title">Backlinks · {backlinks.length}</div>
            {backlinks.length === 0 && <div className="panel-empty">No other page links here yet. Type [[{page.title}]] in another note to create a backlink.</div>}
            {backlinks.map((b) => {
              const source = pages.find((p) => p.id === b.pageId);
              if (!source) return null;
              return (
                <div key={b.pageId} className="backlink-card" onClick={() => openPage(b.pageId)}>
                  <div className="backlink-title">
                    <CornerDownRight size={13} /> {source.title}
                  </div>
                  <div className="backlink-snippet">
                    <MarkdownInline source={b.snippet} resolve={resolve} onWikiLink={openWikiLink} resolveAttachment={resolveAttachment} />
                  </div>
                </div>
              );
            })}

            <div className="panel-section-title">Outgoing links · {outgoing.length}</div>
            {outgoing.length === 0 && <div className="panel-empty">No outgoing links. Use [[double brackets]] to connect pages.</div>}
            <div>
              {outgoing.map((title) => {
                const resolved = resolveLink({ page: title }, pages) !== null;
                return (
                  <button key={title} className={`outgoing-chip${resolved ? '' : ' missing'}`} onClick={() => openPageByTitle(title)} title={resolved ? `Open ${title}` : `Create ${title}`}>
                    {resolved ? <ArrowUpRight size={12} /> : <Plus size={12} />}
                    {title}
                  </button>
                );
              })}
            </div>

            {mentions.length > 0 && (
              <>
                <div className="panel-section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Unlinked mentions · {mentions.length}</span>
                  <button className="btn btn-sm btn-ghost" onClick={() => setShowMentions((v) => !v)}>
                    {showMentions ? 'Hide' : 'Show'}
                  </button>
                </div>
                {showMentions &&
                  mentions.map((m) => {
                    const source = pages.find((p) => p.id === m.pageId);
                    if (!source) return null;
                    return (
                      <div key={m.pageId} className="mention-card">
                        <div className="backlink-title" style={{ cursor: 'pointer' }} onClick={() => openPage(m.pageId)}>
                          <Sparkles size={13} /> {source.title}
                        </div>
                        <div>{m.snippet}</div>
                      </div>
                    );
                  })}
              </>
            )}
          </>
        )}

        {panel === 'glossary' && (
          <>
            <div className="panel-section-title glossary-panel-head">
              <span>On this page · {pageTerms.length}</span>
              <button className="btn btn-sm btn-ghost" onClick={() => setGlAdding(true)} title="Add a glossary term">
                <Plus size={12} /> Add
              </button>
            </div>
            {pageTerms.length === 0 && (
              <div className="panel-empty">
                No glossary terms on this page yet. Select text in a note and click the <BookA size={12} /> glossary button in the editing bar, or add one here.
              </div>
            )}
            {pageTerms.map((t) => {
              const open = glExpanded === t.id;
              return (
                <div key={t.id} className={`glossary-card${open ? ' open' : ''}`}>
                  <button type="button" className="glossary-card-head" onClick={() => setGlExpanded(open ? null : t.id)} aria-expanded={open} title={open ? 'Collapse definition' : 'Show definition'}>
                    <span className="glossary-card-term">{t.term}</span>
                    <span className={`glossary-scope-badge scope-${t.scope.kind}`} title={scopeLabel(t.scope, ws.folders, ws.pages)}>
                      {scopeKindLabel(t.scope)}
                    </span>
                  </button>
                  {open ? (
                    <>
                      <div className="glossary-card-def">{t.definition || <em className="glossary-no-def">No definition yet.</em>}</div>
                      {t.aliases?.length ? <div className="glossary-card-aliases">Also: {t.aliases.join(', ')}</div> : null}
                      <div className="glossary-card-actions">
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setGlossaryEditingId(t.id); setGlEditing(t); }}>
                          <Pencil size={11} /> Edit
                        </button>
                        <button type="button" className="btn btn-sm btn-ghost glossary-del" onClick={() => deleteGlossaryTerm(t.id)} title="Delete this term">
                          <Trash2 size={11} /> Delete
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="glossary-card-preview">{t.definition || 'No definition yet.'}</div>
                  )}
                </div>
              );
            })}
            <button type="button" className="btn btn-sm btn-block glossary-open-all" onClick={() => openStudy('glossary')}>
              <BookA size={13} /> Open full glossary
            </button>
            {glAdding && (
              <GlossaryTermModal
                title="Add glossary term"
                sourcePageId={page.id}
                pageTitle={page.title}
                onClose={() => setGlAdding(false)}
                onSave={(input) => {
                  addGlossaryTerm(input);
                  setGlAdding(false);
                  pushToast(`Glossary term “${input.term}” added`);
                }}
              />
            )}
            {glEditing && (
              <GlossaryTermModal
                title="Edit glossary term"
                initialTerm={glEditing.term}
                initialDefinition={glEditing.definition}
                initialScope={glEditing.scope}
                initialAliases={glEditing.aliases}
                sourcePageId={glEditing.sourcePageId ?? page.id}
                pageTitle={page.title}
                saveLabel="Save changes"
                onClose={() => { setGlEditing(null); setGlossaryEditingId(null); }}
                onSave={(input) => {
                  updateGlossaryTerm(glEditing.id, { term: input.term, definition: input.definition, scope: input.scope, aliases: input.aliases, aiGenerated: input.aiGenerated });
                  setGlEditing(null);
                  setGlossaryEditingId(null);
                  pushToast(`Glossary term “${input.term}” updated`);
                }}
              />
            )}
          </>
        )}

        {panel === 'outline' && (
          <>
            <div className="panel-section-title">On this page</div>
            {groups.length === 0 && <div className="panel-empty">Headings from your notes will appear here. Start lines with # or ##.</div>}
            {groups.map((g) => {
              const collapsed = collapsedGroups.has(g.tileId);
              return (
                <div key={g.tileId} className="outline-group">
                  <button
                    type="button"
                    className="outline-group-head"
                    onClick={() => toggleGroup(g.tileId)}
                    aria-expanded={!collapsed}
                    title={collapsed ? `Expand ${g.label}` : `Collapse ${g.label}`}
                  >
                    {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    <span className="outline-group-label">{g.label}</span>
                    <span className="outline-group-count">{g.headings.length}</span>
                  </button>
                  {!collapsed &&
                    g.headings.map((h, i) => (
                      <button key={i} className={`outline-item lvl-${h.level}`} onClick={() => jumpToHeading(h.text, g.tileId)}>
                        <Hash size={12} className="hash" /> {h.text}
                      </button>
                    ))}
                </div>
              );
            })}
          </>
        )}
      </div>
      )}
    </aside>
  );
}

export { normalizeTitle };
