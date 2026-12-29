import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, FileCode2, ImagePlus, Network, PanelRight, Play, Star, Trash2, X, LayoutTemplate } from 'lucide-react';
import { getSettings, useStore } from '../store/store';
import type { Page } from '../lib/types';
import { isDue } from '../lib/srs';
import { FrontmatterEditor } from './FrontmatterEditor';
import { parseProperties } from '../lib/frontmatter';
import { findAttachment } from '../lib/attachments';
import { tagColor, tagSettingsOf, tagStyle } from '../lib/tags';
import { TagInput } from './TagInput';
import { usePlugins } from '../plugins/registry';

interface Props {
  page: Page;
}

export function TopBar({ page }: Props) {
  const ws = useStore((s) => s.ws);
  const plugins = usePlugins();
  const renamePage = useStore((s) => s.renamePage);
  const deletePage = useStore((s) => s.deletePage);
  const toggleStar = useStore((s) => s.toggleStar);
  const setPageTags = useStore((s) => s.setPageTags);
  const setGraphOpen = useStore((s) => s.setGraphOpen);
  const rightPanel = useStore((s) => s.rightPanel);
  const setRightPanel = useStore((s) => s.setRightPanel);
  const startQuiz = useStore((s) => s.startQuiz);
  const setPageFrontmatter = useStore((s) => s.setPageFrontmatter);
  const setPageBanner = useStore((s) => s.setPageBanner);
  const addAttachment = useStore((s) => s.addAttachment);
  const attachments = useStore((s) => s.ws.attachments);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const bannerSrc = page.banner ? (page.banner.startsWith('data:') ? page.banner : findAttachment(attachments, page.banner)) : undefined;

  const onBannerFile = async (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const path = await addAttachment(page.id, file);
      setPageBanner(page.id, path);
    } catch {
      // Ignore unreadable files.
    }
  };

  const [title, setTitle] = useState(page.title);
  const [tagDraft, setTagDraft] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [fmOpen, setFmOpen] = useState(false);
  const fmRef = useRef<HTMLDivElement>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [tplName, setTplName] = useState('');
  const tplRef = useRef<HTMLDivElement>(null);
  const savePageAsTemplate = useStore((s) => s.savePageAsTemplate);
  const pushToast = useStore((s) => s.pushToast);
  useEffect(() => {
    if (!tplOpen) return;
    const onDown = (e: MouseEvent) => {
      if (tplRef.current && !tplRef.current.contains(e.target as Node)) setTplOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [tplOpen]);

  useEffect(() => {
    setTitle(page.title);
    setConfirmDelete(false);
    setFmOpen(false);
  }, [page.id, page.title]);

  useEffect(() => {
    if (!fmOpen) return;
    const onDown = (e: MouseEvent) => {
      if (fmRef.current && !fmRef.current.contains(e.target as Node)) setFmOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [fmOpen]);

  const openFrontmatter = () => setFmOpen((o) => !o);

  // Keys already used anywhere in the workspace, offered as suggestions.
  const knownKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const p of ws.pages) {
      for (const prop of parseProperties(p.frontmatter)) keys.add(prop.key);
      for (const t of p.tiles) for (const prop of parseProperties(t.frontmatter)) keys.add(prop.key);
    }
    return [...keys];
  }, [ws.pages]);


  const folder = ws.folders.find((f) => f.id === page.folderId);
  const parent = folder?.parentId ? ws.folders.find((f) => f.id === folder.parentId) : null;
  const starred = ws.starred.includes(page.id);
  const pageCards = useMemo(() => ws.cards.filter((c) => c.pageId === page.id), [ws.cards, page.id]);
  const pageQuestions = useMemo(() => (ws.questions ?? []).filter((q) => q.pageId === page.id), [ws.questions, page.id]);
  const now = Date.now();
  const dueHere = pageCards.filter((c) => c.reps > 0 && isDue(c, now)).length + pageQuestions.filter((q) => q.reps > 0 && q.due <= now).length;
  const newHere = pageCards.filter((c) => c.reps === 0).length + pageQuestions.filter((q) => q.reps === 0).length;

  const commitTitle = () => {
    const clean = title.trim();
    if (clean && clean !== page.title) renamePage(page.id, clean);
    else setTitle(page.title);
  };

  const tagSettings = tagSettingsOf(getSettings(ws.settings));
  const removePageTag = (tag: string) => setPageTags(page.id, page.tags.filter((x) => x !== tag));

  return (
    <>
    {bannerSrc && (
      <div className="page-banner" style={{ backgroundImage: `url("${bannerSrc}")` }}>
        <div className="page-banner-actions">
          <button className="page-banner-btn" onClick={() => bannerInputRef.current?.click()} title="Change banner">
            <ImagePlus size={13} /> Change
          </button>
          <button className="page-banner-btn" onClick={() => setPageBanner(page.id, undefined)} title="Remove banner">
            <X size={13} /> Remove
          </button>
        </div>
      </div>
    )}
    <input
      ref={bannerInputRef}
      type="file"
      accept="image/*"
      style={{ display: 'none' }}
      onChange={(e) => {
        void onBannerFile(e.target.files?.[0]);
        e.target.value = '';
      }}
    />
    <header className="topbar">
      <div className="topbar-title-wrap">
        <div className="topbar-crumb">
          {parent && (
            <>
              {parent.name} <span>/</span>
            </>
          )}
          {folder ? folder.name : 'Unfiled'}
        </div>
        <input
          className="topbar-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              setTitle(page.title);
              (e.target as HTMLInputElement).blur();
            }
          }}
          aria-label="Page title"
          spellCheck={false}
        />
      </div>

      <div className="topbar-tags">
        {page.tags.map((t) => (
          <span key={t} className="tag tag-colored" style={tagStyle(tagColor(tagSettings, t))} title={tagSettings.notes[t] ? `#${t} — ${tagSettings.notes[t]}` : `#${t}`}>
            #{t}
            <button onClick={() => removePageTag(t)} title={`Remove tag ${t} from this page`}>
              <X size={11} />
            </button>
          </span>
        ))}
        {tagDraft !== null ? (
          <TagInput
            existing={page.tags}
            onCommit={(t) => {
              if (!page.tags.includes(t)) setPageTags(page.id, [...page.tags, t]);
            }}
            onCancel={() => setTagDraft(null)}
          />
        ) : (
          <button className="tag-add" onClick={() => setTagDraft('')}>
            + tag
          </button>
        )}
      </div>
      <div className="topbar-actions">
        {plugins.topBarActions.map((a) => (
          <button key={a.id} className="icon-btn plugin-topbar-btn" onClick={a.onClick} title={a.title ?? a.label} aria-label={a.label}>
            {a.icon ?? a.label}
          </button>
        ))}
        <button
          className={`icon-btn${page.banner ? ' active' : ''}`}
          onClick={() => bannerInputRef.current?.click()}
          title={page.banner ? 'Change header banner' : 'Add a header banner picture'}
          aria-label="Header banner"
        >
          <ImagePlus size={16} />
        </button>
        <div className="fm-anchor" ref={fmRef}>
          <button
            className={`icon-btn${fmOpen || page.frontmatter ? ' active' : ''}`}
            onClick={openFrontmatter}
            title={page.frontmatter ? 'Edit page frontmatter' : 'Add page frontmatter'}
            aria-label="Page frontmatter"
          >
            <FileCode2 size={16} />
          </button>
          {fmOpen && (
            <div className="fm-pop fm-pop-topbar">
              <div className="fm-pop-head">
                <FileCode2 size={13} />
                <span>Page properties</span>
                <button className="icon-btn" style={{ width: 22, height: 22, marginLeft: 'auto' }} onClick={() => setFmOpen(false)} title="Close">
                  <X size={13} />
                </button>
              </div>
              <FrontmatterEditor
                value={page.frontmatter}
                onChange={(raw) => setPageFrontmatter(page.id, raw)}
                knownKeys={knownKeys}
                onClose={() => setFmOpen(false)}
                autoFocus
              />
            </div>
          )}
        </div>
        <div className="fm-anchor" ref={tplRef}>
          <button
            className={`icon-btn${tplOpen ? ' active' : ''}`}
            onClick={() => {
              setTplOpen((o) => !o);
              setTplName(page.title);
            }}
            title="Save this page as a template"
            aria-label="Save as template"
            aria-expanded={tplOpen}
          >
            <LayoutTemplate size={16} />
          </button>
          {tplOpen && (
            <div className="fm-pop fm-pop-topbar tpl-save-pop">
              <div className="fm-pop-head">
                <LayoutTemplate size={13} />
                <span>Save as template</span>
                <button className="icon-btn" style={{ width: 22, height: 22, marginLeft: 'auto' }} onClick={() => setTplOpen(false)} title="Close">
                  <X size={13} />
                </button>
              </div>
              <div className="tpl-save-body">
                <div className="settings-hint">Saves this page’s tiles, tags and layout so you can start new pages from it.</div>
                <input
                  className="settings-input"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder="Template name"
                  aria-label="Template name"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const id = savePageAsTemplate(page.id, tplName);
                      if (id) {
                        pushToast(`Template “${tplName.trim() || page.title}” saved`);
                        setTplOpen(false);
                      }
                    }
                  }}
                />
                <div className="tpl-save-actions">
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setTplOpen(false)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={!tplName.trim()}
                    onClick={() => {
                      const id = savePageAsTemplate(page.id, tplName);
                      if (id) {
                        pushToast(`Template “${tplName.trim()}” saved`);
                        setTplOpen(false);
                      }
                    }}
                  >
                    Save template
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        <button className={`icon-btn${starred ? ' active' : ''}`} onClick={() => toggleStar(page.id)} title={starred ? 'Unstar page' : 'Star page'} style={starred ? { color: 'var(--amber)', background: 'var(--amber-soft)' } : undefined}>
          <Star size={16} fill={starred ? 'currentColor' : 'none'} />
        </button>
        <button
          className="btn btn-sm"
          onClick={() => startQuiz(page.id, 'all')}
          disabled={dueHere + newHere === 0}
          title={dueHere + newHere === 0 ? 'No cards or MCQs due on this page' : 'Review this page’s flashcards and MCQs'}
          style={{ marginLeft: 4 }}
        >
          <Play size={13} /> Review page {dueHere + newHere > 0 ? `(${dueHere + newHere})` : ''}
        </button>
        <button className="btn btn-sm" onClick={() => setGraphOpen(true)} title="Open the link graph">
          <Network size={14} /> Graph
        </button>
        <button className={`icon-btn${rightPanel ? ' active' : ''}`} onClick={() => setRightPanel(rightPanel ? null : 'links')} title="Toggle links & outline panel">
          <PanelRight size={16} />
        </button>
        <button className={`icon-btn${rightPanel === 'chat' ? ' active' : ''}`} onClick={() => setRightPanel(rightPanel === 'chat' ? null : 'chat')} title="AI chat assistant">
          <Bot size={16} />
        </button>
        {confirmDelete ? (
          <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', marginLeft: 4 }}>
            <button
              className="btn btn-sm btn-danger"
              onClick={() => {
                deletePage(page.id);
                setConfirmDelete(false);
              }}
            >
              Delete page
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
          </span>
        ) : (
          <button className="icon-btn" onClick={() => setConfirmDelete(true)} title="Delete page">
            <Trash2 size={16} />
          </button>
        )}
      </div>
    </header>
    </>
  );
}
