import React from 'react';
import { findFakeLinks, slugify } from './wikilinks';
import { cellStyle, layoutTable, parseTable, tableClasses, tableVars, type ParsedTable } from './tables';
import { calloutStyle, calloutTitleStyle, getCalloutDef } from './callouts';
import { parseAlignDirective, type BlockAlign } from './align';
import { getPluginSnapshot } from '../plugins/registry';
import { findTermMatches, type GlossaryMatchTerm } from './glossary';
import { COLUMN_CLOSE, columnsTemplate, parseColumnsBlock } from './columns';
import { findClozes } from './cloze';
import { isBlockRef, parseBlockRef } from './blockrefs';
import { parseBibliographyDirective, parseCitationInner, renderCitation, type RenderedCitation } from './citations';
import type { BibliographyEntry } from './citations';
import { citationRuns, getCitationStyle, type CitationLookup, type CitationToken } from './citationStyles';
import { parsePdfHref, repairPdfLink } from './pdf';
import type { GlossaryScope, PdfAnchor } from './types';

export interface MarkdownProps {
  source: string;
  /** Called when a [[wikilink]] is clicked. `resolved` is false for missing pages. */
  onWikiLink?: (page: string, heading: string | undefined, resolved: boolean, tile?: string) => void;
  /** Resolve a page title to an existing page id (or null). */
  resolve?: (page: string) => string | null;
  /** Resolve an attachment path (e.g. "attachments/x.png") to a displayable URL. */
  resolveAttachment?: (path: string) => string | undefined;
  /** Existing page titles that plain-text mentions should be highlighted as fake links. */
  fakeLinkTitles?: string[];
  /** Called when a fake link is clicked to turn it into a real [[wikilink]]. */
  onConvertFakeLink?: (title: string) => void;
  /** Compact typography for tiles. */
  compact?: boolean;
  /** Render blocks without the wrapping `.md` div (for inline live preview). */
  bare?: boolean;
  /** Render `[n]` markers as clickable citation chips (used by the AI chat). */
  onCite?: (n: number) => void;
  /** Page the markdown belongs to (passed to plugin code-block renderers). */
  pageId?: string;
  /** Tile the markdown belongs to (passed to plugin code-block renderers). */
  tileId?: string;
  /** Glossary terms visible on this page; plain-text mentions are highlighted. */
  glossaryTerms?: GlossaryMatchTerm[];
  /** Called when a highlighted glossary term is clicked. */
  onGlossaryTerm?: (term: GlossaryMatchTerm) => void;
  /** Called when the pointer hovers (or keyboard focus lands on) a highlighted glossary term. */
  onGlossaryHover?: (info: { term: string; definition?: string; scope?: GlossaryScope; aiGenerated?: boolean }, anchor: HTMLElement) => void;
  /** Called when the pointer leaves a highlighted glossary term. */
  onGlossaryHoverEnd?: () => void;
  /** Match glossary terms case-sensitively. */
  glossaryCaseSensitive?: boolean;
  /** Render `{{c1::answer}}` cloze deletions as highlighted blanks (default true). */
  cloze?: boolean;
  /** Render `![[Page#Heading]]` / `![[Page^tile]]` block references as embedded content. */
  resolveEmbed?: (page: string, heading?: string, tile?: string) => React.ReactNode | null;
  /** Page the markdown belongs to, so `![[^tile]]` can resolve tiles on the same page. */
  currentPageId?: string;
  /** Citation library + numbering for `[@key]` citations. When omitted, cite tokens render literally. */
  citations?: CitationLookup | null;
  /** Output style id used for in-text citations and the bibliography block. */
  citationStyle?: string;
  /** Called when a citation marker is clicked (e.g. to highlight or open the reference). */
  onCitation?: (token: CitationToken[]) => void;
  /** Render the `:::bibliography` placeholder from the library. */
  bibliography?: (opts: { all: boolean }) => BibliographyEntry[];
  /** Called when a PDF jump-back link (`synapse-pdf://…`) is clicked. */
  onPdfAnchor?: (anchor: PdfAnchor, label: string) => void;
  /** Images inside notes default to centred; set false for left-aligned contexts (chat answers, previews). */
  centerImages?: boolean;
  /** When set, each image embed is wrapped in a clickable `.md-img` button that reports its index (render order). */
  onImageClick?: (index: number, anchor: HTMLElement) => void;
  /** Index of the image currently selected for alignment (adds `.active` to its wrapper). */
  activeImage?: number | null;
  /** Internal counter shared across nested renders so image indexes follow render order. */
  imageIndex?: { next: number };
}

type Inline = React.ReactNode;

const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;

function resolveSrc(src: string, props: MarkdownProps): string | undefined {
  if (/^(data:|https?:|blob:)/i.test(src)) return src;
  return props.resolveAttachment?.(src) ?? src;
}

