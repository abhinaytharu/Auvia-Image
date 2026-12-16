/**
 * Generates the extension icons.
 *
 *   node tools/make-icons.js
 *
 * Chrome does not accept SVG for the toolbar icon, so the icons are
 * rasterised here. The glyph is the same as icons/icon.svg: two overlapping
 * sheets with a photo mark, drawn as a white stroke on a black tile so the
 * shape carries the whole icon.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT_DIR = path.join(__dirname, '..', 'icons');
const SIZES = [16, 32, 48, 128];
const SAMPLES = 6;

/* ------------------------------------------------------------------ *
 * The glyph, in a 24 x 24 space
 * ------------------------------------------------------------------ */

const STROKE = 1.5;

/**
 * The glyph: two overlapping photo sheets, the front one carrying a photo
 * mark. The sheet behind is tilted.
 */
const GLYPH = {
  front: { x: 3.2, y: 9.2, w: 11.4, h: 11.4, r: 3.2, stroke: STROKE },
  back: {
    x: 9.4, y: 2.6, w: 11.4, h: 11.4, r: 3.2, stroke: STROKE,
    angle: -15, cx: 15.1, cy: 8.3
  },
  sun: { cx: 11.2, cy: 12.8, r: 1.4 },
  mountain: [
    { x: 5.4, y: 17.8 },
    { x: 8.4, y: 14.4 },
    { x: 10.6, y: 16.6 },
    { x: 12.4, y: 15.0 },
    { x: 13.4, y: 17.8 }
  ],
  mountainStroke: 1.7
};

/* ------------------------------------------------------------------ *
 * PNG encoding
 * ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // colour type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/* ------------------------------------------------------------------ *
 * Signed distance functions
 * ------------------------------------------------------------------ */

function sdRoundRect(px, py, x, y, w, h, r) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const hw = w / 2 - r;
  const hh = h / 2 - r;
  const qx = Math.abs(px - cx) - hw;
  const qy = Math.abs(py - cy) - hh;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

function sdSegment(px, py, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  let t = length ? ((px - a.x) * dx + (py - a.y) * dy) / length : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
}

function sdPolyline(px, py, points) {
  let d = Infinity;
  for (let i = 1; i < points.length; i++) {
    d = Math.min(d, sdSegment(px, py, points[i - 1], points[i]));
  }
  return d;
}

/** Is the point on the outline of the glyph? */
function onGlyph(px, py, simple, strokeScale) {
  const front = GLYPH.front;
  const frontStroke = front.stroke * strokeScale;
  if (Math.abs(sdRoundRect(px, py, front.x, front.y, front.w, front.h, front.r)) <= frontStroke / 2) {
    return true;
  }

  // The sheet behind, turned.
  const back = GLYPH.back;
  const angle = back.angle * Math.PI / 180;
  const dx = px - back.cx;
  const dy = py - back.cy;
  const rx = back.cx + dx * Math.cos(angle) - dy * Math.sin(angle);
  const ry = back.cy + dx * Math.sin(angle) + dy * Math.cos(angle);
  if (Math.abs(sdRoundRect(rx, ry, back.x, back.y, back.w, back.h, back.r)) <= back.stroke * strokeScale / 2) {
    return true;
  }

  // At the smallest size the photo mark turns to mush, so it is left out.
  if (simple) return false;

  // The dot of the photo.
  if (sdCircle(px, py, GLYPH.sun.cx, GLYPH.sun.cy, GLYPH.sun.r) <= 0) return true;

  // The rising slope.
  if (sdPolyline(px, py, GLYPH.mountain) <= GLYPH.mountainStroke * strokeScale / 2) return true;

  return false;
}

/* ------------------------------------------------------------------ *
 * Drawing
 * ------------------------------------------------------------------ */

function mix(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  ];
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const s = size;

  // The tile.
  const margin = s * 0.04;
  const radius = s * 0.24;
  const cx = s / 2;
  const cy = s / 2;
  const half = s / 2 - margin;

  // The glyph sits inside the tile.
  const simple = s <= 16;
  const glyphScale = (s * (simple ? 0.78 : 0.7)) / 24;
  const glyphX = (s - 24 * glyphScale) / 2;
  const glyphY = (s - 24 * glyphScale) / 2;
  // The stroke is heavier on the small sizes, where the detail is dropped.
  const strokeScale = simple ? 1.45 : 1;

  // A black tile, so the white stroke is what carries the shape.
  const tile = [0, 0, 0];

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let bgHits = 0;
      let fgHits = 0;

      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const px = x + (sx + 0.5) / SAMPLES;
          const py = y + (sy + 0.5) / SAMPLES;

          if (sdRoundRect(px, py, margin, margin, half * 2, half * 2, radius) > 0) continue;
          bgHits++;

          const gx = (px - glyphX) / glyphScale;
          const gy = (py - glyphY) / glyphScale;
          if (onGlyph(gx, gy, simple, strokeScale)) fgHits++;
        }
      }

      const total = SAMPLES * SAMPLES;
      const i = (y * s + x) * 4;
      if (bgHits === 0) {
        rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0; rgba[i + 3] = 0;
        continue;
      }

      const mixed = mix(tile, [255, 255, 255], fgHits / total);

      rgba[i] = Math.round(mixed[0]);
      rgba[i + 1] = Math.round(mixed[1]);
      rgba[i + 2] = Math.round(mixed[2]);
      rgba[i + 3] = Math.round((bgHits / total) * 255);
    }
  }

  return encodePng(s, s, rgba);
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  SIZES.forEach((size) => {
    const file = path.join(OUT_DIR, 'icon' + size + '.png');
    fs.writeFileSync(file, renderIcon(size));
    console.log('wrote ' + path.relative(path.join(__dirname, '..'), file));
  });
}

main();
