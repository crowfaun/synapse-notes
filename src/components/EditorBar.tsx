import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Superscript,
  Subscript,
  Highlighter,
  Palette,
  Heading1,
  Heading2,
  Heading3,
  MessageSquareQuote,
  Table2,
  ListChecks,
  Layers,
  Paperclip,
  FileCode2,
  Plus,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  BookA,
  BookMarked,
  Columns2,
  Braces,
  Search,
} from 'lucide-react';
import { searchReferences } from '../lib/citations';
import { formatOne } from '../lib/citations';
import { plainCitation } from '../lib/citationStyles';
import { useStore, getSettings } from '../store/store';
import { isImagePath } from '../lib/attachments';
import { allCallouts } from '../lib/callouts';
import { BLOCK_ALIGNS, stripAlignDirective, toggleAlignAtPos, type BlockAlign } from '../lib/align';
import { GlossaryForm } from './GlossaryForm';
import { normalizeTerm } from '../lib/glossary';
import { splitColumnsAt } from '../lib/columns';
import { nextClozeToken } from '../lib/cloze';

interface Props {
  value: string;
  onChange: (v: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  pageId: string;
  onOpenFrontmatter: () => void;
  /** Called after a block alignment is applied so the editor can restore the caret. */
  onAlignApplied?: (caret: number) => void;
}

const TEXT_COLORS = ['#1c2033', '#d1436a', '#c47a12', '#0f9d8f', '#5b5bd6', '#8b4fd8'];

const ALIGN_ICONS: Record<BlockAlign, React.ReactNode> = {
  left: <AlignLeft size={14} />,
  center: <AlignCenter size={14} />,
  right: <AlignRight size={14} />,
  justify: <AlignJustify size={14} />,
};

const ALIGN_LABELS: Record<BlockAlign, string> = {
  left: 'Align this block left',
  center: 'Align this block centre',
  right: 'Align this block right',
  justify: 'Justify this block',
};

type Pop = 'highlight' | 'color' | 'callout' | 'table' | 'flashcard' | 'align' | 'glossary' | 'cite' | null;

/** Slot at the top of the canvas where the active tile's editing bar is rendered. */
export const EditorBarSlotContext = createContext<HTMLElement | null>(null);

/** Renders the editing bar into the canvas-level slot so it never eats space inside a tile. */
export function EditorBarPortal(props: Props) {
  const slot = useContext(EditorBarSlotContext);
  if (!slot) return null;
  return createPortal(<EditorBar {...props} />, slot);
}

/** Fixed-position popover anchored under a button so it isn't clipped by the tile. */
function Popover({ anchor, onClose, children, width = 236, className = '' }: { anchor: HTMLElement | null; onClose: () => void; children: React.ReactNode; width?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: r.bottom + 6 });
  }, [anchor, width]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !anchor?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [anchor, onClose]);

  if (!pos) return null;
  // Portalled to <body>: the bar lives in a transformed container, which would
  // otherwise become the containing block for position: fixed and clip the popover.
  return createPortal(
    <div ref={ref} className={`eb-pop${className ? ` ${className}` : ''}`} style={{ left: pos.left, top: pos.top, width }} onMouseDown={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  );
}

