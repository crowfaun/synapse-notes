import React, { useEffect, useMemo, useRef, useState } from 'react';
import { calloutStyle, calloutTitleStyle, getCalloutDef } from '../lib/callouts';
import { calloutBodyText, parseCalloutBlock, serializeCallout, withCalloutBody, type ParsedCallout } from '../lib/calloutEdit';
import { MarkdownView } from '../lib/markdown';
import type { BibliographyEntry } from '../lib/citations';
import type { CitationLookup, CitationToken } from '../lib/citationStyles';
import type { GlossaryMatchTerm } from '../lib/glossary';
import { WikiLinkTextarea } from './WikiLinkTextarea';

interface Props {
  /** Raw markdown of the callout block. */
  value: string;
  /** Called with the re-serialised markdown whenever the callout changes. */
  onChange: (next: string) => void;
  /** Leave callout editing (Escape / Ctrl+Enter). */
  onDone: () => void;
  /** Finish the callout and place the caret in a new paragraph after it. */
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

/**
 * Live callout editor: the callout stays fully rendered in its real style and
 * the title and body are edited in place. Body lines are plain text — the
 * `>` prefixes are added back automatically when serialising.
 */
export function CalloutEditor({ value, onChange, onDone, onContinueAfter, excludePageId, tilePageTitle, resolve, onWikiLink, resolveAttachment, fakeLinkTitles, onConvertFakeLink, glossaryTerms, onGlossaryTerm, onGlossaryHover, onGlossaryHoverEnd, glossaryCaseSensitive, citations, citationStyle, onCitation, bibliography, onPdfAnchor }: Props) {
  const [callout, setCallout] = useState<ParsedCallout>(() => parseCalloutBlock(value) ?? { type: 'note', title: '', body: [''] });
  const lastEmitted = useRef(value);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyWrapRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState(false);

  // Adopt external edits (e.g. undo) without clobbering our own serialisation.
  useEffect(() => {
    if (value !== lastEmitted.current) {
      const parsed = parseCalloutBlock(value);
      if (parsed) setCallout(parsed);
      lastEmitted.current = value;
    }
  }, [value]);

  const commit = (next: ParsedCallout) => {
    setCallout(next);
    const md = serializeCallout(next);
    lastEmitted.current = md;
    onChange(md);
  };

  const def = getCalloutDef(callout.type);
  const style = def.style;
  const bodyText = calloutBodyText(callout);
  const bodyLines = callout.body.length;

  // Grow the body textarea to fit its content so the callout looks like the rendered one.
  useEffect(() => {
    const ta = bodyRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight}px`;
  }, [bodyText, preview]);

  const onBodyKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      onDone();
    }
  };

  /** Finish the callout and start a new paragraph right after it. */
  const continueAfter = () => {
    if (onContinueAfter) onContinueAfter();
    else onDone();
  };

  const onTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      bodyRef.current?.focus();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      onDone();
    }
  };

  const previewNode = useMemo(
    () => (
      <MarkdownView
        source={bodyText}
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
    ),
    [bodyText, resolve, onWikiLink, resolveAttachment, fakeLinkTitles, onConvertFakeLink, glossaryTerms, onGlossaryTerm, onGlossaryHover, onGlossaryHoverEnd, glossaryCaseSensitive, citations, citationStyle, onCitation, bibliography],
  );

  return (
    <div className="callout-editor" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div className={`md-callout md-callout-${def.id} callout-editor-box`} style={calloutStyle(style)}>
        <div className="md-callout-title callout-editor-title-row" style={calloutTitleStyle(style)}>
          {style.icon ? <span className="callout-editor-icon">{style.icon}</span> : null}
          <input
            ref={titleRef}
            className="callout-editor-title"
            value={callout.title}
            placeholder={def.name}
            onChange={(e) => commit({ ...callout, title: e.target.value })}
            onKeyDown={onTitleKeyDown}
            aria-label="Callout title"
            spellCheck={false}
          />
        </div>
        {preview ? (
          <div className="md-callout-body callout-editor-preview">{previewNode}</div>
        ) : (
          <div className="md-callout-body callout-editor-body" ref={bodyWrapRef}>
            <WikiLinkTextarea
              value={bodyText}
              onChange={(v) => commit(withCalloutBody(callout, v))}
              placeholder="Write the callout… type [[ to link a page"
              className="callout-editor-input"
              excludePageId={excludePageId}
              tilePageTitle={tilePageTitle}
              textareaRef={bodyRef}
              onKeyDown={onBodyKeyDown}
              ariaLabel="Callout body"
            />
          </div>
        )}
      </div>
      <div className="callout-editor-bar">
        <span className="callout-editor-hint">
          {bodyLines} line{bodyLines === 1 ? '' : 's'} · Enter adds a line · Esc finishes
        </span>
        <button type="button" className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => setPreview((p) => !p)}>
          {preview ? 'Edit' : 'Preview'}
        </button>
        {onContinueAfter && (
          <button type="button" className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={continueAfter} title="Finish the callout and start writing below it">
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
