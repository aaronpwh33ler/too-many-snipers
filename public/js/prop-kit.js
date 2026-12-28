// Shared surfaces and geometry helpers for the procedural props: painted
// canvas textures (tinted per material) and boxes with real-world UVs.
import * as THREE from 'three';
import { mulberry32 } from './rng.js';
import { LOW } from './quality.js';

const tileable = (t, srgb) => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

/**
 * Derive relief and gloss from a painted surface: RG tangent-space normal,
 * B height, A roughness. Painted highlights sit on raised edges and shadows in
 * the gaps, so brightness is a good stand-in for height.
 */
export function reliefOf(img, w, h, depth = 2, rough = (l) => 0.7 + (1 - l) * 0.3) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h), out = new Uint8Array(w * h * 4);
  for (let i = 0; i < L.length; i++) L[i] = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255;
  const at = (x, y) => L[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * 2 + at(x - 2, y) - at(x + 2, y), dy = (at(x, y + 1) - at(x, y - 1)) * 2 + at(x, y + 2) - at(x, y - 2);
    const nx = dx * depth, ny = dy * depth, k = 127 / Math.hypot(nx, ny, 1), o = ((h - 1 - y) * w + x) * 4; // data textures start at the bottom row
    out[o] = 128 + nx * k; out[o + 1] = 128 + ny * k; out[o + 2] = L[y * w + x] * 255; out[o + 3] = Math.max(0, Math.min(255, rough(L[y * w + x], x, y) * 255));
  }
  return out;
}
export function dataTex(data, w, h) {
  const t = tileable(new THREE.DataTexture(data, w, h));
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

// One painted surface and the maps derived from it. `draw` may paint light
// sources onto `glow` and list glossy rectangles (windows) in `gloss`.
function canvasTex(w, h, draw, { depth = 2, rough, lit = false } = {}) {
  const make = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const c = make(), e = make(), ge = e.getContext('2d'), gloss = [];
  ge.fillStyle = '#000'; ge.fillRect(0, 0, w, h); ge.used = false;
  draw(c.getContext('2d'), w, h, mulberry32(w * 31 + h + draw.toString().length), ge, gloss);
  const set = { map: tileable(new THREE.CanvasTexture(c), true) };
  if (lit) set.emissiveMap = tileable(new THREE.CanvasTexture(e), true); // shines on every tier
  if (LOW) return set;
  const shiny = new Uint8Array(w * h);
  for (const [x, y, rw, rh] of gloss) for (let j = y | 0; j < y + rh; j++) shiny.fill(1, j * w + (x | 0), j * w + (x + rw | 0));
  const base = rough || ((l) => 0.62 + (1 - l) * 0.36), d = reliefOf(c, w, h, depth, (l, x, y) => (shiny[y * w + x] ? 0.07 : base(l)));
  const n = new Uint8Array(d.length), r = new Uint8Array(d.length);
  for (let i = 0; i < d.length; i += 4) { const nx = d[i] / 127.5 - 1, ny = d[i + 1] / 127.5 - 1; n[i] = d[i]; n[i + 1] = d[i + 1]; n[i + 2] = 128 + 127 * Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)); n[i + 3] = 255; r[i + 1] = d[i + 3]; r[i + 3] = 255; }
  set.normalMap = dataTex(n, w, h); set.roughnessMap = dataTex(r, w, h);
  if (ge.used && !lit) set.emissiveMap = tileable(new THREE.CanvasTexture(e), true);
  return set;
}
const once = (fn) => { let v; return () => (v ??= fn()); };

function blotch(g, w, h, r, count, tone, alpha) {
  for (let i = 0; i < count; i++) {
    const x = r() * w, y = r() * h, s = (0.04 + r() * 0.16) * w;
    const gr = g.createRadialGradient(x, y, 0, x, y, s);
    gr.addColorStop(0, `rgba(${tone},${alpha * r()})`); gr.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = gr; g.fillRect(x - s, y - s, s * 2, s * 2);
  }
}

// One tile = 4 bays x 4 floors, 3.2 m each.
const facade = once(() => canvasTex(1024, 1024, (g, w, h, r, glow, gloss) => {
  g.fillStyle = '#e6e2da'; g.fillRect(0, 0, w, h);
  blotch(g, w, h, r, 90, '90,80,66', 0.22); blotch(g, w, h, r, 50, '255,255,255', 0.25);
  const b = w / 4;
  for (let iy = 0; iy < 4; iy++) for (let ix = 0; ix < 4; ix++) {
    const x = ix * b, y = iy * b, ww = b * 0.42, wh = b * 0.5, wx = x + (b - ww) / 2, wy = y + b * 0.2;
    g.fillStyle = 'rgba(60,50,40,.22)'; g.fillRect(x, y, b, 7);
    g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(x, y + 7, b, 3);
    g.fillStyle = '#f4f1ea'; g.fillRect(wx - 11, wy - 11, ww + 22, wh + 22);
    g.fillStyle = 'rgba(40,32,26,.45)'; g.fillRect(wx - 11, wy + wh + 11, ww + 22, 9);
    const gl = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
    const lit = r() < 0.12;
    gl.addColorStop(0, lit ? '#f1c878' : '#6f8b99'); gl.addColorStop(0.5, lit ? '#d89a4a' : '#33454f'); gl.addColorStop(1, '#1d282e');
    g.fillStyle = gl; g.fillRect(wx, wy, ww, wh); gloss.push([wx, wy, ww, wh]);
    if (lit) { glow.used = true; glow.fillStyle = '#ffb45e'; glow.fillRect(wx, wy, ww, wh); }
    if (r() < 0.55) { g.fillStyle = `rgba(226,216,196,${0.45 + r() * 0.4})`; g.fillRect(wx, wy, ww, wh * (0.15 + r() * 0.5)); }
    g.fillStyle = '#f4f1ea'; g.fillRect(wx + ww / 2 - 3, wy, 6, wh); g.fillRect(wx, wy + wh * 0.42, ww, 5);
    g.fillStyle = 'rgba(70,58,44,.16)'; g.fillRect(wx + r() * ww, wy + wh + 20, 5 + r() * 9, b * 0.2);
  }
}));

const corrugated = once(() => canvasTex(512, 512, (g, w, h, r) => {
  for (let x = 0; x < w; x++) {
    const v = 0.5 + 0.5 * Math.sin((x / w) * Math.PI * 2 * 16);
    const c = 150 + Math.pow(v, 0.6) * 100; g.fillStyle = `rgb(${c},${c},${c})`; g.fillRect(x, 0, 1, h);
  }
  blotch(g, w, h, r, 14, '96,48,20', 0.2);
  for (let i = 0; i < 46; i++) { g.fillStyle = `rgba(86,44,20,${r() * 0.28})`; g.fillRect(r() * w, r() * h * 0.6, 2 + r() * 5, 40 + r() * 240); }
  g.fillStyle = 'rgba(20,16,12,.35)'; g.fillRect(0, h - 26, w, 26); g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(0, 0, w, 6);
}, { depth: 1.6, rough: (l) => 0.42 + (1 - l) * 0.6 }));

const planks = once(() => canvasTex(512, 512, (g, w, h, r) => {
  const n = 8, p = w / n;
  for (let i = 0; i < n; i++) {
    const c = 168 + r() * 66; g.fillStyle = `rgb(${c},${c * 0.96},${c * 0.9})`; g.fillRect(i * p, 0, p, h);
    for (let k = 0; k < 16; k++) { g.fillStyle = `rgba(60,38,20,${r() * 0.2})`; g.fillRect(i * p + r() * p, 0, 1 + r() * 2.5, h); }
    g.fillStyle = 'rgba(30,18,10,.75)'; g.fillRect(i * p, 0, 4, h);
    g.fillStyle = 'rgba(30,18,10,.6)'; g.fillRect(i * p, r() * h, p, 4);
  }
}));

const stone = once(() => canvasTex(512, 512, (g, w, h, r) => {
  g.fillStyle = '#8b857a'; g.fillRect(0, 0, w, h);
  const rows = 8, rh = h / rows;
  for (let y = 0; y < rows; y++) {
    let x = -r() * 60;
    while (x < w) {
      const bw = 50 + r() * 66, c = 176 + r() * 62;
      for (const o of [0, w]) { g.fillStyle = `rgb(${c},${c * 0.97},${c * 0.91})`; g.fillRect(x + 3 - (x + bw > w ? o : 0), y * rh + 3, bw - 6, rh - 6);
        g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(x + 3 - (x + bw > w ? o : 0), y * rh + 3, bw - 6, 5);
        g.fillStyle = 'rgba(30,24,18,.25)'; g.fillRect(x + 3 - (x + bw > w ? o : 0), (y + 1) * rh - 9, bw - 6, 6); }
      x += bw;
    }
  }
  blotch(g, w, h, r, 30, '70,92,40', 0.45); blotch(g, w, h, r, 30, '50,42,34', 0.35);
}, { depth: 2.6 }));

