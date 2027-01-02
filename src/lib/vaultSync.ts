/**
 * Vault sync: turns the in-memory workspace into files on disk and back.
 *
 * Layout of a vault folder:
 *
 *   Cardiovascular/
 *     Heart Failure.md        ← main note body + frontmatter (tiles, cards)
 *   Pharmacology/
 *     Beta Blockers.md
 *   .synapse/
 *     workspace.json          ← folders, pins, stars, active page, settings
 *
 * The sync is incremental: only pages whose content changed since the last
 * write are rewritten, and files that disappeared from the vault are removed
 * from the workspace.
 */
import type { Flashcard, Folder, McqQuestion, Page, Workspace } from './types';
import { MAIN_TILE_ID } from './seed';
import { META_DIR, META_FILE, cardsFromMarkdown, markdownToPage, pageToMarkdown, questionsFromMarkdown, sanitizeFilename } from './vault';
import type { VaultBackend } from './vaultFs';

export interface VaultMeta {
  version: 1;
  folders: Folder[];
  pinned: string[];
  starred: string[];
  recent: string[];
  activePageId: string | null;
  dailyNewLimit: number;
  settings?: Workspace['settings'];
  /** Glossary terms (page, folder and vault scoped). */
  glossary?: Workspace['glossary'];
  /** Reusable page templates. */
  templates?: Workspace['templates'];
  /** Graded reviews for the progress charts. */
  reviewLog?: Workspace['reviewLog'];
  /** Built-in citation library. */
  references?: Workspace['references'];
  /** PDFs stored in the vault (metadata + citation assignment). */
  pdfs?: Workspace['pdfs'];
  /** Text highlights made in PDFs. */
  pdfHighlights?: Workspace['pdfHighlights'];
  /** User bookmarks made in PDFs. */
  pdfBookmarks?: Workspace['pdfBookmarks'];
  /** Summary notes written while reading PDFs. */
  pdfNotes?: Workspace['pdfNotes'];
}

export interface VaultSnapshot {
  ws: Workspace;
  /** page id → vault-relative path of its Markdown file. */
  paths: Record<string, string>;
}

/** Folder path for a folder id, e.g. "Foundations/Physiology". */
export function folderPath(folders: Folder[], folderId: string | null): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  let cursor = folderId;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const f = folders.find((x) => x.id === cursor);
    if (!f) break;
    parts.unshift(sanitizeFilename(f.name));
    cursor = f.parentId;
  }
  return parts.join('/');
}

/** Vault-relative path for a page, e.g. "Cardiovascular/Heart Failure.md". */
export function pagePath(folders: Folder[], page: Pick<Page, 'title' | 'folderId'>): string {
  const dir = folderPath(folders, page.folderId);
  const file = `${sanitizeFilename(page.title)}.md`;
  return dir ? `${dir}/${file}` : file;
}

/** Assign unique paths to all pages (case-insensitive, like Windows/macOS). */
export function computePaths(pages: Page[], folders: Folder[]): Record<string, string> {
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const p of pages) {
    const base = pagePath(folders, p);
    let candidate = base;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = base.replace(/\.md$/, ` ${n}.md`);
      n++;
    }
    used.add(candidate.toLowerCase());
    out[p.id] = candidate;
  }
  return out;
}

function metaFromWorkspace(ws: Workspace): VaultMeta {
  return {
    version: 1,
    folders: ws.folders,
    pinned: ws.pinned,
    starred: ws.starred,
    recent: ws.recent,
    activePageId: ws.activePageId,
    dailyNewLimit: ws.dailyNewLimit,
    settings: ws.settings,
    ...(ws.glossary?.length ? { glossary: ws.glossary } : {}),
    ...(ws.templates?.length ? { templates: ws.templates } : {}),
    ...(ws.reviewLog?.length ? { reviewLog: ws.reviewLog } : {}),
    ...(ws.references?.length ? { references: ws.references } : {}),
    ...(ws.pdfs?.length ? { pdfs: ws.pdfs } : {}),
    ...(ws.pdfHighlights?.length ? { pdfHighlights: ws.pdfHighlights } : {}),
    ...(ws.pdfBookmarks?.length ? { pdfBookmarks: ws.pdfBookmarks } : {}),
    ...(ws.pdfNotes?.length ? { pdfNotes: ws.pdfNotes } : {}),
  };
}