/** Render an image embed; clickable for alignment when the host provides `onImageClick`. */
function renderImage(src: string, alt: string, style: React.CSSProperties | undefined, props: MarkdownProps, key: string): Inline {
  const img = <img key={key} className="md-embed" src={src} alt={alt} style={style} draggable={false} />;
  if (!props.onImageClick) return img;
  const index = props.imageIndex?.next ?? 0;
  if (props.imageIndex) props.imageIndex.next = index + 1;
  // A button wrapper lets the image be clicked for alignment without the click
  // bubbling to the tile (which would start editing the note).
  return (
    <button
      key={key}
      type="button"
      className={`md-img${props.activeImage === index ? ' active' : ''}`}
      data-img-index={index}
      title="Click to align this image"
      onClick={(e) => {
        e.stopPropagation();
        props.onImageClick?.(index, e.currentTarget);
      }}
    >
      {img}
    </button>
  );
}

function renderEmbed(inner: string, props: MarkdownProps, key: string): Inline {
  const pipe = inner.indexOf('|');
  const target = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
  const alias = pipe === -1 ? undefined : inner.slice(pipe + 1).trim();
  const name = target.split('/').pop() || target;
  const src = props.resolveAttachment?.(target);
  if (IMAGE_RE.test(name) && src) {
    // `![[image.png|300]]` sets a width; `![[image.png|300x200]]` sets width × height.
    const size = alias && /^\d+(x\d+)?$/.test(alias) ? alias : undefined;
    const [w, h] = size ? size.split('x') : [];
    const style: React.CSSProperties | undefined = size ? { width: w ? `${w}px` : undefined, height: h ? `${h}px` : undefined } : undefined;
    return renderImage(src, alias && !size ? alias : name, style, props, key);
  }
  // Block reference: `![[Page#Heading]]`, `![[Page^tile]]` or `![[Page]]` embeds
  // the target's content inline instead of linking to it.
  if (props.resolveEmbed) {
    const ref = parseBlockRef(target);
    const node = props.resolveEmbed(ref.page, ref.heading, ref.tile);
    if (node) {
      // Embeds contain block-level content (paragraphs, lists), so they must
      // not sit inside a <p>. A div is valid inside list items and table cells.
      return (
        <div key={key} className="md-blockref" data-embed={target}>
          {node}
        </div>
      );
    }
    // A block reference that can't be resolved still shows as a chip so the
    // user can see what was written instead of a raw `![[…]]`.
    if (isBlockRef(target)) {
      return (
        <span key={key} className="md-file-chip md-blockref-missing" title={`Couldn’t find ${target}`}>
          {alias ?? target}
        </span>
      );
    }
  }
  return (
    <span key={key} className="md-file-chip" title={target}>
      {alias ?? name}
    </span>
  );
}

/** Render inline markdown: embeds, wikilinks, emphasis, colours, links. */
function renderCitationToken(tokens: CitationToken[], props: MarkdownProps, key: string): Inline {
  const rendered: RenderedCitation = renderCitation(tokens, props.citations!, props.citationStyle);
  const missingTip = rendered.missing ? ` — ${tokens.filter((t) => !props.citations!.refs[t.key]).map((t) => t.key).join(', ')} not in the library` : '';
  const tip = `Citation ${rendered.text}${missingTip}`;
  return (
    <button
      key={key}
      type="button"
      className={`md-citation cite-${rendered.form} cite-${rendered.kind}${rendered.missing ? ' cite-missing' : ''}`}
      title={tip}
      data-citation={tokens.map((t) => t.key).join(';')}
      onClick={(e) => {
        e.stopPropagation();
        props.onCitation?.(tokens);
      }}
    >
      {rendered.form === 'brackets' ? `[${rendered.text}]` : rendered.form === 'parentheses' ? `(${rendered.text})` : rendered.text}
    </button>
  );
}

