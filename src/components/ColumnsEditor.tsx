import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, GripVertical, Plus, X } from 'lucide-react';
import { MarkdownView } from '../lib/markdown';
import type { BibliographyEntry } from '../lib/citations';
import type { CitationLookup, CitationToken } from '../lib/citationStyles';
import { WikiLinkTextarea } from './WikiLinkTextarea';
import { COLUMN_DIVIDER_PX, columnsEditorTemplate, columnsTemplate, normalizeWidths, parseColumnsBlock, serializeColumns } from '../lib/columns';
import type { GlossaryMatchTerm } from '../lib/glossary';

interface Props {
  /** Raw markdown of the columns block. */
  value: string;
  /** Called with the re-serialised markdown whenever the block changes. */
  onChange: (next: string) => void;
  /** Leave column editing (Escape / Ctrl+Enter). */
  onDone: () => void;
  /** Finish the block and place the caret in a new paragraph after it. */
  onContinueAfter?: () => void;
  excludePageId?: string;
  tilePageTitle?: string;
  resolve: (title: string) => string | null;
  onWikiLink: (page: string, heading: string | undefined, resolved?: boolean, tile?: string) => void;
  resolveAttachment: (path: string) => string | undefined;
  fakeLinkTitles?: string[];
  onConvertFakeLink?: (title: string) => void;
  glossaryTerms?: GlossaryMatchTerm[];
  onGlossaryTerm?: (term: GlossaryMatchTerm) => void;
  /** Called when the pointer hovers (or focus lands on) a highlighted glossary term. */
  onGlossaryHover?: (info: { term: string; definition?: string; scope?: import('../lib/types').GlossaryScope; aiGenerated?: boolean }, anchor: HTMLElement) => void;
  /** Called when the pointer leaves a highlighted glossary term. */
  onGlossaryHoverEnd?: () => void;
  glossaryCaseSensitive?: boolean;
  /** Citation rendering props for `[@key]` markers and the bibliography block. */
  citations?: CitationLookup | null;
  citationStyle?: string;
  onCitation?: (tokens: CitationToken[]) => void;
  bibliography?: (opts: { all: boolean }) => BibliographyEntry[];
  /** Called when a PDF jump-back link is clicked. */
  onPdfAnchor?: (anchor: import('../lib/types').PdfAnchor, label: string) => void;
}

/** Minimum share of the block a column can be dragged down to, in percent. */
const MIN_COL_PCT = 12;

/**
 * Live editor for a columns block: each column is its own full-width textarea
 * laid out side by side in the real column grid. Columns can be added, removed,
 * resized by dragging the divider between them, or the whole block unwrapped
 * back to ordinary paragraphs.
 */