// Fieldstone laid dry: every stone the cell nearest its own seed point, dark joints between.
const rubble = once(() => canvasTex(512, 512, (g, w, h, r) => {
  const X = 7, Y = 12, S = [], img = g.createImageData(w, h), d = img.data;
  for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) { const c = 138 + r() * 88, warm = r(); S.push([(i + 0.5 + (j % 2) * 0.5 + (r() - 0.5) * 0.62) / X, (j + 0.5 + (r() - 0.5) * 0.5) / Y, c, c * (0.985 - warm * 0.05), c * (0.95 - warm * 0.13), r()]); }
  const grit = new Float32Array(4096); for (let k = 0; k < 4096; k++) grit[k] = r();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h, ci = Math.floor(u * X), cj = Math.floor(v * Y); let a = 9, b = 9, k = 0, ax = 0, ay = 0;
    for (let q = cj - 2; q <= cj + 2; q++) for (let p = ci - 2; p <= ci + 1; p++) { const o = ((q + Y) % Y) * X + (p + X) % X, s = S[o]; let dx = u - s[0], dy = v - s[1]; dx -= Math.round(dx); dy -= Math.round(dy); dx *= X; dy *= Y; const e = Math.sqrt(dx * dx + dy * dy) - s[5] * 0.12; if (e < a) { b = a; a = e; k = o; ax = dx; ay = dy; } else if (e < b) b = e; }
    const m = Math.min(1, Math.max(0, (b - a - 0.05) / 0.16)), t = (0.3 + 0.7 * m * m * (3 - 2 * m)) * (1.02 - ax * 0.14 - ay * 0.26) * (0.92 + 0.14 * grit[((y >> 1) * 61 + (x >> 1)) & 4095]), o = (y * w + x) * 4;
    d[o] = S[k][2] * t; d[o + 1] = S[k][3] * t; d[o + 2] = S[k][4] * t; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0); blotch(g, w, h, r, 34, '96,116,58', 0.42); blotch(g, w, h, r, 24, '222,216,200', 0.35); blotch(g, w, h, r, 20, '36,30,24', 0.3);
}, { depth: 2.4 }));

