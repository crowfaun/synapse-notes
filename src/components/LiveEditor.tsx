import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MarkdownView } from '../lib/markdown';
import { splitBlocks } from '../lib/liveBlocks';
import { WikiLinkTextarea, clipboardImage } from './WikiLinkTextarea';
import { EditorBarPortal } from './EditorBar';
import { TableEditor } from './TableEditor';
import { CalloutEditor } from './CalloutEditor';
import { parseTable } from '../lib/tables';
import { parseCalloutBlock } from '../lib/calloutEdit';
import { applyFormat, formatShortcut } from '../lib/format';
import { backspaceAtListStart, enterInList, indentList, isListLine, listContentStart } from '../lib/listEdit';
import { stripAlignDirective } from '../lib/align';
import type { GlossaryMatchTerm } from '../lib/glossary';
import { parseColumns } from '../lib/columns';
import { ColumnsEditor } from './ColumnsEditor';
import { resolveEmbed as resolveBlockEmbed } from '../lib/blockrefs';
import { useStore } from '../store/store';
import type { BibliographyEntry } from '../lib/citations';
import type { CitationLookup, CitationToken } from '../lib/citationStyles';

interface Props {
  value: string;
  onChange: (v: string) => void;
  pageId: string;
  excludePageId?: string;
  onStopEdit: () => void;
  onOpenFrontmatter: () => void;
  resolve: (title: string) => string | null;
  onWikiLink: (page: string, heading: string | undefined, resolved?: boolean, tile?: string) => void;
  resolveAttachment: (path: string) => string | undefined;
  fakeLinkTitles?: string[];
  onConvertFakeLink?: (title: string) => void;
  /** Title of the page being edited, so `[[^` can suggest its tiles. */
  tilePageTitle?: string;
  /** Called when an image is pasted from the clipboard; returns the markdown to insert. */
  onPasteImage?: (file: File) => Promise<string | null>;
  /** Glossary terms visible on this page; plain-text mentions are highlighted. */
  glossaryTerms?: GlossaryMatchTerm[];
  onGlossaryTerm?: (term: GlossaryMatchTerm) => void;
  /** Called when the pointer hovers (or focus lands on) a highlighted glossary term. */
  onGlossaryHover?: (info: { term: string; definition?: string; scope?: import('../lib/types').GlossaryScope; aiGenerated?: boolean }, anchor: HTMLElement) => void;
  /** Called when the pointer leaves a highlighted glossary term. */
  onGlossaryHoverEnd?: () => void;
  glossaryCaseSensitive?: boolean;
  /** Citation rendering props for [@key] markers and the bibliography block. */
  citations?: CitationLookup | null;
  citationStyle?: string;
  onCitation?: (tokens: CitationToken[]) => void;
  bibliography?: (opts: { all: boolean }) => BibliographyEntry[];
  /** Called when a PDF jump-back link is clicked. */
  onPdfAnchor?: (anchor: import('../lib/types').PdfAnchor, label: string) => void;
}

/**
 * Obsidian-style inline live preview: the block you are typing in is raw
 * markdown, every other block is rendered. Pressing Enter finishes the
 * current block and starts a new one below it.
 */
