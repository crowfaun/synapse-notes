/**
 * Page templates: reusable starting points for new pages.
 *
 * Built-in templates cover common medical-school note structures; users can
 * also save any page's tiles as their own template.
 */
import type { PageTemplate, Tile } from './types';
import { uid } from './id';

/** Built-in templates. Tiles use placeholder ids that are replaced on creation. */
export const DEFAULT_TEMPLATES: PageTemplate[] = [
  {
    id: 'tpl-blank',
    name: 'Blank page',
    description: 'A single empty note.',
    tiles: [{ id: 'main', type: 'note', x: 0, y: 0, w: 560, h: 320, content: '# {{title}}\n\n' }],
  },
  {
    id: 'tpl-disease',
    name: 'Disease / condition',
    description: 'Definition, pathophysiology, clinical features, investigations and management.',
    tags: ['condition'],
    tiles: [
      {
        id: 'main',
        type: 'note',
        x: 0,
        y: 0,
        w: 560,
        h: 560,
        content: [
          '# {{title}}',
          '',
          '## Definition',
          '',
          '## Epidemiology',
          '',
          '## Pathophysiology',
          '',
          '## Clinical features',
          '- ',
          '',
          '## Investigations',
          '- ',
          '',
          '## Management',
          '- ',
          '',
          '## Complications',
          '- ',
        ].join('\n'),
      },
      { id: 'tpl-callout', type: 'callout', x: 600, y: 0, w: 320, h: 170, tone: 'amber', title: 'High-yield pearl', content: 'Add a key exam point here.' },
      { id: 'tpl-fc', type: 'flashcards', x: 600, y: 200, w: 340, h: 260, cardIds: [] },
    ],
  },
  {
    id: 'tpl-drug',
    name: 'Drug / pharmacology',
    description: 'Mechanism, indications, adverse effects and monitoring.',
    tags: ['pharmacology'],
    tiles: [
      {
        id: 'main',
        type: 'note',
        x: 0,
        y: 0,
        w: 560,
        h: 520,
        content: [
          '# {{title}}',
          '',
          '## Class & mechanism',
          '',
          '## Indications',
          '- ',
          '',
          '## Adverse effects',
          '- ',
          '',
          '## Contraindications & cautions',
          '- ',
          '',
          '## Monitoring',
          '- ',
        ].join('\n'),
      },
      { id: 'tpl-callout', type: 'callout', x: 600, y: 0, w: 320, h: 170, tone: 'rose', title: 'Safety alert', content: 'Add a dangerous interaction or adverse effect.' },
      { id: 'tpl-fc', type: 'flashcards', x: 600, y: 200, w: 340, h: 260, cardIds: [] },
    ],
  },
  {
    id: 'tpl-lecture',
    name: 'Lecture notes',
    description: 'A main note plus a checklist of follow-up tasks and a callout for questions.',
    tags: ['lecture'],
    tiles: [
      { id: 'main', type: 'note', x: 0, y: 0, w: 560, h: 420, content: '# {{title}}\n\n## Key points\n- \n\n## Notes\n' },
      {
        id: 'tpl-check',
        type: 'checklist',
        x: 600,
        y: 0,
        w: 320,
        h: 220,
        title: 'Follow-up',
        items: [
          { id: 'i1', text: 'Review lecture slides', done: false },
          { id: 'i2', text: 'Make flashcards', done: false },
          { id: 'i3', text: 'Link to related pages', done: false },
        ],
      },
      { id: 'tpl-callout', type: 'callout', x: 600, y: 250, w: 320, h: 160, tone: 'indigo', title: 'Questions to resolve', content: '- ' },
    ],
  },
];

/** Replace `{{title}}` placeholders and give every tile a fresh id. */
export function templateTiles(tpl: PageTemplate, title: string): Tile[] {
  return tpl.tiles.map((t) => {
    const id = t.id === 'main' ? 'main' : uid('t-');
    const content = t.content?.replace(/\{\{title\}\}/g, title);
    const items = t.items?.map((i) => ({ ...i, id: uid('i-') }));
    return { ...t, id, ...(content !== undefined ? { content } : {}), ...(items ? { items } : {}) };
  });
}
