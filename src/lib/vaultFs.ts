/**
 * Storage backends for vaults.
 *
 * - FolderBackend: a real folder on disk chosen with the File System Access
 *   API (Chromium browsers). The directory handle is persisted in IndexedDB so
 *   the vault can be reopened on the next visit.
 * - BrowserBackend: the Origin Private File System, used when no folder can be
 *   picked (Firefox/Safari) or when the user prefers a browser-managed vault.
 */
import { META_DIR, META_FILE, joinPath, splitPath } from './vault';

export interface VaultBackend {
  readonly kind: 'folder' | 'browser';
  readonly name: string;
  listMarkdown(): Promise<string[]>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, text: string): Promise<void>;
  /** Write a binary file (e.g. an image attachment) from base64 data. */
  writeBinary(path: string, base64: string): Promise<void>;
    /**
     * Read up to `length` bytes of a binary file starting at `offset`. Resolves
     * with the bytes actually available (an empty array when the file is missing
     * or `offset` is past the end). Optional: backends without it are read whole.
     */
    readBinary?(path: string, offset: number, length: number): Promise<Uint8Array>;
  deleteFile(path: string): Promise<void>;
  ensureDir(path: string): Promise<void>;
  deleteDir(path: string): Promise<void>;
  readMeta(): Promise<string | null>;
  writeMeta(text: string): Promise<void>;
}

async function resolveDir(root: FileSystemDirectoryHandle, dir: string, create: boolean): Promise<FileSystemDirectoryHandle> {
  let handle = root;
  for (const part of dir.split('/').filter(Boolean)) {
    handle = await handle.getDirectoryHandle(part, { create });
  }
  return handle;
}

class DirectoryBackend implements VaultBackend {
  constructor(
    readonly kind: 'folder' | 'browser',
    readonly name: string,
    private readonly root: FileSystemDirectoryHandle,
  ) {}

  async listMarkdown(): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [entryName, handle] of dir.entries()) {
        if (entryName.startsWith('.')) continue;
        const path = joinPath(prefix, entryName);
        if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle, path);
        else if (entryName.toLowerCase().endsWith('.md')) out.push(path);
      }
    };
    await walk(this.root, '');
    return out.sort();
  }

  async readFile(path: string): Promise<string> {
    const { dir, name } = splitPath(path);
    const d = await resolveDir(this.root, dir, false);
    const fh = await d.getFileHandle(name);
    return (await fh.getFile()).text();
  }

  async writeFile(path: string, text: string): Promise<void> {
    const { dir, name } = splitPath(path);
    const d = await resolveDir(this.root, dir, true);
    const fh = await d.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(text);
    await w.close();
  }

  async readBinary(path: string, offset = 0, length = Infinity): Promise<Uint8Array> {
    try {
      const { dir, name } = splitPath(path);
      const d = await resolveDir(this.root, dir, false);
      const fh = await d.getFileHandle(name);
      const file = await fh.getFile();
      const slice = file.slice(offset, Number.isFinite(length) ? offset + length : undefined);
      return new Uint8Array(await slice.arrayBuffer());
    } catch {
      return new Uint8Array(0);
    }
  }

  async writeBinary(path: string, base64: string): Promise<void> {
    const { dir, name } = splitPath(path);
    const d = await resolveDir(this.root, dir, true);
    const fh = await d.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await w.write(bytes);
    await w.close();
  }

  async deleteFile(path: string): Promise<void> {
    const { dir, name } = splitPath(path);
    try {
      const d = await resolveDir(this.root, dir, false);
      await d.removeEntry(name);
    } catch {
      // Already gone.
    }
  }

  async ensureDir(path: string): Promise<void> {
    if (path) await resolveDir(this.root, path, true);
  }

  async deleteDir(path: string): Promise<void> {
    if (!path) return;
    const { dir, name } = splitPath(path);
    try {
      const d = await resolveDir(this.root, dir, false);
      await d.removeEntry(name, { recursive: true });
    } catch {
      // Already gone.
    }
  }

  async readMeta(): Promise<string | null> {
    try {
      const d = await resolveDir(this.root, META_DIR, false);
      const fh = await d.getFileHandle(META_FILE);
      return await (await fh.getFile()).text();
    } catch {
      return null;
    }
  }

  async writeMeta(text: string): Promise<void> {
    const d = await resolveDir(this.root, META_DIR, true);
    const fh = await d.getFileHandle(META_FILE, { create: true });
    const w = await fh.createWritable();
    await w.write(text);
    await w.close();
  }
}

export function folderBackend(handle: FileSystemDirectoryHandle): VaultBackend {
  return new DirectoryBackend('folder', handle.name, handle);
}

export async function browserBackend(name = 'Browser vault'): Promise<VaultBackend> {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('synapse-vault', { create: true });
  return new DirectoryBackend('browser', name, dir);
}

// ---------------------------------------------------------------------------
// Persisting the folder handle across sessions (IndexedDB)
// ---------------------------------------------------------------------------
const DB_NAME = 'synapse-vault';
const STORE = 'handles';
const HANDLE_KEY = 'folder';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(handle, HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // IndexedDB unavailable — the vault still works for this session.
  }
}

export async function loadHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openDb();
    const handle = await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return handle;
  } catch {
    return null;
  }
}

export async function clearHandle(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}

export function supportsFolderVault(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}
