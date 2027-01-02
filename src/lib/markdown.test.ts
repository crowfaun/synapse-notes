import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { MarkdownView } from './markdown';

describe('markdown robustness', () => {
  it('renders a trailing empty heading without hanging', () => {
    const src = '# Central nervous system\nSome text\n# \n';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: src }));
    expect(html).toContain('Central nervous system');
  });
  it('renders a callout with plain multi-line body', () => {
    const src = '> [!note] Title\n> line one\n> line two';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: src }));
    expect(html).toContain('line one');
  });
});

describe('table cell inline formatting', () => {
  it('renders bold, italic, code and highlights inside cells', () => {
    const src = '| Drug | Note |\n| --- | --- |\n| **ACEi** | *first line* `a|b` ==key== |';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: src }));
    expect(html).toContain('<strong>ACEi</strong>');
    expect(html).toContain('<em>first line</em>');
    expect(html).toContain('<code>a|b</code>');
    expect(html).toContain('class="hl"');
  });

  it('renders bullet and numbered lists inside cells', () => {
    const src = '| Feature | Detail |\n| --- | --- |\n| Signs | - fever<br>- cough<br>- rash |\n| Steps | 1. ABC<br>2. defibrillate |';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: src }));
    expect(html).toContain('class="md-cell-list"');
    expect(html).toContain('<li>fever</li>');
    expect(html).toContain('<li>cough</li>');
    expect(html).toContain('<li>rash</li>');
    expect(html).toContain('<ol class="md-cell-list">');
    expect(html).toContain('<li>ABC</li>');
    expect(html).toContain('<li>defibrillate</li>');
  });

  it('leaves underscores in identifiers alone inside cells', () => {
    const src = '| Marker | Meaning |\n| --- | --- |\n| troponin_I | raised in MI |';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: src }));
    expect(html).toContain('troponin_I');
    expect(html).not.toContain('<em>');
  });
});

describe('per-block alignment directives', () => {
  it('wraps only the block that follows the directive', () => {
    const src = 'Left paragraph.\n\n<!-- align:center -->\nCentred paragraph.\n\nRight paragraph.';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: src }));
    expect(html).toContain('md-align md-align-center');
    expect(html).toContain('Centred paragraph.');
    // The directive itself is never rendered as text.
    expect(html).not.toContain('align:center');
    // Only one block is wrapped.
    expect(html.match(/md-align /g)?.length).toBe(1);
  });

  it('aligns a single image without affecting surrounding paragraphs', () => {
    const src = 'Intro.\n\n<!-- align:right -->\n![diagram](attachments/d.png)\n\nOutro.';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: src, resolveAttachment: (p) => `data:image/png;base64,${p}` }));
    expect(html).toContain('md-align md-align-right');
    expect(html).toContain('<img');
    expect(html).toContain('Intro.');
    expect(html).toContain('Outro.');
  });

  it('supports justify and left directives', () => {
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: '<!-- align:justify -->\nJustified text.' }));
    expect(html).toContain('md-align-justify');
    const left = renderToStaticMarkup(React.createElement(MarkdownView, { source: '<!-- align:left -->\nLeft text.' }));
    expect(left).toContain('md-align-left');
  });

  it('applies to headings and lists too', () => {
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: '<!-- align:center -->\n## Centred heading\n\n<!-- align:right -->\n- item one\n- item two' }));
    expect(html).toContain('md-align-center');
    expect(html).toContain('md-align-right');
    expect(html).toContain('Centred heading');
    expect(html).toContain('item one');
  });
});

