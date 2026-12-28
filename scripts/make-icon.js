'use strict';

// Generates build/icon.png (512x512 RGBA) with no external dependencies.
// Draws a rounded gradient tile with a simple white "window" glyph.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZE = 512;

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

// Signed distance to a rounded rectangle centred in the canvas.
function roundedRectAlpha(x, y, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(x - cx) - (halfW - radius);
  const dy = Math.abs(y - cy) - (halfH - radius);
  const ax = Math.max(dx, 0);
  const ay = Math.max(dy, 0);
  const outside = Math.sqrt(ax * ax + ay * ay) - radius;
  const inside = Math.min(Math.max(dx, dy), 0);
  const dist = outside + inside;
  // 1px anti-aliased edge
  return Math.min(Math.max(0.5 - dist, 0), 1);
}

function build() {
  const px = Buffer.alloc(SIZE * SIZE * 4);
  const cx = SIZE / 2;
  const cy = SIZE / 2;

  // gradient endpoints (top-left -> bottom-right): sage -> deep moss
  const c1 = [102, 133, 88];
  const c2 = [64, 92, 58];

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const t = (x + y) / (2 * SIZE);
      let r = lerp(c1[0], c2[0], t);
      let g = lerp(c1[1], c2[1], t);
      let b = lerp(c1[2], c2[2], t);

      // outer rounded tile (with a small margin)
      const tileA = roundedRectAlpha(x, y, cx, cy, 236, 236, 108);

      // white "window": header bar + body, rounded
      const winA = roundedRectAlpha(x, y, cx, cy, 150, 118, 26);

      let a = Math.round(tileA * 255);

      if (winA > 0) {
        const headerHeight = 54;
        const winTop = cy - 118;
        const isHeader = y < winTop + headerHeight;
        let wr;
        let wg;
        let wb;
        if (isHeader) {
          wr = 233;
          wg = 222;
          wb = 200; // warm parchment header
        } else {
          wr = 250;
          wg = 246;
          wb = 238; // cream body
        }
        r = lerp(r, wr, winA);
        g = lerp(g, wg, winA);
        b = lerp(b, wb, winA);

        // three traffic-light dots in the header
        if (isHeader) {
          const dotY = winTop + headerHeight / 2;
          const dots = [
            [cx - 118, [179, 100, 59]],
            [cx - 92, [196, 154, 88]],
            [cx - 66, [138, 160, 112]],
          ];
          for (const [dx0, col] of dots) {
            const dd = Math.sqrt((x - dx0) ** 2 + (y - dotY) ** 2);
            const da = Math.min(Math.max(7 - dd, 0), 1);
            if (da > 0) {
              r = lerp(r, col[0], da);
              g = lerp(g, col[1], da);
              b = lerp(b, col[2], da);
            }
          }
        }
      }

      px[i] = r;
      px[i + 1] = g;
      px[i + 2] = b;
      px[i + 3] = a;
    }
  }

  return encodePng(px, SIZE, SIZE);
}

// --- minimal PNG encoder -------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(rgba, w, h) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, build());
// Also place a copy next to the app sources so launchers and windows find it.
const srcCopy = path.join(__dirname, '..', 'src', 'icon.png');
fs.copyFileSync(out, srcCopy);
console.log('wrote', out);
