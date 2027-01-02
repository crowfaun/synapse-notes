import { describe, expect, it } from 'vitest';
import { cardsFromMarkdown, markdownToPage, pageToMarkdown, sanitizeFilename, splitPath, joinPath } from './vault';
import { computePaths, folderPath, loadVault, pagePath, syncVault } from './vaultSync';
import type { VaultBackend } from './vaultFs';
import type { Flashcard, Folder, Page, Settings, Workspace } from './types';

function memBackend(): VaultBackend & { files: Map<string, string>; dirs: Set<string> } {
  const files = new Map<string, string>();
  const dirs = new Set<string>();
  return {
    kind: 'browser',
    name: 'Test vault',
    files,
    dirs,
    async listMarkdown() {
      return [...files.keys()].filter((k) => k.toLowerCase().endsWith('.md')).sort();
    },
    async readFile(p) {
      const v = files.get(p);
      if (v === undefined) throw new Error('missing ' + p);
      return v;
    },
    async writeFile(p, text) {
      files.set(p, text);
    },
    async writeBinary(p, base64) {
      files.set(p, base64);
    },
    async deleteFile(p) {
      files.delete(p);
    },
    async ensureDir(p) {
      dirs.add(p);
    },
    async deleteDir(p) {
      dirs.delete(p);
    },
    async readMeta() {
      return files.get('.synapse/workspace.json') ?? null;
    },
    async writeMeta(text) {
      files.set('.synapse/workspace.json', text);
    },
  };
}

const folders: Folder[] = [
  { id: 'f-cardio', name: 'Cardiovascular', parentId: null },
  { id: 'f-found', name: 'Foundations', parentId: null },
  { id: 'f-phys', name: 'Physiology', parentId: 'f-found' },
];

function makePage(id: string, title: string, folderId: string | null, content: string): Page {
  return {
    id,
    title,
    folderId,
    tags: ['cardiology'],
    tiles: [
      { id: 'main', type: 'note', x: 0, y: 0, w: 560, h: 400, content },
      { id: 't-1', type: 'callout', x: 600, y: 0, w: 320, h: 160, tone: 'rose', title: 'Pearl', content: 'High yield' },
    ],
    viewX: 12,
    viewY: -8,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_100_000,
  };
}

const cards: Flashcard[] = [
  { id: 'c-1', pageId: 'p-hf', front: 'What is HFrEF?', back: 'EF < 40%', ease: 2.5, interval: 0, reps: 0, lapses: 0, due: 1_700_000_000_000, createdAt: 1_700_000_000_000 },
];

function makeWorkspace(): Workspace {
  return {
    version: 1,
    folders,
    pages: [
      makePage('p-hf', 'Heart Failure', 'f-cardio', '# Heart Failure\n\nSee [[Beta Blockers]].'),
      makePage('p-bb', 'Beta Blockers', 'f-cardio', '# Beta Blockers\n\nUsed in [[Heart Failure]].'),
      makePage('p-fs', 'Frank-Starling Law', 'f-phys', '# Frank-Starling Law'),
      makePage('p-root', 'Inbox', null, 'Loose note'),
    ],
    cards,
    activePageId: 'p-hf',
    recent: ['p-hf'],
    pinned: ['p-hf'],
    starred: ['p-hf'],
    dailyNewLimit: 20,
  };
}

describe('sanitizeFilename', () => {
  it('replaces characters that are illegal in file names', () => {
    expect(sanitizeFilename('Heart Failure: a/b?')).toBe('Heart Failure- a-b-');
    expect(sanitizeFilename('  ..hidden.. ')).toBe('hidden');
    expect(sanitizeFilename('')).toBe('Untitled');
  });
});

