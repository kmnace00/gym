/* Deterministic Concept A icon generator (no dependencies). Run: node tools/make-icons.js
   Geometry matches icon.svg exactly: viewBox 0 0 512 512, #35d0b8 on #0b0e12,
   rotated -45° — three rounded plates per side and four grip grooves on a
   knurled handle. Icons are 4-bit indexed PNGs (16-entry palette blending
   background to teal) so the antialiased edges stay smooth while both icons
   together stay ~4 KB inside the service worker's precache budget.          */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const BACKGROUND = [11, 14, 18]; // #0b0e12
const FOREGROUND = [53, 208, 184]; // #35d0b8
const PALETTE_STEPS = 16; // 4-bit indexed PNG
const SUBSAMPLES = 4; // 4x4 coverage samples per pixel

/* Rects are in the rotated local frame, as in icon.svg: x/y is the top-left
   corner (not the centre). Plates paint over the handle, the grooves are cut
   back to the background, and everything outside the shapes is background. */
const CONCEPT_A = {
  viewBox: 512,
  background: "#0b0e12",
  foreground: "#35d0b8",
  rotation: -45,
  handle: { x: -192, y: -11, width: 384, height: 22, rx: 11 },
  knurl: { x: -60, y: -18, width: 120, height: 36, rx: 12 },
  grooves: [
    { x: -21, y: -10, width: 6, height: 20, rx: 3 },
    { x: -9, y: -10, width: 6, height: 20, rx: 3 },
    { x: 3, y: -10, width: 6, height: 20, rx: 3 },
    { x: 15, y: -10, width: 6, height: 20, rx: 3 }
  ],
  plates: [
    { x: 70, y: -74, width: 46, height: 148, rx: 15 },
    { x: 128, y: -60, width: 30, height: 120, rx: 10 },
    { x: 170, y: -48, width: 22, height: 96, rx: 10 },
    { x: -116, y: -74, width: 46, height: 148, rx: 15 },
    { x: -158, y: -60, width: 30, height: 120, rx: 10 },
    { x: -192, y: -48, width: 22, height: 96, rx: 10 }
  ]
};

function crc32(buf) {
  let c, table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); table[n] = c; }
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xFF];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4); crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

/* 4-bit indexed PNG (colour type 3): 16 palette entries, 2 pixels per byte,
   filter type 0 on every row. Same structure the old 1-bit icon used, with a
   16-entry background-to-teal palette so the rotated edges get coverage
   antialiasing without the weight of RGBA. */
function pngIndexed4(width, height, pixel) {
  const rowBytes = (width * 4 + 7) >> 3;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0; // filter: none
    const row = o;
    for (let x = 0; x < width; x++) {
      const idx = pixel(x, y) & 0xF;
      if (x & 1) raw[row + (x >> 1)] |= idx;
      else raw[row + (x >> 1)] |= idx << 4;
    }
    o += rowBytes;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 4; ihdr[9] = 3; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("PLTE", Buffer.from(palette())),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

function palette() {
  const out = [];
  for (let i = 0; i < PALETTE_STEPS; i++) {
    const t = i / (PALETTE_STEPS - 1);
    for (let c = 0; c < 3; c++) out.push(Math.round(BACKGROUND[c] + (FOREGROUND[c] - BACKGROUND[c]) * t));
  }
  return out;
}

function inRoundRect(px, py, r) {
  const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  const qx = Math.abs(px - cx) - (r.width / 2 - r.rx);
  const qy = Math.abs(py - cy) - (r.height / 2 - r.rx);
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) <= r.rx;
}

/* Undo translate(256 256) rotate(-45) to test the pixel in the icon's local
   frame. Painter order is the SVG's: plates over grooves, grooves cut the
   knurl body, knurl body over handle. */
function isForeground(sx, sy) {
  const dx = sx - 256, dy = sy - 256;
  const lx = (dx - dy) * Math.SQRT1_2;
  const ly = (dx + dy) * Math.SQRT1_2;
  for (const p of CONCEPT_A.plates) if (inRoundRect(lx, ly, p)) return true;
  for (const g of CONCEPT_A.grooves) if (inRoundRect(lx, ly, g)) return false;
  if (inRoundRect(lx, ly, CONCEPT_A.knurl)) return true;
  if (inRoundRect(lx, ly, CONCEPT_A.handle)) return true;
  return false;
}

function make(size) {
  const samples = SUBSAMPLES * SUBSAMPLES;
  return pngIndexed4(size, size, (x, y) => {
    let hits = 0;
    for (let sy = 0; sy < SUBSAMPLES; sy++) {
      for (let sx = 0; sx < SUBSAMPLES; sx++) {
        const px = (x + (sx + 0.5) / SUBSAMPLES) * CONCEPT_A.viewBox / size;
        const py = (y + (sy + 0.5) / SUBSAMPLES) * CONCEPT_A.viewBox / size;
        if (isForeground(px, py)) hits++;
      }
    }
    return Math.round(hits / samples * (PALETTE_STEPS - 1));
  });
}

if (require.main === module) {
  const root = path.join(__dirname, "..");
  fs.writeFileSync(path.join(root, "icon-512.png"), make(512));
  fs.writeFileSync(path.join(root, "icon-192.png"), make(192));
  console.log("icons written: icon-512.png, icon-192.png (Concept A)");
}

module.exports = { make, CONCEPT_A, PALETTE_STEPS };
