import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

/**
 * Multi-target Manifest V3 bundler:
 * 1. Content Script -> single self-contained IIFE file (required by MV3 content_scripts).
 * 2. Service Worker -> single self-contained ES module.
 * 3. Popup UI -> clean ES module + CSS + HTML + static manifest/icons.
 */

const currentDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(currentDir, '..');
const distDir = resolve(rootDir, 'dist');

rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

// 1. Copy public/ (manifest.json + icons/*.png) -> dist/
cpSync(resolve(rootDir, 'public'), distDir, { recursive: true });

// 2. Copy popup.html + popup.css -> dist/popup/
mkdirSync(resolve(distDir, 'popup'), { recursive: true });
cpSync(
  resolve(rootDir, 'src/infrastructure/popup/popup.html'),
  resolve(distDir, 'popup/popup.html'),
);
cpSync(
  resolve(rootDir, 'src/infrastructure/popup/popup.css'),
  resolve(distDir, 'popup/popup.css'),
);

// 3. Bundle Content Script (single self-contained IIFE)
await build({
  configFile: false,
  root: rootDir,
  logLevel: 'warn',
  publicDir: false,
  build: {
    emptyOutDir: false,
    outDir: resolve(distDir, 'content'),
    target: 'es2022',
    minify: false,
    lib: {
      entry: resolve(rootDir, 'src/infrastructure/content/content-script.ts'),
      name: 'GridMasterContentScript',
      formats: ['iife'],
      fileName: () => 'content-script.js',
    },
  },
});

// 4. Bundle Background Service Worker (single self-contained ESM)
await build({
  configFile: false,
  root: rootDir,
  logLevel: 'warn',
  publicDir: false,
  build: {
    emptyOutDir: false,
    outDir: resolve(distDir, 'background'),
    target: 'es2022',
    minify: false,
    lib: {
      entry: resolve(rootDir, 'src/infrastructure/background/service-worker.ts'),
      formats: ['es'],
      fileName: () => 'service-worker.js',
    },
  },
});

// 5. Bundle Popup Script (single self-contained ESM)
await build({
  configFile: false,
  root: rootDir,
  logLevel: 'warn',
  publicDir: false,
  build: {
    emptyOutDir: false,
    outDir: resolve(distDir, 'popup'),
    target: 'es2022',
    minify: false,
    lib: {
      entry: resolve(rootDir, 'src/infrastructure/popup/popup.ts'),
      formats: ['es'],
      fileName: () => 'popup.js',
    },
  },
});

console.log('[GridMaster Build] Successfully built Manifest V3 unpacked extension in dist/');
