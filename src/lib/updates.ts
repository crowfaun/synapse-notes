/**
 * App updates: version comparison, update-manifest parsing and feed URL
 * resolution. Pure functions so they can be unit-tested; the actual download
 * and install happen in the Electron main process (see electron/main.cjs).
 */

/** The running app version, baked in at build time from package.json. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

/** The update manifest published alongside the installer (latest.json). */
export interface UpdateManifest {
  version: string;
  /** Release notes shown in the update dialog. */
  notes?: string;
  /** ISO date of the release. */
  publishedAt?: string;
  /** Direct download URL of the installer (Synapse-Setup-x.y.z.exe). */
  url?: string;
  /** Optional SHA-256 of the installer for integrity display. */
  sha256?: string;
  /** Optional file name to save the installer as. */
  fileName?: string;
}

export interface UpdateInfo {
  version: string;
  notes?: string;
  publishedAt?: string;
  url?: string;
  sha256?: string;
  fileName?: string;
}

export type UpdateStatus = 'idle' | 'checking' | 'available' | 'up-to-date' | 'downloading' | 'ready' | 'installing' | 'error';

/** Parse "1.2.3", "v1.2.3", "1.2.3-beta.1" into numeric parts plus a prerelease tag. */
export function parseVersion(raw: string): { parts: number[]; pre: string } {
  const v = raw.trim().replace(/^v/i, '');
  const [core, ...rest] = v.split('-');
  const parts = core.split('.').map((p) => {
    const n = parseInt(p, 10);
    return Number.isFinite(n) ? n : 0;
  });
  while (parts.length < 3) parts.push(0);
  return { parts, pre: rest.join('-') };
}

/**
 * Compare two versions. Returns >0 when a is newer than b, <0 when older, 0 when equal.
 * A prerelease (1.2.0-beta) is older than its release (1.2.0).
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < Math.max(pa.parts.length, pb.parts.length); i++) {
    const d = (pa.parts[i] ?? 0) - (pb.parts[i] ?? 0);
    if (d !== 0) return d;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre);
}

/** True when `candidate` is a newer version than `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}

/** Validate and normalise a parsed update manifest. Throws a readable error when invalid. */
export function parseManifest(raw: unknown): UpdateManifest {
  if (!raw || typeof raw !== 'object') throw new Error('The update feed did not return a JSON object.');
  const o = raw as Record<string, unknown>;
  const version = typeof o.version === 'string' ? o.version.trim() : '';
  if (!version) throw new Error('The update feed is missing a "version".');
  if (!/^v?\d+(\.\d+)*([-.][0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`The update feed has an invalid version "${version}".`);
  const str = (k: string) => (typeof o[k] === 'string' && (o[k] as string).trim() ? (o[k] as string).trim() : undefined);
  return {
    version,
    notes: str('notes'),
    publishedAt: str('publishedAt'),
    url: str('url'),
    sha256: str('sha256'),
    fileName: str('fileName'),
  };
}

/** Resolve a possibly relative URL from the manifest against the feed URL. */
export function resolveAssetUrl(feedUrl: string, asset: string | undefined): string | undefined {
  if (!asset) return undefined;
  try {
    return new URL(asset, feedUrl).toString();
  } catch {
    return undefined;
  }
}

/** Turn a manifest into the update info the UI works with. */
export function toUpdateInfo(manifest: UpdateManifest, feedUrl: string): UpdateInfo {
  return {
    version: manifest.version.replace(/^v/i, ''),
    notes: manifest.notes,
    publishedAt: manifest.publishedAt,
    url: resolveAssetUrl(feedUrl, manifest.url),
    sha256: manifest.sha256,
    fileName: manifest.fileName,
  };
}

/** Default file name for a downloaded installer. */
export function installerFileName(version: string): string {
  return `Synapse-Setup-${version.replace(/^v/i, '')}.exe`;
}

/** Human-friendly "checked 5 minutes ago" label. */
export function describeCheckedAt(ts: number | undefined, now = Date.now()): string {
  if (!ts) return 'Never checked';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 10) return 'Just now';
  if (s < 60) return `${s} seconds ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/** Format a byte count for download progress. */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