describe('pageToMarkdown / markdownToPage', () => {
  it('round-trips a page with tiles, cards and view position', () => {
    const page = makeWorkspace().pages[0];
    const md = pageToMarkdown(page, cards);
    expect(md.startsWith('---\n')).toBe(true);
    expect(md).toContain('# Heart Failure');
    expect(md).toContain('[[Beta Blockers]]');
    const back = markdownToPage(md, 'fallback', 'fallback-id');
    expect(back.id).toBe('p-hf');
    expect(back.title).toBe('Heart Failure');
    expect(back.tags).toEqual(['cardiology']);
    expect(back.viewX).toBe(12);
    expect(back.viewY).toBe(-8);
    expect(back.tiles).toHaveLength(2);
    expect(back.tiles[0].content).toBe('# Heart Failure\n\nSee [[Beta Blockers]].');
    expect(back.tiles[1]).toMatchObject({ id: 't-1', type: 'callout', tone: 'rose', title: 'Pearl' });
    expect(cardsFromMarkdown(md)).toEqual(cards);
  });

  it('treats a plain Obsidian note as a page with no tiles', () => {
    const page = markdownToPage('# My note\n\nSome text with [[a link]].', 'My note', 'p-x', 123);
    expect(page.title).toBe('My note');
    expect(page.id).toBe('p-x');
    expect(page.tags).toEqual([]);
    expect(page.tiles).toHaveLength(1);
    expect(page.tiles[0].content).toBe('# My note\n\nSome text with [[a link]].');
    expect(page.createdAt).toBe(123);
  });

  it('handles CRLF line endings and unquoted YAML scalars', () => {
    const md = '---\r\ntitle: Plain title\r\ntags: [a, b]\r\n---\r\nBody';
    const page = markdownToPage(md, 'fallback', 'id');
    expect(page.title).toBe('Plain title');
    expect(page.tags).toEqual(['a', 'b']);
    expect(page.tiles[0].content).toBe('Body');
  });
});

describe('paths', () => {
  it('builds nested folder paths', () => {
    expect(folderPath(folders, 'f-phys')).toBe('Foundations/Physiology');
    expect(folderPath(folders, null)).toBe('');
    expect(pagePath(folders, { title: 'Heart Failure', folderId: 'f-cardio' })).toBe('Cardiovascular/Heart Failure.md');
    expect(pagePath(folders, { title: 'Inbox', folderId: null })).toBe('Inbox.md');
  });

  it('deduplicates colliding paths case-insensitively', () => {
    const pages = [
      makePage('a', 'Heart Failure', 'f-cardio', ''),
      makePage('b', 'heart failure', 'f-cardio', ''),
      makePage('c', 'Heart Failure', 'f-cardio', ''),
    ];
    const paths = computePaths(pages, folders);
    expect(paths.a).toBe('Cardiovascular/Heart Failure.md');
    expect(paths.b).toBe('Cardiovascular/heart failure 2.md');
    expect(paths.c).toBe('Cardiovascular/Heart Failure 3.md');
  });

  it('splits and joins paths', () => {
    expect(splitPath('a/b/c.md')).toEqual({ dir: 'a/b', name: 'c.md' });
    expect(splitPath('c.md')).toEqual({ dir: '', name: 'c.md' });
    expect(joinPath('a', '', 'b')).toBe('a/b');
  });
});