const plain = once(() => canvasTex(512, 512, (g, w, h, r) => {
  g.fillStyle = '#e2ded6'; g.fillRect(0, 0, w, h);
  blotch(g, w, h, r, 80, '80,70,58', 0.3); blotch(g, w, h, r, 40, '255,255,255', 0.3);
  for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(60,48,36,${r() * 0.2})`; g.fillRect(r() * w, 0, 2 + r() * 6, h * r()); }
  g.fillStyle = 'rgba(50,40,30,.4)'; g.fillRect(0, h / 2, w, 3); g.fillRect(0, 0, w, 3);
}));

// Eleven ribs, shaded into the grooves, with tufts of spines along each ridge.
const cactus = once(() => canvasTex(512, 256, (g, w, h, r) => {
  const n = 11, p = w / n;
  for (let x = 0; x < w; x++) { const v = 0.5 - 0.5 * Math.cos((x / p) * Math.PI * 2), c = 84 + Math.pow(v, 0.7) * 158; g.fillStyle = `rgb(${c},${c},${c * 0.96})`; g.fillRect(x, 0, 1, h); }
  blotch(g, w, h, r, 26, '70,80,30', 0.22); blotch(g, w, h, r, 14, '255,240,200', 0.2);
  for (let i = 0; i < n; i++) for (let y = (i % 2) * 8; y < h; y += 16) { const x = (i + 0.5) * p; g.strokeStyle = 'rgba(255,250,228,.9)'; g.lineWidth = 1.6; g.beginPath(); for (const a of [-2.6, -1.9, -1.2, -0.5, 0.3]) { g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8); } g.stroke(); }
}));

const shingle = once(() => canvasTex(512, 512, (g, w, h, r) => {
  const n = 12, s = h / n;
  for (let y = 0; y < n; y++) for (let x = -1; x < n; x++) {
    const c = 150 + r() * 80, ox = (y % 2) * s / 2;
    g.fillStyle = `rgb(${c},${c},${c})`; g.fillRect(x * s + ox, y * s, s - 2, s);
    g.fillStyle = 'rgba(15,10,8,.55)'; g.fillRect(x * s + ox, (y + 1) * s - 7, s, 7);
  }
}));

const brick = once(() => canvasTex(512, 512, (g, w, h, r) => {
  g.fillStyle = '#9d938a'; g.fillRect(0, 0, w, h); const rows = 24, rh = h / rows, bw = w / 8;
  for (let y = 0; y < rows; y++) for (let x = -1; x < 8; x++) { const c = 168 + r() * 80, k = r() < 0.08 ? 0.72 : 1; g.fillStyle = `rgb(${c * k},${c * 0.94 * k},${c * 0.9 * k})`; g.fillRect(x * bw + (y % 2) * bw / 2 + 2, y * rh + 2, bw - 4, rh - 4); g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(x * bw + (y % 2) * bw / 2 + 2, y * rh + 2, bw - 4, 3); g.fillStyle = 'rgba(20,10,8,.25)'; g.fillRect(x * bw + (y % 2) * bw / 2 + 2, (y + 1) * rh - 6, bw - 4, 4); }
  blotch(g, w, h, r, 26, '40,34,30', 0.3); blotch(g, w, h, r, 16, '230,220,205', 0.2);
}, { depth: 1.8 }));

// After dark: 4 bays x 4 floors, half the rooms still lit.
const LAMPLIT = ['#ffd694', '#ffbe6a', '#ffe4b8', '#cfe4ff', '#8fe6e2', '#ff9fc8', '#ffcf87'];
// Office glazing by day: one tile = 4 bays x 4 floors of sky-coloured panes.
const glazed = once(() => canvasTex(512, 512, (g, w, h, r, glow, gloss) => {
  g.fillStyle = '#c9cdd0'; g.fillRect(0, 0, w, h); const b = w / 4;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const wy = y * b + b * 0.2, wh = b * 0.68, k = r(), gl = g.createLinearGradient(0, wy, b * 0.4, wy + wh); gl.addColorStop(0, `rgb(${150 + k * 34},${182 + k * 28},${206 + k * 20})`); gl.addColorStop(0.55, `rgb(${92 + k * 26},${124 + k * 26},${150 + k * 24})`); gl.addColorStop(1, `rgb(${66 + k * 20},${92 + k * 20},${114 + k * 20})`);
    for (let i = 0; i < 2; i++) { g.fillStyle = gl; g.fillRect(x * b + 7 + i * b / 2, wy, b / 2 - 11, wh); gloss.push([x * b + 7 + i * b / 2, wy, b / 2 - 11, wh]); }
    if (r() < 0.3) { g.fillStyle = 'rgba(240,238,228,.55)'; g.fillRect(x * b + 7, wy, b / 2 - 11, wh * (0.2 + r() * 0.5)); }
    g.fillStyle = 'rgba(40,46,52,.4)'; g.fillRect(x * b, wy + wh, b, 5);
  }
}, { depth: 0.8 }));

const night = once(() => canvasTex(1024, 1024, (g, w, h, r, glow, gloss) => {
  g.fillStyle = '#8d919c'; g.fillRect(0, 0, w, h); blotch(g, w, h, r, 70, '30,34,46', 0.35); blotch(g, w, h, r, 30, '190,196,214', 0.2);
  const b = w / 4;
  for (let iy = 0; iy < 4; iy++) for (let ix = 0; ix < 4; ix++) {
    const x = ix * b, y = iy * b, wide = (ix + iy * 3) % 5 === 0, ww = b * (wide ? 0.72 : 0.46), wh = b * 0.5, wx = x + (b - ww) / 2, wy = y + b * 0.2;
    g.fillStyle = 'rgba(14,16,24,.4)'; g.fillRect(x, y, b, 8); g.fillStyle = 'rgba(210,216,232,.22)'; g.fillRect(x, y + 8, b, 3); g.fillStyle = 'rgba(14,16,24,.22)'; g.fillRect(x, y, 4, b);
    g.fillStyle = '#50545f'; g.fillRect(wx - 9, wy - 9, ww + 18, wh + 18);
    const on = r() < 0.52, c = LAMPLIT[(r() * LAMPLIT.length) | 0], dim = 0.55 + r() * 0.45;
    const pane = (q, base) => { q.fillStyle = base; q.fillRect(wx, wy, ww, wh); };
    pane(g, on ? c : '#1b2634'); gloss.push([wx, wy, ww, wh]);
    if (!on) { const gr = g.createLinearGradient(wx, wy, wx + ww, wy + wh); gr.addColorStop(0, 'rgba(120,150,200,.35)'); gr.addColorStop(1, 'rgba(20,30,50,0)'); g.fillStyle = gr; g.fillRect(wx, wy, ww, wh); }
    if (on) { glow.globalAlpha = dim; pane(glow, c); glow.globalAlpha = 1; const cut = r(); // curtains, blinds, someone's shelf
      for (const q of [g, glow]) { q.fillStyle = q === g ? 'rgba(40,24,20,.55)' : 'rgba(0,0,0,.62)'; if (cut < 0.35) q.fillRect(wx, wy, ww * (0.2 + cut * 0.6), wh); else if (cut < 0.6) q.fillRect(wx, wy, ww, wh * (cut - 0.2)); else if (cut < 0.8) { q.fillRect(wx + ww * 0.15, wy + wh * 0.55, ww * 0.3, wh * 0.45); q.fillRect(wx + ww * 0.62, wy + wh * 0.35, ww * 0.18, wh * 0.65); } } }
    for (const q of [g, glow]) { q.fillStyle = q === g ? '#3a3e48' : '#000'; q.fillRect(wx + ww / 2 - 3, wy, 6, wh); if (wide) { q.fillRect(wx + ww / 4 - 2, wy, 4, wh); q.fillRect(wx + ww * 0.75 - 2, wy, 4, wh); } q.fillRect(wx, wy + wh * 0.3, ww, 4); }
  }
}, { lit: true }));

// A furnace mouth: coals burning behind an iron grate.
const embers = once(() => canvasTex(128, 160, (g, w, h, r, glow) => {
  g.fillStyle = '#1d100b'; g.fillRect(0, 0, w, h); const gr = glow.createRadialGradient(w / 2, h * 0.72, 4, w / 2, h * 0.6, h * 0.66); for (const [k, c] of [[0, '#ffd27a'], [0.22, '#ff8a22'], [0.55, '#d63c08'], [0.85, '#5a1204'], [1, '#160402']]) gr.addColorStop(k, c); glow.fillStyle = gr; glow.fillRect(0, 0, w, h);
  for (let i = 0; i < 120; i++) { const x = r() * w, y = h * (0.42 + r() * 0.62), s = 4 + r() * 8; glow.fillStyle = `rgba(${60 + r() * 60 | 0},12,2,${0.25 + r() * 0.4})`; glow.beginPath(); glow.ellipse(x, y, s, s * 0.7, r() * 3, 0, 7); glow.fill(); glow.strokeStyle = 'rgba(255,170,70,.5)'; glow.lineWidth = 1.2; glow.stroke(); }
  for (let i = 0; i < 26; i++) { const x = r() * w, y = h * (0.2 + r() * 0.4), l = 14 + r() * 34; glow.fillStyle = `rgba(255,${120 + r() * 80 | 0},40,${0.12 + r() * 0.2})`; glow.beginPath(); glow.moveTo(x - 6, y + l); glow.quadraticCurveTo(x - 4, y + l * 0.4, x + (r() - 0.5) * 12, y); glow.quadraticCurveTo(x + 5, y + l * 0.5, x + 6, y + l); glow.fill(); } // tongues of flame
  for (const q of [g, glow]) { q.fillStyle = q === g ? '#2b2624' : '#000'; for (let i = 0; i < 5; i++) q.fillRect(12 + i * 24, 0, 7, h); q.fillRect(0, h * 0.34, w, 9); q.fillRect(0, 0, w, 8); q.fillRect(0, h - 7, w, 7); q.fillRect(0, 0, 7, h); q.fillRect(w - 7, 0, 7, h); }
}, { lit: true }));

// Signs: every board in the game shares one sheet per style. Cells are listed by kind.
const NEON = [['HOTEL', '#ff4f9a'], ['NOODLES', '#ffb02e'], ['ARCADE', '#b768ff'], ['BAR', '#35e4ff'], ['CINEMA', '#ff5468'], ['24 HOURS', '#62ff9e'], ['JAZZ CLUB', '#4f9bff'], ['GARAGE', '#ff8a3d']];
const SLIM = [['HOTEL', '#ff4f9a'], ['BAR', '#35e4ff'], ['RAMEN', '#ff6b4a'], ['CLUB', '#b768ff'], ['SUSHI', '#62ff9e'], ['LOANS', '#ffd23e'], ['MOTEL', '#4f9bff'], ['TEA', '#7dffd8']];
const tube = (g, glow, text, x, y, size, color, w) => { // glass tube letters: a wide halo, then the bright core
  for (const q of [g, glow]) { q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = `bold ${size}px "Arial Narrow", Arial, sans-serif`; q.lineJoin = 'round'; q.shadowColor = color; q.shadowBlur = size * 0.22; q.strokeStyle = color; q.lineWidth = size * 0.075; q.strokeText(text, x, y, w); q.shadowBlur = 0; q.strokeStyle = '#fff'; q.globalAlpha = 0.75; q.lineWidth = size * 0.025; q.strokeText(text, x, y, w); q.globalAlpha = 1; }
};
const neon = once(() => canvasTex(1024, 1536, (g, w, h, r, glow) => {
  g.fillStyle = '#12131c'; g.fillRect(0, 0, w, h); const frame = (x, y, ww, hh, c) => { for (const q of [g, glow]) { q.shadowColor = c; q.shadowBlur = 12; q.strokeStyle = c; q.lineWidth = 5; q.strokeRect(x + 12, y + 12, ww - 24, hh - 24); q.shadowBlur = 0; } };
  NEON.forEach(([t, c], i) => { const x = (i % 2) * 512, y = (i >> 1) * 128; frame(x, y, 512, 128, NEON[(i + 3) % 8][1]); tube(g, glow, t, x + 256, y + 67, 84, c, 440); });
  SLIM.forEach(([t, c], i) => { const x = i * 128; frame(x, 512, 128, 512, SLIM[(i + 5) % 8][1]); [...t].forEach((ch, k) => tube(g, glow, ch, x + 64, 512 + 256 + (k - (t.length - 1) / 2) * 90, 82, c, 90)); });
  for (let i = 0; i < 4; i++) { // billboards: big plain shapes that read from across the valley
    const x = (i % 2) * 512, y = 1024 + (i >> 1) * 256, [a, b, c] = [['#ff3f8e', '#ffb14a', '#2b1140'], ['#22d3ee', '#1d3fae', '#f7f3d0'], ['#7c3aed', '#ff5d73', '#ffe08a'], ['#0fbf8f', '#083b4c', '#ffd166']][i];
    for (const q of [g, glow]) { q.save(); q.beginPath(); q.rect(x + 8, y + 8, 496, 240); q.clip(); const gr = q.createLinearGradient(x, y, x + 300, y + 256); gr.addColorStop(0, a); gr.addColorStop(1, b); q.fillStyle = gr; q.fillRect(x, y, 512, 256); q.fillStyle = c;
      if (i === 0) { q.beginPath(); q.arc(x + 150, y + 150, 74, 0, 7); q.fill(); q.fillStyle = '#fff'; q.font = 'bold 92px Arial, sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText('COLA', x + 350, y + 132); }
      if (i === 1) { q.beginPath(); q.moveTo(x + 40, y + 248); q.lineTo(x + 180, y + 70); q.lineTo(x + 300, y + 248); q.fill(); q.font = 'bold 74px Arial, sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText('FLY', x + 390, y + 90); q.fillText('AWAY', x + 390, y + 168); }
      if (i === 2) { for (let k = 0; k < 7; k++) q.fillRect(x + 40 + k * 64, y + 210 - ((k * 53) % 130) - 30, 40, 200); }
      if (i === 3) { for (let k = 0; k < 4; k++) { q.beginPath(); q.arc(x + 256, y + 128, 104 - k * 26, 0, 7); q.fillStyle = k % 2 ? b : c; q.fill(); } }
      q.restore(); }
  }
}, { lit: true }));
const BOARDS = ['SALOON', 'GENERAL STORE', 'BANK', 'HOTEL', 'SHERIFF', 'LIVERY', 'GUNSMITH', 'ASSAY OFFICE', 'SITE OFFICE', 'HARD HATS ON', 'KEEP OUT', 'STATION 9', 'FUEL', 'CAFE', 'MARKET', 'BAKERY', 'BARBER', 'TELEGRAPH', 'UNDERTAKER', 'DRY GOODS'];
const boards = once(() => canvasTex(1024, 1280, (g, w, h, r) => {
  BOARDS.forEach((t, i) => {
    const x = (i % 2) * 512, y = (i >> 1) * 128, west = i < 8 || i > 15, [bg, fg] = west ? [['#5b3a24', '#ead9ae'], ['#e2d3ac', '#5a2417'], ['#33463f', '#e9dcb4'], ['#6e2a20', '#f0e2bd'], ['#3d3a34', '#e3c77c'], ['#c9b48a', '#2f2a26'], ['#27384a', '#e6d7b0'], ['#7a5630', '#f3e6c4'], ['#efe6d2', '#8d2f2a'], ['#33452f', '#e8d9a8'], ['#211e1d', '#d9cfb8'], ['#8f9c7c', '#2a2a20']][i % 16 + (i > 15 ? 8 : 0)] : i < 11 ? ['#f2b91d', '#1b1b1b'] : i < 13 ? ['#f3f5f6', '#c02a1f'] : [['#2f5a4a', '#f4ead0'], ['#a8402e', '#f6ead2'], ['#e8dcc0', '#7a3b22']][i - 13];
    g.fillStyle = bg; g.fillRect(x, y, 512, 128);
    if (west) for (let k = 0; k < 4; k++) { g.fillStyle = `rgba(20,10,4,${0.1 + r() * 0.16})`; g.fillRect(x, y + k * 32, 512, 2 + r() * 2); for (let q = 0; q < 9; q++) { g.fillStyle = `rgba(20,10,4,${r() * 0.12})`; g.fillRect(x + r() * 400, y + k * 32 + r() * 30, 60 + r() * 100, 1.5); } }
    g.strokeStyle = fg; g.lineWidth = west ? 4 : 7; g.strokeRect(x + 9, y + 9, 494, 110); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = west ? 'bold 78px Georgia, "Times New Roman", serif' : 'bold 72px "Arial Narrow", Arial, sans-serif'; g.fillText(t, x + 256, y + 69, 460);
    for (let q = 0; q < 26; q++) { g.fillStyle = bg; g.globalAlpha = 0.35; g.fillRect(x + r() * 500, y + r() * 120, 3 + r() * 14, 2 + r() * 3); g.globalAlpha = 1; } // worn paint
  });
}, { depth: 1 }));
const CELL = { neon: (i) => [(i % 2) / 2, (i >> 1) / 12, 1 / 2, 1 / 12], slim: (i) => [i / 8, 1 / 3, 1 / 8, 1 / 3], ad: (i) => [(i % 2) / 2, 2 / 3 + (i >> 1) / 6, 1 / 2, 1 / 6], board: (i) => [(i % 2) / 2, (i >> 1) / 10, 1 / 2, 1 / 10] };
export const NEON_COLORS = { neon: NEON.map((n) => n[1]), slim: SLIM.map((n) => n[1]), ad: ['#ff7a78', '#22a3ee', '#c04bc0', '#0fbf8f'] };
/** A sign with its lettering on both broad faces. kind: neon, slim, ad (lit) or board (painted). */
export function signBoard(g, kind, i, w, h, x, y, z, ry = 0, d = 0.16) {
  const geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv, [u0, v0, du, dv] = CELL[kind](i), m = 0.012;
  for (let k = 0; k < 24; k++) { const face = k >> 2 >= 4; uv.setXY(k, u0 + du * (face ? m + uv.getX(k) * (1 - 2 * m) : 0.006), 1 - v0 - dv * (face ? m + (1 - uv.getY(k)) * (1 - 2 * m) : 0.006)); }
  return part(g, geo, kind === 'board' ? surf(0xffffff, 'boards') : surf(0xffffff, 'neon'), x, y, z, 0, ry, 0);
}

// How each bare (untextured) finish responds to light.
const FINISH = {
  matte: { roughness: 0.88 }, paint: { roughness: 0.32, envMapIntensity: 0.9 }, metal: { roughness: 0.38, metalness: 0.75, envMapIntensity: 1 },
  glass: { roughness: 0.05, metalness: 0.1, envMapIntensity: 1.5 }, rubber: { roughness: 0.7 }, ice: { roughness: 0.16, envMapIntensity: 1.1 },
};
const TEXFINISH = { corrugated: { metalness: 0.35, envMapIntensity: 0.7 }, facade: { envMapIntensity: 0.9 } };
export const ENV = 0.5; // sky reflection strength on ordinary surfaces
const SHINE = { facade: 1.9, night: LOW ? 1.15 : 2.1, neon: LOW ? 1.7 : 4.2, embers: LOW ? 1.3 : 3 }; // how brightly the lit parts burn
const TEX = { facade, glazed, corrugated, planks, stone, rubble, plain, cactus, shingle, brick, night, neon, boards, embers };
const cache = new Map();
/** Cached material: a tint over a painted surface or a bare finish. */
export function surf(color, tex = null, glow = 0) {
  const key = [color, tex, glow, LOW].join('|');
  if (cache.has(key)) return cache.get(key);
  const maps = TEX[tex] ? TEX[tex]() : {};
  let m;
  if (LOW) { m = new THREE.MeshLambertMaterial({ color, map: maps.map || null, emissiveMap: maps.emissiveMap || null }); if (maps.emissiveMap) { m.emissive.set(0xffffff); m.emissiveIntensity = SHINE[tex]; } }
  else {
    m = new THREE.MeshStandardMaterial({ color, envMapIntensity: ENV, roughness: maps.map ? 1 : 0.8, ...maps, ...(maps.map ? TEXFINISH[tex] : FINISH[tex] || FINISH.matte) });
    if (maps.emissiveMap) { m.emissive.set(0xffffff); m.emissiveIntensity = SHINE[tex]; }
  }
  if (glow) { m.emissive.set(color); m.emissiveIntensity = glow; } else m.userData.surf = tex || 'matte';
  cache.set(key, m);
  return m;
}

const kin = new Map();
/** The white twin of a surface, coloured per vertex, so one draw call can cover every tint of it. */
export function kinOf(mat) {
  if (!mat.userData.surf) return null;
  const id = LOW && !TEX[mat.userData.surf] ? 'matte' : mat.userData.surf; // on Fast, bare paint, metal and glass differ only in colour
  if (!kin.has(id)) { const m = surf(0xffffff, id === 'matte' ? null : id).clone(); m.vertexColors = true; m.userData = { kin: true }; kin.set(id, m);
    m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', 'vColor = color * color;\n#ifdef USE_INSTANCING_COLOR\n vColor.xyz *= instanceColor.xyz;\n#endif'); }; m.customProgramCacheKey = () => 'kin2'; } // stored as square roots, so dark tints survive eight bits
  return kin.get(id);
}
/** A colour the way those twins store it. */
export const rootColor = (c) => [c.r, c.g, c.b, 1].map((k) => Math.round(Math.sqrt(Math.min(1, k)) * 255));

/** Box whose UVs are in tiles of `tile` metres, so detail never stretches. */
export function boxGeo(w, h, d, tile = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (tile) {
    const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
    }
  }
  return g;
}
export function part(g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  g.add(m);
  return m;
}
export const box = (g, w, h, d, mat, x, y, z, tile = 0) => part(g, boxGeo(w, h, d, tile), mat, x, y, z);

/** Triangular prism (gable) along x: width w (x), rise h, span d (z). */
export function gableGeo(w, h, d, tile = 2) {
  const x = w / 2, z = d / 2, s = Math.hypot(z, h);
  const g = new THREE.BufferGeometry();
  const P = [], U = [];
  const quad = (a, b, c, e, uw, uh) => { P.push(...a, ...b, ...c, ...a, ...c, ...e); U.push(0, 0, uw, 0, uw, uh, 0, 0, uw, uh, 0, uh); };
  quad([-x, 0, z], [x, 0, z], [x, h, 0], [-x, h, 0], w / tile, s / tile);
  quad([x, 0, -z], [-x, 0, -z], [-x, h, 0], [x, h, 0], w / tile, s / tile);
  quad([-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], 1, 1);
  P.push(x, 0, z, x, 0, -z, x, h, 0, -x, 0, -z, -x, 0, z, -x, h, 0);
  U.push(0, 0, d / tile, 0, d / tile / 2, h / tile, 0, 0, d / tile, 0, d / tile / 2, h / tile);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeVertexNormals();
  return g;
}

// A window or door is a real frame around its pane, never sheets of paper on a
// wall: at 200 m the depth buffer can't tell apart faces a few cm from each
// other, and they flicker. Keep every visible layer 6 cm or more from the next.
// `face` is the wall's z, `s` the way it faces.
export function opening(g, x, y, w, h, face, s, trim, fill, { bars = 0.12, tile = 0, sill = true, out = 0.2, inset = 0.08, cross = true } = {}) {
  const z = (d) => s * (face + d / 2 - 0.03), deep = (d) => d + 0.06;
  for (const k of [-1, 1]) box(g, bars, h + bars * 2, deep(out), trim, x + k * (w + bars) / 2, y, z(out));
  box(g, w, bars, deep(out), trim, x, y + (h + bars) / 2, z(out));
  if (sill) box(g, w, bars, deep(out), trim, x, y - (h + bars) / 2, z(out));
  box(g, w, h, deep(inset), fill, x, y, z(inset), tile);
  if (cross) box(g, 0.05, h, deep(inset + 0.07), trim, x, y, z(inset + 0.07));
}

// ---------------- Building things that can be walked into ----------------
/** Nothing to stand on or bump into, but it stops eyes and bullets like anything else you can see. */
export const trim = (m) => { m.userData.trim = true; return m; };
/** Several parts that act as one solid. `climb`: walk on it wherever it is low enough. */
export function unit(g, x = 0, y = 0, z = 0, ry = 0, climb = false) { const u = new THREE.Group(); u.position.set(x, y, z); u.rotation.y = ry; if (climb) u.userData.ramp = true; g.add(u); return u; }
/** Wall along x (or z, if `turn`) from `a` to `b`, with holes [from, to, sill, head]. */
export function wall(g, mat, a, b, at, y, h, t, holes = [], { turn = false, tile = 2.6 } = {}) {
  const put = (u0, u1, y0, y1) => { if (u1 - u0 > 0.02 && y1 - y0 > 0.02) turn ? box(g, t, y1 - y0, u1 - u0, mat, at, y + (y0 + y1) / 2, (u0 + u1) / 2, tile) : box(g, u1 - u0, y1 - y0, t, mat, (u0 + u1) / 2, y + (y0 + y1) / 2, at, tile); };
  let u = a;
  for (const [from, to, sill, head] of holes) { put(u, from, 0, h); put(from, to, 0, sill); put(from, to, head, h); u = to; }
  put(u, b, 0, h);
}
/** Pitched roof of two slabs, ridge along x. */
export function pitched(g, L, D, y, rise, mat, t = 0.14, eave = 0.4) { for (const s of [-1, 1]) { const run = D / 2 + eave, a = Math.atan2(rise, D / 2), m = box(g, L, t, run / Math.cos(a), mat, 0, y + rise - run * Math.tan(a) / 2 + t / 2, s * run / 2, 2.2); m.rotation.x = s * a; } }
/** Straight bar between two points. */
export function bar(g, mat, a, b, w, d = w) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), m = new THREE.Mesh(boxGeo(w, d, A.distanceTo(B)), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.lookAt(B); g.add(m); return m;
}
/** A flight climbing toward +z from (x, y, z), as one walkable solid. */
export function stairs(g, mat, x, y, z, w, rise, run, { ry = 0, side = null } = {}) {
  const u = unit(g, x, y, z, ry, true), n = Math.max(2, Math.round(rise / 0.3));
  for (let i = 0; i < n; i++) { const t = i ? 0.12 : rise / n + 0.02; box(u, w, t, run / n + 0.05, mat, 0, (i + 1) * rise / n - t / 2, (i + 0.5) * run / n, 1.2); }
  const str = side || mat; for (const s of [-1, 1]) { const b = bar(u, str, [s * (w / 2 + 0.05), 0.02, -0.05], [s * (w / 2 + 0.05), rise - 0.12, run], 0.08, 0.26); b.userData.skip = 1; }
  return u;
}
/** Square lattice mast or jib from the origin along +y: four corner bars and a zigzag on each face. */
export function lattice(g, mat, size, length, step, bars = 0.12, web = 0.07) {
  const h = size / 2; for (const x of [-h, h]) for (const z of [-h, h]) box(g, bars, length, bars, mat, x, length / 2, z);
  const n = Math.max(1, Math.round(length / step)), d = length / n;
  for (let i = 0; i < n; i++) { const y = i * d, f = i % 2 ? 1 : -1; for (const s of [-h, h]) { bar(g, mat, [-h * f, y, s], [h * f, y + d, s], web); bar(g, mat, [s, y, -h * f], [s, y + d, h * f], web); } }
}

/** Four splayed legs with cross bracing, from half-width `a` at the ground to `b` at height `h`. */
export function legs(g, mat, a, b, h, t = 0.2, tiers = 2, thin = 0.09) {
  const at = (y) => a + (b - a) * y / h;
  for (const x of [-1, 1]) for (const z of [-1, 1]) bar(g, mat, [x * a, -0.4, z * a], [x * b, h, z * b], t);
  for (let i = 0; i < tiers; i++) {
    const y0 = 0.3 + (h - 0.5) * i / tiers, y1 = 0.3 + (h - 0.5) * (i + 1) / tiers, p = at(y0), q = at(y1);
    for (const s of [-1, 1]) { trim(bar(g, mat, [-p, y0, s * p], [q, y1, s * q], thin)); trim(bar(g, mat, [p, y0, s * p], [-q, y1, s * q], thin)); trim(bar(g, mat, [s * p, y0, -p], [s * q, y1, q], thin)); trim(bar(g, mat, [s * p, y0, p], [s * q, y1, -q], thin)); trim(bar(g, mat, [-q, y1, s * q], [q, y1, s * q], thin)); trim(bar(g, mat, [s * q, y1, -q], [s * q, y1, q], thin)); }
  }
}
/** A row of arches along x: bridge, viaduct or aqueduct, `depth` metres thick, centred, feet at y = 0. */
export function archGeo(length, height, { spans = 3, pier = 1.6, spring = 2, rise = null, depth = 3, hump = 0, tile = 2.6 } = {}) {
  const s = new THREE.Shape(), L = length / 2, w = (length - pier * (spans + 1)) / spans, up = rise ?? w / 2;
  s.moveTo(-L, 0); s.lineTo(-L, height); if (hump) s.quadraticCurveTo(0, height + hump * 2, L, height); else s.lineTo(L, height); s.lineTo(L, 0);
  for (let i = spans - 1; i >= 0; i--) { const x0 = -L + pier + i * (w + pier), x1 = x0 + w; s.lineTo(x1, 0); s.lineTo(x1, spring); s.absellipse((x0 + x1) / 2, spring, w / 2, up, 0, Math.PI, false); s.lineTo(x0, 0); }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: LOW ? 6 : 10 }).translate(0, 0, -depth / 2), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile, uv.getY(i) / tile);
  return g;
}
/** Open boat, pointed at both ends, keel along x at y = 0. */
export function hullGeo(L, B, H, sheer = 0.3) {
  const P = [], U = [], I = [], n = 12, m = 8;
  for (let i = 0; i <= n; i++) { const t = i / n * 2 - 1, w = B / 2 * Math.pow(Math.max(0, 1 - Math.abs(t) ** 2.4), 0.7);
    for (let j = 0; j <= m; j++) { const a = (j / m - 0.5) * Math.PI; P.push(t * L / 2 * (0.86 + 0.14 * Math.abs(Math.sin(a))), H * (1 - Math.cos(a)) * (1 + sheer * t ** 4) + H * 0.25 * t ** 6, Math.sin(a) * w); U.push(j / m * 1.2, i / n * L / 1.6); } }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const o = i * (m + 1) + j; I.push(o, o + 1, o + m + 1, o + 1, o + m + 2, o + m + 1); }
  const g = new THREE.BufferGeometry(); g.setIndex(I); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.computeVertexNormals(); return g;
}
const twins = new Map();
/** The same material seen from both sides, in another tint, or kept clear of snow. */
export function variant(mat, { both = false, tint = null, clear = false } = {}) {
  const key = mat.uuid + both + tint + clear; if (twins.has(key)) return twins.get(key);
  const m = mat.clone(); if (both) m.side = THREE.DoubleSide; if (tint) m.color.multiply(new THREE.Color(tint));
  m.onBeforeCompile = mat.onBeforeCompile; m.customProgramCacheKey = mat.customProgramCacheKey; m.userData = { ...mat.userData, surf: null, nocover: clear }; twins.set(key, m); return m;
}

/** All of a group's meshes as one geometry per surface, whatever its tints. */
export function fuse(group) {
  group.updateMatrixWorld(true); const by = new Map(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  group.traverse((o) => { if (o.isMesh) { const k = kinOf(o.material) || o.material; (by.get(k) || by.set(k, []).get(k)).push(o); } });
  return [...by].map(([mat, list]) => {
    const P = [], N = [], U = [], C = [], I = [], white = mat.userData.kin, tinted = mat.vertexColors && !white;
    for (const { geometry: q, matrixWorld: M, material } of list) {
      if (!M.determinant()) continue; // left out of the plainer version
      const a = q.attributes, n = a.position.count, base = P.length / 3, shade = white && rootColor(material.color); nm.getNormalMatrix(M);
      for (let j = 0; j < n; j++) { v.fromBufferAttribute(a.position, j).applyMatrix4(M); P.push(v.x, v.y, v.z); v.fromBufferAttribute(a.normal, j).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z); U.push(a.uv ? a.uv.getX(j) : 0, a.uv ? a.uv.getY(j) : 0); if (white) C.push(...shade); else if (tinted) C.push(a.color ? a.color.getX(j) : 1, a.color ? a.color.getY(j) : 1, a.color ? a.color.getZ(j) : 1); }
      for (let i = 0; i < (q.index ? q.index.count : n); i++) I.push(base + (q.index ? q.index.getX(i) : i));
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); geo.setIndex(I);
    if (tinted) geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); else if (white) geo.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(C), 4, true));
    if (list.some((o) => o.geometry.userData.cards)) geo.userData.cards = true;
    return { geo, mat };
  });
}
// The same shape with fewer sides, for looking at from afar. Works on any stock
// round shape, however it was turned, stretched or re-papered since.
const half = (n, least = 5) => (n <= least ? n : Math.max(least, Math.round(n * 0.5)));
const STOCK = {
  CylinderGeometry: (p, f) => new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, f(p.radialSegments), p.heightSegments, p.openEnded, p.thetaStart, p.thetaLength),
  ConeGeometry: (p, f) => new THREE.ConeGeometry(p.radius, p.height, f(p.radialSegments), p.heightSegments, p.openEnded, p.thetaStart, p.thetaLength),
  SphereGeometry: (p, f) => new THREE.SphereGeometry(p.radius, f(p.widthSegments), f(p.heightSegments, 3), p.phiStart, p.phiLength, p.thetaStart, p.thetaLength),
  TorusGeometry: (p, f) => new THREE.TorusGeometry(p.radius, p.tube, f(p.radialSegments, 3), f(p.tubularSegments, 6), p.arc),
  LatheGeometry: (p, f) => new THREE.LatheGeometry(p.points, f(p.segments), p.phiStart, p.phiLength),
};
/** Least-squares map from one set of points to another (with a constant term), or null if they aren't simply related. */
function fit(from, to, dim) {
  const n = dim + 1, A = Array.from({ length: n }, () => new Array(n + dim).fill(0)), v = new Array(n).fill(1);
  for (let i = 0; i < from.count; i++) { for (let k = 0; k < dim; k++) v[k] = from.getComponent(i, k); for (let r = 0; r < n; r++) { for (let c = 0; c < n; c++) A[r][c] += v[r] * v[c]; for (let c = 0; c < dim; c++) A[r][n + c] += v[r] * to.getComponent(i, c); } }
  for (let c = 0; c < n; c++) { let p = c; for (let r = c; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; if (Math.abs(A[p][c]) < 1e-9) return null; [A[c], A[p]] = [A[p], A[c]]; for (let r = 0; r < n; r++) if (r !== c) { const k = A[r][c] / A[c][c]; for (let q = c; q < n + dim; q++) A[r][q] -= A[c][q] * k; } }
  const M = A.map((row, r) => row.slice(n).map((x) => x / row[r])), map = (at, i) => { const out = []; for (let c = 0; c < dim; c++) { let s = M[dim][c]; for (let k = 0; k < dim; k++) s += at.getComponent(i, k) * M[k][c]; out.push(s); } return out; };
  for (let i = 0; i < from.count; i++) { const q = map(from, i); for (let c = 0; c < dim; c++) if (Math.abs(q[c] - to.getComponent(i, c)) > 2e-3) return null; }
  return map;
}
const leaner = new Map();
function lean(geo) {
  if (geo.userData.far) return geo.userData.far; if (leaner.has(geo)) return leaner.get(geo);
  let out = geo; const make = STOCK[geo.type], count = (g) => g.index.count;
  if (make && geo.parameters) {
    const same = make(geo.parameters, (n) => n), few = make(geo.parameters, half), P = few.attributes.position, U = few.attributes.uv;
    const at = same.attributes.position.count === geo.attributes.position.count && fit(same.attributes.position, geo.attributes.position, 3), uv = at && fit(same.attributes.uv, geo.attributes.uv, 2);
    if (uv && count(few) < count(geo)) {
      for (let i = 0; i < P.count; i++) { P.setXYZ(i, ...at(P, i)); U.setXY(i, ...uv(U, i)); }
      const a = at(new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], 3), 0), ax = [1, 2, 3].map((i) => at(new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], 3), i).map((x, c) => x - a[c]));
      const m = new THREE.Matrix4().makeBasis(...ax.map((v) => new THREE.Vector3(...v))); few.attributes.normal.applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(m));
      out = few;
    }
  }
  leaner.set(geo, out); return out;
}
/** A plainer copy of a whole prop: fewer sides, and nothing smaller than a hand. */
function plainer(group) {
  const out = new THREE.Group(), size = new THREE.Vector3(); group.updateMatrixWorld(true);
  group.traverse((o) => {
    if (!o.isMesh) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const m = new THREE.Mesh(lean(o.geometry), o.material); m.applyMatrix4(o.matrixWorld);
    if (o.geometry.boundingBox.getSize(size).length() * o.matrixWorld.getMaxScaleOnAxis() < 0.17) m.scale.setScalar(0); // kept as a mark, so both versions list the same surfaces
    out.add(m);
  });
  return out;
}
/** A maker for things seen many times over: `n` versions are built once, then shared, so the graphics card draws them in bulk. */
export function prefab(n, build) {
  const made = [];
  return (rand) => {
    const i = (rand() * n) | 0, one = (made[i] ??= (() => { 
      const b = build(mulberry32(i * 977 + 13), i), g = b.isObject3D ? b : b.g, parts = fuse(g), few = fuse(plainer(g));
      parts.forEach(({ geo, mat }, k) => { if (few[k].geo.index.count < geo.index.count * 0.66) geo.userData.far = few[k].geo; else if (!mat.userData.painted) geo.userData.whole = true; });
      return { parts, r: b.r || 0, data: g.userData };
    })());
    const g = new THREE.Group(); for (const { geo, mat } of one.parts) g.add(new THREE.Mesh(geo, mat)); Object.assign(g.userData, one.data);
    return { g, r: one.r };
  };
}

// Foliage keeps its authored normals on both faces; the stock double-sided
// path flips them, which speckles leaf cards with black.
// Distance from the kill camera to the body it is watching; 0 the rest of the time.
export const cutaway = { value: 0 };
export function softFoliage(mat, sway = 0) {
  if (mat.map) mat.alphaToCoverage = true; // smooth leaf edges instead of a hard, shimmering cut
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windTime; sh.uniforms.uZoom = viewZoom;
    sh.fragmentShader = 'uniform float uZoom;\n' + sh.fragmentShader.replace('#include <normal_fragment_begin>',
      'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
    // Mipmaps wash alpha out; keep the same share of leaf at every distance.
    if (mat.map) sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', 'diffuseColor.a = smoothstep(0., 1., (diffuseColor.a - mix(.5, .3, smoothstep(12., 70., length(vViewPosition) * uZoom))) / max(fwidth(diffuseColor.a), .001) + .5);\nif (diffuseColor.a < .02) discard;').replace('#include <opaque_fragment>', 'gl_FragColor = vec4(outgoingLight, diffuseColor.a);'); // alpha feeds the edge smoothing
    sh.uniforms.uCut = cutaway;
    sh.fragmentShader = 'uniform float uCut;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if (uCut > 0. && vViewPosition.z < uCut - .5) { // leaves in front of the kill camera melt away
        float open = max(1. - smoothstep(.75, 1.25, length(vViewPosition.xy) / (.35 + 1.5 * vViewPosition.z / uCut)), 1. - smoothstep(.9, 1.6, vViewPosition.z));
        if (open > fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) + .001) discard;
      }`);
    if (sway) addSway(sh, sway);
    addTranslucency(sh);
  };
  mat.customProgramCacheKey = () => 'foliage4' + sway + !!mat.map;
  return mat;
}
// Subsurface scattering for leaves: sunlight that enters the far side of a thin
// leaf leaves the near side warmer and yellower. Strongest looking sunward.
export function addTranslucency(sh, amount = 1) {
  sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
    #if NUM_DIR_LIGHTS > 0
    { vec3 sl = directionalLights[0].direction, sc = directionalLights[0].color;
      float lit = clamp(directLight.color.g / max(sc.g, 1e-3), 0., 1.);      // leaves shade themselves, so keep some light in shadow
      float thru = pow(saturate(dot(geometryViewDir, -sl)), 4.) * .5 + saturate(.35 - dot(geometryNormal, sl)) * .16;
      reflectedLight.directDiffuse += sc * mix(.3, 1., lit) * thru * diffuseColor.rgb * vec3(1.15, 1.05, .42) * ${amount.toFixed(2)}; }
    #endif`);
}

