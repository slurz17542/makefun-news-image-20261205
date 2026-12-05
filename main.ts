// The World in One Page — Saturday, 5 December 2026
// A newspaper front page drawn entirely in code (Node standard library only).
// Renders entry.png at 1024x1024. Writes to $MAKEFUN_OUTPUT_DIR when set,
// otherwise to the current working directory. Fully deterministic.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const SS = 3; // supersampling factor for anti-aliasing
const SW = W * SS;
const SH = H * SS;

type RGB = [number, number, number];

const PAPER: RGB = [247, 243, 234];
const INK: RGB = [28, 34, 44];
const INK_SOFT: RGB = [62, 70, 84];
const GRAY: RGB = [110, 116, 128];
const RED: RGB = [172, 44, 38];
const NAVY: RGB = [28, 52, 84];
const GOLD: RGB = [196, 152, 44];
const SKY_TOP: RGB = [176, 200, 220];
const SKY_LOW: RGB = [232, 236, 230];
const HILL_FAR: RGB = [148, 168, 182];
const HILL_NEAR: RGB = [104, 130, 128];
const GROUND: RGB = [196, 188, 158];
const STONE: RGB = [238, 233, 220];
const STONE_SHADE: RGB = [206, 198, 178];
const TREE: RGB = [52, 84, 66];
const WHITE: RGB = [252, 251, 246];

// ---------------------------------------------------------------- canvas ---
const fb = new Uint8Array(SW * SH * 3);

function putPx(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= SW || y >= SH) return;
  const i = (y * SW + x) * 3;
  fb[i] = c[0];
  fb[i + 1] = c[1];
  fb[i + 2] = c[2];
}

function fillAll(c: RGB): void {
  for (let i = 0; i < fb.length; i += 3) {
    fb[i] = c[0];
    fb[i + 1] = c[1];
    fb[i + 2] = c[2];
  }
}

// Coordinates below are in final-image pixels; scaled by SS internally.
function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.round(x * SS);
  const y0 = Math.round(y * SS);
  const x1 = Math.round((x + w) * SS);
  const y1 = Math.round((y + h) * SS);
  for (let yy = Math.max(0, y0); yy < Math.min(SH, y1); yy++) {
    let i = (yy * SW + Math.max(0, x0)) * 3;
    for (let xx = Math.max(0, x0); xx < Math.min(SW, x1); xx++) {
      fb[i] = c[0];
      fb[i + 1] = c[1];
      fb[i + 2] = c[2];
      i += 3;
    }
  }
}

function stampCircle(cx: number, cy: number, r: number, c: RGB): void {
  // cx, cy, r in supersampled pixels
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(SW - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(SH - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2) putPx(x, y, c);
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  stampCircle(cx * SS, cy * SS, r * SS, c);
}

function ringCircle(cx: number, cy: number, r: number, width: number, c: RGB): void {
  const steps = Math.max(24, Math.floor(r * SS * 1.2));
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    stampCircle((cx + Math.cos(a) * r) * SS, (cy + Math.sin(a) * r) * SS, (width / 2) * SS, c);
  }
}

// Thick line with round caps, final-image coordinates.
function line(x1: number, y1: number, x2: number, y2: number, width: number, c: RGB): void {
  const ax = x1 * SS;
  const ay = y1 * SS;
  const bx = x2 * SS;
  const by = y2 * SS;
  const r = (width / 2) * SS;
  const dist = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(1, Math.ceil(dist / Math.max(1, r * 0.55)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    stampCircle(ax + (bx - ax) * t, ay + (by - ay) * t, r, c);
  }
}

function polyline(pts: [number, number][], width: number, c: RGB): void {
  if (pts.length === 1) {
    fillCircle(pts[0][0], pts[0][1], width / 2, c);
    return;
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], width, c);
  }
}

// Scanline polygon fill, final-image coordinates.
function fillPolygon(pts: [number, number][], c: RGB): void {
  const sp = pts.map(([x, y]): [number, number] => [x * SS, y * SS]);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of sp) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(SH - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    const yc = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < sp.length; i++) {
      const [ax, ay] = sp[i];
      const [bx, by] = sp[(i + 1) % sp.length];
      if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) {
        xs.push(ax + ((yc - ay) / (by - ay)) * (bx - ax));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.round(xs[k]));
      const xb = Math.min(SW - 1, Math.round(xs[k + 1]));
      let idx = (y * SW + xa) * 3;
      for (let x = xa; x <= xb; x++) {
        fb[idx] = c[0];
        fb[idx + 1] = c[1];
        fb[idx + 2] = c[2];
        idx += 3;
      }
    }
  }
}