export function LiveEditor({ value, onChange, pageId, excludePageId, onStopEdit, onOpenFrontmatter, resolve, onWikiLink, resolveAttachment, fakeLinkTitles, onConvertFakeLink, tilePageTitle, onPasteImage, glossaryTerms, onGlossaryTerm, onGlossaryHover, onGlossaryHoverEnd, glossaryCaseSensitive, citations, citationStyle, onCitation, bibliography, onPdfAnchor }: Props) {
  const blocks = useMemo(() => splitBlocks(value), [value]);
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, splitBlocks(value).length - 1));
  const active = Math.min(activeIndex, blocks.length - 1);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<{ index: number; pos: number } | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rawRef = useRef<HTMLTextAreaElement>(null);
  /** When set, the whole note is edited in one textarea so a selection can span blocks. */
  const [raw, setRaw] = useState<{ start: number; end: number } | null>(null);
  const activeIsTable = !!parseTable(blocks[active]?.text ?? '');
  const activeIsCallout = !activeIsTable && !!parseCalloutBlock(blocks[active]?.text ?? '');
  const activeIsColumns = !activeIsTable && !activeIsCallout && !!parseColumns(blocks[active]?.text ?? '');
  const pages = useStore((s) => s.ws.pages);
  const openPageByTitle = useStore((s) => s.openPageByTitle);
  /** Render `![[Page#Heading]]` / `![[Page^tile]]` embeds inline. */
  const resolveEmbed = (page: string, heading?: string, tile?: string): React.ReactNode | null => {
    const resolved = resolveBlockEmbed({ page, heading, tile }, pages, pageId);
    if (!resolved) return null;
    return (
      <span className="md-embed-card">
        <button
          type="button"
          className="md-embed-head"
          title={`Open ${resolved.pageTitle}${resolved.label ? ` → ${resolved.label}` : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            openPageByTitle(resolved.pageTitle, heading, tile);
          }}
        >
          {resolved.pageTitle}
          {resolved.label ? ` › ${resolved.label}` : ''}
        </button>
        <span className="md-embed-body">
          <MarkdownView
            source={resolved.markdown}
            compact
            bare
            resolve={resolve}
            onWikiLink={onWikiLink}
            resolveAttachment={resolveAttachment}
            fakeLinkTitles={fakeLinkTitles}
            onConvertFakeLink={onConvertFakeLink}
            pageId={resolved.pageId}
            glossaryTerms={glossaryTerms}
            onGlossaryTerm={onGlossaryTerm}
            onGlossaryHover={onGlossaryHover}
            onGlossaryHoverEnd={onGlossaryHoverEnd}
            glossaryCaseSensitive={glossaryCaseSensitive}
            citations={citations} citationStyle={citationStyle} onCitation={onCitation} bibliography={bibliography}
            onPdfAnchor={onPdfAnchor}
          />
        </span>
      </span>
    );
  };

  // Focus the raw textarea and restore the selection that triggered raw mode.
  useLayoutEffect(() => {
    if (!raw) return;
    const ta = rawRef.current;
    if (!ta) return;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(raw.start, raw.end);
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight}px`;
  }, [raw]);

  /** Absolute source offset for a DOM position inside a rendered block. */
  const sourceOffset = (blockEl: HTMLElement, node: Node, offset: number): number => {
    const idx = Number(blockEl.dataset.index);
    const b = blocks[idx];
    if (!b) return 0;
    try {
      const range = document.createRange();
      range.selectNodeContents(blockEl);
      range.setEnd(node, offset);
      const rendered = range.toString().length;
      return b.start + Math.min(b.text.length, rendered);
    } catch {
      return b.start;
    }
  };

  /** A drag that crosses block boundaries switches to raw mode with that selection. */
  const onMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const anchorEl = (sel.anchorNode?.nodeType === 1 ? (sel.anchorNode as HTMLElement) : sel.anchorNode?.parentElement)?.closest('.live-block') as HTMLElement | null;
    const focusEl = (sel.focusNode?.nodeType === 1 ? (sel.focusNode as HTMLElement) : sel.focusNode?.parentElement)?.closest('.live-block') as HTMLElement | null;
    if (!anchorEl || !focusEl || anchorEl === focusEl) return;
    if (!scrollRef.current?.contains(anchorEl) || !scrollRef.current?.contains(focusEl)) return;
    let start = sourceOffset(anchorEl, sel.anchorNode!, sel.anchorOffset);
    let end = sourceOffset(focusEl, sel.focusNode!, sel.focusOffset);
    if (start > end) [start, end] = [end, start];
    sel.removeAllRanges();
    setRaw({ start, end });
  };

  useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta || activeIsTable || activeIsCallout || activeIsColumns) return;
    ta.focus({ preventScroll: true });
    // Only move the caret when an edit asked for a specific position. Otherwise
    // leave the browser's own caret alone so typing never jumps to the end.
    const want = pending.current && pending.current.index === active ? pending.current.pos : null;
    pending.current = null;
    if (want !== null) {
      const p = Math.max(0, Math.min(want, ta.value.length));
      ta.setSelectionRange(p, p);
    }
    // Keep the block being edited in view without scrolling the canvas itself.
    const scroller = scrollRef.current;
    const block = ta.closest('.live-block') as HTMLElement | null;
    if (scroller && block) {
      const top = block.offsetTop;
      const bottom = top + block.offsetHeight;
      if (top < scroller.scrollTop) scroller.scrollTop = top - 8;
      else if (bottom > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = bottom - scroller.clientHeight + 8;
    }
  }, [active, focusNonce, activeIsTable, activeIsCallout, activeIsColumns]);

  const applyBlockText = (newText: string) => {
    const b = blocks[active];
    if (!b) return;
    onChange(value.slice(0, b.start) + newText + value.slice(b.end));
  };

  /**
   * Replace the active block's text and put the caret at `caret` within it.
   * The caret is restored synchronously after React commits the new value so
   * fast typing never lands at the end of the textarea.
   */
  const replaceActive = (newText: string, caret: number) => {
    const b = blocks[active];
    if (!b) return;
    pending.current = { index: active, pos: caret };
    onChange(value.slice(0, b.start) + newText + value.slice(b.end));
    setFocusNonce((n) => n + 1);
    // Restore the caret as soon as React has committed the new value. A
    // microtask runs before the next keystroke, unlike requestAnimationFrame.
    queueMicrotask(() => {
      const ta = taRef.current;
      if (!ta) return;
      ta.focus({ preventScroll: true });
      const p = Math.max(0, Math.min(caret, ta.value.length));
      ta.setSelectionRange(p, p);
    });
  };

  // After any controlled update, keep the caret where the edit left it.
  // React resets a controlled textarea's selection to the end when the value
  // changes, which made fast typing jump to the wrong position.
  useLayoutEffect(() => {
    const ta = taRef.current;
    const want = pending.current;
    if (!ta || !want || want.index !== active) return;
    pending.current = null;
    const p = Math.max(0, Math.min(want.pos, ta.value.length));
    ta.setSelectionRange(p, p);
  }, [value, active]);

  /** Toolbar edits: replace the active block and put the caret at the end of the inserted text. */
  const applyToolbarText = (newText: string) => {
    const b = blocks[active];
    if (!b) return;
    pending.current = { index: active, pos: newText.length };
    onChange(value.slice(0, b.start) + newText + value.slice(b.end));
    // Force the layout effect to run even though the active index is unchanged.
    setFocusNonce((n) => n + 1);
  };

  /** Table edits: replace the active block with the re-serialised markdown. */
  const applyTableText = (newText: string) => {
    const b = blocks[active];
    if (!b) return;
    onChange(value.slice(0, b.start) + newText + value.slice(b.end));
  };

  /** Finish the active block and start a new paragraph right after it. */
  const continueAfterBlock = () => {
    const b = blocks[active];
    if (!b) return;
    const insertAt = b.end;
    const newValue = value.slice(0, insertAt) + '\n\n' + value.slice(insertAt);
    const nextBlocks = splitBlocks(newValue);
    const caretAbs = insertAt + 2;
    let idx = nextBlocks.findIndex((nb) => caretAbs >= nb.start && caretAbs <= nb.end);
    if (idx === -1) idx = nextBlocks.length - 1;
    pending.current = { index: idx, pos: caretAbs - nextBlocks[idx].start };
    onChange(newValue);
    setActiveIndex(idx);
    setFocusNonce((n) => n + 1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = taRef.current;
    const b = blocks[active];
    if (!ta || !b) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? start;

    // Formatting shortcuts work on the selection, or insert empty markers so
    // the next typed text is formatted.
    const fmt = formatShortcut(e);
    if (fmt) {
      e.preventDefault();
      const r = applyFormat(b.text, start, end, fmt);
      pending.current = { index: active, pos: r.end };
      onChange(value.slice(0, b.start) + r.value + value.slice(b.end));
      requestAnimationFrame(() => {
        ta.focus();
        ta.setSelectionRange(r.start, r.end);
      });
      return;
    }

    // A selection that spans several lines switches to raw mode so it can be
    // deleted, copied or formatted as one piece of text.
    if (start !== end && b.text.slice(start, end).includes('\n')) {
      e.preventDefault();
      setRaw({ start: b.start + start, end: b.start + end });
      return;
    }

    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      // Inside a list item: continue the list (or exit it on an empty item).
      if (start === end && isListLine(b.text)) {
        const r = enterInList(b.text, start);
        if (r) {
          // The new item is its own block, so move the active block to it.
          const newValue = value.slice(0, b.start) + r.text + value.slice(b.end);
          const nextBlocks = splitBlocks(newValue);
          const caretAbs = b.start + r.caret;
          let idx = nextBlocks.findIndex((nb) => caretAbs >= nb.start && caretAbs <= nb.end);
          if (idx === -1) idx = nextBlocks.length - 1;
          pending.current = { index: idx, pos: caretAbs - nextBlocks[idx].start };
          onChange(newValue);
          setActiveIndex(idx);
          return;
        }
      }
      const before = b.text.slice(0, start);
      const after = b.text.slice(end);
      const newValue = value.slice(0, b.start) + before + '\n' + after + value.slice(b.end);
      const nextBlocks = splitBlocks(newValue);
      const caretAbs = b.start + before.length + 1;
      let idx = nextBlocks.findIndex((nb) => caretAbs >= nb.start && caretAbs <= nb.end);
      if (idx === -1) idx = nextBlocks.length - 1;
      pending.current = { index: idx, pos: caretAbs - nextBlocks[idx].start };
      onChange(newValue);
      setActiveIndex(idx);
      return;
    }

    // Tab / Shift+Tab indent and outdent list items.
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && isListLine(b.text)) {
      e.preventDefault();
      const r = indentList(b.text, start, e.shiftKey);
      if (r) {
        replaceActive(r.text, r.caret);
        return;
      }
    }

    // Backspace at the start of a list item's text outdents it, or removes the marker.
    if (e.key === 'Backspace' && start === end && isListLine(b.text)) {
      const contentStart = listContentStart(b.text);
      if (contentStart !== null && start === contentStart) {
        e.preventDefault();
        const r = backspaceAtListStart(b.text);
        if (r) {
          replaceActive(r.text, r.caret);
          return;
        }
      }
    }

    if (e.key === 'Backspace' && start === 0 && end === 0 && active > 0) {
      e.preventDefault();
      const prev = blocks[active - 1];
      const newValue = value.slice(0, prev.end) + b.text + value.slice(b.end);
      pending.current = { index: active - 1, pos: prev.text.length };
      onChange(newValue);
      setActiveIndex(active - 1);
      return;
    }

    if (e.key === 'ArrowUp' && active > 0 && !b.text.slice(0, start).includes('\n')) {
      e.preventDefault();
      pending.current = { index: active - 1, pos: blocks[active - 1].text.length };
      setActiveIndex(active - 1);
      return;
    }

    if (e.key === 'ArrowDown' && active < blocks.length - 1 && !b.text.slice(end).includes('\n')) {
      e.preventDefault();
      pending.current = { index: active + 1, pos: 0 };
      setActiveIndex(active + 1);
      return;
    }

    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      onStopEdit();
    }
  };

  /** Restore the caret after the editor bar changed the block's alignment. */
  const onAlignApplied = (caret: number) => {
    pending.current = { index: active, pos: caret };
    setFocusNonce((n) => n + 1);
  };

  if (raw) {
    return (
      <div className="tile-edit-wrap">
        <EditorBarPortal value={value} onChange={applyToolbarText} textareaRef={rawRef} pageId={pageId} onOpenFrontmatter={onOpenFrontmatter} />
        <div className="live-editor md md-compact live-raw" ref={scrollRef}>
          <textarea
            ref={rawRef}
            className="tile-editor live-block-input live-raw-input"
            value={value}
            aria-label="Note editor (raw markdown)"
            spellCheck
            onChange={(e) => {
              onChange(e.target.value);
              const el = e.target;
              el.style.height = 'auto';
              el.style.height = `${el.scrollHeight}px`;
            }}
            onKeyDown={(e) => {
              const fmt = formatShortcut(e);
              if (fmt) {
                e.preventDefault();
                const el = e.currentTarget;
                const r = applyFormat(value, el.selectionStart ?? 0, el.selectionEnd ?? 0, fmt);
                onChange(r.value);
                requestAnimationFrame(() => {
                  el.focus();
                  el.setSelectionRange(r.start, r.end);
                });
                return;
              }
              if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
                e.preventDefault();
                setRaw(null);
                onStopEdit();
              }
            }}
            onBlur={(e) => {
              // Leaving the raw editor returns to the rendered live preview.
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setRaw(null);
            }}
            onPaste={(e) => {
              if (!onPasteImage) return;
              const file = clipboardImage(e.clipboardData);
              if (!file) return;
              e.preventDefault();
              const el = e.currentTarget;
              const s = el.selectionStart ?? value.length;
              const en = el.selectionEnd ?? s;
              void onPasteImage(file).then((token) => {
                if (!token) return;
                onChange(value.slice(0, s) + token + value.slice(en));
                const caret = s + token.length;
                requestAnimationFrame(() => {
                  el.focus();
                  el.setSelectionRange(caret, caret);
                });
              });
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="tile-edit-wrap">
      <EditorBarPortal value={blocks[active]?.text ?? ''} onChange={applyToolbarText} textareaRef={taRef} pageId={pageId} onOpenFrontmatter={onOpenFrontmatter} onAlignApplied={onAlignApplied} />
      <div className="live-editor md md-compact" ref={scrollRef} onMouseUp={onMouseUp}>
        {blocks.map((b, i) => {
          if (i === active) {
            if (parseTable(b.text)) {
              return (
                <div key={i} className="live-block live-block-active live-block-table">
                  <TableEditor value={b.text} onChange={applyTableText} onDone={onStopEdit} />
                </div>
              );
            }
            if (parseColumns(b.text)) {
              return (
                <div key={i} className="live-block live-block-active live-block-columns">
                  <ColumnsEditor
                    value={b.text}
                    onChange={applyTableText}
                    onDone={onStopEdit}
                    onContinueAfter={continueAfterBlock}
                    excludePageId={excludePageId}
                    tilePageTitle={tilePageTitle}
                    resolve={resolve}
                    onWikiLink={onWikiLink}
                    resolveAttachment={resolveAttachment}
                    fakeLinkTitles={fakeLinkTitles}
                    onConvertFakeLink={onConvertFakeLink}
                    glossaryTerms={glossaryTerms}
                    onGlossaryTerm={onGlossaryTerm}
                    onGlossaryHover={onGlossaryHover}
                    onGlossaryHoverEnd={onGlossaryHoverEnd}
                    glossaryCaseSensitive={glossaryCaseSensitive}
                    citations={citations} citationStyle={citationStyle} onCitation={onCitation} bibliography={bibliography}
            onPdfAnchor={onPdfAnchor}
                  />
                </div>
              );
            }
            if (parseCalloutBlock(b.text)) {
              return (
                <div key={i} className="live-block live-block-active live-block-callout">
                  <CalloutEditor
                    value={b.text}
                    onChange={applyTableText}
                    onDone={onStopEdit}
                    onContinueAfter={continueAfterBlock}
                    excludePageId={excludePageId}
                    tilePageTitle={tilePageTitle}
                    resolve={resolve}
                    onWikiLink={onWikiLink}
                    resolveAttachment={resolveAttachment}
                    fakeLinkTitles={fakeLinkTitles}
                    onConvertFakeLink={onConvertFakeLink}
                    glossaryTerms={glossaryTerms}
                    onGlossaryTerm={onGlossaryTerm}
                    onGlossaryHover={onGlossaryHover}
                    onGlossaryHoverEnd={onGlossaryHoverEnd}
                    glossaryCaseSensitive={glossaryCaseSensitive}
                    citations={citations} citationStyle={citationStyle} onCitation={onCitation} bibliography={bibliography}
            onPdfAnchor={onPdfAnchor}
                  />
                </div>
              );
            }
            // While editing a list item, indent the textarea to match the
            // rendered nesting so Tab/Shift+Tab visibly move the line.
            const listIndent = isListLine(b.text) ? Math.min(8, Math.floor((b.text.length - b.text.trimStart().length) / 2)) : 0;
            return (
              <div key={i} className="live-block live-block-active">
                <WikiLinkTextarea
                  value={b.text}
                  onChange={applyBlockText}
                  placeholder="Write in markdown… type [[ to link a page"
                  className="tile-editor live-block-input"
                  style={listIndent ? { paddingLeft: `${listIndent * 1.35}em` } : undefined}
                  excludePageId={excludePageId}
                  tilePageTitle={tilePageTitle}
                  textareaRef={taRef}
                  onKeyDown={handleKeyDown}
                  onPasteImage={onPasteImage}
                  ariaLabel="Note editor"
                />
              </div>
            );
          }
          const empty = !b.text.trim();
          // Rendered list items keep their nesting indent so the list looks
          // indented while editing, not only after leaving edit mode.
          const renderedIndent = isListLine(b.text) ? Math.min(8, Math.floor((b.text.length - b.text.trimStart().length) / 2)) : 0;
          // An alignment directive is shown as a small chip above the block it aligns.
          const { align: blockAlign } = stripAlignDirective(b.text);
          return (
            <div
              key={i}
              data-index={i}
              className={`live-block live-block-rendered${empty ? ' live-block-empty' : ''}${blockAlign ? ` md-align-${blockAlign}` : ''}`}
              style={renderedIndent ? { paddingLeft: `${renderedIndent * 1.35}em` } : undefined}
              onClick={() => {
                pending.current = { index: i, pos: b.text.length };
                setActiveIndex(i);
              }}
            >
              {blockAlign && (
                <span className="live-block-align-chip" title="This block has its own alignment — click to edit the directive">
                  {blockAlign}
                </span>
              )}
              {!empty && (
                <MarkdownView
                  source={b.text}
                  compact
                  bare
                  resolve={resolve}
                  onWikiLink={onWikiLink}
                  resolveAttachment={resolveAttachment}
                  fakeLinkTitles={fakeLinkTitles}
                  onConvertFakeLink={onConvertFakeLink}
                  pageId={pageId}
                  glossaryTerms={glossaryTerms}
                  onGlossaryTerm={onGlossaryTerm}
                  onGlossaryHover={onGlossaryHover}
                  onGlossaryHoverEnd={onGlossaryHoverEnd}
                  glossaryCaseSensitive={glossaryCaseSensitive}
                  citations={citations} citationStyle={citationStyle} onCitation={onCitation} bibliography={bibliography}
            onPdfAnchor={onPdfAnchor}
                  resolveEmbed={resolveEmbed}
                  currentPageId={pageId}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