// Fresnel rim: a thin sky-lit edge that lifts a foreground subject off the
// background. Never put this on opponents; it would outline their hiding spot.
export function addRim(group, color, strength) {
  group.traverse((o) => {
    if (!o.isMesh) return;
    const base = o.material; o.material = base.clone(); // on top of whatever the map's finish already does to it
    o.material.onBeforeCompile = (sh, r) => {
      base.onBeforeCompile(sh, r);
      sh.uniforms.uRim = { value: new THREE.Color(color).multiplyScalar(strength) };
      sh.fragmentShader = 'uniform vec3 uRim;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
        { vec3 rn = normalize(normal), up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
          outgoingLight += uRim * pow(1. - saturate(dot(rn, normalize(vViewPosition))), 3.5) * (.35 + .65 * saturate(dot(rn, up) * .5 + .5)); }
        #include <opaque_fragment>`);
    };
    o.material.customProgramCacheKey = () => base.customProgramCacheKey() + '|rim';
  });
}
export const windTime = { value: 0 };
// 1 to the naked eye, smaller through a scope: distance times this is how far
// away a thing looks, so detail comes back when you zoom in on it.
export const viewZoom = { value: 1 };
export function addSway(sh, amount) {
  sh.uniforms.uTime = windTime;
  sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <project_vertex>', `
    #ifdef USE_INSTANCING
      vec3 wo = instanceMatrix[3].xyz;
      float bend = max(transformed.y, 0.0) * ${amount.toFixed(4)};
      float gust = sin(uTime * 1.3 + wo.x * 0.05 + wo.z * 0.07) + 0.45 * sin(uTime * 2.9 + wo.x * 0.4 + transformed.y);
      transformed.x += gust * bend; transformed.z += gust * bend * 0.6;
    #endif
    #include <project_vertex>`);
}

