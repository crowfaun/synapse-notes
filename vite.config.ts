import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * Dev-server-only proxy so the browser build can reach the local Zotero API
 * without CORS issues: the renderer calls `/zotero/...`, which is forwarded to
 * Zotero on 127.0.0.1:23119. The packaged desktop app uses the Electron IPC
 * bridge instead (see electron/main.cjs `citation:get`).
 */
function zoteroDevProxy() {
  return {
    name: 'synapse-zotero-dev-proxy',
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        const url: string = req.url ?? '';
        if (!url.startsWith('/zotero/')) return next();
        const target = `http://127.0.0.1:23119/${url.slice('/zotero/'.length)}`;
        import('node:http')
          .then(({ default: http }) => {
            const proxy = http.get(target, { headers: { Accept: 'application/json' } }, (up) => {
              res.statusCode = up.statusCode ?? 502;
              res.setHeader('Content-Type', up.headers['content-type'] ?? 'application/json');
              up.pipe(res);
            });
            proxy.on('error', () => {
              res.statusCode = 502;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Zotero is not reachable on 127.0.0.1:23119' }));
            });
          })
          .catch(() => {
            res.statusCode = 500;
            res.end();
          });
      });
    },
  };
}

export default defineConfig({
  // Relative asset paths so the built app also works from file:// in Electron.
  base: './',
  plugins: [react(), zoteroDevProxy()],
  // The app version is baked in at build time so the UI can show it and compare against updates.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },

  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