/** Render inline markdown: embeds, wikilinks, emphasis, colours, links. */
function renderInline(text: string, props: MarkdownProps, keyPrefix: string, inTable = false): Inline[] {
  const out: Inline[] = [];
  const citeSource = props.citations ? '|\\[(-?@[^\\]\\n]+?)\\]' : '';
  const re = new RegExp(`!\\[\\[([^\\[\\]\\n]+?)\\]\\]|\\[\\[([^\\[\\]\\n]+?)\\]\\]|(\\{\\{c\\d+::[\\s\\S]*?\\}\\})${citeSource}`, 'g');
  let cursor = 0;
  let k = 0;

  const pushPlain = (chunk: string) => {
    if (!chunk) return;
    out.push(...renderEmphasis(chunk, props, keyPrefix + 'p' + k++, inTable));
  };

  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    pushPlain(text.slice(cursor, idx));
    if (m[1] !== undefined) {
      out.push(renderEmbed(m[1], props, `${keyPrefix}e${k++}`));
    } else if (m[4] !== undefined) {
      const tokens = parseCitationInner(m[4]);
      if (tokens) out.push(renderCitationToken(tokens, props, `${keyPrefix}ct${k++}`));
      else out.push(m[0]);
    } else if (m[3] !== undefined) {
      // Cloze deletion: shown as a highlighted blank in notes.
      const c = findClozes(m[3])[0];
      if (c && props.cloze !== false) {
        out.push(
          <span key={`${keyPrefix}cz${k++}`} className="md-cloze" data-cloze={c.n} title={c.hint ? `Cloze ${c.n} · hint: ${c.hint}` : `Cloze ${c.n}`}>
            {c.hint ? <span className="md-cloze-hint">{c.hint}</span> : c.answer}
          </span>,
        );
      } else {
        out.push(m[3]);
      }
    } else {
      const inner = m[2];
      const pipe = inner.indexOf('|');
      const target = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
      const alias = pipe === -1 ? undefined : inner.slice(pipe + 1).trim();
      const hash = target.indexOf('#');
      const pagePart = (hash === -1 ? target : target.slice(0, hash)).trim();
      let heading = hash === -1 ? undefined : target.slice(hash + 1).trim();
      let tile: string | undefined;
      // `^tile` may follow the page (`[[Page^tile]]`) or the heading (`[[Page#Heading^tile]]`).
      const caret = heading !== undefined ? heading.indexOf('^') : pagePart.indexOf('^');
      if (caret !== -1) {
        if (heading !== undefined) {
          tile = heading.slice(caret + 1).trim();
          heading = heading.slice(0, caret).trim();
        } else {
          tile = pagePart.slice(caret + 1).trim();
        }
      }
      const page = caret !== -1 && heading === undefined ? pagePart.slice(0, caret).trim() : pagePart;
      const label = alias || target;
      const resolved = props.resolve ? props.resolve(page) !== null : false;
      const dest = [page || 'this page', heading ? `§ ${heading}` : '', tile ? `tile ${tile}` : ''].filter(Boolean).join(' → ');
      out.push(
        <button
          key={`${keyPrefix}w${k++}`}
          type="button"
          className={`wikilink${resolved ? '' : ' wikilink-missing'}${tile ? ' wikilink-tile' : ''}${heading ? ' wikilink-heading' : ''}`}
          title={resolved ? `Open ${dest}` : `“${page}” doesn’t exist yet — click to create it`}
          onClick={(e) => {
            e.stopPropagation();
            props.onWikiLink?.(page, heading || undefined, resolved, tile || undefined);
          }}
        >
          {label}
        </button>,
      );
    }
    cursor = idx + m[0].length;
  }
  pushPlain(text.slice(cursor));
  return out;
}

/** Maximum nesting of emphasis tokens (bold inside italic inside …). */
const MAX_EMPHASIS_DEPTH = 6;

// Bold/italic tokens allow the opposite delimiter inside them so nested
// emphasis (`**bold *and italic***`, `***both***`) is captured as one token.
// Triple delimiters come first so `***x***` is not split into `**` + `*`.
const EMPHASIS_RE =
  /(`[^`]+`)|(\*\*\*[^*\n]+\*\*\*)|(___[^_\n]+___)|(\*\*(?:[^*\n]|\*[^*\n]+\*)*\*\*)|(__(?:[^_\n]|_[^_\n]+_)*__)|(\+\+[^+]+\+\+)|(<u>[^<]+<\/u>)|(~~[^~]+~~)|(==[^=\n]+==(?:\{[^}\n]+\})?)|(\[[^\]\n]+\]\{[^}\n]+\})|(!\[[^\]\n]*\]\([^)\n]+\))|(\[[^\]\n]+\]\([^)\n]+\))|(\*(?!\*)(?:[^*\n]|\*\*[^*\n]+\*\*)*\*)|(_(?!_)(?:[^_\n]|__[^_\n]+__)*_)|(\^[^\s^]+\^)|(~[^\s~]+~)/g;
const EMPHASIS_TABLE_RE =
  /(`[^`]+`)|(\*\*\*[^*\n]+\*\*\*)|(\*\*(?:[^*\n]|\*[^*\n]+\*)*\*\*)|(\+\+[^+]+\+\+)|(<u>[^<]+<\/u>)|(~~[^~]+~~)|(==[^=\n]+==(?:\{[^}\n]+\})?)|(\[[^\]\n]+\]\{[^}\n]+\})|(!\[[^\]\n]*\]\([^)\n]+\))|(\[[^\]\n]+\]\([^)\n]+\))|(\*(?!\*)(?:[^*\n]|\*\*[^*\n]+\*\*)*\*)|(\^[^\s^]+\^)|(~[^\s~]+~)/g;

/**
 * Inline formatting:
 *   **bold**  *italic*  __bold__  _italic_  ++underline++  <u>underline</u>
 *   ~~strike~~  ^sup^  ~sub~  `code`
 *   ==highlight==  ==highlight=={#ffcc80}   (marker highlight, optional colour)
 *   [coloured text]{#d1436a}                 (text colour)
 *   [label](url)  ![alt](src)
 *   ***bold italic***  **bold *and italic***  (nesting)
 */