/** Painted sprigs, 2 x 2 variants: a stem of overlapping leaves with midribs.
 *  Grey-green so vertex colours tint them; alpha cuts out the outline. */
export const sprigTex = once(() => {
  const N = 256, S = N * 2, mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c.getContext('2d', { willReadFrequently: true }); };
  const col = mk(), al = mk(), r = mulberry32(91);
  col.fillStyle = '#8f8f86'; col.fillRect(0, 0, S, S); al.fillStyle = '#000'; al.fillRect(0, 0, S, S);
  const leaf = (x, y, ang, len, wid, tone, shape) => {
    for (const g of [col, al]) {
      g.save(); g.translate(x, y); g.rotate(ang);
      const path = (k) => { g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(wid * k, -len * shape, wid * 0.8 * k, -len * 0.72, 0, -len * (0.94 + 0.06 * k)); g.bezierCurveTo(-wid * 0.8 * k, -len * 0.72, -wid * k, -len * shape, 0, 0); };
      if (g === al) { g.fillStyle = '#fff'; path(1); g.fill(); g.restore(); continue; }
      const c = (v, a = 1) => `rgba(${v},${v},${v * 0.94},${a})`;
      g.fillStyle = c(tone * 0.42); path(1.0); g.fill();                                   // dark painted outline
      const gr = g.createLinearGradient(-wid, 0, wid, -len * 0.3); gr.addColorStop(0, c(Math.min(255, tone * 1.12))); gr.addColorStop(0.5, c(tone * 0.92)); gr.addColorStop(0.52, c(tone * 0.74)); gr.addColorStop(1, c(tone * 0.6));
      g.fillStyle = gr; path(0.86); g.fill();                                              // one half lit, one in shade
      g.save(); path(0.86); g.clip(); g.lineWidth = 1.6; g.strokeStyle = c(Math.min(255, tone * 1.25), 0.5);
      for (let k = 1; k < 6; k++) for (const sd of [-1, 1]) { const q = -len * k / 6.5; g.beginPath(); g.moveTo(0, q); g.quadraticCurveTo(sd * wid * 0.4, q - len * 0.05, sd * wid, q - len * 0.16); g.stroke(); }
      g.lineWidth = 3; g.strokeStyle = c(Math.min(255, tone * 1.35), 0.85); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -len * 0.9); g.stroke(); g.restore(); g.restore();
    }
  };
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * N, oy = (v >> 1) * N, cx = ox + N / 2, pairs = [4, 5, 4, 6][v], w = [25, 19, 30, 15][v], L = [84, 78, 76, 72][v], shape = [0.32, 0.42, 0.2, 0.5][v];
    for (const g of [col, al]) { g.save(); g.beginPath(); g.rect(ox + 3, oy + 3, N - 6, N - 6); g.clip(); g.strokeStyle = g === al ? '#fff' : '#57513f'; g.lineWidth = 6; g.beginPath(); g.moveTo(cx, oy + N - 4); g.lineTo(cx, oy + 70); g.stroke(); }
    for (let k = 0; k < pairs; k++) { const f = k / (pairs - 1), y = oy + N - 26 - f * 134; for (const sd of r() < 0.5 ? [-1, 1] : [1, -1]) leaf(cx, y + r() * 12, sd * (1.24 - f * 0.55 + r() * 0.25), L * (1.12 - f * 0.28), w, 176 + f * 44 + r() * 26, shape); }
    leaf(cx, oy + 92, (r() - 0.5) * 0.2, L * 1.02, w, 238, shape);
    for (const g of [col, al]) g.restore();
  }
  const c = col.getImageData(0, 0, S, S).data, a = al.getImageData(0, 0, S, S).data, d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * S + x) * 4, o = ((S - 1 - y) * S + x) * 4; d[o] = c[i]; d[o + 1] = c[i + 1]; d[o + 2] = c[i + 2]; d[o + 3] = a[i]; }
  const t = dataTex(d, S, S); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
});

