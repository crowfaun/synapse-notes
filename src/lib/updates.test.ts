import { describe, expect, it } from 'vitest';
import { compareVersions, describeCheckedAt, formatBytes, installerFileName, isNewerVersion, parseManifest, parseVersion, resolveAssetUrl, toUpdateInfo } from './updates';

describe('parseVersion', () => {
  it('parses plain and v-prefixed versions', () => {
    expect(parseVersion('1.2.3')).toEqual({ parts: [1, 2, 3], pre: '' });
    expect(parseVersion('v0.10.0')).toEqual({ parts: [0, 10, 0], pre: '' });
  });

  it('pads short versions and keeps prerelease tags', () => {
    expect(parseVersion('2.1')).toEqual({ parts: [2, 1, 0], pre: '' });
    expect(parseVersion('1.2.3-beta.1')).toEqual({ parts: [1, 2, 3], pre: 'beta.1' });
  });

  it('treats non-numeric parts as zero', () => {
    expect(parseVersion('1.x.3').parts).toEqual([1, 0, 3]);
  });
});

describe('compareVersions', () => {
  it('orders by numeric parts, not lexically', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareVersions('0.9.0', '0.10.0')).toBeLessThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
  });

  it('ignores a leading v', () => {
    expect(compareVersions('v1.2.0', '1.2.0')).toBe(0);
  });

  it('ranks a prerelease below its release', () => {
    expect(compareVersions('1.2.0-beta.1', '1.2.0')).toBeLessThan(0);
    expect(compareVersions('1.2.0', '1.2.0-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('1.2.0-beta.2', '1.2.0-beta.1')).toBeGreaterThan(0);
  });
});

describe('isNewerVersion', () => {
  it('is true only for strictly newer versions', () => {
    expect(isNewerVersion('0.2.0', '0.1.0')).toBe(true);
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false);
    expect(isNewerVersion('0.0.9', '0.1.0')).toBe(false);
  });
});

describe('parseManifest', () => {
  it('accepts a minimal manifest', () => {
    expect(parseManifest({ version: '0.2.0' })).toEqual({ version: '0.2.0', notes: undefined, publishedAt: undefined, url: undefined, sha256: undefined, fileName: undefined });
  });

  it('keeps optional fields and trims strings', () => {
    const m = parseManifest({ version: ' v0.2.0 ', notes: ' Fixes ', url: 'Synapse-Setup-0.2.0.exe', sha256: 'abc', fileName: 'setup.exe', publishedAt: '2026-01-01' });
    expect(m).toMatchObject({ version: 'v0.2.0', notes: 'Fixes', url: 'Synapse-Setup-0.2.0.exe', sha256: 'abc', fileName: 'setup.exe', publishedAt: '2026-01-01' });
  });

  it('rejects missing or malformed versions', () => {
    expect(() => parseManifest(null)).toThrow(/JSON object/);
    expect(() => parseManifest({})).toThrow(/missing a "version"/);
    expect(() => parseManifest({ version: 'latest' })).toThrow(/invalid version/);
  });
});

describe('resolveAssetUrl', () => {
  it('resolves relative asset paths against the feed URL', () => {
    expect(resolveAssetUrl('https://example.com/synapse/latest.json', 'Synapse-Setup-0.2.0.exe')).toBe('https://example.com/synapse/Synapse-Setup-0.2.0.exe');
  });

  it('keeps absolute URLs', () => {
    expect(resolveAssetUrl('https://example.com/latest.json', 'https://cdn.example.com/setup.exe')).toBe('https://cdn.example.com/setup.exe');
  });

  it('returns undefined for missing or invalid assets', () => {
    expect(resolveAssetUrl('https://example.com/latest.json', undefined)).toBeUndefined();
    expect(resolveAssetUrl('not a url', 'setup.exe')).toBeUndefined();
  });
});

describe('toUpdateInfo', () => {
  it('normalises the version and resolves the download URL', () => {
    const info = toUpdateInfo({ version: 'v0.2.0', url: 'Synapse-Setup-0.2.0.exe', notes: 'n' }, 'https://example.com/synapse/latest.json');
    expect(info).toEqual({ version: '0.2.0', notes: 'n', publishedAt: undefined, url: 'https://example.com/synapse/Synapse-Setup-0.2.0.exe', sha256: undefined, fileName: undefined });
  });
});

describe('installerFileName', () => {
  it('builds the electron-builder artifact name', () => {
    expect(installerFileName('0.2.0')).toBe('Synapse-Setup-0.2.0.exe');
    expect(installerFileName('v1.0.0')).toBe('Synapse-Setup-1.0.0.exe');
  });
});

describe('describeCheckedAt', () => {
  const now = 1_700_000_000_000;
  it('describes recent and older checks', () => {
    expect(describeCheckedAt(undefined, now)).toBe('Never checked');
    expect(describeCheckedAt(now - 3000, now)).toBe('Just now');
    expect(describeCheckedAt(now - 30_000, now)).toBe('30 seconds ago');
    expect(describeCheckedAt(now - 60_000, now)).toBe('1 minute ago');
    expect(describeCheckedAt(now - 5 * 60_000, now)).toBe('5 minutes ago');
    expect(describeCheckedAt(now - 2 * 3600_000, now)).toBe('2 hours ago');
    expect(describeCheckedAt(now - 3 * 86400_000, now)).toBe('3 days ago');
  });
});

describe('formatBytes', () => {
  it('formats byte counts', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    // Values of 100 or more are rounded to whole units to keep the label short.
    expect(formatBytes(124_046_406)).toBe('118 MB');
    expect(formatBytes(12_400_000)).toBe('11.8 MB');
  });
});