function renderEmphasis(text: string, props: MarkdownProps, keyPrefix: string, inTable = false, depth = 0): Inline[] {
  const out: Inline[] = [];
  // Inside table cells `_` is left alone so snake_case identifiers survive.
  // Bold/italic delimiters may nest (`***both***`, `**bold *and italic***`),
  // so the inner text of each token is rendered recursively.
  const re = inTable ? EMPHASIS_TABLE_RE : EMPHASIS_RE;
  let last = 0;
  let i = 0;
  let fk = 0;
  const pushText = (chunk: string, target: Inline[] = out) => {
    if (!chunk) return;
    if (props.glossaryTerms?.length) {
      const gm = findTermMatches(chunk, props.glossaryTerms, { caseSensitive: props.glossaryCaseSensitive });
      if (gm.length) {
        let gpos = 0;
        for (const m of gm) {
          if (m.start > gpos) target.push(chunk.slice(gpos, m.start));
          const label = chunk.slice(m.start, m.end);
          const info = { term: m.term, definition: m.definition, scope: m.scope, aiGenerated: m.aiGenerated };
          target.push(
            <button
              key={`${keyPrefix}g${fk++}`}
              type="button"
              className="glossary-term"
              data-term={m.term}
              aria-label={m.definition ? `${m.term}: ${m.definition}` : m.term}
              onMouseEnter={(e) => props.onGlossaryHover?.(info, e.currentTarget)}
              onMouseLeave={() => props.onGlossaryHoverEnd?.()}
              onFocus={(e) => props.onGlossaryHover?.(info, e.currentTarget)}
              onBlur={() => props.onGlossaryHoverEnd?.()}
              onClick={(e) => {
                e.stopPropagation();
                props.onGlossaryTerm?.({ id: m.termId, term: m.term, definition: m.definition });
              }}
            >
              {label}
            </button>,
          );
          gpos = m.end;
        }
        if (gpos < chunk.length) target.push(chunk.slice(gpos));
        return;
      }
    }
    if (props.onCite) {
      // Citation markers like [1] or [2] become small clickable chips.
      const parts = chunk.split(/(\[\d{1,2}\])/g);
      for (const part of parts) {
        if (!part) continue;
        const cm = /^\[(\d{1,2})\]$/.exec(part);
        if (cm) {
          const n = Number(cm[1]);
          target.push(
            <button key={`${keyPrefix}c${fk++}`} type="button" className="md-cite" title={`Source ${n}`} onClick={(e) => { e.stopPropagation(); props.onCite?.(n); }}>
              {n}
            </button>,
          );
        } else target.push(part);
      }
      return;
    }
    if (!props.fakeLinkTitles?.length) {
      target.push(chunk);
      return;
    }
    // Fake links: plain-text mentions of existing page titles become
    // clickable hints that turn into real [[wikilinks]].
    const matches = findFakeLinks(chunk, props.fakeLinkTitles);
    if (!matches.length) {
      target.push(chunk);
      return;
    }
    let pos = 0;
    for (const m of matches) {
      if (m.start > pos) target.push(chunk.slice(pos, m.start));
      target.push(
        <button
          key={`${keyPrefix}f${fk++}`}
          type="button"
          className="fakelink"
          title={`“${m.title}” is a page — click to turn this into a real link`}
          onClick={(e) => {
            e.stopPropagation();
            props.onConvertFakeLink?.(m.title);
          }}
        >
          {chunk.slice(m.start, m.end)}
        </button>,
      );
      pos = m.end;
    }
    if (pos < chunk.length) target.push(chunk.slice(pos));
  };
  // Inline text inside emphasis/links still gets glossary, citation and fake-link
  // treatment, and nested emphasis is rendered recursively.
  const inline = (chunk: string): Inline[] => {
    if (depth >= MAX_EMPHASIS_DEPTH) {
      const nodes: Inline[] = [];
      pushText(chunk, nodes);
      return nodes;
    }
    return renderEmphasis(chunk, props, `${keyPrefix}n${i++}`, inTable, depth + 1);
  };
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) pushText(text.slice(last, idx));
    const tok = m[0];
    const key = `${keyPrefix}e${i++}`;
    if (tok.startsWith('`')) {
      out.push(<code key={key}>{tok.slice(1, -1)}</code>);
    } else if (tok.startsWith('***')) {
      out.push(
        <strong key={key}>
          <em>{inline(tok.slice(3, -3))}</em>
        </strong>,
      );
    } else if (tok.startsWith('___')) {
      out.push(
        <strong key={key}>
          <em>{inline(tok.slice(3, -3))}</em>
        </strong>,
      );
    } else if (tok.startsWith('**') || tok.startsWith('__')) {
      out.push(<strong key={key}>{inline(tok.slice(2, -2))}</strong>);
    } else if (tok.startsWith('++')) {
      out.push(<u key={key}>{inline(tok.slice(2, -2))}</u>);
    } else if (tok.startsWith('<u>')) {
      out.push(<u key={key}>{inline(tok.slice(3, -4))}</u>);
    } else if (tok.startsWith('~~')) {
      out.push(<del key={key}>{inline(tok.slice(2, -2))}</del>);
    } else if (tok.startsWith('==')) {
      const hm = /^==([^=]+)==(?:\{([^}]+)\})?$/.exec(tok);
      if (hm) {
        const color = hm[2]?.trim();
        out.push(
          <mark key={key} className="hl" style={color ? ({ '--hl': color } as React.CSSProperties) : undefined}>
            {inline(hm[1])}
          </mark>,
        );
      } else out.push(tok);
    } else if (tok.startsWith('[') && tok.includes(']{')) {
      const cm = /^\[([^\]]+)\]\{([^}]+)\}$/.exec(tok);
      if (cm) {
        out.push(
          <span key={key} className="md-color" style={{ color: cm[2].trim() }}>
            {inline(cm[1])}
          </span>,
        );
      } else out.push(tok);
    } else if (tok.startsWith('![')) {
      const im = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(tok);
      const src = im ? resolveSrc(im[2], props) : undefined;
      if (im && src) out.push(renderImage(src, im[1], undefined, props, key));
      else out.push(tok);
    } else if (tok.startsWith('[')) {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      if (mm) {
        // A PDF jump-back link whose file name contains `)` was cut short by the
        // link syntax; stitch it back together with the text that follows it.
        const repaired = repairPdfLink(mm[2], text.slice(idx + tok.length));
        const anchor = repaired ? repaired.anchor : parsePdfHref(mm[2]);
        if (anchor) {
          // Jump-back link to a place in a PDF: a compact chip that opens the reader there.
          out.push(
            <button
              key={key}
              type="button"
              className="pdf-anchor-btn"
              title={`Jump to p. ${anchor.page} in ${anchor.path.split('/').pop() ?? anchor.path}`}
              data-pdf-page={anchor.page}
              data-pdf-path={anchor.path}
              onClick={(e) => {
                e.stopPropagation();
                props.onPdfAnchor?.(anchor, mm[1]);
              }}
            >
              {mm[1]}
            </button>,
          );
        } else {
          out.push(
            <a key={key} href={mm[2]} target="_blank" rel="noreferrer noopener">
              {inline(mm[1])}
            </a>,
          );
        }
      } else out.push(tok);
    } else if (tok.startsWith('^')) {
      out.push(<sup key={key}>{inline(tok.slice(1, -1))}</sup>);
    } else if (tok.startsWith('~')) {
      out.push(<sub key={key}>{inline(tok.slice(1, -1))}</sub>);
    } else {
      out.push(<em key={key}>{inline(tok.slice(1, -1))}</em>);
    }
    last = idx + tok.length;
    // A repaired PDF link also consumes the stray text that followed it.
    if (tok.startsWith('[') && !tok.startsWith('![')) {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      const repaired = mm ? repairPdfLink(mm[2], text.slice(last)) : null;
      if (repaired) last += text.slice(last).length - repaired.tail.length;
    }
  }
  if (last < text.length) pushText(text.slice(last));
  return out;
}

