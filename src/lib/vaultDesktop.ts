/**
 * Desktop vault backend: talks to the Electron main process over IPC, which
 * reads and writes the vault folder directly with Node's fs module. No browser
 * permission prompts, and the vault is a normal folder on disk.
 */
import type { VaultBackend } from './vaultFs';
import type { UpdateManifest } from './updates';

export interface SynapseDesktopApi {
  isDesktop: true;
  platform: string;
  pickVaultFolder(): Promise<string | null>;
  getLastVault(): Promise<string | null>;
  setLastVault(root: string | null): Promise<void>;
  rememberVault(root: string): Promise<void>;
  listMarkdown(root: string): Promise<string[]>;
  readFile(root: string, rel: string): Promise<string>;
  writeFile(root: string, rel: string, text: string): Promise<void>;
  writeBinary(root: string, rel: string, base64: string): Promise<void>;
  /** Read up to `length` bytes at `offset` of a vault file; resolves with base64 ('' past EOF). */
  readBinary(root: string, rel: string, offset: number, length: number): Promise<string>;
  deleteFile(root: string, rel: string): Promise<void>;
  ensureDir(root: string, rel: string): Promise<void>;
  deleteDir(root: string, rel: string): Promise<void>;
  readMeta(root: string): Promise<string | null>;
  writeMeta(root: string, text: string): Promise<void>;
  revealVault(root: string): Promise<void>;
  /** GET a Zotero or Crossref URL through the main process (avoids renderer CORS/file:// limits). */
  citationsGet(url: string): Promise<string>;
  // App updates (desktop only)
  getAppVersion(): Promise<string>;
  checkForUpdate(feedUrl: string): Promise<UpdateManifest>;
  downloadUpdate(): Promise<{ path: string; sha256: string }>;
  cancelUpdate(): Promise<boolean>;
  installUpdate(): Promise<boolean>;
  openDownload(url: string): Promise<void>;
  revealInstaller(): Promise<void>;
  onUpdateProgress(cb: (payload: UpdateProgress) => void): () => void;
}

/** Progress events sent from the main process while downloading an update. */
export interface UpdateProgress {
  phase: 'downloading';
  received: number;
  total: number;
}

declare global {
  interface Window {
    synapseDesktop?: SynapseDesktopApi;
  }
}

export function desktopApi(): SynapseDesktopApi | null {
  return typeof window !== 'undefined' && window.synapseDesktop ? window.synapseDesktop : null;
}

export class DesktopBackend implements VaultBackend {
  readonly kind = 'folder' as const;

  constructor(
    readonly root: string,
    private readonly api: SynapseDesktopApi,
  ) {}

  get name(): string {
    const parts = this.root.split(/[\\/]/).filter(Boolean);
    return parts[parts.length - 1] ?? this.root;
  }

  listMarkdown(): Promise<string[]> {
    return this.api.listMarkdown(this.root);
  }
  readFile(path: string): Promise<string> {
    return this.api.readFile(this.root, path);
  }
  writeFile(path: string, text: string): Promise<void> {
    return this.api.writeFile(this.root, path, text);
  }
  writeBinary(path: string, base64: string): Promise<void> {
    return this.api.writeBinary(this.root, path, base64);
  }
    async readBinary(path: string, offset: number, length: number): Promise<Uint8Array> {
      const base64 = await this.api.readBinary(this.root, path, offset, length);
      if (!base64) return new Uint8Array(0);
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }
  deleteFile(path: string): Promise<void> {
    return this.api.deleteFile(this.root, path);
  }
  ensureDir(path: string): Promise<void> {
    return this.api.ensureDir(this.root, path);
  }
  deleteDir(path: string): Promise<void> {
    return this.api.deleteDir(this.root, path);
  }
  readMeta(): Promise<string | null> {
    return this.api.readMeta(this.root);
  }
  writeMeta(text: string): Promise<void> {
    return this.api.writeMeta(this.root, text);
  }
  reveal(): Promise<void> {
    return this.api.revealVault(this.root);
  }
}
