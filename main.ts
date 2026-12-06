// make.fun news-image-20261206 entry — Node 22, standard library only.
//
// The program draws the whole poster in code (no network, no external
// assets, no font files) and writes it to /output/entry.png as a
// deterministic 1024x1024 PNG: a dark front-page masthead naming Sunday
// 6 December 2026, then six panels, one per verified story of that day,
// each with its own drawn scene and a short headline. Both runs write
// byte-identical output: every pixel comes from fixed constants below.
//
// Local check:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//   mkdir -p out2 && MAKEFUN_OUTPUT_DIR=out2 node main.ts
//   sha256sum out/entry.png out2/entry.png

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const MAX_BYTES = 1048576;

// ---------------------------------------------------------------------------
// PNG encoding (colour type 6, 8-bit RGBA, filter 0, zlib level 9).
// ---------------------------------------------------------------------------

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y += 1) {
    raw[y * (1 + W * 4)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * W * 4, W * 4).copy(raw, y * (1 + W * 4) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Canvas: a fixed RGBA buffer with filled-shape primitives.
// ---------------------------------------------------------------------------

type RGB = [number, number, number];

class Canvas {
  readonly buf = new Uint8Array(W * H * 4);

  pixel(x: number, y: number, c: RGB): void {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    this.buf[i] = c[0];
    this.buf[i + 1] = c[1];
    this.buf[i + 2] = c[2];
    this.buf[i + 3] = 255;
  }

  rect(x: number, y: number, w: number, h: number, c: RGB): void {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(W, Math.round(x + w));
    const y1 = Math.min(H, Math.round(y + h));
    for (let yy = y0; yy < y1; yy += 1) {
      for (let xx = x0; xx < x1; xx += 1) {
        const i = (yy * W + xx) * 4;
        this.buf[i] = c[0];
        this.buf[i + 1] = c[1];
        this.buf[i + 2] = c[2];
        this.buf[i + 3] = 255;
      }
    }
  }

  /** Horizontal colour bands, each [y0, y1, colour]. */
  bands(x: number, y: number, w: number, list: Array<[number, number, RGB]>): void {
    for (const [y0, y1, c] of list) this.rect(x, y + y0, w, y1 - y0, c);
  }

  circle(cx: number, cy: number, r: number, c: RGB): void {
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(H - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const dx = (x + 0.5 - cx) / r;
        const dy = (y + 0.5 - cy) / r;
        if (dx * dx + dy * dy <= 1) this.pixel(x, y, c);
      }
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(W - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(H - 1, Math.ceil(cy + ry));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.pixel(x, y, c);
      }
    }
  }

  /** Filled polygon, points as [x, y] pairs, even-odd scanline fill. */
  poly(points: Array<[number, number]>, c: RGB): void {
    let minY = H;
    let maxY = -1;
    for (const [, y] of points) {
      minY = Math.min(minY, Math.floor(y));
      maxY = Math.max(maxY, Math.ceil(y));
    }
    for (let y = Math.max(0, minY); y <= Math.min(H - 1, maxY); y += 1) {
      const xs: number[] = [];
      for (let i = 0; i < points.length; i += 1) {
        const [x1, y1] = points[i]!;
        const [x2, y2] = points[(i + 1) % points.length]!;
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.max(0, Math.ceil(xs[k]!)); x <= Math.min(W - 1, Math.floor(xs[k + 1]!)); x += 1) {
          this.pixel(x, y, c);
        }
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let i = 0; i <= steps; i += 1) {
      this.pixel(Math.round(x0 + (dx * i) / steps), Math.round(y0 + (dy * i) / steps), c);
    }
  }

  /** A thick line drawn as a chain of discs. */
  thickLine(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let i = 0; i <= steps; i += 1) {
      this.circle(x0 + (dx * i) / steps, y0 + (dy * i) / steps, w / 2, c);
    }
  }

  /** A flame tongue: stacked ellipses, orange outside, yellow core. */
  flame(x: number, y: number, s: number): void {
    const orange: RGB = [255, 122, 26];
    const yellow: RGB = [255, 201, 60];
    const core: RGB = [255, 243, 176];
    this.poly(
      [
        [x - 0.55 * s, y],
        [x - 0.28 * s, y - 0.75 * s],
        [x, y - 1.25 * s],
        [x + 0.28 * s, y - 0.7 * s],
        [x + 0.55 * s, y],
      ],
      orange,
    );
    this.poly(
      [
        [x - 0.32 * s, y],
        [x - 0.15 * s, y - 0.55 * s],
        [x, y - 0.9 * s],
        [x + 0.15 * s, y - 0.5 * s],
        [x + 0.32 * s, y],
      ],
      yellow,
    );
    this.ellipse(x, y - 0.18 * s, 0.14 * s, 0.3 * s, core);
  }

  /** A puff of smoke: overlapping grey discs rising from (x, y). */
  smoke(x: number, y: number, s: number, dark: RGB, light: RGB): void {
    this.circle(x - 0.3 * s, y, 0.42 * s, dark);
    this.circle(x + 0.25 * s, y - 0.35 * s, 0.5 * s, light);
    this.circle(x - 0.05 * s, y - 0.8 * s, 0.55 * s, dark);
    this.circle(x + 0.3 * s, y - 1.25 * s, 0.48 * s, light);
    this.circle(x - 0.2 * s, y - 1.65 * s, 0.4 * s, dark);
  }

  /** An 8-point explosion starburst centred on (x, y). */
  burst(x: number, y: number, r: number, c: RGB): void {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 16; i += 1) {
      const ang = (i * Math.PI) / 8;
      const rad = i % 2 === 0 ? r : r * 0.42;
      pts.push([x + Math.cos(ang) * rad, y + Math.sin(ang) * rad]);
    }
    this.poly(pts, c);
    this.circle(x, y, r * 0.3, [255, 243, 176]);
  }
}