interface Block {
  kind: 'h' | 'p' | 'ul' | 'ol' | 'code' | 'quote' | 'hr' | 'table' | 'callout' | 'columns' | 'bibliography';
  /** Bibliography directive: include the whole library. */
  all?: boolean;
  level?: number;
  lines?: string[];
  lang?: string;
  ordered?: boolean;
  rows?: string[][];
  table?: ParsedTable;
  tone?: string;
  title?: string;
  /** Columns block: the markdown of each column. */
  cols?: string[];
  /** Columns block: relative column widths (null = equal). */
  widths?: number[] | null;
  /** Per-block alignment from a preceding `<!-- align:… -->` directive. */
  align?: BlockAlign;
}

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  // Alignment directive waiting for the next block.
  let pendingAlign: BlockAlign | null = null;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const directive = parseAlignDirective(line);
    if (directive) {
      pendingAlign = directive;
      i++;
      continue;
    }
    const bib = parseBibliographyDirective(line);
    if (bib) {
      blocks.push({ kind: 'bibliography', all: bib.all });
      i++;
      continue;
    }
    const before = blocks.length;
    i = parseBlockAt(lines, i, blocks);
    if (pendingAlign && blocks.length > before) {
      blocks[blocks.length - 1].align = pendingAlign;
      pendingAlign = null;
    }
  }
  return blocks;
}