describe('syncVault + loadVault', () => {
  it('writes one Markdown file per page and reads it back', async () => {
    const backend = memBackend();
    const ws = makeWorkspace();
    const { result } = await syncVault(backend, ws, {}, {});
    expect(result.written).toBe(4);
    expect([...backend.files.keys()].sort()).toEqual([
      '.synapse/workspace.json',
      'Cardiovascular/Beta Blockers.md',
      'Cardiovascular/Heart Failure.md',
      'Foundations/Physiology/Frank-Starling Law.md',
      'Inbox.md',
    ]);
    expect(backend.dirs.has('Foundations/Physiology')).toBe(true);

    const loaded = await loadVault(backend);
    expect(loaded.ws.pages.map((p) => p.title).sort()).toEqual(['Beta Blockers', 'Frank-Starling Law', 'Heart Failure', 'Inbox']);
    const hf = loaded.ws.pages.find((p) => p.title === 'Heart Failure')!;
    expect(hf.folderId).toBe('f-cardio');
    expect(hf.tiles).toHaveLength(2);
    expect(loaded.ws.cards).toHaveLength(1);
    expect(loaded.ws.cards[0].pageId).toBe(hf.id);
    expect(loaded.ws.pinned).toEqual(['p-hf']);
    expect(loaded.ws.activePageId).toBe('p-hf');
    const fs = loaded.ws.pages.find((p) => p.title === 'Frank-Starling Law')!;
    expect(folderPath(loaded.ws.folders, fs.folderId)).toBe('Foundations/Physiology');
  });

  it('only rewrites pages that changed', async () => {
    const backend = memBackend();
    const ws = makeWorkspace();
    const first = await syncVault(backend, ws, {}, {});
    const second = await syncVault(backend, ws, first.result.paths, first.fingerprints);
    expect(second.result.written).toBe(0);
    expect(second.result.deleted).toBe(0);

    const edited: Workspace = {
      ...ws,
      pages: ws.pages.map((p) => (p.id === 'p-hf' ? { ...p, tiles: [{ ...p.tiles[0], content: 'Changed' }, p.tiles[1]] } : p)),
    };
    const third = await syncVault(backend, edited, second.result.paths, second.fingerprints);
    expect(third.result.written).toBe(1);
    expect(backend.files.get('Cardiovascular/Heart Failure.md')).toContain('Changed');
  });

  it('deletes the old file when a page is renamed or moved', async () => {
    const backend = memBackend();
    const ws = makeWorkspace();
    const first = await syncVault(backend, ws, {}, {});
    const renamed: Workspace = {
      ...ws,
      pages: ws.pages.map((p) => (p.id === 'p-hf' ? { ...p, title: 'Congestive Heart Failure', folderId: 'f-phys' } : p)),
    };
    const second = await syncVault(backend, renamed, first.result.paths, first.fingerprints);
    expect(second.result.deleted).toBe(1);
    expect(backend.files.has('Cardiovascular/Heart Failure.md')).toBe(false);
    expect(backend.files.has('Foundations/Physiology/Congestive Heart Failure.md')).toBe(true);
  });

  it('removes the file when a page is deleted', async () => {
    const backend = memBackend();
    const ws = makeWorkspace();
    const first = await syncVault(backend, ws, {}, {});
    const fewer: Workspace = { ...ws, pages: ws.pages.filter((p) => p.id !== 'p-root') };
    const second = await syncVault(backend, fewer, first.result.paths, first.fingerprints);
    expect(second.result.deleted).toBe(1);
    expect(backend.files.has('Inbox.md')).toBe(false);
  });

  it('round-trips glossary terms through the vault meta', async () => {
    const backend = memBackend();
    const ws: Workspace = {
      ...makeWorkspace(),
      glossary: [
        { id: 'g1', term: 'Preload', definition: 'Ventricular stretch before contraction.', scope: { kind: 'vault' }, createdAt: 1, updatedAt: 1 },
        { id: 'g2', term: 'Frank-Starling', definition: 'More stretch, more force.', scope: { kind: 'folders', folderIds: ['f-found'] }, createdAt: 1, updatedAt: 1, aiGenerated: true },
        { id: 'g3', term: 'HFrEF', definition: 'EF below 40%.', scope: { kind: 'page', pageId: 'p-hf' }, createdAt: 1, updatedAt: 1 },
      ],
    };
    await syncVault(backend, ws, {}, {});
    const meta = JSON.parse(backend.files.get('.synapse/workspace.json')!);
    expect(meta.glossary).toHaveLength(3);
    const loaded = await loadVault(backend);
    expect(loaded.ws.glossary).toEqual(ws.glossary);
  });

  it('round-trips PDF summary notes through the vault meta', async () => {
    const backend = memBackend();
    const pdfNotes = [
      { id: 'pn-1', path: 'attachments/Guyton.pdf', page: 42, title: 'RAAS overview', text: 'Renin → angiotensin → aldosterone.', createdAt: 1, updatedAt: 2 },
      { id: 'pn-2', path: 'attachments/Guyton.pdf', page: 57, text: 'No title note', createdAt: 3, updatedAt: 3 },
    ];
    await syncVault(backend, { ...makeWorkspace(), pdfNotes }, {}, {});
    const meta = JSON.parse(backend.files.get('.synapse/workspace.json')!);
    expect(meta.pdfNotes).toEqual(pdfNotes);
    const loaded = await loadVault(backend);
    expect(loaded.ws.pdfNotes).toEqual(pdfNotes);
  });

  it('round-trips the graded review log through the vault meta', async () => {
    const backend = memBackend();
    const reviewLog = [
      { t: 1_700_000_000_000, pageId: 'p-hf', cardId: 'c-1', kind: 'card' as const, grade: 2 as const },
      { t: 1_700_000_100_000, pageId: 'p-hf', cardId: 'q-1', kind: 'mcq' as const, grade: 0 as const },
    ];
    await syncVault(backend, { ...makeWorkspace(), reviewLog }, {}, {});
    const meta = JSON.parse(backend.files.get('.synapse/workspace.json')!);
    expect(meta.reviewLog).toEqual(reviewLog);
    const loaded = await loadVault(backend);
    expect(loaded.ws.reviewLog).toEqual(reviewLog);
  });

  it('round-trips the citation library and citation settings through the vault', async () => {
    const backend = memBackend();
    const base = makeWorkspace();
    const references = [
      {
        id: 'ref-1',
        key: 'smith2023',
        type: 'article-journal' as const,
        title: 'Effect of beta blockers on heart failure mortality',
        authors: [{ family: 'Smith', given: 'Jane A' }],
        year: 2023,
        container: 'New England Journal of Medicine',
        volume: '388',
        issue: '12',
        pages: '1120–1131',
        doi: '10.1056/NEJMoa1234567',
        zoteroKey: 'ABCD1234',
        source: 'zotero' as const,
        createdAt: 1,
        updatedAt: 2,
      },
    ];
    const ws: Workspace = { ...base, references, settings: { ...(base.settings as Settings), citations: { style: 'ama', zoteroLocalUrl: 'http://127.0.0.1:23119', zoteroApiKey: 'k', zoteroUserId: '42' } } };
    await syncVault(backend, ws, {}, {});
    const meta = JSON.parse(backend.files.get('.synapse/workspace.json')!);
    expect(meta.references).toEqual(references);
    const loaded = await loadVault(backend);
    expect(loaded.ws.references).toEqual(references);
    expect(loaded.ws.settings?.citations).toEqual(ws.settings!.citations);
  });

  it('round-trips tile groups, connectors and templates through the vault', async () => {
    const backend = memBackend();
    const base = makeWorkspace();
    const ws: Workspace = {
      ...base,
      pages: base.pages.map((p) =>
        p.id === 'p-hf'
          ? {
              ...p,
              groups: [{ id: 'grp-1', title: 'Pathophysiology', tileIds: ['main', 't-1'] }],
              connectors: [{ id: 'cn-1', from: 'main', to: 't-1', label: 'causes', color: '#d1436a' }],
            }
          : p,
      ),
      templates: [{ id: 'tpl-1', name: 'My template', tags: ['x'], tiles: [{ id: 'main', type: 'note', x: 0, y: 0, w: 560, h: 320, content: '# {{title}}' }] }],
    };
    await syncVault(backend, ws, {}, {});
    const loaded = await loadVault(backend);
    const hf = loaded.ws.pages.find((p) => p.id === 'p-hf')!;
    expect(hf.groups).toEqual([{ id: 'grp-1', title: 'Pathophysiology', tileIds: ['main', 't-1'] }]);
    expect(hf.connectors).toEqual([{ id: 'cn-1', from: 'main', to: 't-1', label: 'causes', color: '#d1436a' }]);
    expect(loaded.ws.templates).toEqual(ws.templates);
  });

  it('round-trips page flowcharts through the vault', async () => {
    const backend = memBackend();
    const base = makeWorkspace();
    const chart = {
      id: 'fc-1',
      title: 'RAAS',
      direction: 'LR' as const,
      nodes: [
        { id: 'n1', text: 'Low BP', shape: 'terminator' as const, x: 0, y: 0 },
        { id: 'n2', text: 'Renin release', shape: 'process' as const, x: 160, y: 0, color: '#0f9d8f' },
      ],
      edges: [{ id: 'e1', from: 'n1', to: 'n2', label: 'triggers' }],
    };
    const ws: Workspace = {
      ...base,
      pages: base.pages.map((p) => (p.id === 'p-hf' ? { ...p, flowcharts: [chart] } : p)),
    };
    await syncVault(backend, ws, {}, {});
    const loaded = await loadVault(backend);
    expect(loaded.ws.pages.find((p) => p.id === 'p-hf')!.flowcharts).toEqual([chart]);
  });

  it('imports plain Markdown files dropped into the vault', async () => {
    const backend = memBackend();
    backend.files.set('Cardiovascular/Heart Failure.md', pageToMarkdown(makeWorkspace().pages[0], cards));
    backend.files.set('New Folder/From Obsidian.md', '# From Obsidian\n\nLinks to [[Heart Failure]].');
    const loaded = await loadVault(backend);
    expect(loaded.ws.pages).toHaveLength(2);
    const obs = loaded.ws.pages.find((p) => p.title === 'From Obsidian')!;
    expect(obs.tiles[0].content).toContain('[[Heart Failure]]');
    expect(folderPath(loaded.ws.folders, obs.folderId)).toBe('New Folder');
  });
});
