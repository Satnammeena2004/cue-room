import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../build');
fs.mkdirSync(outDir, { recursive: true });

// Generate a 256x256 RGBA PNG (indigo circle with mic emblem) and wrap in ICO format
const SIZE = 256;
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);

for (let y = 0; y < SIZE; y++) {
  const rowStart = y * (SIZE * 4 + 1);
  raw[rowStart] = 0; // filter type 0
  for (let x = 0; x < SIZE; x++) {
    const px = rowStart + 1 + x * 4;
    const dx = x - 127.5;
    const dy = y - 127.5;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist <= 118) {
      // Inner mic capsule shape
      const inCapsule = Math.abs(dx) <= 22 && dy >= -56 && dy <= 16 || (Math.hypot(dx, dy + 34) <= 22) || (Math.hypot(dx, dy - 16) <= 22);
      const inStandArc = Math.hypot(dx, dy - 14) >= 34 && Math.hypot(dx, dy - 14) <= 44 && dy >= 14;
      const inStem = Math.abs(dx) <= 5 && dy >= 54 && dy <= 76;
      const inBase = Math.abs(dx) <= 26 && dy >= 72 && dy <= 82;

      if (inCapsule || inStandArc || inStem || inBase) {
        raw[px] = 255;
        raw[px + 1] = 255;
        raw[px + 2] = 255;
        raw[px + 3] = 255;
      } else {
        // Indigo gradient (#4f46e5 -> #6366f1)
        const t = (x + y) / (SIZE * 2);
        raw[px] = Math.round(79 + t * 20);
        raw[px + 1] = Math.round(70 + t * 32);
        raw[px + 2] = Math.round(229 + t * 12);
        raw[px + 3] = 255;
      }
    } else {
      raw[px] = 0;
      raw[px + 1] = 0;
      raw[px + 2] = 0;
      raw[px + 3] = 0;
    }
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const idat = zlib.deflateSync(raw);
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk('IHDR', ihdr),
  pngChunk('IDAT', idat),
  pngChunk('IEND', Buffer.alloc(0)),
]);

fs.writeFileSync(path.join(outDir, 'icon.png'), png);

// Wrap PNG inside a 1-entry Windows ICO container
const icoHeader = Buffer.alloc(6);
icoHeader.writeUInt16LE(0, 0); // reserved
icoHeader.writeUInt16LE(1, 2); // type 1 = ICO
icoHeader.writeUInt16LE(1, 4); // count = 1

const icoEntry = Buffer.alloc(16);
icoEntry[0] = 0; // 0 means 256px
icoEntry[1] = 0; // 0 means 256px
icoEntry[2] = 0; // palette
icoEntry[3] = 0; // reserved
icoEntry.writeUInt16LE(1, 4); // planes
icoEntry.writeUInt16LE(32, 6); // bpp
icoEntry.writeUInt32LE(png.length, 8);
icoEntry.writeUInt32LE(22, 12); // offset = 6 + 16

const ico = Buffer.concat([icoHeader, icoEntry, png]);
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);
console.log('[desktop] Generated build/icon.png and build/icon.ico');