/** Parse the block starting at `start`; returns the index of the next line. */
function parseBlockAt(lines: string[], start: number, blocks: Block[]): number {
  let i = start;
  const line = lines[i];
    // columns block: <!-- synapse:columns --> … <!-- /synapse:columns -->
    if (/^<!--\s*synapse:columns(?:\s|\s*-->)/.test(line.trim())) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== COLUMN_CLOSE) j++;
      if (j < lines.length) {
        const parsed = parseColumnsBlock(lines.slice(i, j + 1).join('\n'));
        if (parsed) blocks.push({ kind: 'columns', cols: parsed.cols, widths: parsed.widths });
        return j + 1;
      }
    }
    // fenced code
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) body.push(lines[i++]);
      i++;
      blocks.push({ kind: 'code', lang, lines: body });
      return i;
    }
    // heading
    const h = /^(#{1,4})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      blocks.push({ kind: 'h', level: h[1].length, lines: [h[2]] });
      return i + 1;
    }
    // hr
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) {
      blocks.push({ kind: 'hr' });
      return i + 1;
    }
    // callout  > [!note] Title
    const co = /^>\s*\[!([\w-]+)\]\s*(.*)$/.exec(line);
    if (co) {
      const body: string[] = [];
      i++;
      while (i < lines.length && /^>/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''));
      const tone = co[1].toLowerCase();
      blocks.push({ kind: 'callout', tone, title: co[2] || getCalloutDef(tone).name, lines: body });
      return i;
    }
    // blockquote
    if (/^>\s?/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push({ kind: 'quote', lines: body });
      return i;
    }
    // table (optionally followed by a `<!-- synapse:table … -->` metadata comment)
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const start = i;
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) i++;
      if (i < lines.length && /^\s*<!--\s*synapse:table\b/.test(lines[i])) i++;
      const parsed = parseTable(lines.slice(start, i).join('\n'));
      if (parsed) blocks.push({ kind: 'table', rows: [parsed.header, ...parsed.rows], table: parsed });
      return i;
    }
    // lists (nested items are kept with their indentation)
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        // Keep the leading indentation so nested items can be rebuilt as sub-lists.
        items.push(lines[i].replace(/^(\s*)([-*+]|\d+[.)])\s+/, '$1'));
        i++;
      }
      blocks.push({ kind: ordered ? 'ol' : 'ul', lines: items, ordered });
      return i;
    }
    // paragraph
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4})\s/.test(lines[i]) &&
      !lines[i].trim().startsWith('```') &&
      !/^>\s?/.test(lines[i]) &&
      !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])
    ) {
      para.push(lines[i++]);
    }
    // Always make progress: a line that matched none of the block starts above
    // (e.g. "##### heading") would otherwise loop forever.
    if (para.length === 0) para.push(lines[i++]);
    blocks.push({ kind: 'p', lines: para });
    return i;
}

interface ListItemNode {
  text: string;
  children: ListItemNode[];
}

/**
 * Turn flat list lines (with leading indentation) into a nested tree.
 * Two spaces (or a tab) per level; a deeper line becomes a child of the
 * previous item, a shallower line closes levels.
 */
function buildListTree(lines: string[]): ListItemNode[] {
  const roots: ListItemNode[] = [];
  const stack: { indent: number; node: ListItemNode }[] = [];
  for (const raw of lines) {
    const indent = raw.length - raw.trimStart().length;
    const node: ListItemNode = { text: raw.trimStart(), children: [] };
    while (stack.length && indent <= stack[stack.length - 1].indent) stack.pop();
    if (stack.length) stack[stack.length - 1].node.children.push(node);
    else roots.push(node);
    stack.push({ indent, node });
  }
  return roots;
}

function renderListTree(nodes: ListItemNode[], props: MarkdownProps, keyPrefix: string, ordered: boolean): React.ReactNode {
  const Tag = ordered ? 'ol' : 'ul';
  return (
    <Tag key={keyPrefix}>
      {nodes.map((n, i) => {
        const key = `${keyPrefix}-${i}`;
        const task = /^\[([ xX])\]\s+(.*)$/.exec(n.text);
        const item = task ? (
          <li key={key} className={`md-task${task[1].toLowerCase() === 'x' ? ' done' : ''}`}>
            <span className="md-check" aria-hidden="true">
              {task[1].toLowerCase() === 'x' ? '✓' : ''}
            </span>
            <span>{renderInline(task[2], props, key)}</span>
            {n.children.length > 0 && renderListTree(n.children, props, `${key}-c`, ordered)}
          </li>
        ) : (
          <li key={key}>
            {renderInline(n.text, props, key)}
            {n.children.length > 0 && renderListTree(n.children, props, `${key}-c`, ordered)}
          </li>
        );
        return item;
      })}
    </Tag>
  );
}

const CELL_LIST_ITEM = /^\s*([-*+•]|\d+[.)])\s+(.*)$/;

/**
 * Render a table cell. Cells are single-line in Markdown, so line breaks are
 * written as `<br>`; when the lines are list items (`- a<br>- b` or
 * `1. a<br>2. b`) they are rendered as a real bullet/numbered list.
 */
function renderTableCell(text: string, props: MarkdownProps, keyPrefix: string): React.ReactNode {
  const parts = text
    .split(/<br\s*\/?>|\n/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.some((p) => CELL_LIST_ITEM.test(p))) return renderInline(text, props, keyPrefix, true);
  const out: React.ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < parts.length) {
    const m = CELL_LIST_ITEM.exec(parts[i]);
    if (!m) {
      out.push(
        <span key={`${keyPrefix}-t${k++}`} className="md-cell-line">
          {renderInline(parts[i], props, `${keyPrefix}-t${k}`, true)}
        </span>,
      );
      i++;
      continue;
    }
    const ordered = /\d/.test(m[1]);
    const start = ordered ? parseInt(m[1], 10) : 1;
    const items: string[] = [];
    while (i < parts.length) {
      const mm = CELL_LIST_ITEM.exec(parts[i]);
      if (!mm || /\d/.test(mm[1]) !== ordered) break;
      items.push(mm[2]);
      i++;
    }
    const Tag = ordered ? 'ol' : 'ul';
    const listKey = `${keyPrefix}-l${k++}`;
    out.push(
      <Tag key={listKey} className="md-cell-list" start={ordered && start !== 1 ? start : undefined}>
        {items.map((it, ii) => (
          <li key={ii}>{renderInline(it, props, `${listKey}-${ii}`, true)}</li>
        ))}
      </Tag>,
    );
  }
  return <>{out}</>;
}