export function ColumnsEditor({ value, onChange, onDone, onContinueAfter, excludePageId, tilePageTitle, resolve, onWikiLink, resolveAttachment, fakeLinkTitles, onConvertFakeLink, glossaryTerms, onGlossaryTerm, onGlossaryHover, onGlossaryHoverEnd, glossaryCaseSensitive, citations, citationStyle, onCitation, bibliography, onPdfAnchor }: Props) {
  const initial = useMemo(() => parseColumnsBlock(value) ?? { cols: [''], widths: null }, []);
  const [cols, setCols] = useState<string[]>(initial.cols);
  /** Relative widths (percent) per column; null means equal shares. */
  const [widths, setWidths] = useState<number[] | null>(initial.widths ? normalizeWidths(initial.widths) : null);
  const lastEmitted = useRef(value);
  const refs = useRef<React.RefObject<HTMLTextAreaElement | null>[]>([]);
  const gridRef = useRef<HTMLDivElement>(null);
  const [focusCol, setFocusCol] = useState<number | null>(null);
  const [preview, setPreview] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const dragRef = useRef<{ index: number; startX: number; startWidths: number[]; total: number } | null>(null);
  /** Latest widths during a drag, so the pointer-up handler can persist them without a state updater. */
  const widthsRef = useRef<number[] | null>(widths);
  widthsRef.current = widths;

  const ensureRef = (i: number) => {
    if (!refs.current[i]) refs.current[i] = React.createRef<HTMLTextAreaElement>();
    return refs.current[i];
  };

  // Adopt external edits (e.g. undo) without clobbering our own serialisation.
  useEffect(() => {
    if (value !== lastEmitted.current) {
      const parsed = parseColumnsBlock(value);
      if (parsed) {
        setCols(parsed.cols);
        setWidths(parsed.widths ? normalizeWidths(parsed.widths) : null);
      }
      lastEmitted.current = value;
    }
  }, [value]);

  const commit = (next: string[], nextWidths: number[] | null = widths) => {
    setCols(next);
    setWidths(nextWidths);
    const md = serializeColumns(next, nextWidths);
    lastEmitted.current = md;
    onChange(md);
  };

  // Grow each textarea to fit its content so the columns look like the rendered block.
  useEffect(() => {
    for (const ref of refs.current) {
      const ta = ref?.current;
      if (!ta) continue;
      ta.style.height = 'auto';
      ta.style.height = `${ta.scrollHeight}px`;
    }
  }, [cols, preview, widths]);

  useEffect(() => {
    if (focusCol === null) return;
    const ta = refs.current[focusCol]?.current;
    if (ta) {
      ta.focus();
      const p = ta.value.length;
      ta.setSelectionRange(p, p);
    }
    setFocusCol(null);
  }, [focusCol, cols]);

  const setCol = (index: number, text: string) => commit(cols.map((c, i) => (i === index ? text : c)));

  const addColumn = () => {
    const next = [...cols, ''];
    const nextWidths = widths ? [...widths, widths.reduce((a, b) => a + b, 0) / widths.length] : null;
    commit(next, nextWidths);
    setFocusCol(next.length - 1);
  };

  const removeColumn = (index: number) => {
    const next = cols.filter((_, i) => i !== index);
    if (next.length <= 1) {
      // The last column unwraps back to plain paragraphs.
      const plain = next[0] ?? '';
      lastEmitted.current = plain;
      onChange(plain);
      return;
    }
    const nextWidths = widths ? normalizeWidths(widths.filter((_, i) => i !== index)) : null;
    commit(next, nextWidths);
  };

  const unwrap = () => {
    const plain = cols.filter((c) => c.trim()).join('\n\n');
    lastEmitted.current = plain;
    onChange(plain);
  };

  /** Current widths as percentages (equal shares when none were set). */
  const currentWidths = (): number[] => (widths && widths.length === cols.length ? widths : cols.map(() => 100 / cols.length));

  /** Drag the divider after column `index` to resize it and its neighbour. */
  const startResize = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const grid = gridRef.current;
    if (!grid) return;
        // The grid width includes the fixed divider tracks; only the column tracks take share.
        const total = grid.getBoundingClientRect().width - COLUMN_DIVIDER_PX * Math.max(0, cols.length - 1);
    if (total <= 0) return;
    dragRef.current = { index, startX: e.clientX, startWidths: currentWidths(), total };
    setDragging(index);
    document.body.classList.add('resizing-columns');
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const deltaPct = ((ev.clientX - d.startX) / d.total) * 100;
      const next = [...d.startWidths];
      const pair = next[d.index] + next[d.index + 1];
      const left = Math.max(MIN_COL_PCT, Math.min(pair - MIN_COL_PCT, next[d.index] + deltaPct));
      next[d.index] = left;
      next[d.index + 1] = pair - left;
      setWidths(next);
    };
    const onUp = () => {
      const d = dragRef.current;
      dragRef.current = null;
      setDragging(null);
      document.body.classList.remove('resizing-columns');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!d) return;
      // Persist the final widths once the drag ends.
      const finalWidths = widthsRef.current;
      if (finalWidths) {
        const md = serializeColumns(cols, finalWidths);
        lastEmitted.current = md;
        onChange(md);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  /** Double-clicking a divider resets all columns to equal widths. */
  const resetWidths = () => {
    if (!widths) return;
    commit(cols, null);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, index: number) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      onDone();
      return;
    }
    // Tab at the end of a column jumps to the next column.
    if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const ta = e.currentTarget;
      if (ta.selectionStart === ta.value.length && ta.selectionEnd === ta.value.length && index < cols.length - 1) {
        e.preventDefault();
        const next = refs.current[index + 1]?.current;
        if (next) {
          next.focus();
          next.setSelectionRange(0, 0);
        }
      }
    }
  };

  const template = columnsTemplate(widths, cols.length);
  const editorTemplate = columnsEditorTemplate(widths, cols.length);

  const previewNode = useMemo(
    () => (
      <div className="md-columns" data-cols={cols.length} style={{ '--md-cols': cols.length, gridTemplateColumns: template } as React.CSSProperties}>
        {cols.map((col, i) => (
          <div key={i} className="md-column">
            {col.trim() ? (
              <MarkdownView
                source={col}
                compact
                bare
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
                citations={citations}
                citationStyle={citationStyle}
                onCitation={onCitation}
                bibliography={bibliography}
            onPdfAnchor={onPdfAnchor}
              />
            ) : null}
          </div>
        ))}
      </div>
    ),
    [cols, template, resolve, onWikiLink, resolveAttachment, fakeLinkTitles, onConvertFakeLink, glossaryTerms, onGlossaryTerm, onGlossaryHover, onGlossaryHoverEnd, glossaryCaseSensitive, citations, citationStyle, onCitation, bibliography],
  );

  return (
    <div className="columns-editor" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {preview ? (
        <div className="columns-editor-preview">{previewNode}</div>
      ) : (
        <div ref={gridRef} className={`columns-editor-grid${dragging !== null ? ' resizing' : ''}`} data-cols={cols.length} style={{ '--md-cols': cols.length, gridTemplateColumns: editorTemplate } as React.CSSProperties}>
          {cols.map((col, i) => (
            <React.Fragment key={i}>
              <div className="columns-editor-col">
                <div className="columns-editor-col-head">
                  <span className="columns-editor-col-label">
                    <Columns2 size={11} /> Column {i + 1}
                  </span>
                  <button
                    type="button"
                    className="columns-editor-col-btn"
                    title={cols.length <= 1 ? 'Remove column and unwrap' : 'Remove this column'}
                    aria-label={`Remove column ${i + 1}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => removeColumn(i)}
                  >
                    <X size={12} />
                  </button>
                </div>
                <WikiLinkTextarea
                  value={col}
                  onChange={(v) => setCol(i, v)}
                  placeholder={i === 0 ? 'Write the first column…' : 'Write the next column…'}
                  className="columns-editor-input"
                  excludePageId={excludePageId}
                  tilePageTitle={tilePageTitle}
                  textareaRef={ensureRef(i)}
                  onKeyDown={(e) => onKeyDown(e, i)}
                  ariaLabel={`Column ${i + 1}`}
                />
              </div>
              {i < cols.length - 1 && (
                <div
                  className={`columns-editor-divider${dragging === i ? ' dragging' : ''}`}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`Resize column ${i + 1}`}
                  title="Drag to resize columns · double-click to reset"
                  onPointerDown={(e) => startResize(e, i)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    resetWidths();
                  }}
                >
                  <span className="columns-editor-divider-grip">
                    <GripVertical size={12} />
                  </span>
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      )}
      <div className="columns-editor-bar">
        <span className="columns-editor-hint">
          {cols.length} column{cols.length === 1 ? '' : 's'} · Drag the divider to resize · Tab moves to the next column · Esc finishes
        </span>
        <button type="button" className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={addColumn} title="Add another column">
          <Plus size={12} /> Add column
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={unwrap} title="Turn the columns back into ordinary paragraphs">
          Unwrap
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => setPreview((p) => !p)}>
          {preview ? 'Edit' : 'Preview'}
        </button>
        {onContinueAfter && (
          <button type="button" className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={onContinueAfter} title="Finish the columns and start writing below them">
            Continue below
          </button>
        )}
        <button type="button" className="btn btn-sm btn-primary" onMouseDown={(e) => e.preventDefault()} onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