export function EditorBar({ value, onChange, textareaRef, pageId, onOpenFrontmatter, onAlignApplied }: Props) {
  const ws = useStore((s) => s.ws);
  const updateSettings = useStore((s) => s.updateSettings);
  const addAttachment = useStore((s) => s.addAttachment);
  const addTile = useStore((s) => s.addTile);
  const addCard = useStore((s) => s.addCard);
  const pushToast = useStore((s) => s.pushToast);
  const settings = getSettings(ws.settings);

  const [pop, setPop] = useState<Pop>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [customHl, setCustomHl] = useState('#ffd6a5');
  const [customText, setCustomText] = useState('#d1436a');
  const [coType, setCoType] = useState('note');
  const [coTitle, setCoTitle] = useState('');
  const [coBody, setCoBody] = useState('');
  const [tblRows, setTblRows] = useState(3);
  const [tblCols, setTblCols] = useState(3);
  const [tblHover, setTblHover] = useState<{ r: number; c: number } | null>(null);
  const [fcFront, setFcFront] = useState('');
  const [fcBack, setFcBack] = useState('');
  const [glTerm, setGlTerm] = useState('');
  const [glSnippet, setGlSnippet] = useState('');
  const [glKey, setGlKey] = useState(0);
  const addGlossaryTerm = useStore((s) => s.addGlossaryTerm);
  const [citeQuery, setCiteQuery] = useState('');
  const setRightPanel = useStore((s) => s.setRightPanel);
  const fileRef = useRef<HTMLInputElement>(null);

  const openPop = (p: Pop, e: React.MouseEvent<HTMLButtonElement>) => {
    if (pop === p) {
      setPop(null);
      return;
    }
    if (p === 'glossary') {
      // Prefill the term from the selected text and keep the surrounding
      // sentence as context for the AI definition.
      const ta = textareaRef.current;
      const start = ta?.selectionStart ?? value.length;
      const end = ta?.selectionEnd ?? start;
      const sel = normalizeTerm(value.slice(start, end)).replace(/^[*_~`=+]+|[*_~`=+]+$/g, '');
      const before = value.slice(0, start);
      const after = value.slice(end);
      const from = Math.max(before.lastIndexOf('\n\n'), before.lastIndexOf('. '), before.lastIndexOf('! '), before.lastIndexOf('? '));
      const toCandidates = [after.indexOf('\n\n'), after.indexOf('. '), after.indexOf('! '), after.indexOf('? ')].filter((n) => n !== -1);
      const to = toCandidates.length ? Math.min(...toCandidates) + 1 : after.length;
      setGlTerm(sel);
      setGlSnippet((before.slice(from + 1) + value.slice(start, end) + after.slice(0, to)).trim().slice(0, 1200));
      setGlKey((k) => k + 1);
    }
    setAnchor(e.currentTarget);
    setPop(p);
  };

  const edit = (fn: (sel: string) => { insert: string; selFrom?: number; selTo?: number }) => {
    const ta = textareaRef.current;
    const start = ta?.selectionStart ?? value.length;
    const end = ta?.selectionEnd ?? start;
    const sel = value.slice(start, end);
    const r = fn(sel);
    const next = value.slice(0, start) + r.insert + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(start + (r.selFrom ?? r.insert.length), start + (r.selTo ?? r.insert.length));
    });
  };

  const wrap = (open: string, close: string, ph: string) =>
    edit((sel) => {
      const inner = sel || ph;
      return { insert: open + inner + close, selFrom: open.length, selTo: open.length + inner.length };
    });

  /** Insert a block on its own lines at the caret. */
  const insertBlock = (block: string) =>
    edit(() => {
      const ta = textareaRef.current;
      const start = ta?.selectionStart ?? value.length;
      const before = value.slice(0, start);
      const prefix = before && !before.endsWith('\n') ? '\n\n' : '';
      return { insert: prefix + block + '\n', selFrom: prefix.length + block.length + 1, selTo: prefix.length + block.length + 1 };
    });

  const heading = (level: number) => {
    const ta = textareaRef.current;
    const start = ta?.selectionStart ?? value.length;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineEndIdx = value.indexOf('\n', start);
    const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
    const line = value.slice(lineStart, lineEnd).replace(/^#{1,6}\s+/, '');
    const insert = '#'.repeat(level) + ' ' + line;
    onChange(value.slice(0, lineStart) + insert + value.slice(lineEnd));
    requestAnimationFrame(() => {
      if (!ta) return;
      ta.focus();
      const caret = lineStart + insert.length;
      ta.setSelectionRange(caret, caret);
    });
  };

  const applyHighlight = (color: string) => {
    wrap(`==`, `=={#${color.replace('#', '')}}`, 'highlighted text');
    setPop(null);
  };
  const applyTextColor = (color: string) => {
    wrap('[', `]{#${color.replace('#', '')}}`, 'coloured text');
    setPop(null);
  };

  const addCustomHighlight = () => {
    const c = customHl.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(c)) return;
    if (!settings.highlightColors.includes(c)) updateSettings({ highlightColors: [...settings.highlightColors, c] });
    applyHighlight(c);
  };

  const insertCallout = () => {
    const def = allCallouts().find((c) => c.id === coType);
    const title = coTitle.trim() || def?.name || coType.charAt(0).toUpperCase() + coType.slice(1);
    const body = coBody.trim() || 'Write the callout here.';
    const lines = body.split('\n').map((l) => `> ${l}`).join('\n');
    insertBlock(`> [!${coType}] ${title}\n${lines}`);
    setCoTitle('');
    setCoBody('');
    setPop(null);
  };

  const insertTable = (rows: number, cols: number) => {
    const r = Math.max(1, Math.min(12, rows));
    const c = Math.max(1, Math.min(10, cols));
    const head = `| ${Array.from({ length: c }, (_, i) => `Header ${i + 1}`).join(' | ')} |`;
    const sep = `| ${Array.from({ length: c }, () => '---').join(' | ')} |`;
    const body = Array.from({ length: Math.max(0, r - 1) }, () => `| ${Array.from({ length: c }, () => ' ').join(' | ')} |`);
    insertBlock([head, sep, ...body].join('\n'));
    setPop(null);
  };

  const insertChecklist = () => {
    insertBlock('- [ ] First item\n- [ ] Second item');
    setPop(null);
  };

  /** Turn the paragraph at the caret into a columns block (or add a column inside one). */
  const insertColumns = () => {
    const ta = textareaRef.current;
    const pos = ta?.selectionStart ?? value.length;
    const r = splitColumnsAt(value, pos, 2);
    onChange(r.value);
    setPop(null);
    requestAnimationFrame(() => {
      if (!ta) return;
      ta.focus();
      const p = Math.max(0, Math.min(r.caret, r.value.length));
      ta.setSelectionRange(p, p);
    });
  };

  /** Wrap the selected text as the next cloze deletion, or insert an empty one. */
  const insertCloze = () => {
    const ta = textareaRef.current;
    const start = ta?.selectionStart ?? value.length;
    const end = ta?.selectionEnd ?? start;
    const sel = value.slice(start, end);
    const token = nextClozeToken(value, sel || 'answer');
    const next = value.slice(0, start) + token + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      if (!ta) return;
      ta.focus();
      // Select the placeholder answer so typing replaces it.
      const from = start + token.indexOf('::') + 2;
      const to = from + (sel || 'answer').length;
      ta.setSelectionRange(from, to);
    });
  };

  const insertFlashcard = () => {
    if (!fcFront.trim() || !fcBack.trim()) return;
    const page = ws.pages.find((p) => p.id === pageId);
    let fcTile = page?.tiles.find((t) => t.type === 'flashcards');
    if (!fcTile) {
      const id = addTile(pageId, 'flashcards', 620, 40);
      fcTile = { id, type: 'flashcards', x: 620, y: 40, w: 340, h: 260 };
    }
    addCard(pageId, fcTile.id, fcFront, fcBack);
    setFcFront('');
    setFcBack('');
    setPop(null);
    pushToast('Flashcard added to this page');
  };

  /** Current alignment of the block the caret is in (null = inherits the tile's alignment). */
  const currentBlockAlign = (): BlockAlign | null => {
    const ta = textareaRef.current;
    const pos = ta?.selectionStart ?? value.length;
    const lineStart = value.lastIndexOf('\n', pos - 1) + 1;
    const lineEndIdx = value.indexOf('\n', pos);
    const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
    // The directive sits on the line above the block (or on the caret's own line when it is the directive).
    const own = stripAlignDirective(value.slice(lineStart, lineEnd)).align;
    if (own) return own;
    let prevEnd = lineStart - 1;
    while (prevEnd >= 0) {
      const prevStart = value.lastIndexOf('\n', prevEnd - 1) + 1;
      const line = value.slice(prevStart, prevEnd);
      const a = stripAlignDirective(line).align;
      if (a) return a;
      if (line.trim()) break;
      prevEnd = prevStart - 1;
    }
    return null;
  };

  const applyBlockAlign = (align: BlockAlign) => {
    const ta = textareaRef.current;
    const pos = ta?.selectionStart ?? value.length;
    const r = toggleAlignAtPos(value, pos, align);
    onChange(r.value);
    setPop(null);
    onAlignApplied?.(r.caret);
    requestAnimationFrame(() => {
      if (!ta) return;
      ta.focus();
      const p = Math.max(0, Math.min(r.caret, r.value.length));
      ta.setSelectionRange(p, p);
    });
  };

  const insertFile = async (file: File) => {
    try {
      const path = await addAttachment(pageId, file);
      const name = path.split('/').pop() ?? file.name;
      const token = isImagePath(path) ? `![[${path}]]` : `![[${path}|${name}]]`;
      insertBlock(token);
      pushToast(`Saved to ${path}`);
    } catch (e) {
      pushToast(`Couldn’t attach file: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const btn = (title: string, icon: React.ReactNode, onClick: (e: React.MouseEvent<HTMLButtonElement>) => void, active = false) => (
    <button type="button" className={`eb-btn${active ? ' active' : ''}`} title={title} aria-label={title} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {icon}
    </button>
  );

  return (
    <div className="editor-bar" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {btn('Heading 1', <Heading1 size={15} />, () => heading(1))}
      {btn('Heading 2', <Heading2 size={15} />, () => heading(2))}
      {btn('Heading 3', <Heading3 size={15} />, () => heading(3))}
      <span className="eb-sep" />
      {btn('Bold', <Bold size={15} />, () => wrap('**', '**', 'bold text'))}
      {btn('Italic', <Italic size={15} />, () => wrap('*', '*', 'italic text'))}
      {btn('Underline', <Underline size={15} />, () => wrap('++', '++', 'underlined text'))}
      {btn('Strikethrough', <Strikethrough size={15} />, () => wrap('~~', '~~', 'struck text'))}
      {btn('Superscript', <Superscript size={15} />, () => wrap('^', '^', 'sup'))}
      {btn('Subscript', <Subscript size={15} />, () => wrap('~', '~', 'sub'))}
      <span className="eb-sep" />
      {btn('Highlight', <Highlighter size={15} />, (e) => openPop('highlight', e), pop === 'highlight')}
      {btn('Text colour', <Palette size={15} />, (e) => openPop('color', e), pop === 'color')}
      {btn('Align this block', <AlignLeft size={15} />, (e) => openPop('align', e), pop === 'align')}
      {btn('Callout', <MessageSquareQuote size={15} />, (e) => openPop('callout', e), pop === 'callout')}
      {btn('Insert table', <Table2 size={15} />, (e) => openPop('table', e), pop === 'table')}
      {btn('Insert checklist', <ListChecks size={15} />, insertChecklist)}
      {btn('Split into columns', <Columns2 size={15} />, insertColumns)}
      {btn('Cloze deletion ({{c1::…}})', <Braces size={15} />, insertCloze)}
      {btn('Insert flashcard', <Layers size={15} />, (e) => openPop('flashcard', e), pop === 'flashcard')}
      {btn('Insert file', <Paperclip size={15} />, () => fileRef.current?.click())}
      {btn('Turn selection into a glossary term', <BookA size={15} />, (e) => openPop('glossary', e), pop === 'glossary')}
      {btn('Cite a reference ([@key])', <BookMarked size={15} />, (e) => { setCiteQuery(''); openPop('cite', e); }, pop === 'cite')}
      <span className="eb-sep" />
      {btn('Frontmatter', <FileCode2 size={15} />, onOpenFrontmatter)}
      <input
        ref={fileRef}
        type="file"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void insertFile(f);
          e.target.value = '';
        }}
      />

      {pop === 'highlight' && (
        <Popover anchor={anchor} onClose={() => setPop(null)}>
          <div className="eb-pop-title">Marker highlight</div>
          <div className="eb-swatches">
            {settings.highlightColors.map((c) => (
              <button key={c} type="button" className="eb-swatch hl" style={{ background: c }} title={c} onClick={() => applyHighlight(c)} />
            ))}
          </div>
          <div className="eb-pop-row">
            <input type="color" value={customHl} onChange={(e) => setCustomHl(e.target.value)} title="Custom highlight colour" />
            <button type="button" className="btn btn-sm" onClick={addCustomHighlight}>
              <Plus size={12} /> Add colour
            </button>
          </div>
        </Popover>
      )}

      {pop === 'color' && (
        <Popover anchor={anchor} onClose={() => setPop(null)}>
          <div className="eb-pop-title">Text colour</div>
          <div className="eb-swatches">
            {TEXT_COLORS.map((c) => (
              <button key={c} type="button" className="eb-swatch" style={{ background: c }} title={c} onClick={() => applyTextColor(c)} />
            ))}
          </div>
          <div className="eb-pop-row">
            <input type="color" value={customText} onChange={(e) => setCustomText(e.target.value)} title="Custom text colour" />
            <button type="button" className="btn btn-sm" onClick={() => applyTextColor(customText)}>
              Apply
            </button>
          </div>
        </Popover>
      )}

      {pop === 'align' && (
        <Popover anchor={anchor} onClose={() => setPop(null)}>
          <div className="eb-pop-title">Align this block</div>
          <div className="eb-align-row" role="group" aria-label="Align this block">
            {BLOCK_ALIGNS.map((a) => (
              <button
                key={a}
                type="button"
                className={`eb-align-btn${currentBlockAlign() === a ? ' active' : ''}`}
                title={ALIGN_LABELS[a]}
                aria-label={ALIGN_LABELS[a]}
                aria-pressed={currentBlockAlign() === a}
                onClick={() => applyBlockAlign(a)}
              >
                {ALIGN_ICONS[a]}
              </button>
            ))}
          </div>
          <div className="eb-align-hint">Applies to the paragraph, image or list at the cursor. Click the active option again to inherit the tile’s alignment.</div>
        </Popover>
      )}

      {pop === 'callout' && (
        <Popover anchor={anchor} onClose={() => setPop(null)}>
          <div className="eb-pop-title">Callout</div>
          <div className="eb-callout-types">
            {allCallouts().map((t) => (
              <button key={t.id} type="button" className={`eb-chip${coType === t.id ? ' active' : ''}`} onClick={() => setCoType(t.id)} title={`> [!${t.id}]`}>
                {t.style.icon ? `${t.style.icon} ` : ''}
                {t.name}
              </button>
            ))}
          </div>
          <input className="eb-input" placeholder="Title (optional)" value={coTitle} onChange={(e) => setCoTitle(e.target.value)} />
          <textarea className="eb-textarea" placeholder="Callout text…" value={coBody} onChange={(e) => setCoBody(e.target.value)} rows={3} />
          <div className="eb-pop-actions">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPop(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={insertCallout}>
              Insert callout
            </button>
          </div>
        </Popover>
      )}

      {pop === 'table' && (
        <Popover anchor={anchor} onClose={() => setPop(null)}>
          <div className="eb-pop-title">Insert table</div>
          <div className="eb-grid-picker" onMouseLeave={() => setTblHover(null)}>
            {Array.from({ length: 6 }, (_, r) => (
              <div key={r} className="eb-grid-row">
                {Array.from({ length: 6 }, (_, c) => {
                  const on = tblHover ? r <= tblHover.r && c <= tblHover.c : r < tblRows && c < tblCols;
                  return (
                    <button
                      key={c}
                      type="button"
                      className={`eb-grid-cell${on ? ' on' : ''}`}
                      onMouseEnter={() => setTblHover({ r, c })}
                      onClick={() => insertTable(r + 1, c + 1)}
                      aria-label={`${r + 1} rows by ${c + 1} columns`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
          <div className="eb-pop-row">
            <input
              className="eb-input eb-num"
              type="number"
              min={1}
              max={12}
              value={tblRows}
              onChange={(e) => setTblRows(Number(e.target.value) || 1)}
              aria-label="Rows"
            />
            <span className="eb-x">×</span>
            <input
              className="eb-input eb-num"
              type="number"
              min={1}
              max={10}
              value={tblCols}
              onChange={(e) => setTblCols(Number(e.target.value) || 1)}
              aria-label="Columns"
            />
            <button type="button" className="btn btn-sm btn-primary" onClick={() => insertTable(tblRows, tblCols)}>
              Insert
            </button>
          </div>
        </Popover>
      )}

      {pop === 'glossary' && (
        <Popover anchor={anchor} onClose={() => setPop(null)} width={340} className="glossary-pop">
          <div className="eb-pop-title">Glossary term</div>
          <GlossaryForm
            key={glKey}
            initialTerm={glTerm}
            sourcePageId={pageId}
            pageTitle={ws.pages.find((p) => p.id === pageId)?.title}
            snippet={glSnippet}
            saveLabel="Add term"
            onCancel={() => setPop(null)}
            onSave={(input) => {
              addGlossaryTerm(input);
              setPop(null);
              pushToast(`Glossary term “${input.term}” added`);
            }}
          />
        </Popover>
      )}

      {pop === 'cite' && (() => {
        const refs = ws.references ?? [];
        const styleId = settings.citations?.style;
        const matches = searchReferences(refs, citeQuery).slice(0, 30);
        const insert = (key: string) => {
          const ta = textareaRef.current;
          const start = ta?.selectionStart ?? value.length;
          const end = ta?.selectionEnd ?? start;
          const token = `[@${key}]`;
          const next = value.slice(0, start) + token + value.slice(end);
          onChange(next);
          setPop(null);
          requestAnimationFrame(() => {
            if (!ta) return;
            ta.focus();
            const caret = start + token.length;
            ta.setSelectionRange(caret, caret);
          });
        };
        return (
          <Popover anchor={anchor} onClose={() => setPop(null)} width={340} className="cite-pop">
            <div className="eb-pop-title">Cite a reference</div>
            {refs.length === 0 ? (
              <div className="cite-pop-empty">
                Your library is empty. Add references by DOI, import BibTeX/RIS or sync Zotero.
                <button type="button" className="btn btn-sm btn-primary" onClick={() => { setPop(null); setRightPanel('references'); }}>
                  <BookMarked size={12} /> Open citations
                </button>
              </div>
            ) : (
              <>
                <div className="cite-pop-search">
                  <Search size={13} />
                  <input autoFocus value={citeQuery} onChange={(e) => setCiteQuery(e.target.value)} placeholder="Search author, title, journal or key…" aria-label="Search references to cite" onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { e.preventDefault(); insert(matches[0].key); } }} />
                </div>
                <div className="cite-pop-list" role="listbox" aria-label="References">
                  {matches.length === 0 && <div className="cite-pop-none">No references match “{citeQuery}”.</div>}
                  {matches.map((r) => (
                    <button key={r.id} type="button" className="cite-pop-item" role="option" aria-selected={false} onClick={() => insert(r.key)} title={`Formatted (${styleId ?? 'vancouver'}): ${plainCitation(formatOne(r, styleId))}`}>
                      <span className="cite-pop-title">{r.title}</span>
                      <span className="cite-pop-meta">
                        {r.authors?.length ? `${r.authors[0].family}${r.authors.length > 1 ? ' et al.' : ''}` : 'No author'}
                        {r.year ? ` · ${r.year}` : ''}
                        {r.container ? ` · ${r.container}` : ''}
                      </span>
                      <span className="cite-pop-key">@{r.key}</span>
                    </button>
                  ))}
                </div>
                <div className="cite-pop-foot">
                  <span>Click to insert <code>[@key]</code> · Enter picks the first match</span>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setPop(null); setRightPanel('references'); }}>
                    Manage…
                  </button>
                </div>
              </>
            )}
          </Popover>
        );
      })()}

      {pop === 'flashcard' && (
        <Popover anchor={anchor} onClose={() => setPop(null)}>
          <div className="eb-pop-title">New flashcard</div>
          <textarea className="eb-textarea" placeholder="Front — question" value={fcFront} onChange={(e) => setFcFront(e.target.value)} rows={2} />
          <textarea className="eb-textarea" placeholder="Back — answer" value={fcBack} onChange={(e) => setFcBack(e.target.value)} rows={2} />
          <div className="eb-pop-actions">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPop(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={insertFlashcard} disabled={!fcFront.trim() || !fcBack.trim()}>
              Add card
            </button>
          </div>
        </Popover>
      )}
    </div>
  );
}