describe('images in notes', () => {
  const resolveAttachment = (p: string) => `data:image/png;base64,${p}`;

  it('centres images by default, for both embed syntaxes', () => {
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: '![[a.png]]\n\n![b](b.png)', resolveAttachment }));
    expect(html).toContain('md md-img-center');
    expect(html.match(/class="md-embed"/g)?.length).toBe(2);
  });

  it('lets a per-image directive override the default centring', () => {
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: '<!-- align:right -->\n![[a.png]]', resolveAttachment }));
    expect(html).toContain('md-align md-align-right');
    expect(html).toContain('md-img-center');
  });

  it('can opt out of centring for left-aligned contexts', () => {
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: '![[a.png]]', resolveAttachment, centerImages: false }));
    expect(html).not.toContain('md-img-center');
  });

  it('renders PDF jump-back links as in-app buttons, including legacy links cut short by a parenthesis', () => {
    // Stored by the old encoder: raw parentheses in the name, so Markdown ended the link at the `)` in "(Hal Blumenfeld)".
    const legacy = '> synapses onto the secondary sensory neurons\n>\n> [↗ p. 57](synapse-pdf://attachments/Neuroanatomy%20through%20Clinical%20Cases%2C%203e%20(Hal%20Blumenfeld).pdf#page=57)';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: legacy }));
    expect(html).toContain('class="pdf-anchor-btn"');
    expect(html).toContain('data-pdf-page="57"');
    expect(html).toContain('data-pdf-path="attachments/Neuroanatomy through Clinical Cases, 3e (Hal Blumenfeld).pdf"');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('.pdf#page=57)');
  });

  it('renders new PDF links with parentheses in the name as buttons without stray text', () => {
    const href = 'synapse-pdf://attachments/Neuroanatomy%20through%20Clinical%20Cases,%203e%20%28Hal%20Blumenfeld%29.pdf#page=57';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: `> Quote\n>\n> [↗ p. 57](${href})` }));
    expect(html).toContain('class="pdf-anchor-btn"');
    expect(html).toContain('data-pdf-path="attachments/Neuroanatomy through Clinical Cases, 3e (Hal Blumenfeld).pdf"');
    expect(html).not.toContain('<a ');
  });

  it('wraps images in clickable buttons that report their render-order index', () => {
    const clicks: number[] = [];
    const html = renderToStaticMarkup(
      React.createElement(MarkdownView, {
        source: '![[a.png]]\n\n> [!note] Quoted\n> ![b](b.png)\n\n![[Page#Heading]]',
        resolveAttachment,
        onImageClick: (i) => clicks.push(i),
        activeImage: 1,
      }),
    );
    expect(html.match(/class="md-img/g)?.length).toBe(2);
    expect(html).toContain('data-img-index="0"');
    expect(html).toContain('data-img-index="1"');
    expect(html).toContain('md-img active');
  });
});

describe('columns blocks', () => {
  it('renders a columns block as a grid of columns', () => {
    const src = '<!-- synapse:columns -->\nLeft **bold**\n<!-- synapse:column -->\nRight text\n<!-- /synapse:columns -->';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: src }));
    expect(html).toContain('class="md-columns"');
    expect(html).toContain('data-cols="2"');
    expect(html).toContain('class="md-column"');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('Right text');
    expect(html).not.toContain('synapse:columns');
  });

  it('renders markdown inside each column and leaves surrounding blocks alone', () => {
    const src = 'Before\n\n<!-- synapse:columns -->\n## Left\n- one\n- two\n<!-- synapse:column -->\n> quoted\n<!-- /synapse:columns -->\n\nAfter';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: src }));
    expect(html).toContain('Before');
    expect(html).toContain('After');
    expect(html).toContain('Left');
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('<blockquote>');
  });

  it('supports three columns and empty columns', () => {
    const src = '<!-- synapse:columns -->\nA\n<!-- synapse:column -->\n<!-- synapse:column -->\nC\n<!-- /synapse:columns -->';
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: src }));
    expect(html).toContain('data-cols="3"');
    expect((html.match(/class="md-column"/g) ?? []).length).toBe(3);
  });
});

describe('cloze deletions in notes', () => {
  it('renders cloze deletions as highlighted blanks', () => {
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: 'The {{c1::left ventricle}} pumps to the {{c2::aorta::big artery}}.' }));
    expect(html).toContain('class="md-cloze"');
    expect(html).toContain('data-cloze="1"');
    expect(html).toContain('left ventricle');
    expect(html).toContain('md-cloze-hint');
    expect(html).toContain('big artery');
    expect(html).not.toContain('{{c1::');
  });

  it('renders clozes inside lists and tables', () => {
    const list = renderToStaticMarkup(React.createElement(MarkdownView, { source: '- The {{c1::mitral valve}} is on the left' }));
    expect(list).toContain('md-cloze');
    const table = renderToStaticMarkup(React.createElement(MarkdownView, { source: '| Drug | Target |\n| --- | --- |\n| ACEi | {{c1::RAAS}} |' }));
    expect(table).toContain('md-cloze');
  });

  it('can be turned off for quiz answers', () => {
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: 'The {{c1::left ventricle}} pumps.', cloze: false }));
    expect(html).not.toContain('md-cloze');
    expect(html).toContain('left ventricle');
  });
});

