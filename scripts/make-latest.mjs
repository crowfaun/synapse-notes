// Build the update manifest (release/latest.json) for the current version.
// Run after `npm run dist`: hashes release/Synapse-Setup-<version>.exe and
// writes the manifest the desktop app's updater reads.
// Usage: npm run release:manifest   (or: node scripts/make-latest.mjs)
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = String(pkg.version || '').trim();
if (!version) {
  console.error('package.json has no "version".');
  process.exit(1);
}

const exe = `Synapse-Setup-${version}.exe`;
const installer = path.join(root, 'release', exe);
if (!existsSync(installer)) {
  console.error(`Installer not found: release/${exe}\nRun "npm run dist" first.`);
  process.exit(1);
}

const sha256 = createHash('sha256').update(readFileSync(installer)).digest('hex');
const manifest = {
  version,
  publishedAt: new Date().toISOString(),
  url: exe,
  sha256,
  notes: process.env.RELEASE_NOTES || '',
};

const out = path.join(root, 'release', 'latest.json');
writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
console.log(`wrote release/latest.json for v${version} (${exe}, sha256 ${sha256.slice(0, 12)}…)`);
