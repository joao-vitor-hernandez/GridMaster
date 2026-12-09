import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

/**
 * Zero-dependency deterministic PNG icon generator.
 * Produces exact 16x16, 48x48, and 128x128 RGBA PNG files for GridMaster.
 */

const currentDir = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(currentDir, '../apps/chrome-extension/public/icons');
mkdirSync(outDir, { recursive: true });

// Precompute standard PNG CRC-32 lookup table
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
  const crcInput = Buffer.concat([typeBuf, dataBuf]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, dataBuf, crcBuf]);
}

function encodeRgbaPng(width, height, pixelFn) {
  // Filter type 0 (None) per scanline
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0; // filter: None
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
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 6; // color type 6 = RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function insideRoundedRect(x, y, size, margin, radius) {
  const min = margin;
  const max = size - 1 - margin;
  if (x < min || x > max || y < min || y > max) return false;

  const innerMin = min + radius;
  const innerMax = max - radius;
  const cx = x < innerMin ? innerMin : x > innerMax ? innerMax : x;
  const cy = y < innerMin ? innerMin : y > innerMax ? innerMax : y;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function renderGridMasterPixel(x, y, w, h) {
  const size = w;
  const margin = Math.max(0, Math.floor(size * 0.04));
  const radius = Math.max(2, Math.floor(size * 0.22));

  if (!insideRoundedRect(x, y, size, margin, radius)) {
    return [0, 0, 0, 0];
  }

  // Deep slate-emerald architectural background (#0B1512 -> #112620)
  const t = y / Math.max(1, h - 1);
  let r = Math.round(11 + 8 * t);
  let g = Math.round(23 + 17 * t);
  let b = Math.round(19 + 14 * t);

  // Inner 3x3 logic grid motif
  const pad = Math.max(3, Math.round(size * 0.22));
  const gridSpan = size - pad * 2;
  if (x >= pad && x < size - pad && y >= pad && y < size - pad) {
    const cellSpan = gridSpan / 3;
    const gx = Math.min(2, Math.floor((x - pad) / cellSpan));
    const gy = Math.min(2, Math.floor((y - pad) / cellSpan));
    const localX = (x - pad) - gx * cellSpan;
    const localY = (y - pad) - gy * cellSpan;
    const gap = Math.max(0.8, size * 0.035);

    if (
      localX >= gap * 0.5 &&
      localX <= cellSpan - gap * 0.5 &&
      localY >= gap * 0.5 &&
      localY <= cellSpan - gap * 0.5
    ) {
      // Highlight solved diagonal/queen pattern cells: (0,1), (1,2), (2,0) in bright emerald
      const isSolvedCell =
        (gy === 0 && gx === 1) ||
        (gy === 1 && gx === 2) ||
        (gy === 2 && gx === 0);

      if (isSolvedCell) {
        r = 16;
        g = 185;
        b = 129; // #10B981 Emerald
      } else {
        r = 34;
        g = 56;
        b = 49; // Muted architectural cell
      }
    }
  }

  return [r, g, b, 255];
}

for (const size of [16, 48, 128]) {
  const pngBuffer = encodeRgbaPng(size, size, renderGridMasterPixel);
  const filePath = resolve(outDir, `icon-${size}.png`);
  writeFileSync(filePath, pngBuffer);
  console.log(`Generated ${filePath} (${size}x${size}px, ${pngBuffer.length} bytes)`);
}