/** Read a vault folder into a workspace. */
export async function loadVault(backend: VaultBackend): Promise<VaultSnapshot> {
  const files = await backend.listMarkdown();
  const now = Date.now();
  const pages: Page[] = [];
  const cards: Flashcard[] = [];
  const questions: McqQuestion[] = [];
  const paths: Record<string, string> = {};
  const usedIds = new Set<string>();

  for (const path of files) {
    let text: string;
    try {
      text = await backend.readFile(path);
    } catch {
      continue;
    }
    const name = path.split('/').pop()!.replace(/\.md$/i, '');
    let page = markdownToPage(text, name, `p-${path}`, now);
    if (usedIds.has(page.id)) page = { ...page, id: `${page.id}-${pages.length}` };
    usedIds.add(page.id);
    pages.push(page);
    paths[page.id] = path;
    for (const c of cardsFromMarkdown(text)) {
      cards.push({ ...c, pageId: page.id });
    }
    for (const q of questionsFromMarkdown(text)) {
      questions.push({ ...q, pageId: page.id });
    }
  }

  let meta: Partial<VaultMeta> = {};
  try {
    const raw = await backend.readMeta();
    if (raw) meta = JSON.parse(raw) as Partial<VaultMeta>;
  } catch {
    // Missing or corrupt meta — rebuild from the files.
  }

  const folders: Folder[] = Array.isArray(meta.folders) ? meta.folders : [];
  const folderByName = new Map<string, string>();
  for (const f of folders) folderByName.set(folderPath(folders, f.id).toLowerCase(), f.id);

  // Assign folders from directory paths. Directories that aren't in the meta
  // (e.g. created in Explorer or Obsidian) become new folders.
  for (const page of pages) {
    const path = paths[page.id];
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    if (!dir) {
      page.folderId = null;
      continue;
    }
    const segments = dir.split('/');
    let parentId: string | null = null;
    let acc = '';
    for (const seg of segments) {
      acc = acc ? `${acc}/${seg}` : seg;
      const key = acc.toLowerCase();
      let id = folderByName.get(key);
      if (!id) {
        id = `f-${key.replace(/[^a-z0-9]+/g, '-')}`;
        folders.push({ id, name: seg, parentId });
        folderByName.set(key, id);
      }
      parentId = id;
    }
    page.folderId = parentId;
  }

  const pageIds = new Set(pages.map((p) => p.id));
  const ws: Workspace = {
    version: 1,
    folders,
    pages,
    cards,
    questions,
    activePageId: meta.activePageId && pageIds.has(meta.activePageId) ? meta.activePageId : (pages[0]?.id ?? null),
    recent: (meta.recent ?? []).filter((id) => pageIds.has(id)),
    pinned: (meta.pinned ?? []).filter((id) => pageIds.has(id)),
    starred: (meta.starred ?? []).filter((id) => pageIds.has(id)),
    dailyNewLimit: typeof meta.dailyNewLimit === 'number' ? meta.dailyNewLimit : 20,
    settings: meta.settings,
    ...(Array.isArray(meta.glossary) && meta.glossary.length ? { glossary: meta.glossary } : {}),
    ...(Array.isArray(meta.templates) && meta.templates.length ? { templates: meta.templates } : {}),
    ...(Array.isArray(meta.reviewLog) && meta.reviewLog.length ? { reviewLog: meta.reviewLog } : {}),
    ...(Array.isArray(meta.references) && meta.references.length ? { references: meta.references } : {}),
    ...(Array.isArray(meta.pdfs) && meta.pdfs.length ? { pdfs: meta.pdfs } : {}),
    ...(Array.isArray(meta.pdfHighlights) && meta.pdfHighlights.length ? { pdfHighlights: meta.pdfHighlights } : {}),
    ...(Array.isArray(meta.pdfBookmarks) && meta.pdfBookmarks.length ? { pdfBookmarks: meta.pdfBookmarks } : {}),
    ...(Array.isArray(meta.pdfNotes) && meta.pdfNotes.length ? { pdfNotes: meta.pdfNotes } : {}),
  };
  return { ws, paths };
}

/** Content fingerprint of a page file, used to skip unchanged writes. */
function pageFingerprint(page: Page, cards: Flashcard[], questions: McqQuestion[]): string {
  return JSON.stringify([page.title, page.tags, page.tiles, page.reviewedAt, page.frontmatter, page.banner, cards, questions]);
}

export interface SyncResult {
  written: number;
  deleted: number;
  paths: Record<string, string>;
}

/**
 * Write the workspace to the vault. `prevPaths` maps page ids to the paths
 * they were last written to, so renames and moves delete the old file.
 */
export async function syncVault(
  backend: VaultBackend,
  ws: Workspace,
  prevPaths: Record<string, string>,
  prevFingerprints: Record<string, string>,
): Promise<{ result: SyncResult; fingerprints: Record<string, string> }> {
  const paths = computePaths(ws.pages, ws.folders);
  const fingerprints: Record<string, string> = {};
  let written = 0;
  let deleted = 0;

  // Remove files for pages that no longer exist or moved.
  const wanted = new Set(Object.values(paths).map((p) => p.toLowerCase()));
  for (const [pageId, oldPath] of Object.entries(prevPaths)) {
    const newPath = paths[pageId];
    if (!newPath || newPath.toLowerCase() !== oldPath.toLowerCase()) {
      if (!wanted.has(oldPath.toLowerCase())) {
        await backend.deleteFile(oldPath);
        deleted++;
      }
    }
  }

  for (const page of ws.pages) {
    const path = paths[page.id];
    const cards = ws.cards.filter((c) => c.pageId === page.id);
    const questions = (ws.questions ?? []).filter((q) => q.pageId === page.id);
    const fp = pageFingerprint(page, cards, questions);
    fingerprints[page.id] = fp;
    if (prevPaths[page.id] === path && prevFingerprints[page.id] === fp) continue;
    await backend.writeFile(path, pageToMarkdown(page, cards, questions));
    written++;
  }

  // Prune empty directories left behind by moves/deletes.
  const dirs = new Set<string>();
  for (const p of Object.values(paths)) {
    const parts = p.split('/');
    parts.pop();
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      dirs.add(acc);
    }
  }
  for (const f of ws.folders) {
    const fp = folderPath(ws.folders, f.id);
    if (fp) dirs.add(fp);
  }
  const allDirs = new Set<string>();
  for (const d of dirs) {
    const parts = d.split('/');
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      allDirs.add(acc);
    }
  }
  for (const d of allDirs) await backend.ensureDir(d);
  // Delete directories that are no longer referenced (deepest first).
  const oldDirs = new Set<string>();
  for (const p of Object.values(prevPaths)) {
    const parts = p.split('/');
    parts.pop();
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      oldDirs.add(acc);
    }
  }
  const stale = [...oldDirs].filter((d) => !allDirs.has(d)).sort((a, b) => b.length - a.length);
  for (const d of stale) await backend.deleteDir(d);

  await backend.writeMeta(JSON.stringify(metaFromWorkspace(ws), null, 2));
  return { result: { written, deleted, paths }, fingerprints };
}

export { MAIN_TILE_ID, META_DIR, META_FILE };