function lerpColor(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

// ------------------------------------------------------------------ font ---
// Hand-drawn stroke font. Glyph space: baseline y=0, cap height y=12,
// x-height y=8, descenders to y=-4. Strokes separated by "|", points "x,y".
type GlyphDef = { w: number; s: string };

const GLYPHS: Record<string, GlyphDef> = {
  A: { w: 7, s: "0,0 3.5,12 7,0|1.4,4.2 5.6,4.2" },
  B: { w: 7, s: "0,0 0,12 4.2,12 6.2,10.6 6.2,7.8 4.4,6.2 0,6.2|0,6.2 4.6,6.2 6.6,4.8 6.6,1.6 4.6,0 0,0" },
  C: { w: 7.5, s: "7,9.8 5.6,11.4 3.6,12 1.6,11 0.4,8.6 0.4,3.4 1.6,1 3.6,0 5.6,0.6 7,2.2" },
  D: { w: 7.5, s: "0,0 0,12 3.8,12 6.4,10 7.2,6 6.4,2 3.8,0 0,0" },
  E: { w: 6.5, s: "6.5,12 0,12 0,0 6.5,0|0,6.2 5.2,6.2" },
  F: { w: 6, s: "6,12 0,12 0,0|0,6.2 4.8,6.2" },
  G: { w: 8, s: "7.6,9.8 6,11.4 3.8,12 1.6,11 0.4,8.4 0.4,3.6 1.6,1 4,0 6.4,0.8 7.6,2.6 7.6,5 4.6,5" },
  H: { w: 7.5, s: "0,0 0,12|7.5,0 7.5,12|0,6 7.5,6" },
  I: { w: 3, s: "1.5,0 1.5,12|0,12 3,12|0,0 3,0" },
  J: { w: 5.5, s: "5.5,12 5.5,2.6 4.4,0.6 2.4,0 0.6,1 0,2.6" },
  K: { w: 7, s: "0,0 0,12|6.8,12 0.8,5.6|2.2,7 7,0" },
  L: { w: 6, s: "0,12 0,0 6,0" },
  M: { w: 9, s: "0,0 0,12 4.5,5.5 9,12 9,0" },
  N: { w: 7.5, s: "0,0 0,12 7.5,0 7.5,12" },
  O: { w: 8, s: "4,12 6.2,11.2 7.6,8.8 7.8,6 7.6,3.2 6.2,0.8 4,0 1.8,0.8 0.4,3.2 0.2,6 0.4,8.8 1.8,11.2 4,12" },
  P: { w: 7, s: "0,0 0,12 4.4,12 6.6,10.4 6.6,7.6 4.4,6 0,6" },
  Q: { w: 8, s: "4,12 6.2,11.2 7.6,8.8 7.8,6 7.6,3.2 6.2,0.8 4,0 1.8,0.8 0.4,3.2 0.2,6 0.4,8.8 1.8,11.2 4,12|5,2.6 8,-1.2" },
  R: { w: 7, s: "0,0 0,12 4.4,12 6.6,10.4 6.6,7.6 4.4,6 0,6|3.6,6 7,0" },
  S: { w: 7, s: "6.6,10 5,11.6 3,12 1.2,10.8 0.6,8.6 1.4,6.8 3.4,5.8 5.4,4.8 6.6,3.2 6,1.2 4.2,0 2,0.2 0.6,1.8" },
  T: { w: 7, s: "0,12 7,12|3.5,12 3.5,0" },
  U: { w: 7.5, s: "0,12 0,3 1.2,0.8 3.75,0 6.3,0.8 7.5,3 7.5,12" },
  V: { w: 7.5, s: "0,12 3.75,0 7.5,12" },
  W: { w: 10, s: "0,12 2.2,0 5,9.5 7.8,0 10,12" },
  X: { w: 7, s: "0,0 7,12|0,12 7,0" },
  Y: { w: 7, s: "0,12 3.5,6.4 7,12|3.5,6.4 3.5,0" },
  Z: { w: 7, s: "0.4,12 7,12 0.4,0 7,0" },
  a: { w: 6, s: "5.6,8 5.6,0|5.6,6.8 4,8 1.8,7.6 0.6,5.6 0.6,2.4 1.8,0.4 4,0 5.6,1.4" },
  b: { w: 6, s: "0.6,12 0.6,0|0.6,6.8 2.2,8 4.4,7.6 5.6,5.4 5.6,2.6 4.4,0.4 2.2,0 0.6,1.4" },
  c: { w: 5.5, s: "5.2,6.6 3.8,7.8 2,8 0.7,6.6 0.5,4 0.7,1.6 2,0.2 3.8,0 5.2,1.4" },
  d: { w: 6, s: "5.4,12 5.4,0|5.4,6.8 3.8,8 1.6,7.6 0.4,5.4 0.4,2.6 1.6,0.4 3.8,0 5.4,1.4" },
  e: { w: 5.5, s: "0.6,4.6 5.4,4.6 5.2,6.6 3.8,8 1.8,7.8 0.6,6 0.6,2.2 1.8,0.4 3.8,0 5.4,1.4" },
  f: { w: 3.5, s: "3.4,11.4 2.2,12 1.2,11.2 1.2,0|0,8 3.2,8" },
  g: { w: 6, s: "5.4,8 5.4,-1.6 4.4,-3.6 2.2,-4 0.8,-3|5.4,6.8 3.8,8 1.6,7.6 0.4,5.4 0.4,2.6 1.6,0.4 3.8,0 5.4,1.4" },
  h: { w: 6, s: "0.6,12 0.6,0|0.6,6.6 2.2,8 4.2,7.8 5.4,6.2 5.4,0" },
  i: { w: 2.5, s: "1.25,8 1.25,0|1.25,11" },
  j: { w: 3, s: "2.6,8 2.6,-2 1.8,-3.8 0.4,-4|2.6,11" },
  k: { w: 5.5, s: "0.6,12 0.6,0|5.2,8 1.2,3.8|2.4,5 5.4,0" },
  l: { w: 2.5, s: "1.25,12 1.25,0" },
  m: { w: 9, s: "0.6,8 0.6,0|0.6,6.6 2.2,8 3.8,7.8 4.6,6.4 4.6,0|4.6,6.6 6.2,8 7.8,7.8 8.6,6.4 8.6,0" },
  n: { w: 6, s: "0.6,8 0.6,0|0.6,6.6 2.2,8 4.2,7.8 5.4,6.2 5.4,0" },
  o: { w: 6, s: "3,8 4.8,7.4 5.6,5.6 5.6,2.4 4.8,0.6 3,0 1.2,0.6 0.4,2.4 0.4,5.6 1.2,7.4 3,8" },
  p: { w: 6, s: "0.6,8 0.6,-4|0.6,6.8 2.2,8 4.4,7.6 5.6,5.4 5.6,2.6 4.4,0.4 2.2,0 0.6,1.4" },
  q: { w: 6, s: "5.4,8 5.4,-4|5.4,6.8 3.8,8 1.6,7.6 0.4,5.4 0.4,2.6 1.6,0.4 3.8,0 5.4,1.4" },
  r: { w: 4, s: "0.6,8 0.6,0|0.6,6.4 2,8 3.8,8" },
  s: { w: 5, s: "4.6,6.8 3.4,7.9 1.8,8 0.7,6.9 0.9,5.4 2.4,4.4 4,3.6 4.6,2.4 3.8,0.6 2,0 0.7,1" },
  t: { w: 3.5, s: "1.8,11.5 1.8,1.6 2.6,0.2 3.6,0|0.2,8 3.6,8" },
  u: { w: 6, s: "0.6,8 0.6,2 1.6,0.4 3.4,0 5.4,1.4|5.4,8 5.4,0" },
  v: { w: 5.5, s: "0.2,8 2.75,0 5.3,8" },
  w: { w: 8.5, s: "0.2,8 1.9,0 4.25,6.4 6.6,0 8.3,8" },
  x: { w: 5.5, s: "0.3,0 5.2,8|0.3,8 5.2,0" },
  y: { w: 5.5, s: "0.2,8 2.75,2.6 5.3,8|2.75,2.6 1.6,-2.6 0.6,-3.8" },
  z: { w: 5, s: "0.4,8 5,8 0.4,0 5,0" },
  "0": { w: 7, s: "3.5,12 5.6,11 6.6,8.4 6.6,3.6 5.6,1 3.5,0 1.4,1 0.4,3.6 0.4,8.4 1.4,11 3.5,12" },
  "1": { w: 5, s: "1,9.6 3,12 3,0|0.8,0 5.2,0" },
  "2": { w: 7, s: "0.8,10 2,11.8 4.4,12 6.2,10.6 6.2,8.4 0.6,0 6.8,0" },
  "3": { w: 7, s: "0.8,10.4 2.4,12 4.6,11.8 6,10.2 5.4,7.8 3.6,6.6|3.6,6.6 5.6,5.8 6.4,3.6 5.4,1 3.2,0 1,0.8 0.6,2" },
  "4": { w: 7, s: "4.8,0 4.8,12 0.4,3.4 7,3.4" },
  "5": { w: 7, s: "6.4,12 1,12 0.8,7 3,7.8 5.4,7.2 6.6,5 6,2 4,0.2 1.6,0.2 0.6,1.6" },
  "6": { w: 7, s: "6,10.6 4.4,11.9 2.2,11.4 0.8,8.8 0.5,4.4 1.4,1.6 3.4,0.1 5.4,0.8 6.4,3 5.8,5.6 3.8,6.8 1.8,6.2 0.7,4.6" },
  "7": { w: 7, s: "0.4,12 6.8,12 3.2,0" },
  "8": { w: 7, s: "3.5,6.6 1.8,7.6 1.2,9.8 2.2,11.6 4.8,11.6 5.8,9.8 5.2,7.6 3.5,6.6 1.6,5.4 1,2.8 2.2,0.6 4.8,0.6 6,2.8 5.4,5.4 3.5,6.6" },
  "9": { w: 7, s: "1,1.4 2.6,0.1 4.8,0.6 6.2,3.2 6.5,7.6 5.6,10.4 3.6,11.9 1.6,11.2 0.6,9 1.2,6.4 3.2,5.2 5.2,5.8 6.3,7.4" },
  " ": { w: 4, s: "" },
  ".": { w: 2.5, s: "1.25,0" },
  ",": { w: 2.5, s: "1.5,0.8 0.9,-1.6" },
  ":": { w: 2.5, s: "1.25,6.4|1.25,0" },
  ";": { w: 2.5, s: "1.25,6.4|1.5,0.8 0.9,-1.6" },
  "'": { w: 2, s: "1,12 0.7,9.4" },
  '"': { w: 3.6, s: "1,12 0.7,9.4|2.9,12 2.6,9.4" },
  "-": { w: 4.5, s: "0.4,4.6 4.1,4.6" },
  "—": { w: 9, s: "0.2,4.6 8.8,4.6" },
  $: { w: 7, s: "6.6,10 5,11.6 3,12 1.2,10.8 0.6,8.6 1.4,6.8 3.4,5.8 5.4,4.8 6.6,3.2 6,1.2 4.2,0 2,0.2 0.6,1.8|3.5,-1.4 3.5,13.4" },
  "%": { w: 9, s: "2.4,12 4.2,10.8 4.2,8.2 2.4,7 0.6,8.2 0.6,10.8 2.4,12|7.8,12 1.2,0|6.6,5 8.4,3.8 8.4,1.2 6.6,0 4.8,1.2 4.8,3.8 6.6,5" },
  "(": { w: 4, s: "3.4,12.6 1.6,10.4 1,6 1.6,1.6 3.4,-0.6" },
  ")": { w: 4, s: "0.6,12.6 2.4,10.4 3,6 2.4,1.6 0.6,-0.6" },
  "!": { w: 2.5, s: "1.25,12 1.25,3.4|1.25,0" },
  "?": { w: 6, s: "0.8,10 2,11.8 4,12 5.6,10.6 5.4,8.4 3,6.4 3,4.4|3,0" },
  "·": { w: 2.5, s: "1.25,4.6" },
  "/": { w: 5, s: "4.4,12.4 0.6,-0.4" },
};

type Glyph = { w: number; strokes: [number, number][][] };
const FONT = new Map<string, Glyph>();
for (const [ch, def] of Object.entries(GLYPHS)) {
  const strokes: [number, number][][] = def.s
    ? def.s.split("|").map((stroke) =>
        stroke.split(" ").map((pt) => {
          const [x, y] = pt.split(",").map(Number);
          return [x, y] as [number, number];
        }),
      )
    : [];
  FONT.set(ch, { w: def.w, strokes });
}

type TextOpts = {
  tracking?: number; // extra advance per glyph, in glyph units
  weight?: number; // stroke width as fraction of cap size
  align?: "left" | "center" | "right";
};

function glyphAdvance(ch: string, tracking: number): number {
  const g = FONT.get(ch) ?? FONT.get(" ")!;
  return g.w + tracking;
}

function measureText(text: string, size: number, tracking = 0.4): number {
  const scale = size / 12;
  let units = 0;
  for (const ch of text) units += glyphAdvance(ch, tracking);
  if (text.length > 0) units -= tracking;
  return units * scale;
}

// Draws one line of text. (x, yTop) is the top-left of the cap height box
// (before alignment adjustment). Returns the drawn width in pixels.
function drawText(
  text: string,
  x: number,
  yTop: number,
  size: number,
  color: RGB,
  opts: TextOpts = {},
): number {
  const tracking = opts.tracking ?? 0.4;
  const weight = (opts.weight ?? 0.13) * size;
  const scale = size / 12;
  const width = measureText(text, size, tracking);
  let cx = x;
  if (opts.align === "center") cx = x - width / 2;
  if (opts.align === "right") cx = x - width;
  const baseline = yTop + size;
  for (const ch of text) {
    const g = FONT.get(ch) ?? FONT.get(" ")!;
    for (const stroke of g.strokes) {
      const pts = stroke.map(
        ([gx, gy]): [number, number] => [cx + gx * scale, baseline - gy * scale],
      );
      polyline(pts, weight, color);
    }
    cx += glyphAdvance(ch, tracking) * scale;
  }
  return width;
}

// Word-wraps text to maxWidth pixels; returns lines of words.
function wrapText(text: string, maxWidth: number, size: number, tracking = 0.4): string[][] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[][] = [];
  let current: string[] = [];
  for (const word of words) {
    const trial = [...current, word].join(" ");
    if (current.length > 0 && measureText(trial, size, tracking) > maxWidth) {
      lines.push(current);
      current = [word];
    } else {
      current.push(word);
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

// Draws a justified paragraph; returns the y just past the last line.
function drawParagraph(
  text: string,
  x: number,
  yTop: number,
  maxWidth: number,
  size: number,
  lineHeight: number,
  color: RGB,
  opts: TextOpts & { justify?: boolean } = {},
): number {
  const tracking = opts.tracking ?? 0.4;
  const lines = wrapText(text, maxWidth, size, tracking);
  let y = yTop;
  lines.forEach((words, li) => {
    const isLast = li === lines.length - 1;
    if (opts.justify && !isLast && words.length > 1) {
      const natural = measureText(words.join(" "), size, tracking);
      const extra = (maxWidth - natural) / (words.length - 1);
      let cx = x;
      for (const word of words) {
        const w = drawText(word, cx, y, size, color, opts);
        cx += w + measureText(" ", size, tracking) + extra;
      }
    } else {
      drawText(words.join(" "), x, y, size, color, opts);
    }
    y += lineHeight;
  });
  return y;
}

// ------------------------------------------------------------ illustration ---
// Flat editorial scene: a neoclassical library under a morning sky, flag and
// podium in front, jets overhead. All coordinates relative to the band.
function drawIllustration(x: number, y: number, w: number, h: number): void {
  // sky gradient
  const rows = Math.ceil(h);
  for (let i = 0; i < rows; i++) {
    fillRect(x, y + i, w, 1.6, lerpColor(SKY_TOP, SKY_LOW, i / rows));
  }
  // sun with halo
  ringCircle(x + 132, y + 46, 40, 3, [222, 196, 130]);
  fillCircle(x + 132, y + 46, 29, [232, 190, 96]);
  // clouds
  const cloud = (cx0: number, cy0: number, s: number): void => {
    fillCircle(cx0, cy0, 13 * s, WHITE);
    fillCircle(cx0 + 16 * s, cy0 + 2 * s, 10 * s, WHITE);
    fillCircle(cx0 - 16 * s, cy0 + 3 * s, 9 * s, WHITE);
    fillRect(cx0 - 24 * s, cy0 + 2 * s, 48 * s, 8 * s, WHITE);
  };
  cloud(x + 300, y + 30, 1);
  cloud(x + 560, y + 22, 0.75);
  // jets with contrails
  const jet = (jx: number, jy: number, s: number): void => {
    line(jx - 96 * s, jy + 26 * s, jx - 14 * s, jy + 4 * s, 2.4, WHITE);
    line(jx - 88 * s, jy + 34 * s, jx - 12 * s, jy + 9 * s, 1.8, WHITE);
    fillPolygon(
      [
        [jx + 26 * s, jy],
        [jx - 8 * s, jy - 5 * s],
        [jx - 2 * s, jy + 1 * s],
        [jx - 14 * s, jy + 10 * s],
        [jx - 4 * s, jy + 11 * s],
        [jx + 8 * s, jy + 6 * s],
      ],
      NAVY,
    );
  };
  jet(x + 688, y + 30, 1);
  jet(x + 796, y + 54, 0.72);
  // hills
  fillPolygon(
    [
      [x, y + h * 0.78], [x + 150, y + h * 0.58], [x + 320, y + h * 0.72],
      [x + 500, y + h * 0.55], [x + 680, y + h * 0.7], [x + 830, y + h * 0.6],
      [x + w, y + h * 0.74], [x + w, y + h], [x, y + h],
    ],
    HILL_FAR,
  );
  fillPolygon(
    [
      [x, y + h * 0.9], [x + 240, y + h * 0.8], [x + 560, y + h * 0.87],
      [x + w, y + h * 0.82], [x + w, y + h], [x, y + h],
    ],
    HILL_NEAR,
  );
  // ground
  fillRect(x, y + h - 16, w, 16, GROUND);
  // path to the steps
  fillPolygon(
    [
      [x + 392, y + h - 16], [x + 472, y + h - 16],
      [x + 512, y + h], [x + 352, y + h],
    ],
    [216, 208, 182],
  );

  // --- library building, centred around x+432 ---
  const bcx = x + 432;
  const baseY = y + h - 16; // top of ground
  // steps
  fillRect(bcx - 178, baseY - 7, 356, 7, STONE_SHADE);
  fillRect(bcx - 162, baseY - 14, 324, 7, STONE);
  fillRect(bcx - 146, baseY - 21, 292, 7, STONE_SHADE);
  const floorY = baseY - 21;
  const colTop = y + 58;
  // back wall
  fillRect(bcx - 138, colTop, 276, floorY - colTop, [226, 218, 198]);
  // door and windows
  fillRect(bcx - 17, floorY - 46, 34, 46, NAVY);
  for (const wx of [-108, -72, 58, 94]) {
    fillRect(bcx + wx, floorY - 52, 20, 38, [122, 142, 162]);
  }
  // columns
  for (let i = 0; i < 6; i++) {
    const cx0 = bcx - 132 + i * 50;
    fillRect(cx0, colTop + 6, 15, floorY - colTop - 12, STONE);
    fillRect(cx0 - 2, colTop, 19, 7, STONE);
    fillRect(cx0 - 2, floorY - 7, 19, 7, STONE);
    line(cx0 + 11, colTop + 8, cx0 + 11, floorY - 9, 2, STONE_SHADE);
  }
  // entablature and pediment
  fillRect(bcx - 150, colTop - 13, 300, 13, STONE);
  fillRect(bcx - 150, colTop - 3, 300, 3, STONE_SHADE);
  fillPolygon(
    [[bcx - 156, colTop - 13], [bcx + 156, colTop - 13], [bcx, y + 12]],
    STONE,
  );
  polyline(
    [[bcx - 156, colTop - 13], [bcx, y + 12], [bcx + 156, colTop - 13]],
    2.4,
    STONE_SHADE,
  );
  fillCircle(bcx, y + 40, 7, GOLD);

  // cypress trees flanking the building
  const cypress = (tx: number, th: number): void => {
    fillRect(tx - 2.5, baseY - 12, 5, 12, [92, 70, 50]);
    fillPolygon(
      [
        [tx, baseY - th], [tx + 13, baseY - th * 0.45], [tx + 9, baseY - 10],
        [tx - 9, baseY - 10], [tx - 13, baseY - th * 0.45],
      ],
      TREE,
    );
  };
  cypress(x + 238, 104);
  cypress(x + 626, 96);
  // round trees
  const roundTree = (tx: number, r: number): void => {
    fillRect(tx - 3, baseY - r, 6, r, [92, 70, 50]);
    fillCircle(tx, baseY - r - 14, r, TREE);
    fillCircle(tx - r * 0.62, baseY - r - 4, r * 0.66, [64, 100, 78]);
    fillCircle(tx + r * 0.62, baseY - r - 4, r * 0.66, [64, 100, 78]);
  };
  roundTree(x + 150, 27);
  roundTree(x + 700, 23);

  // --- flag ---
  const poleX = x + 748;
  line(poleX, y + 14, poleX, baseY, 3.4, INK_SOFT);
  fillCircle(poleX, y + 11, 4.4, GOLD);
  const flagX = poleX + 2;
  const flagY = y + 14;
  const flagW = 138;
  const flagH = 56;
  fillRect(flagX, flagY, flagW, flagH, WHITE);
  const stripeH = flagH / 7;
  for (let i = 0; i < 7; i += 2) {
    fillRect(flagX, flagY + i * stripeH, flagW, stripeH, RED);
  }
  fillRect(flagX, flagY, 58, stripeH * 4, NAVY);
  for (let rI = 0; rI < 4; rI++) {
    for (let cI = 0; cI < 5; cI++) {
      fillCircle(flagX + 8 + cI * 11, flagY + 7 + rI * 9.4, 2.1, WHITE);
    }
  }
  polyline(
    [
      [flagX, flagY], [flagX + flagW, flagY],
      [flagX + flagW, flagY + flagH], [flagX, flagY + flagH], [flagX, flagY],
    ],
    1.6,
    INK_SOFT,
  );

  // --- podium, foreground right ---
  const px = x + 812;
  const pTop = y + h - 56;
  fillPolygon(
    [[px, pTop], [px + 84, pTop], [px + 92, y + h], [px - 8, y + h]],
    NAVY,
  );
  fillRect(px - 6, pTop - 8, 96, 9, INK);
  ringCircle(px + 42, pTop + 30, 13, 3, GOLD);
  fillCircle(px + 42, pTop + 30, 3.4, GOLD);
  // twin microphones angled in over the podium
  line(px + 32, pTop - 4, px + 39, pTop - 28, 2.6, INK);
  line(px + 54, pTop - 4, px + 47, pTop - 28, 2.6, INK);
  fillCircle(px + 40, pTop - 31, 4.4, INK);
  fillCircle(px + 46, pTop - 31, 4.4, INK);

  // frame
  polyline(
    [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]],
    2.2,
    INK,
  );
}

// --------------------------------------------------------------- columns ---
// Draws text across two balanced justified columns; returns bottom y.
function drawTwoColumns(
  text: string,
  x: number,
  yTop: number,
  colWidth: number,
  gap: number,
  size: number,
  lineHeight: number,
  color: RGB,
): number {
  const lines = wrapText(text, colWidth, size);
  const perCol = Math.ceil(lines.length / 2);
  const drawLines = (chunk: string[][], cx: number, lastChunk: boolean): void => {
    chunk.forEach((words, li) => {
      const y = yTop + li * lineHeight;
      const isVeryLast = lastChunk && li === chunk.length - 1;
      if (!isVeryLast && words.length > 1) {
        const natural = measureText(words.join(" "), size);
        const extra = (colWidth - natural) / (words.length - 1);
        let wx = cx;
        for (const word of words) {
          const w = drawText(word, wx, y, size, color);
          wx += w + measureText(" ", size) + extra;
        }
      } else {
        drawText(words.join(" "), cx, y, size, color);
      }
    });
  };
  drawLines(lines.slice(0, perCol), x, false);
  drawLines(lines.slice(perCol), x + colWidth + gap, true);
  return yTop + perCol * lineHeight;
}

function rule(x: number, y: number, w: number, weight: number, color: RGB = INK): void {
  fillRect(x, y - weight / 2, w, weight, color);
}

function kicker(text: string, x: number, yTop: number, rightText?: string): void {
  fillRect(x, yTop + 2, 11, 11, RED);
  drawText(text, x + 20, yTop, 16, RED, { tracking: 1.5, weight: 0.16 });
  if (rightText) {
    drawText(rightText, x + 928, yTop, 16, GRAY, {
      tracking: 1.5,
      weight: 0.14,
      align: "right",
    });
  }
}

// ------------------------------------------------------------------- page ---
function drawPage(): void {
  fillAll(PAPER);
  const M = 48;
  const CW = W - M * 2; // 928
  const CX = W / 2;

  // page frame
  polyline([[24, 24], [W - 24, 24], [W - 24, H - 24], [24, H - 24], [24, 24]], 2.6, INK);
  polyline([[32, 32], [W - 32, 32], [W - 32, H - 32], [32, H - 32], [32, 32]], 1, INK_SOFT);

  // folio line
  rule(M, 48, CW, 2);
  drawText("SATURDAY, 5 DECEMBER 2026", M, 56, 14.5, INK_SOFT, { tracking: 1.3, weight: 0.14 });
  drawText("WORLD NEWS IN ONE IMAGE", CX, 56, 14.5, INK_SOFT, {
    tracking: 1.3, weight: 0.14, align: "center",
  });
  drawText("No. 20261205", M + CW, 56, 14.5, INK_SOFT, {
    tracking: 1.3, weight: 0.14, align: "right",
  });
  rule(M, 80, CW, 1);

  // masthead
  drawText("THE WORLD IN ONE PAGE", CX, 90, 54, INK, {
    tracking: 1.1, weight: 0.14, align: "center",
  });
  drawText("The day's news, drawn entirely in code", CX, 152, 16.5, INK_SOFT, {
    tracking: 0.9, weight: 0.12, align: "center",
  });
  rule(M, 182, CW, 3.2);
  rule(M, 188, CW, 1.1);

  // lead story
  let y = 204;
  kicker("WASHINGTON — THE DEFENSE FORUM", M, y, "REUTERS");
  y += 28;
  drawText("TRUMP DEMANDS $1.5 TRILLION", M, y, 45, INK, { tracking: 0.4, weight: 0.145 });
  y += 60;
  drawText("FOR A MILITARY 'REVIVAL'", M, y, 45, INK, { tracking: 0.4, weight: 0.145 });
  y += 58;
  y = drawParagraph(
    "First sitting president at the Reagan forum vows America will stay 'far ahead' of China.",
    M, y, CW, 19, 25, INK_SOFT, { weight: 0.12 },
  );
  y += 10;
  const illusH = 150;
  drawIllustration(M, y, CW, illusH);
  y += illusH + 10;
  y = drawParagraph(
    "Simi Valley, California — the Reagan Presidential Library, venue of Friday's defense forum. Illustration drawn in code.",
    M, y, CW, 14.5, 19, GRAY, { weight: 0.11 },
  );
  y += 6;
  const leadBody =
    "President Donald Trump became the first sitting president to address the Reagan " +
    "National Defense Forum on Friday, urging Congress to approve a $1.5 trillion defense " +
    "budget for fiscal 2027 — the largest in US history in dollar terms. 'Our military is " +
    "feared again,' he told military leaders at the Ronald Reagan Presidential Library in " +
    "Simi Valley, California. Trump defended attacking Iran as necessary to stop a nuclear " +
    "weapon, cast tariffs as vital to national security, and vowed to stay 'far ahead' of " +
    "China in 'super intelligence'.";
  y = drawTwoColumns(leadBody, M, y, 450, 28, 18, 23.5, INK);
  y += 14;
  rule(M, y, CW, 1.6);
  y += 13;

  // secondary stories
  const colW = 450;
  const col2X = M + colW + 28;

  kicker("FORT HOOD, TEXAS", M, y);
  let ly = y + 27;
  drawText("FIRST ARMY EXECUTION IN 65 YEARS", M, ly, 24.5, INK, {
    tracking: 0.3, weight: 0.145,
  });
  ly += 36;
  const hasanBody =
    "The Army is set to execute former major Nidal Hasan by firing squad at Fort Hood " +
    "at 1 p.m. CST on Saturday — its first execution in 65 years, barring a Supreme " +
    "Court stay. Hasan killed 13 fellow soldiers at the base in 2009; the last military " +
    "firing-squad execution was in 1945.";
  ly = drawParagraph(hasanBody, M, ly, colW, 17, 22, INK, { justify: true });

  kicker("WASHINGTON — CAPITOL HILL", col2X, y);
  let ry = y + 27;
  drawText("HUANG FACES INTEL PANEL DEC. 10", col2X, ry, 24.5, INK, {
    tracking: 0.3, weight: 0.145,
  });
  ry += 36;
  const huangBody =
    "Nvidia chief Jensen Huang will face a classified House Intelligence Committee " +
    "hearing on December 10, his third appearance on Capitol Hill. Lawmakers are " +
    "pressing him over his affair with a Megaspeed executive accused of Chinese " +
    "intelligence links, and over AI chips reaching China despite export controls.";
  ry = drawParagraph(huangBody, col2X, ry, colW, 17, 22, INK, { justify: true });

  // vertical divider between the secondary columns
  line(M + colW + 14, y, M + colW + 14, Math.max(ly, ry) - 8, 1, [196, 190, 172]);

  // footer
  const footY = Math.max(ly, ry) + 18;
  rule(M, footY, CW, 1.6);
  drawText("Compiled from Reuters reports", M, footY + 12, 14.5, INK_SOFT, {
    tracking: 0.7, weight: 0.12,
  });
  drawText("Saturday, 5 December 2026", M + CW, footY + 12, 14.5, INK_SOFT, {
    tracking: 0.7, weight: 0.12, align: "right",
  });
}

// ------------------------------------------------------------- PNG output ---
function downsample(): Uint8Array {
  const out = new Uint8Array(W * H * 3);
  const area = SS * SS;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < SS; dy++) {
        let i = ((y * SS + dy) * SW + x * SS) * 3;
        for (let dx = 0; dx < SS; dx++) {
          r += fb[i];
          g += fb[i + 1];
          b += fb[i + 2];
          i += 3;
        }
      }
      const o = (y * W + x) * 3;
      out[o] = Math.round(r / area);
      out[o + 1] = Math.round(g / area);
      out[o + 2] = Math.round(b / area);
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

// Per-row filter choice (None/Sub/Up/Paeth) by minimum absolute signed sum.
function filterRows(rgb: Uint8Array): Uint8Array {
  const stride = W * 3;
  const out = new Uint8Array(H * (stride + 1));
  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < H; y++) {
    const rowStart = y * stride;
    const prevStart = (y - 1) * stride;
    let bestType = 0;
    let bestScore = Infinity;
    let bestRow: Uint8Array | null = null;
    for (const type of [0, 1, 2, 4]) {
      const row = new Uint8Array(stride);
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const raw = rgb[rowStart + i];
        const left = i >= 3 ? rgb[rowStart + i - 3] : 0;
        const up = y > 0 ? rgb[prevStart + i] : 0;
        const upLeft = y > 0 && i >= 3 ? rgb[prevStart + i - 3] : 0;
        const pred =
          type === 0 ? 0 : type === 1 ? left : type === 2 ? up : paeth(left, up, upLeft);
        const v = (raw - pred) & 0xff;
        row[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        bestType = type;
        bestRow = row;
      }
    }
    const o = y * (stride + 1);
    out[o] = bestType;
    out.set(bestRow!, o + 1);
  }
  return out;
}

function encodePng(rgb: Uint8Array): Uint8Array {
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, W);
  view.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // no interlace
  const idat = deflateSync(filterRows(rgb), { level: 9 });
  const parts = [
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", new Uint8Array(idat)),
    pngChunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const png = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

// ------------------------------------------------------------------- main ---
function main(): void {
  drawPage();
  const png = encodePng(downsample());
  const outDir = process.env.MAKEFUN_OUTPUT_DIR;
  const target = outDir ? join(outDir, "entry.png") : join(process.cwd(), "entry.png");
  if (outDir) mkdirSync(outDir, { recursive: true });
  writeFileSync(target, png);
  console.log(`wrote ${target} (${png.length} bytes, ${W}x${H})`);
}

main();