// ---------------------------------------------------------------------------
// Text: a hand-written 5x7 bitmap font (rows as 5-bit numbers, MSB = left).
// ---------------------------------------------------------------------------

const FONT: Record<string, number[]> = {
  A: [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  B: [0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110],
  C: [0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110],
  D: [0b11110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b11110],
  E: [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
  F: [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
  G: [0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01111],
  H: [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  I: [0b01110, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  J: [0b00111, 0b00010, 0b00010, 0b00010, 0b00010, 0b10010, 0b01100],
  K: [0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001],
  L: [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
  M: [0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001],
  N: [0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001],
  O: [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  P: [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
  Q: [0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101],
  R: [0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001],
  S: [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
  T: [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
  U: [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  V: [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100],
  W: [0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b11011, 0b10001],
  X: [0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001],
  Y: [0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100],
  Z: [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111],
  "0": [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
  "1": [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  "2": [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
  "3": [0b11111, 0b00010, 0b00100, 0b00010, 0b00001, 0b10001, 0b01110],
  "4": [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  "5": [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
  "6": [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
  "7": [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  "8": [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
  "9": [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
  " ": [0, 0, 0, 0, 0, 0, 0],
  "-": [0, 0, 0, 0b01110, 0, 0, 0],
  ".": [0, 0, 0, 0, 0, 0b01100, 0b01100],
  ",": [0, 0, 0, 0, 0b01100, 0b00100, 0b01000],
  ":": [0, 0b01100, 0b01100, 0, 0b01100, 0b01100, 0],
  "/": [0b00001, 0b00010, 0b00010, 0b00100, 0b01000, 0b01000, 0b10000],
  "'": [0b00100, 0b00100, 0b01000, 0, 0, 0, 0],
  "(": [0b00010, 0b00100, 0b01000, 0b01000, 0b01000, 0b00100, 0b00010],
  ")": [0b01000, 0b00100, 0b00010, 0b00010, 0b00010, 0b00100, 0b01000],
  "&": [0b01100, 0b10010, 0b10100, 0b01000, 0b10101, 0b10010, 0b01101],
  "\u2022": [0, 0, 0b01100, 0b01100, 0b01100, 0, 0],
};

function textWidth(text: string, scale: number): number {
  return text.length * 6 * scale - scale;
}

function drawText(cv: Canvas, x: number, y: number, text: string, scale: number, c: RGB): void {
  let cx = Math.round(x);
  const cy = Math.round(y);
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT[" "]!;
    for (let row = 0; row < 7; row += 1) {
      const bits = glyph[row]!;
      for (let col = 0; col < 5; col += 1) {
        if (bits & (1 << (4 - col))) {
          cv.rect(cx + col * scale, cy + row * scale, scale, scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}

function drawTextCenter(cv: Canvas, cx: number, y: number, text: string, scale: number, c: RGB): void {
  drawText(cv, cx - textWidth(text, scale) / 2, y, text, scale, c);
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

const INK: RGB = [15, 27, 45];
const PANEL: RGB = [22, 39, 63];
const BAND: RGB = [13, 22, 37];
const BORDER: RGB = [58, 82, 116];
const PAPER: RGB = [245, 241, 230];
const GOLD: RGB = [232, 179, 75];
const RED: RGB = [192, 57, 43];
const MUTED: RGB = [148, 163, 184];
const DARK: RGB = [26, 26, 26];

// A seeded counter, so "random-looking" details (stars, windows) are fixed.
function seeded(i: number, mod: number): number {
  return ((i * 2654435761) >>> 0) % mod;
}

// ---------------------------------------------------------------------------
// Scenes. Each draws inside the rectangle (sx, sy, sw, sh) of its panel.
// ---------------------------------------------------------------------------

/** 1 — Five tankers burning in the Strait of Hormuz at dusk. */
function sceneTankers(cv: Canvas, sx: number, sy: number, sw: number, sh: number): void {
  cv.bands(sx, sy, sw, [
    [0, 52, [31, 42, 68]],
    [52, 104, [122, 59, 46]],
    [104, 150, [217, 123, 47]],
  ]);
  cv.circle(sx + 252, sy + 96, 34, [232, 131, 58]);
  cv.circle(sx + 252, sy + 96, 26, [246, 196, 83]);
  // Sea.
  cv.rect(sx, sy + 150, sw, sh - 150, [18, 40, 62]);
  for (let i = 0; i < 5; i += 1) {
    cv.rect(sx + 12 + i * 61, sy + 168 + (i % 2) * 26, 34, 3, [46, 90, 122]);
    cv.rect(sx + 30 + i * 58, sy + 236 + (i % 2) * 22, 28, 3, [38, 76, 104]);
  }
  // Far tanker, already low in the water.
  cv.rect(sx + 208, sy + 206, 102, 24, [34, 34, 34]);
  cv.rect(sx + 208, sy + 224, 102, 6, [140, 47, 38]);
  cv.rect(sx + 282, sy + 182, 22, 24, [232, 224, 204]);
  cv.rect(sx + 216, sy + 196, 14, 10, [192, 57, 43]);
  cv.flame(sx + 236, sy + 206, 30);
  cv.flame(sx + 262, sy + 206, 24);
  // Near tanker, ablaze along its deck.
  cv.rect(sx + 16, sy + 188, 192, 34, DARK);
  cv.rect(sx + 16, sy + 214, 192, 8, [140, 47, 38]);
  cv.rect(sx + 152, sy + 152, 36, 36, [232, 224, 204]);
  for (let r = 0; r < 3; r += 1) {
    cv.rect(sx + 158, sy + 158 + r * 9, 24, 4, [31, 42, 68]);
  }
  cv.rect(sx + 40, sy + 168, 16, 20, [192, 57, 43]);
  cv.flame(sx + 66, sy + 188, 40);
  cv.flame(sx + 108, sy + 188, 34);
  cv.flame(sx + 138, sy + 188, 26);
  // Smoke columns over the fires.
  cv.smoke(sx + 66, sy + 128, 26, [74, 74, 74], [110, 110, 110]);
  cv.smoke(sx + 240, sy + 150, 20, [74, 74, 74], [110, 110, 110]);
}

/** 2 — A U.S. F-16 diving into the Strait; the pilot under a parachute. */
function sceneJet(cv: Canvas, sx: number, sy: number, sw: number, sh: number): void {
  cv.bands(sx, sy, sw, [
    [0, 90, [127, 178, 229]],
    [90, 150, [168, 204, 232]],
    [150, 192, [220, 235, 247]],
  ]);
  // Clouds.
  cv.ellipse(sx + 60, sy + 42, 44, 13, [240, 246, 252]);
  cv.ellipse(sx + 88, sy + 36, 30, 11, [240, 246, 252]);
  cv.ellipse(sx + 250, sy + 118, 40, 11, [232, 240, 248]);
  // Sea.
  cv.rect(sx, sy + 192, sw, sh - 192, [27, 79, 114]);
  for (let i = 0; i < 5; i += 1) {
    cv.rect(sx + 10 + i * 62, sy + 212 + (i % 2) * 30, 36, 3, [64, 130, 168]);
  }
  // Parachute and pilot, drifting down on the left.
  cv.ellipse(sx + 54, sy + 60, 34, 20, [232, 84, 44]);
  cv.ellipse(sx + 54, sy + 52, 20, 12, [245, 241, 230]);
  cv.line(sx + 26, sy + 62, sx + 48, sy + 106, [60, 60, 60]);
  cv.line(sx + 82, sy + 62, sx + 60, sy + 106, [60, 60, 60]);
  cv.line(sx + 54, sy + 66, sx + 54, sy + 106, [60, 60, 60]);
  cv.circle(sx + 54, sy + 110, 6, DARK);
  cv.rect(sx + 48, sy + 116, 12, 16, DARK);
  // The jet, nose-down toward the water: fuselage, swept wing, tail fin.
  const jet: RGB = [58, 63, 74];
  const jetDark: RGB = [46, 51, 61];
  cv.thickLine(sx + 104, sy + 78, sx + 204, sy + 148, 12, jet);
  cv.poly(
    [
      [sx + 204, sy + 148],
      [sx + 214, sy + 152],
      [sx + 202, sy + 158],
    ],
    jetDark,
  );
  cv.poly(
    [
      [sx + 148, sy + 110],
      [sx + 116, sy + 158],
      [sx + 168, sy + 126],
    ],
    jetDark,
  );
  cv.poly(
    [
      [sx + 110, sy + 80],
      [sx + 96, sy + 50],
      [sx + 124, sy + 76],
    ],
    jetDark,
  );
  cv.ellipse(sx + 188, sy + 136, 8, 4, [220, 235, 247]);
  // Impact splash where the jet meets the sea.
  cv.ellipse(sx + 226, sy + 196, 46, 12, [234, 246, 255]);
  cv.ellipse(sx + 226, sy + 188, 30, 16, [255, 255, 255]);
  cv.poly(
    [
      [sx + 200, sy + 196],
      [sx + 212, sy + 164],
      [sx + 222, sy + 196],
    ],
    [255, 255, 255],
  );
  cv.poly(
    [
      [sx + 226, sy + 196],
      [sx + 240, sy + 158],
      [sx + 248, sy + 196],
    ],
    [234, 246, 255],
  );
}

/** 3 — Gunmen attack the Reko Diq gold and copper mine in Pakistan. */
function sceneMine(cv: Canvas, sx: number, sy: number, sw: number, sh: number): void {
  cv.bands(sx, sy, sw, [
    [0, 70, [232, 201, 143]],
    [70, 130, [217, 164, 91]],
  ]);
  // Desert ranges.
  cv.poly(
    [
      [sx, sy + 130],
      [sx + 70, sy + 58],
      [sx + 140, sy + 130],
    ],
    [122, 84, 48],
  );
  cv.poly(
    [
      [sx + 110, sy + 130],
      [sx + 210, sy + 44],
      [sx + 322, sy + 130],
    ],
    [104, 70, 40],
  );
  cv.rect(sx, sy + 130, sw, sh - 130, [185, 138, 78]);
  // The open pit: terraced rings cut into the ground.
  const cx = sx + 150;
  const cy = sy + 222;
  cv.poly(
    [
      [cx - 118, cy - 8],
      [cx - 78, cy - 62],
      [cx + 78, cy - 62],
      [cx + 118, cy - 8],
    ],
    [122, 74, 34],
  );
  cv.poly(
    [
      [cx - 92, cy - 8],
      [cx - 60, cy - 48],
      [cx + 60, cy - 48],
      [cx + 92, cy - 8],
    ],
    [138, 90, 46],
  );
  cv.poly(
    [
      [cx - 62, cy - 8],
      [cx - 40, cy - 34],
      [cx + 40, cy - 34],
      [cx + 62, cy - 8],
    ],
    [156, 107, 56],
  );
  cv.rect(cx - 30, cy - 10, 60, 6, [90, 52, 24]);
  // Haul truck climbing out of the pit.
  cv.rect(sx + 238, sy + 172, 52, 20, [232, 177, 60]);
  cv.rect(sx + 276, sy + 158, 16, 14, [232, 177, 60]);
  cv.rect(sx + 280, sy + 162, 9, 7, [31, 42, 68]);
  cv.circle(sx + 250, sy + 196, 8, DARK);
  cv.circle(sx + 276, sy + 196, 8, DARK);
  // The attack: a blast over the pit and dust rising.
  cv.burst(sx + 96, sy + 158, 34, [255, 140, 26]);
  cv.burst(sx + 96, sy + 158, 18, [255, 201, 60]);
  cv.smoke(sx + 96, sy + 118, 22, [110, 96, 74], [150, 134, 104]);
  cv.circle(sx + 60, sy + 210, 12, [196, 164, 118]);
  cv.circle(sx + 84, sy + 224, 9, [196, 164, 118]);
}

/** 4 — Fort Hood, Texas: the first U.S. military execution since 1961. */
function sceneFortHood(cv: Canvas, sx: number, sy: number, sw: number, sh: number): void {
  cv.bands(sx, sy, sw, [
    [0, 110, [201, 214, 232]],
    [110, 200, [232, 228, 216]],
  ]);
  cv.circle(sx + 268, sy + 48, 22, [240, 226, 170]);
  // Parade ground.
  cv.rect(sx, sy + 200, sw, sh - 200, [185, 168, 127]);
  cv.rect(sx, sy + 200, sw, 4, [160, 142, 102]);
  // The Stars and Stripes on its pole.
  cv.rect(sx + 34, sy + 26, 5, 178, [90, 84, 70]);
  cv.circle(sx + 36, sy + 24, 5, [212, 175, 55]);
  for (let i = 0; i < 7; i += 1) {
    cv.rect(sx + 39, sy + 34 + i * 9, 76, 9, i % 2 === 0 ? [178, 34, 34] : [245, 241, 230]);
  }
  cv.rect(sx + 39, sy + 34, 34, 36, [30, 48, 90]);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      cv.circle(sx + 46 + c * 8, sy + 41 + r * 11, 2, [255, 255, 255]);
    }
  }
  // The post where the sentence was carried out.
  cv.rect(sx + 272, sy + 118, 10, 86, [96, 70, 44]);
  cv.rect(sx + 258, sy + 118, 38, 8, [96, 70, 44]);
  cv.rect(sx + 262, sy + 204, 30, 6, [120, 92, 60]);
  // The firing squad: seven soldiers in a line, rifles at rest.
  const squad: RGB = [30, 42, 58];
  for (let i = 0; i < 7; i += 1) {
    const bx = sx + 66 + i * 26;
    const by = sy + 226;
    cv.circle(bx + 7, by - 34, 6, squad);
    cv.rect(bx, by - 28, 14, 22, squad);
    cv.rect(bx + 1, by - 6, 5, 12, squad);
    cv.rect(bx + 8, by - 6, 5, 12, squad);
    cv.thickLine(bx + 17, by - 32, bx + 24, by + 4, 3, [96, 84, 64]);
  }
}

/** 5 — Saudi-led interceptors meet missiles over Riyadh; Sana'a is struck. */
function sceneRiyadh(cv: Canvas, sx: number, sy: number, sw: number, sh: number): void {
  cv.rect(sx, sy, sw, sh, [11, 16, 38]);
  // Stars.
  for (let i = 0; i < 26; i += 1) {
    const x = sx + 14 + seeded(i, 296);
    const y = sy + 10 + seeded(i + 40, 150);
    cv.rect(x, y, i % 5 === 0 ? 3 : 2, i % 5 === 0 ? 3 : 2, [220, 226, 240]);
  }
  // Crescent moon.
  cv.circle(sx + 282, sy + 40, 20, [240, 232, 196]);
  cv.circle(sx + 290, sy + 34, 17, [11, 16, 38]);
  // City skyline with lit windows.
  const skyline: RGB = [20, 27, 48];
  const heights = [86, 128, 66, 150, 96, 118, 74, 138, 88, 108];
  let bx = sx;
  for (let i = 0; i < heights.length; i += 1) {
    const bw = i === 3 ? 34 : 30;
    const bh = heights[i]!;
    cv.rect(bx, sy + 288 - bh, bw, bh, skyline);
    for (let wy = sy + 288 - bh + 10; wy < sy + 272; wy += 18) {
      for (let wx = bx + 6; wx < bx + bw - 4; wx += 12) {
        if (seeded(i * 7 + wx + wy, 3) !== 0) cv.rect(wx, wy, 4, 6, [246, 196, 83]);
      }
    }
    bx += bw + 2;
  }
  // Kingdom Centre-style tower: a tall slab with a pointed arch cut.
  cv.rect(sx + 146, sy + 288 - 168, 26, 168, skyline);
  cv.poly(
    [
      [sx + 146, sy + 120],
      [sx + 159, sy + 96],
      [sx + 172, sy + 120],
    ],
    [11, 16, 38],
  );
  // Interceptor trails climbing to meet the incoming missiles.
  const trail = (x0: number, y0: number, x1: number, y1: number): void => {
    for (let t = 0; t <= 20; t += 1) {
      const u = t / 20;
      const x = x0 + (x1 - x0) * u;
      const y = y0 + (y1 - y0) * u - 26 * Math.sin(u * Math.PI);
      cv.circle(x, y, t > 16 ? 3 : 2, [255, 255, 255]);
    }
  };
  trail(sx + 60, sy + 260, sx + 108, sy + 96);
  trail(sx + 250, sy + 260, sx + 216, sy + 78);
  // Intercepts: bursts where the trails meet their targets.
  cv.burst(sx + 108, sy + 96, 26, [255, 201, 60]);
  cv.burst(sx + 216, sy + 78, 30, [255, 201, 60]);
  cv.circle(sx + 128, sy + 74, 4, [255, 84, 44]);
  cv.circle(sx + 196, sy + 56, 4, [255, 84, 44]);
}

/** 6 — A highway tunnel fire in eastern China kills 26 people. */
function sceneTunnel(cv: Canvas, sx: number, sy: number, sw: number, sh: number): void {
  cv.bands(sx, sy, sw, [
    [0, 80, [168, 178, 188]],
    [80, 132, [196, 190, 168]],
  ]);
  // Forested ridges behind the tunnel.
  cv.poly(
    [
      [sx, sy + 132],
      [sx + 90, sy + 52],
      [sx + 190, sy + 132],
    ],
    [70, 84, 63],
  );
  cv.poly(
    [
      [sx + 150, sy + 132],
      [sx + 250, sy + 40],
      [sx + 322, sy + 132],
    ],
    [90, 106, 82],
  );
  cv.rect(sx, sy + 132, sw, sh - 132, [107, 122, 94]);
  // Concrete tunnel face and its dark arched mouth.
  cv.rect(sx + 56, sy + 108, 210, 180, [154, 154, 146]);
  cv.rect(sx + 56, sy + 108, 210, 8, [178, 178, 170]);
  cv.rect(sx + 92, sy + 158, 138, 130, [10, 10, 10]);
  cv.ellipse(sx + 161, sy + 158, 69, 46, [10, 10, 10]);
  // The fire inside the mouth, and its glow on the concrete.
  cv.ellipse(sx + 161, sy + 240, 62, 24, [255, 122, 26]);
  cv.flame(sx + 130, sy + 268, 34);
  cv.flame(sx + 168, sy + 272, 44);
  cv.flame(sx + 202, sy + 268, 30);
  // Smoke pouring out of the mouth and over the hillside.
  cv.smoke(sx + 150, sy + 132, 26, [64, 64, 64], [96, 96, 96]);
  cv.smoke(sx + 210, sy + 108, 20, [64, 64, 64], [96, 96, 96]);
  // The highway running into the tunnel, with a stopped car.
  cv.poly(
    [
      [sx + 96, sy + 288],
      [sx + 226, sy + 288],
      [sx + 206, sy + 262],
      [sx + 116, sy + 262],
    ],
    [51, 51, 51],
  );
  cv.rect(sx + 158, sy + 274, 6, 8, [245, 241, 230]);
  cv.rect(sx + 138, sy + 252, 26, 10, [192, 57, 43]);
  cv.rect(sx + 142, sy + 244, 18, 9, [140, 40, 32]);
  cv.circle(sx + 144, sy + 263, 4, DARK);
  cv.circle(sx + 158, sy + 263, 4, DARK);
}

// ---------------------------------------------------------------------------
// Layout: masthead + six panels in a 3x2 grid.
// ---------------------------------------------------------------------------

interface Panel {
  scene: (cv: Canvas, sx: number, sy: number, sw: number, sh: number) => void;
  accent: RGB;
  kicker: string;
  headline: string[];
  sub: string;
}

const PANELS: Panel[] = [
  {
    scene: sceneTankers,
    accent: [255, 122, 26],
    kicker: "MIDDLE EAST",
    headline: ["FIVE TANKERS", "ABLAZE"],
    sub: "STRAIT OF HORMUZ",
  },
  {
    scene: sceneJet,
    accent: [127, 178, 229],
    kicker: "MIDDLE EAST",
    headline: ["F-16 DOWN IN", "THE STRAIT"],
    sub: "PILOT RESCUED ALIVE",
  },
  {
    scene: sceneMine,
    accent: [232, 177, 60],
    kicker: "SOUTH ASIA",
    headline: ["MINE ATTACK", "IN PAKISTAN"],
    sub: "8 HOSTAGES KILLED",
  },
  {
    scene: sceneFortHood,
    accent: [232, 179, 75],
    kicker: "UNITED STATES",
    headline: ["FIRST U.S.", "EXECUTION", "SINCE 1961"],
    sub: "FORT HOOD, TEXAS",
  },
  {
    scene: sceneRiyadh,
    accent: [150, 120, 220],
    kicker: "MIDDLE EAST",
    headline: ["MISSILES OVER", "RIYADH"],
    sub: "SAUDI STRIKES SANAA",
  },
  {
    scene: sceneTunnel,
    accent: [192, 57, 43],
    kicker: "CHINA",
    headline: ["TUNNEL FIRE", "IN CHINA"],
    sub: "26 KILLED",
  },
];

const PANEL_W = 322;
const PANEL_H = 438;
const SCENE_H = 288;

function drawPanel(cv: Canvas, p: Panel, px: number, py: number, num: string): void {
  cv.rect(px, py, PANEL_W, PANEL_H, PANEL);
  p.scene(cv, px, py, PANEL_W, SCENE_H);
  // Accent bar and frame.
  cv.rect(px, py, PANEL_W, 5, p.accent);
  cv.rect(px, py, PANEL_W, 2, BORDER);
  cv.rect(px, py + PANEL_H - 2, PANEL_W, 2, BORDER);
  cv.rect(px, py, 2, PANEL_H, BORDER);
  cv.rect(px + PANEL_W - 2, py, 2, PANEL_H, BORDER);
  // Label band.
  const ly = py + SCENE_H;
  cv.rect(px, ly, PANEL_W, PANEL_H - SCENE_H, BAND);
  cv.rect(px, ly, PANEL_W, 2, p.accent);
  drawTextCenter(cv, px + PANEL_W / 2, ly + 14, p.kicker, 2, GOLD);
  let ty = ly + 38;
  for (const line of p.headline) {
    drawTextCenter(cv, px + PANEL_W / 2, ty, line, 3, PAPER);
    ty += 25;
  }
  drawTextCenter(cv, px + PANEL_W / 2, ty + 6, p.sub, 2, MUTED);
  // Number badge, top-left of the scene.
  cv.circle(px + 21, py + 21, 15, GOLD);
  cv.circle(px + 21, py + 21, 15, GOLD);
  drawText(cv, px + 21 - 5, py + 21 - 7, num, 2, INK);
}

function drawPoster(): Buffer {
  const cv = new Canvas();
  cv.rect(0, 0, W, H, INK);
  // Masthead.
  drawTextCenter(cv, W / 2, 16, "WORLD NEWS", 7, PAPER);
  const titleW = textWidth("WORLD NEWS", 7);
  const dy = 16 + 24;
  cv.poly(
    [
      [W / 2 - titleW / 2 - 34, dy],
      [W / 2 - titleW / 2 - 24, dy - 10],
      [W / 2 - titleW / 2 - 14, dy],
      [W / 2 - titleW / 2 - 24, dy + 10],
    ],
    RED,
  );
  cv.poly(
    [
      [W / 2 + titleW / 2 + 14, dy],
      [W / 2 + titleW / 2 + 24, dy - 10],
      [W / 2 + titleW / 2 + 34, dy],
      [W / 2 + titleW / 2 + 24, dy + 10],
    ],
    RED,
  );
  drawTextCenter(cv, W / 2, 76, "SUNDAY 6 DECEMBER 2026", 3, GOLD);
  cv.rect(0, 118, W, 4, GOLD);
  // Six panels.
  for (let i = 0; i < PANELS.length; i += 1) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    drawPanel(cv, PANELS[i]!, 17 + col * (PANEL_W + 12), 128 + row * (PANEL_H + 12), String(i + 1));
  }
  return encodePng(cv.buf);
}

function main(): void {
  const png = drawPoster();
  if (png.length > MAX_BYTES) {
    console.error(`entry rejected: entry.png is ${png.length} bytes, over the ${MAX_BYTES} limit`);
    process.exit(1);
  }
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "entry.png"), png);
  console.log(`wrote entry.png (${png.length} bytes, ${W}x${H})`);
}

main();
