import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

/**
 * Zero-dependency deterministic PNG generator for Google Play Store and Chrome Web Store assets.
 * Generates trademark-safe visual assets in docsAntigravity/store-assets/.
 */

const currentDir = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(currentDir, '../docsAntigravity/store-assets');
mkdirSync(outDir, { recursive: true });

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(typeAscii, dataBuf) {
  const typeBuf = Buffer.from(typeAscii, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(dataBuf.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, dataBuf])), 0);
  return Buffer.concat([lenBuf, typeBuf, dataBuf, crcBuf]);
}

function encodeRgbaPng(width, height, pixelFn) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixelFn(x, y, width, height);
      const px = rowOffset + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const compressed = deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function insideRoundedRect(x, y, x0, y0, w, h, radius) {
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const ix0 = x0 + radius;
  const iy0 = y0 + radius;
  const ix1 = x1 - radius;
  const iy1 = y1 - radius;
  const cx = x < ix0 ? ix0 : x > ix1 ? ix1 : x;
  const cy = y < iy0 ? iy0 : y > iy1 ? iy1 : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

function renderLogoMotif(x, y, bx, by, size) {
  const radius = Math.floor(size * 0.22);
  if (!insideRoundedRect(x, y, bx, by, size, size, radius)) return null;

  const lx = x - bx;
  const ly = y - by;
  const t = ly / Math.max(1, size - 1);
  let r = Math.round(11 + 8 * t);
  let g = Math.round(23 + 17 * t);
  let b = Math.round(19 + 14 * t);

  const pad = Math.round(size * 0.22);
  const gridSpan = size - pad * 2;
  if (lx >= pad && lx < size - pad && ly >= pad && ly < size - pad) {
    const cellSpan = gridSpan / 3;
    const gx = Math.min(2, Math.floor((lx - pad) / cellSpan));
    const gy = Math.min(2, Math.floor((ly - pad) / cellSpan));
    const cx = (lx - pad) - gx * cellSpan;
    const cy = (ly - pad) - gy * cellSpan;
    const gap = Math.max(1, size * 0.035);
    if (cx >= gap && cx <= cellSpan - gap && cy >= gap && cy <= cellSpan - gap) {
      if (gx === 1 && gy === 1) {
        r = 16; g = 185; b = 129; // #10B981 Emerald
      } else if ((gx === 0 && gy === 0) || (gx === 2 && gy === 2)) {
        r = 56; g = 189; b = 248; // #38BDF8 Sky
      } else {
        r = 30; g = 58; b = 50;
      }
    }
  }
  return [r, g, b, 255];
}

function renderBanner(x, y, w, h) {
  const t = (x / w) * 0.5 + (y / h) * 0.5;
  let r = Math.round(11 + 10 * t);
  let g = Math.round(17 + 22 * t);
  let b = Math.round(32 + 24 * t);

  // Subtle architectural gridlines
  if (x % 64 === 0 || y % 64 === 0) {
    r = Math.min(255, r + 10);
    g = Math.min(255, g + 14);
    b = Math.min(255, b + 18);
  }

  // Left centered GridMaster emblem
  const logoSize = Math.round(h * 0.48);
  const lx = Math.round(w * 0.14);
  const ly = Math.round((h - logoSize) / 2);
  const logoPx = renderLogoMotif(x, y, lx, ly, logoSize);
  if (logoPx) return logoPx;

  // Right preview card showing 50% translucent solved 4x4 logic board
  const cardW = Math.round(h * 0.64);
  const cardH = cardW;
  const cx0 = Math.round(w * 0.58);
  const cy0 = Math.round((h - cardH) / 2);
  if (insideRoundedRect(x, y, cx0, cy0, cardW, cardH, 18)) {
    const px = x - cx0;
    const py = y - cy0;
    const pad = Math.round(cardW * 0.10);
    if (px >= pad && px < cardW - pad && py >= pad && py < cardH - pad) {
      const span = cardW - pad * 2;
      const cell = span / 4;
      const gx = Math.min(3, Math.floor((px - pad) / cell));
      const gy = Math.min(3, Math.floor((py - pad) / cell));
      const localX = (px - pad) - gx * cell;
      const localY = (py - pad) - gy * cell;
      if (localX < 2 || localY < 2) {
        return [51, 65, 85, 255];
      }
      const isQueen = (gx === 1 && gy === 0) || (gx === 3 && gy === 1) || (gx === 0 && gy === 2) || (gx === 2 && gy === 3);
      if (isQueen) {
        const dist = Math.hypot(localX - cell / 2, localY - cell / 2);
        if (dist <= cell * 0.28) return [56, 189, 248, 255];
      }
      return [30, 41, 59, 255];
    }
    return [24, 34, 52, 255];
  }

  return [r, g, b, 255];
}

// 1. Play Store Icon (512x512)
writeFileSync(
  resolve(outDir, 'play-store-icon-512.png'),
  encodeRgbaPng(512, 512, (x, y, w) => renderLogoMotif(x, y, 0, 0, w) ?? [0, 0, 0, 0]),
);

// 2. Play Store Feature Graphic (1024x500)
writeFileSync(
  resolve(outDir, 'play-store-feature-graphic-1024x500.png'),
  encodeRgbaPng(1024, 500, renderBanner),
);

// 3. Chrome Web Store Small Promo Tile (440x280)
writeFileSync(
  resolve(outDir, 'chrome-store-promo-440x280.png'),
  encodeRgbaPng(440, 280, renderBanner),
);

// 4. Chrome Web Store Screenshot (1280x800)
writeFileSync(
  resolve(outDir, 'chrome-store-screenshot-1280x800.png'),
  encodeRgbaPng(1280, 800, renderBanner),
);

console.log('Generated all 4 store assets in', outDir);