/** Render inline markdown only (wikilinks, emphasis, highlights) for compact previews. */
export function MarkdownInline(props: MarkdownProps): React.ReactElement {
  return <>{renderInline(props.source, props, 'i')}</>;
}

export function MarkdownView(props: MarkdownProps): React.ReactElement {
  const { source, compact, bare } = props;
  // Nested renders (quotes, callouts, columns, embeds) share the parent's image counter.
  const imageIndex = props.imageIndex ?? (props.onImageClick ? { next: 0 } : undefined);
  const viewProps: MarkdownProps = imageIndex === props.imageIndex ? props : { ...props, imageIndex };
  const blocks = parseBlocks(source);
  const [collapsed, setCollapsed] = React.useState<Set<number>>(() => new Set());
  const toggleSection = (bi: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(bi)) next.delete(bi);
      else next.add(bi);
      return next;
    });
  // Index of the next heading at the same or a higher level, or -1 when the section runs to the end.
  const sectionEnd = (bi: number): number => {
    const level = blocks[bi].level ?? 1;
    for (let j = bi + 1; j < blocks.length; j++) {
      if (blocks[j].kind === 'h' && (blocks[j].level ?? 1) <= level) return j;
    }
    return -1;
  };
  const content = blocks.map((b, bi) => {
        const key = `b${bi}`;
        // Hide blocks that sit inside a collapsed heading section.
        for (let h = bi - 1; h >= 0; h--) {
          if (blocks[h].kind !== 'h') continue;
          const level = blocks[h].level ?? 1;
          if (level < (b.kind === 'h' ? (b.level ?? 1) : Infinity)) {
            if (collapsed.has(h)) return null;
            break;
          }
        }
        const node = renderBlock(b, bi, key, viewProps);
        if (!node) return null;
        // A per-block alignment directive wraps just this block so it can differ from the tile's alignment.
        if (b.align) {
          return (
            <div key={key} className={`md-align md-align-${b.align}`} data-align={b.align}>
              {node}
            </div>
          );
        }
        return node;
      });
  if (bare) return <>{content}</>;
  return <div className={`md${compact ? ' md-compact' : ''}${viewProps.centerImages === false ? '' : ' md-img-center'}`}>{content}</div>;

  function renderBlock(b: Block, bi: number, key: string, props: MarkdownProps): React.ReactNode {
    switch (b.kind) {
      case 'h': {
            const Tag = (`h${Math.min(4, (b.level ?? 1) + 1)}`) as 'h2' | 'h3' | 'h4' | 'h5';
            const end = sectionEnd(bi);
            const hasBody = end === -1 ? bi < blocks.length - 1 : end > bi + 1;
            const isCollapsed = collapsed.has(bi);
            return (
              <Tag key={key} id={slugify(b.lines![0])} className={`md-heading${hasBody ? ' md-heading-toggle' : ''}${isCollapsed ? ' collapsed' : ''}`}>
                {hasBody && (
                  <button
                    type="button"
                    className="md-heading-caret"
                    aria-expanded={!isCollapsed}
                    aria-label={isCollapsed ? 'Expand section' : 'Collapse section'}
                    title={isCollapsed ? 'Expand section' : 'Collapse section'}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSection(bi);
                    }}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                )}
                {renderInline(b.lines![0], props, key)}
              </Tag>
            );
          }
      case 'p': {
            // Single newlines inside a paragraph are hard line breaks (like Obsidian),
            // so pressing Enter in the editor shows as a new line in the read view too.
            const lines = b.lines!;
            // A paragraph that is only a block reference (`![[Page#Heading]]`) renders
            // as a block-level embed rather than inside a <p>, which can't hold divs.
            const onlyEmbed = lines.length === 1 && /^\s*!\[\[[^\[\]\n]+?\]\]\s*$/.test(lines[0]) && !!props.resolveEmbed;
            if (onlyEmbed) return <React.Fragment key={key}>{renderInline(lines[0], props, `${key}-l0`)}</React.Fragment>;
            // An alignment directive written on its own line inside a paragraph
            // (e.g. after a single Enter in the editor) still aligns the lines below it.
            const segments: { align: BlockAlign | null; lines: string[] }[] = [{ align: null, lines: [] }];
            for (const line of lines) {
              const a = parseAlignDirective(line);
              if (a) segments.push({ align: a, lines: [] });
              else segments[segments.length - 1].lines.push(line);
            }
            const renderLines = (segLines: string[], segIndex: number) =>
              segLines.map((line, li) => (
                <React.Fragment key={`${key}-s${segIndex}-l${li}`}>
                  {li > 0 && <br />}
                  {renderInline(line, props, `${key}-s${segIndex}-l${li}`)}
                </React.Fragment>
              ));
            if (segments.length === 1) return <p key={key}>{renderLines(lines, 0)}</p>;
            return (
              <React.Fragment key={key}>
                {segments.map((seg, si) => {
                  if (!seg.lines.length) return null;
                  if (!seg.align) return <p key={`${key}-s${si}`}>{renderLines(seg.lines, si)}</p>;
                  return (
                    <div key={`${key}-s${si}`} className={`md-align md-align-${seg.align}`} data-align={seg.align}>
                      <p>{renderLines(seg.lines, si)}</p>
                    </div>
                  );
                })}
              </React.Fragment>
            );
          }
      case 'ul':
            return renderListTree(buildListTree(b.lines!), props, key, false);
      case 'ol':
            return renderListTree(buildListTree(b.lines!), props, key, true);
      case 'code': {
            const lang = (b.lang ?? '').trim().toLowerCase();
            const renderer = lang ? getPluginSnapshot().codeBlocks.find((c) => c.language.toLowerCase() === lang) : undefined;
            if (renderer) {
              return (
                <div key={key} className="md-code-plugin" data-lang={lang}>
                  {renderer.render({ code: b.lines!.join('\n'), pageId: props.pageId, tileId: props.tileId })}
                </div>
              );
            }
            return (
              <pre key={key} className="md-code">
                <code>{b.lines!.join('\n')}</code>
              </pre>
            );
          }
      case 'quote':
            return (
              <blockquote key={key}>
                <MarkdownView {...props} source={b.lines!.join('\n')} compact bare />
              </blockquote>
            );
      case 'hr':
            return <hr key={key} />;
      case 'bibliography': {
            if (!props.bibliography) return null;
            const entries = props.bibliography({ all: !!b.all });
            const numeric = getCitationStyle(props.citationStyle).kind === 'numeric';
            return (
              <ol key={key} className={`md-bibliography${numeric ? ' md-bibliography-numeric' : ''}`}>
                {entries.length === 0 ? (
                  <li className="md-bib-empty">No references to list yet. Cite one with [@key].</li>
                ) : (
                  entries.map((e) => (
                    <li key={e.key} className="md-bib-entry" data-key={e.key}>
                      {numeric && e.number !== undefined ? <span className="md-bib-num">{e.number}.</span> : null}
                      <span className="md-bib-text">
                        {citationRuns(e.formatted).map((r, ri) => (r.italic ? <em key={ri}>{r.text}</em> : <React.Fragment key={ri}>{r.text}</React.Fragment>))}
                      </span>
                    </li>
                  ))
                )}
              </ol>
            );
          }
      case 'table': {
            const t = b.table!;
            const layout = layoutTable(t);
            const style = t.style;
            const vars = tableVars(style) as React.CSSProperties;
            return (
              <div key={key} className="md-table-wrap">
                <table className={tableClasses(style)} style={vars}>
                  <thead>
                    <tr>
                      {layout[0].map((cell, ci) =>
                        cell ? (
                          <th
                            key={ci}
                            colSpan={cell.cs > 1 ? cell.cs : undefined}
                            rowSpan={cell.rs > 1 ? cell.rs : undefined}
                            style={{ textAlign: t.align[cell.c], ...cellStyle(t, 0, cell.c) }}
                          >
                            {renderTableCell(cell.text, props, `${key}-h${ci}`)}
                          </th>
                        ) : null,
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {layout.slice(1).map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) =>
                          cell ? (
                            <td
                              key={ci}
                              colSpan={cell.cs > 1 ? cell.cs : undefined}
                              rowSpan={cell.rs > 1 ? cell.rs : undefined}
                              style={{ textAlign: t.align[cell.c], ...cellStyle(t, cell.r, cell.c) }}
                            >
                              {renderTableCell(cell.text, props, `${key}-${ri}-${ci}`)}
                            </td>
                          ) : null,
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
      case 'columns': {
            const cols = b.cols ?? [];
            const template = columnsTemplate(b.widths, cols.length);
            return (
              <div key={key} className="md-columns" data-cols={cols.length} style={{ '--md-cols': cols.length, gridTemplateColumns: template } as React.CSSProperties}>
                {cols.map((col, ci) => (
                  <div key={ci} className="md-column">
                    {col.trim() ? <MarkdownView {...props} source={col} compact bare /> : null}
                  </div>
                ))}
              </div>
            );
          }
      case 'callout': {
            const def = getCalloutDef(b.tone ?? 'note');
            const style = def.style;
            return (
              <div key={key} className={`md-callout md-callout-${def.id}`} style={calloutStyle(style)}>
                <div className="md-callout-title" style={calloutTitleStyle(style)}>
                  {style.icon ? `${style.icon} ` : ''}
                  {b.title}
                </div>
                <div className="md-callout-body">
                  <MarkdownView {...props} source={b.lines!.join('\n')} compact bare />
                </div>
              </div>
            );
      }
    }
  }
}
