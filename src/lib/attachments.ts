/**
 * Attachment helpers: where a file lands in the vault and how it is named.
 */
import type { Folder, Settings } from './types';
import { folderPath } from './vaultSync';

/**
 * Vault-relative directory for attachments belonging to a page.
 *   top          → <attachmentsFolder>
 *   perFolder    → <top-level folder>/<attachmentsFolder>
 *   perSubfolder → <full folder path>/<attachmentsFolder>
 */
export function attachmentDir(settings: Settings, folders: Folder[], folderId: string | null): string {
  const base = (settings.attachmentsFolder || 'attachments').replace(/^\/+|\/+$/g, '') || 'attachments';
  const fp = folderPath(folders, folderId);
  if (settings.attachmentsMode === 'top' || !fp) return base;
  if (settings.attachmentsMode === 'perFolder') return `${fp.split('/')[0]}/${base}`;
  return `${fp}/${base}`;
}

export function sanitizeAttachmentName(name: string): string {
  const clean = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return clean || 'file';
}

/** Pick a path inside `dir` that doesn't collide with existing attachment paths. */
export function uniqueAttachmentPath(dir: string, name: string, existing: Iterable<string>): string {
  const used = new Set([...existing].map((p) => p.toLowerCase()));
  const safe = sanitizeAttachmentName(name);
  const dot = safe.lastIndexOf('.');
  const stem = dot > 0 ? safe.slice(0, dot) : safe;
  const ext = dot > 0 ? safe.slice(dot) : '';
  let candidate = `${dir}/${safe}`;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${dir}/${stem} ${n}${ext}`;
    n++;
  }
  return candidate;
}

export function isImagePath(path: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(path);
}

export function dataUrlToBase64(dataUrl: string): string {
  const i = dataUrl.indexOf(',');
  return i === -1 ? '' : dataUrl.slice(i + 1);
}

export function base64ToDataUrl(base64: string, mime: string): string {
  return `data:${mime};base64,${base64}`;
}

/** Look up an attachment by exact path, or by a unique suffix (e.g. just the file name). */
export function findAttachment(attachments: Record<string, string> | undefined, path: string): string | undefined {
  if (!attachments) return undefined;
  const clean = path.replace(/^\.?\//, '');
  if (attachments[clean]) return attachments[clean];
  const lower = clean.toLowerCase();
  for (const [k, v] of Object.entries(attachments)) {
    if (k.toLowerCase() === lower) return v;
  }
  const suffix = '/' + lower;
  for (const [k, v] of Object.entries(attachments)) {
    if (k.toLowerCase().endsWith(suffix)) return v;
  }
  return undefined;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}
