// Local update feed for testing desktop updates.
// Serves the release/ folder (latest.json + installers) on http://127.0.0.1:8765.
// Usage: npm run update:serve   (or: node scripts/update-server.mjs [port])
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'release');
const port = Number(process.argv[2] || process.env.SYNAPSE_UPDATE_PORT || 8765);
const host = '127.0.0.1';

const TYPES = {
  '.json': 'application/json; charset=utf-8',
  '.exe': 'application/octet-stream',
  '.blockmap': 'application/octet-stream',
  '.yml': 'text/yaml; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const target = path.resolve(root, `.${urlPath}`);
  // Never serve anything outside the release folder.
  if (target !== root && !target.startsWith(root + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(target, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(target).pipe(res);
  });
});

server.listen(port, host, () => {
  console.log(`Synapse update feed: http://${host}:${port}/latest.json (serving ${root})`);
});