describe('block references', () => {
  it('renders an embed via resolveEmbed', () => {
    const html = renderToStaticMarkup(
      React.createElement(MarkdownView, {
        source: 'See ![[Heart Failure#Definition]] here.',
        resolveEmbed: (page, heading) => (page === 'Heart Failure' && heading === 'Definition' ? React.createElement('span', { className: 'embedded' }, 'A syndrome') : null),
      }),
    );
    expect(html).toContain('class="md-blockref"');
    expect(html).toContain('data-embed="Heart Failure#Definition"');
    expect(html).toContain('A syndrome');
  });

  it('shows a chip when a block reference cannot be resolved', () => {
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: 'See ![[Missing#Heading]].', resolveEmbed: () => null }));
    expect(html).toContain('md-blockref-missing');
    expect(html).toContain('Missing#Heading');
  });

  it('leaves plain embeds alone when no resolver is given', () => {
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: '![[Heart Failure#Definition]]' }));
    expect(html).toContain('md-file-chip');
    expect(html).not.toContain('md-blockref');
  });
});
describe('glossary terms inside inline formatting', () => {
  const terms = [{ id: 't1', term: 'Atrial systole', definition: 'Contraction of the atria.' }];
  const render = (source: string) => renderToStaticMarkup(React.createElement(MarkdownView, { source, glossaryTerms: terms }));

  it('highlights a bolded term inside <strong>', () => {
    const html = render('1. **Atrial systole** — adds the last ~20% of filling.');
    expect(html).toContain('<strong><button');
    expect(html).toContain('class="glossary-term"');
    expect(html).toContain('data-term="Atrial systole"');
    expect(html).toContain('>Atrial systole</button></strong>');
  });

  it('highlights terms in italic, underline, strike, highlight, colour, links and sup/sub', () => {
    for (const src of ['*Atrial systole*', '++Atrial systole++', '~~Atrial systole~~', '==Atrial systole==', '[Atrial systole]{#d1436a}', '[Atrial systole](https://example.com)', '^Atrial systole^', '~Atrial systole~']) {
      expect(render(src), src).toContain('class="glossary-term"');
    }
  });

  it('still highlights plain text and leaves code spans alone', () => {
    expect(render('During atrial systole the atria contract.')).toContain('class="glossary-term"');
    const code = render('`Atrial systole`');
    expect(code).not.toContain('glossary-term');
    expect(code).toContain('<code>Atrial systole</code>');
  });

  it('keeps surrounding bold text intact when only part of it is a term', () => {
    const html = render('**Early atrial systole phase**');
    expect(html).toContain('<strong>Early <button');
    expect(html).toContain('</button> phase</strong>');
  });

  it('uses a styled hover card instead of the native title tooltip', () => {
    const html = render('During atrial systole the atria contract.');
    expect(html).not.toContain('title="Atrial systole');
    expect(html).toContain('aria-label="Atrial systole: Contraction of the atria."');
  });

  it('passes the term scope and AI flag to the hover handler', () => {
    const terms = [{ id: 't1', term: 'Preload', definition: 'Stretch before contraction.', scope: { kind: 'vault' as const }, aiGenerated: true }];
    const html = renderToStaticMarkup(React.createElement(MarkdownView, { source: 'Preload rises with volume.', glossaryTerms: terms }));
    expect(html).toContain('class="glossary-term"');
    expect(html).toContain('data-term="Preload"');
    expect(html).toContain('aria-label="Preload: Stretch before contraction."');
  });
});
describe('nested bold and italic', () => {
  const render = (source: string) => renderToStaticMarkup(React.createElement(MarkdownView, { source }));

  it('renders ***text*** as bold italic', () => {
    const html = render('***Atrial systole*** is the first phase');
    expect(html).toContain('<strong><em>Atrial systole</em></strong>');
    expect(html).not.toContain('*');
  });

  it('renders ___text___ as bold italic', () => {
    expect(render('___both___')).toContain('<strong><em>both</em></strong>');
  });

  it('renders italic nested inside bold: **bold *and italic***', () => {
    const html = render('**bold *and italic***');
    expect(html).toContain('<strong>bold <em>and italic</em></strong>');
  });

  it('renders bold nested inside italic: *italic **and bold***', () => {
    const html = render('*italic **and bold***');
    expect(html).toContain('<em>italic <strong>and bold</strong></em>');
  });

  it('still renders plain bold and plain italic', () => {
    expect(render('**bold**')).toContain('<strong>bold</strong>');
    expect(render('*italic*')).toContain('<em>italic</em>');
  });

  it('highlights glossary terms inside bold italic', () => {
    const html = renderToStaticMarkup(
      React.createElement(MarkdownView, { source: '***Atrial systole***', glossaryTerms: [{ id: 't1', term: 'Atrial systole', definition: 'x' }] }),
    );
    expect(html).toContain('<strong><em><button');
    expect(html).toContain('class="glossary-term"');
  });
});