'use strict';

/**
 * Generate a dependency-free PNG fallback cover (WeChat 2.35:1, 1200x511).
 * Used when no COVER_JPG_B64 secret (or local assets/cover.jpg) exists, so
 * WeChat publishing never fails on a missing thumb_media_id.
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function pixel(x, y, width, height) {
  const nx = x / Math.max(1, width - 1);
  const ny = y / Math.max(1, height - 1);

  // Deep navy gradient, matching the SignalTwin console palette.
  let r = 14 + 22 * nx;
  let g = 28 + 26 * nx;
  let b = 52 + 40 * (1 - ny);

  // Subtle grid.
  if (x % 64 < 2 || y % 64 < 2) {
    r += 8;
    g += 12;
    b += 20;
  }

  // Cyan signal wave across the lower third.
  const wave = height * 0.68 + Math.sin(nx * Math.PI * 5) * height * 0.08;
  if (Math.abs(y - wave) < 3) {
    r = 79;
    g = 227;
    b = 255;
  }

  // Violet accent block on the left edge.
  if (nx < 0.035 && ny > 0.18 && ny < 0.82) {
    r = 149;
    g = 102;
    b = 255;
  }

  // Warm tick marks along the top.
  const markers = [0.22, 0.46, 0.7, 0.9];
  if (markers.some((marker) => Math.abs(nx - marker) < 0.006) && ny < 0.16) {
    r = 255;
    g = 184;
    b = 77;
  }

  return [clampByte(r), clampByte(g), clampByte(b)];
}

function renderCoverPNG(width = 1200, height = 511) {
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));
  const stride = safeWidth * 4;
  const raw = Buffer.alloc((stride + 1) * safeHeight);

  let offset = 0;
  for (let y = 0; y < safeHeight; y += 1) {
    raw[offset] = 0;
    offset += 1;
    for (let x = 0; x < safeWidth; x += 1) {
      const [r, g, b] = pixel(x, y, safeWidth, safeHeight);
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = 255;
      offset += 4;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(safeWidth, 0);
  ihdr.writeUInt32BE(safeHeight, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function writeFallbackCover(output) {
  const target = path.resolve(output || path.join('assets', 'cover.png'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, renderCoverPNG());
  return target;
}

if (require.main === module) {
  const target = writeFallbackCover(process.argv[2]);
  process.stdout.write(`Fallback cover written: ${target}\n`);
}

module.exports = { renderCoverPNG, writeFallbackCover };