/** Shrub made of sprig cards over a few lobes, dark core to bright tips. */
export function shrubGeo(seed, { lobes = 4, cards = 62, spread = 0.62, leaf = 0.34, lo = 0x44682c, hi = 0xc0dc72 } = {}, far = false) {
  const r = mulberry32(seed), P = [], N = [], C = [], U = [], I = [];
  const a = new THREE.Color(lo), b = new THREE.Color(hi), dry = new THREE.Color(0xe0b050), c = new THREE.Color();
  const dir = new THREE.Vector3(), t = new THREE.Vector3(), bt = new THREE.Vector3(), p = new THREE.Vector3();
  for (let l = 0; l < lobes; l++) {
    const an = (l / lobes) * 6.283 + r(), rad = l ? spread * (0.7 + r() * 0.4) : 0;
    const cx = Math.cos(an) * rad, cz = Math.sin(an) * rad, R = 0.56 + r() * 0.24, cy = R * (l ? 0.72 : 1.05);
    for (let k = 0; k < cards; k++) {
      const y = 1 - 1.55 * ((k + r()) / cards), q = Math.sqrt(Math.max(0, 1 - y * y)), h = k * 2.4 + r();
      dir.set(Math.cos(h) * q, y, Math.sin(h) * q);
      p.set(cx, cy, cz).addScaledVector(dir, R * (0.62 + r() * 0.3));
      if (p.y < 0.03) p.y = 0.03 + r() * 0.1;
      t.set(r() - 0.5, r() - 0.2, r() - 0.5).cross(dir).normalize(); bt.crossVectors(dir, t).addScaledVector(dir, 0.75).normalize();
      if (bt.y < -0.35) bt.y *= -0.5; // sprigs reach up and out, not into the soil
      const s = leaf * (1.15 + r() * 0.7), i = P.length / 3, cell = (r() * 4) | 0, u0 = (cell % 2) / 2, v0 = (cell >> 1) / 2, warm = r() < 0.07 ? 0.65 : r() * 0.16, tone = 0.88 + r() * 0.24;
      const push = (u, v, w, x, z) => {
        const py = p.y + t.y * u + bt.y * v + dir.y * w; P.push(p.x + t.x * u + bt.x * v + dir.x * w, Math.max(0.01, py), p.z + t.z * u + bt.z * v + dir.z * w);
        N.push(dir.x * 0.8 + t.x * (x - 0.5) * 0.7, dir.y * 0.7 + 0.45, dir.z * 0.8 + t.z * (x - 0.5) * 0.7);
        c.copy(a).lerp(b, Math.min(1, Math.max(0, (py / (cy + R)) * 0.72 + z * 0.3))).lerp(dry, warm).multiplyScalar(tone); C.push(c.r, c.g, c.b);
        U.push(u0 + (0.012 + x * 0.976) / 2, v0 + (0.012 + z * 0.976) / 2);
      };
      const j = r() * 0.05; push(-s * 0.58, -s * 0.45, 0, 0, 0); push(s * 0.58, -s * 0.45, 0, 1, 0); push(s * 0.58, s * 0.75, j - s * 0.16, 1, 1); push(-s * 0.58, s * 0.75, j - s * 0.16, 0, 1);
      I.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I); g.userData.cards = true;
  if (!far) g.userData.far = shrubGeo(seed, { lobes, cards: Math.ceil(cards / 3.4), spread, leaf: leaf * 1.72, lo, hi }, true); // fewer, larger sprigs
  return g;
}

// ---------------- Painted detail laid over the rock models ----------------
const WORLD_VARYINGS = `
  { vec4 lw = vec4(position, 1.); vec3 ln = normal;
    #ifdef USE_INSTANCING
      lw = instanceMatrix * lw; ln = mat3(instanceMatrix) * ln;
    #endif
    vLw = (modelMatrix * lw).xyz; vLn = normalize(mat3(modelMatrix) * ln); }`;
const TRIPLANAR = 'vec3 tw = pow(abs(normalize(vLn)), vec3(4.)); tw /= tw.x + tw.y + tw.z;';
// Emboss: tilt the shading normal along the screen-space slope of `h`.
const EMBOSS = (h, k) => `#include <normal_fragment_maps>
  { vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); float bx = dFdx(${h}), by = dFdy(${h}); vec3 e1 = cross(dpy, normal), e2 = cross(normal, dpx); float det = dot(dpx, e1);
    vec3 gr = sign(det) * (bx * e1 + by * e2); normal = normalize(abs(det) * normal - gr * ${k} * detailFade); }`;
/** Paint boulders with the same three noise-mixed rocks as the cliffs. */
export function rockDetail(sh, paint, maskGLSL, mix, sun) {
  sh.uniforms.rk = { value: paint }; sh.uniforms.uRm = mix; sh.uniforms.uSunR = sun;
  sh.vertexShader = 'varying vec3 vLw, vLn;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + WORLD_VARYINGS);
  sh.fragmentShader = `uniform highp sampler2DArray rk; uniform vec2 uRm; uniform vec3 uSunR; varying vec3 vLw, vLn; float rockH = 0., detailFade = 0.;
    float gh(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
    float gn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x),f.y); }
    ${maskGLSL}
    vec3 rock3(vec3 q, vec3 w, float l){ return texture(rk, vec3(q.zy, l)).rgb * w.x + texture(rk, vec3(q.xy, l)).rgb * w.z + texture(rk, vec3(q.xz, l)).rgb * w.y; }
  ` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    { ${TRIPLANAR} detailFade = 1. - smoothstep(40., 150., length(vViewPosition)); vec2 m = rockMask(vLw * 2.3) * uRm; vec3 q = vLw / 5.6;
      vec3 c = rock3(q, tw, 0.); c = mix(c, rock3(q * 1.25, tw, 1.), m.x); c = mix(c, rock3(q * 1.1, tw, 2.), m.y);
      float base = dot(diffuseColor.rgb, vec3(.3, .59, .11));                    // keep the model's own light and shade
      diffuseColor.rgb = mix(diffuseColor.rgb, c * clamp(base * 3.4, .5, 1.9), .7); rockH = dot(c, vec3(.33));
      ${LOW ? `float near = 1. - smoothstep(14., 42., length(vViewPosition)); vec3 qx = dFdx(q), qy = dFdy(q); // relief: the painting again, a step nearer the sun
      if (near > .01) { vec3 n = normalize(vLn), k = tw.x > max(tw.y, tw.z) ? vec3(1., 0., 0.) : tw.z > tw.y ? vec3(0., 0., 1.) : vec3(0., 1., 0.), S = uSunR - n * dot(uSunR, n);
        #define FLAT(v) ((v).zy * k.x + (v).xz * k.y + (v).xy * k.z)
        float l = m.y > .5 ? 2. : m.x > .5 ? 1. : 0., s = l == 2. ? 1.1 : l == 1. ? 1.25 : 1.; vec2 u = FLAT(q) * s, gx = FLAT(qx) * s, gy = FLAT(qy) * s;
        diffuseColor.rgb *= 1. + clamp(dot(textureGrad(rk, vec3(u, l), gx, gy).rgb - textureGrad(rk, vec3(u + FLAT(S) * .012, l), gx, gy).rgb, vec3(.8)), -.42, .5) * near; }` : ''} }`).replace('#include <normal_fragment_maps>', LOW ? '#include <normal_fragment_maps>' : EMBOSS('rockH', '.1'));
}

/**
 * A cut stone one metre wide, standing on the ground: `cuts` flat faces with worn edges, light on
 * top and darker toward the earth. From afar it is drawn without the worn edges.
 */
export function stoneGeo(seed, cuts = 13, tall = 0.58) {
  const V = THREE.Vector3, r = mulberry32(seed), planes = Array.from({ length: cuts }, (_, i) => {
    const y = THREE.MathUtils.clamp(1 - (2 * i + 1) / cuts + (r() - 0.5) * 0.24, -1, 1), a = i * 2.4 + r(), s = Math.sqrt(1 - y * y);
    return { n: new V(s * Math.cos(a), y, s * Math.sin(a)), h: 0.74 + r() * 0.26, shade: 0.82 + 0.34 * Math.max(0, y) + (r() - 0.5) * 0.22 };
  });
  const corners = [], id = (v) => { let k = corners.findIndex((c) => c.distanceTo(v) < 0.1); if (k < 0) k = corners.push(v) - 1; return k; };
  for (const p of planes) { // a large square on its plane, trimmed by all the others
    const u = new V(p.n.y, -p.n.x, 0.01).cross(p.n).normalize(), w = p.n.clone().cross(u);
    let poly = [[4, 4], [-4, 4], [-4, -4], [4, -4]].map(([a, b]) => p.n.clone().multiplyScalar(p.h).addScaledVector(u, a).addScaledVector(w, b));
    for (const q of planes) if (q !== p) poly = poly.flatMap((A, k) => { const B = poly[(k + 1) % poly.length], a = A.dot(q.n) - q.h, b = B.dot(q.n) - q.h; return [...(a <= 0 ? [A] : []), ...(a * b < 0 ? [A.clone().lerp(B, a / (a - b))] : [])]; });
    p.at = poly.map(id).filter((v, k, l) => v !== l[(k + 1) % l.length]);
  }
  const faces = planes.filter((p) => p.at.length > 2), low = Math.min(...corners.map((c) => c.y)), high = Math.max(...corners.map((c) => c.y));
  const build = (worn) => {
    const P = [], N = [], C = [], I = [], ring = corners.map(() => []), edges = new Map(), t = new V();
    faces.forEach((f) => {
      const mid = f.at.reduce((s, v) => s.add(corners[v]), new V()).divideScalar(f.at.length); f.first = P.length / 3;
      f.at.forEach((v, k) => {
        const c = corners[v], g = f.shade * THREE.MathUtils.lerp(0.6, 1, THREE.MathUtils.smoothstep((c.y - low) / (high - low), 0.05, 0.5)); t.copy(c).lerp(mid, worn ? Math.min(0.42, 0.11 / c.distanceTo(mid)) : 0);
        ring[v].push([P.length / 3, t.clone().sub(c)]); edges.set(v + ',' + f.at[(k + 1) % f.at.length], [f.first + k, f.first + (k + 1) % f.at.length]);
        P.push(t.x, t.y, t.z); t.copy(f.n).addScaledVector(c, 0.3).normalize(); N.push(t.x, t.y, t.z); C.push(g, g, g); if (k > 1) I.push(f.first, f.first + k - 1, f.first + k);
      });
    });
    if (worn) {
      for (const [k, [a, b]] of edges) { const [v, w] = k.split(','), o = edges.get(w + ',' + v); if (o && +v < +w) I.push(a, o[1], o[0], a, o[0], b); }
      ring.forEach((l, v) => { if (l.length < 3) return; const n = corners[v].clone().normalize(), u = l[0][1].clone().addScaledVector(n, -l[0][1].dot(n)).normalize(), w = n.clone().cross(u); l.sort((a, b) => Math.atan2(a[1].dot(w), a[1].dot(u)) - Math.atan2(b[1].dot(w), b[1].dot(u))); for (let k = 2; k < l.length; k++) I.push(l[0][0], l[k - 1][0], l[k][0]); });
    }
    const g = new THREE.BufferGeometry(); g.setIndex(I); for (const [name, list] of [['position', P], ['normal', N], ['color', C]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); return g;
  };
  const near = build(true), far = build(false); near.computeBoundingBox(); const { min, max } = near.boundingBox, k = 1 / Math.max(max.x - min.x, max.z - min.z);
  for (const g of [near, far]) g.translate(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2).scale(k, tall / (max.y - min.y), k);
  near.userData.far = far; return near;
}

/**
 * Vertex-clustered copy of a mesh for distant instances. Paint is averaged only within
 * one patch of the texture, never across a seam, so nothing smears.
 * `slim`: finer cells across a thin thing than along it.
 */
export function decimate(geo, cells, slim = false) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox, sz = bb.getSize(new THREE.Vector3()), step = Math.max(sz.x, sz.y, sz.z) / cells, [sx, sy, sz_] = [sz.x, sz.y, sz.z].map((v) => (slim ? Math.max(v / cells, step / 4) : step));
  const pos = geo.attributes.position, uv = geo.attributes.uv, count = pos.count, n = geo.index ? geo.index.count : count, vert = (i) => (geo.index ? geo.index.getX(i) : i);
  const cellOf = new Int32Array(count), map = new Map(), sum = [];
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = Math.round((x - bb.min.x) / sx) + ',' + Math.round((y - bb.min.y) / sy) + ',' + Math.round((z - bb.min.z) / sz_);
    let id = map.get(k);
    if (id === undefined) { id = sum.length; map.set(k, id); sum.push([0, 0, 0, 0]); }
    const s = sum[id]; s[0] += x; s[1] += y; s[2] += z; s[3]++;
    cellOf[i] = id;
  }
  // Which patch of the texture each vertex belongs to: whatever hangs together by shared corners.
  const root = new Int32Array(count).map((_, i) => i), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  if (uv) {
    const same = new Map(), q = (v) => Math.round(v * 4096);
    for (let i = 0; i < count; i++) { const k = [q((pos.getX(i) - bb.min.x) / step), q((pos.getY(i) - bb.min.y) / step), q((pos.getZ(i) - bb.min.z) / step), q(uv.getX(i)), q(uv.getY(i))].join(); if (same.has(k)) root[find(i)] = find(same.get(k)); else same.set(k, i); }
    for (let i = 0; i < n; i += 3) { const a = find(vert(i)); root[find(vert(i + 1))] = a; root[find(vert(i + 2))] = a; }
  }
  const slot = new Map(), of = new Int32Array(count).fill(-1), cell = [], idx = [];
  const take = (v) => { if (of[v] < 0) { const k = cellOf[v] * count + (uv ? find(v) : 0); if (!slot.has(k)) { slot.set(k, cell.length); cell.push(cellOf[v]); } of[v] = slot.get(k); } return of[v]; };
  for (let i = 0; i < n; i += 3) { const a = vert(i), b = vert(i + 1), c = vert(i + 2); if (cellOf[a] !== cellOf[b] && cellOf[b] !== cellOf[c] && cellOf[a] !== cellOf[c]) idx.push(take(a), take(b), take(c)); }
  const out = new THREE.BufferGeometry(), total = new Float32Array(cell.length);
  for (let v = 0; v < count; v++) if (of[v] >= 0) total[of[v]]++;
  for (const [name, at] of Object.entries(geo.attributes)) {
    if (name === 'tangent') continue;
    const w = at.itemSize, arr = new Float32Array(cell.length * w);
    if (name === 'position') cell.forEach((id, k) => { for (let j = 0; j < 3; j++) arr[k * 3 + j] = sum[id][j] / sum[id][3]; });
    else {
      for (let v = 0; v < count; v++) if (of[v] >= 0) for (let j = 0; j < w; j++) arr[of[v] * w + j] += at.getComponent(v, j) / total[of[v]];
      if (name === 'normal') for (let k = 0; k < arr.length; k += 3) { const l = Math.hypot(arr[k], arr[k + 1], arr[k + 2]) || 1; arr[k] /= l; arr[k + 1] /= l; arr[k + 2] /= l; }
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, w));
  }
  out.setIndex(idx);
  return out;
}

/** The one leaf material shared by every shrub. */
export const leafMat = softFoliage(new THREE.MeshLambertMaterial({ color: LOW ? 0xc9d8a4 : 0xffffff, vertexColors: true, side: THREE.DoubleSide, map: sprigTex(), alphaTest: 0.5 }), 0.012);
