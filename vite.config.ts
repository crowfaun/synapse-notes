import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  // Relative asset paths so the built app also works from file:// in Electron.
  base: './',
  plugins: [react()],
  // The app version is baked in at build time so the UI can show it and compare against updates.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },

  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
