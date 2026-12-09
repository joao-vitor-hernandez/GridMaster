import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const currentDir = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(currentDir, '../../dist');

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = readFileSync(filePath);
  // PNG signature (8 bytes) + chunk len (4 bytes) + 'IHDR' (4 bytes) -> width @ 16, height @ 20
  const sig = buf.subarray(0, 8);
  expect(Array.from(sig)).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('Manifest V3 Unpacked Dist Bundle Audit', () => {
  it('should output a valid MV3 manifest.json with minimal store-safe permissions and real icon files at exact pixel dimensions', () => {
    const manifestPath = resolve(distDir, 'manifest.json');
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as {
      manifest_version: number;
      permissions: string[];
      host_permissions?: string[];
      icons: Record<string, string>;
      action: { default_popup: string; default_icon: Record<string, string> };
      background: { service_worker: string; type: string };
      content_scripts: Array<{ js: string[]; matches: string[]; all_frames: boolean }>;
    };

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(['storage', 'scripting']);
    expect(manifest.host_permissions).toEqual([
      'https://www.linkedin.com/*',
      'https://*.linkedin.com/*',
    ]);

    // Every referenced icon must exist and match exact pixel dimensions
    for (const sizeStr of ['16', '48', '128']) {
      const rel = manifest.icons[sizeStr]!;
      const iconPath = resolve(distDir, rel);
      expect(existsSync(iconPath)).toBe(true);
      const dims = readPngDimensions(iconPath);
      const expected = Number.parseInt(sizeStr, 10);
      expect(dims).toEqual({ width: expected, height: expected });
    }

    // Popup, Service Worker, and self-contained IIFE Content Script must exist
    expect(existsSync(resolve(distDir, manifest.action.default_popup))).toBe(true);
    expect(existsSync(resolve(distDir, 'popup/popup.css'))).toBe(true);
    expect(existsSync(resolve(distDir, 'popup/popup.js'))).toBe(true);
    expect(existsSync(resolve(distDir, manifest.background.service_worker))).toBe(true);

    const csRel = manifest.content_scripts[0]!.js[0]!;
    const csPath = resolve(distDir, csRel);
    expect(existsSync(csPath)).toBe(true);

    // Content script must NOT contain top-level ES module import statements
    const csCode = readFileSync(csPath, 'utf-8');
    expect(/^\s*import\s+/m.test(csCode)).toBe(false);

    // Popup HTML must have zero inline <script> blocks (MV3 CSP rule)
    const popupHtml = readFileSync(
      resolve(distDir, manifest.action.default_popup),
      'utf-8',
    );
    expect(popupHtml).toContain('<meta name="color-scheme" content="light dark" />');
    expect(popupHtml).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
  });
});
