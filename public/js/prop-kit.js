// Shared surfaces and geometry helpers for the procedural props: painted
// canvas textures (tinted per material) and boxes with real-world UVs.
import * as THREE from 'three';
import { mulberry32 } from './rng.js';
import { LOW } from './quality.js';

const tileable = (t, srgb) => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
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
function canvasTex(w, h, draw, { depth = 2, rough } = {}) {
  const make = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const c = make(), e = make(), ge = e.getContext('2d'), gloss = [];
  ge.fillStyle = '#000'; ge.fillRect(0, 0, w, h); ge.used = false;
  draw(c.getContext('2d'), w, h, mulberry32(w * 31 + h + draw.toString().length), ge, gloss);
  const set = { map: tileable(new THREE.CanvasTexture(c), true) };
  if (LOW) return set;
  const shiny = new Uint8Array(w * h);
  for (const [x, y, rw, rh] of gloss) for (let j = y | 0; j < y + rh; j++) shiny.fill(1, j * w + (x | 0), j * w + (x + rw | 0));
  const base = rough || ((l) => 0.62 + (1 - l) * 0.36), d = reliefOf(c, w, h, depth, (l, x, y) => (shiny[y * w + x] ? 0.07 : base(l)));
  const n = new Uint8Array(d.length), r = new Uint8Array(d.length);
  for (let i = 0; i < d.length; i += 4) { const nx = d[i] / 127.5 - 1, ny = d[i + 1] / 127.5 - 1; n[i] = d[i]; n[i + 1] = d[i + 1]; n[i + 2] = 128 + 127 * Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)); n[i + 3] = 255; r[i + 1] = d[i + 3]; r[i + 3] = 255; }
  set.normalMap = dataTex(n, w, h); set.roughnessMap = dataTex(r, w, h);
  if (ge.used) set.emissiveMap = tileable(new THREE.CanvasTexture(e), true);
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

const plain = once(() => canvasTex(512, 512, (g, w, h, r) => {
  g.fillStyle = '#e2ded6'; g.fillRect(0, 0, w, h);
  blotch(g, w, h, r, 80, '80,70,58', 0.3); blotch(g, w, h, r, 40, '255,255,255', 0.3);
  for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(60,48,36,${r() * 0.2})`; g.fillRect(r() * w, 0, 2 + r() * 6, h * r()); }
  g.fillStyle = 'rgba(50,40,30,.4)'; g.fillRect(0, h / 2, w, 3); g.fillRect(0, 0, w, 3);
}));

const shingle = once(() => canvasTex(512, 512, (g, w, h, r) => {
  const n = 12, s = h / n;
  for (let y = 0; y < n; y++) for (let x = -1; x < n; x++) {
    const c = 150 + r() * 80, ox = (y % 2) * s / 2;
    g.fillStyle = `rgb(${c},${c},${c})`; g.fillRect(x * s + ox, y * s, s - 2, s);
    g.fillStyle = 'rgba(15,10,8,.55)'; g.fillRect(x * s + ox, (y + 1) * s - 7, s, 7);
  }
}));

// How each bare (untextured) finish responds to light.
const FINISH = {
  matte: { roughness: 0.88 }, paint: { roughness: 0.32, envMapIntensity: 0.9 }, metal: { roughness: 0.38, metalness: 0.75, envMapIntensity: 1 },
  glass: { roughness: 0.05, metalness: 0.1, envMapIntensity: 1.5 }, rubber: { roughness: 0.7 },
};
const TEXFINISH = { corrugated: { metalness: 0.35, envMapIntensity: 0.7 }, facade: { envMapIntensity: 0.9 } };
export const ENV = 0.5; // sky reflection strength on ordinary surfaces
const TEX = { facade, corrugated, planks, stone, plain, shingle };
const cache = new Map();
/** Cached material: a tint over a painted surface or a bare finish. */
export function surf(color, tex = null, glow = 0) {
  const key = [color, tex, glow, LOW].join('|');
  if (cache.has(key)) return cache.get(key);
  const maps = TEX[tex] ? TEX[tex]() : {};
  let m;
  if (LOW) m = new THREE.MeshLambertMaterial({ color, map: maps.map || null });
  else {
    m = new THREE.MeshStandardMaterial({ color, envMapIntensity: ENV, roughness: maps.map ? 1 : 0.8, ...maps, ...(maps.map ? TEXFINISH[tex] : FINISH[tex] || FINISH.matte) });
    if (maps.emissiveMap) { m.emissive.set(0xffffff); m.emissiveIntensity = 1.9; }
  }
  if (glow) { m.emissive.set(color); m.emissiveIntensity = glow; }
  cache.set(key, m);
  return m;
}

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

// Foliage keeps its authored normals on both faces; the stock double-sided
// path flips them, which speckles leaf cards with black.
export function softFoliage(mat, sway = 0) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windTime;
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
    if (sway) addSway(sh, sway);
    addTranslucency(sh);
  };
  mat.customProgramCacheKey = () => 'foliage' + sway;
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
    o.material = o.material.clone();
    o.material.onBeforeCompile = (sh) => {
      sh.uniforms.uRim = { value: new THREE.Color(color).multiplyScalar(strength) };
      sh.fragmentShader = 'uniform vec3 uRim;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
        { vec3 rn = normalize(normal), up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
          outgoingLight += uRim * pow(1. - saturate(dot(rn, normalize(vViewPosition))), 3.5) * (.35 + .65 * saturate(dot(rn, up) * .5 + .5)); }
        #include <opaque_fragment>`);
    };
    o.material.customProgramCacheKey = () => 'rim';
  });
}
export const windTime = { value: 0 };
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

/** Leaf-card shrub: pointed quads over a few lobes, dark core to bright tips. */
export function shrubGeo(seed, { lobes = 4, cards = 62, spread = 0.62, leaf = 0.34, lo = 0x26401a, hi = 0x7f9c40 } = {}) {
  const r = mulberry32(seed), P = [], N = [], C = [], I = [];
  const a = new THREE.Color(lo), b = new THREE.Color(hi), c = new THREE.Color();
  const dir = new THREE.Vector3(), t = new THREE.Vector3(), bt = new THREE.Vector3(), p = new THREE.Vector3();
  for (let l = 0; l < lobes; l++) {
    const an = (l / lobes) * 6.283 + r(), rad = l ? spread * (0.7 + r() * 0.4) : 0;
    const cx = Math.cos(an) * rad, cz = Math.sin(an) * rad, R = 0.56 + r() * 0.24, cy = R * (l ? 0.72 : 1.05);
    for (let k = 0; k < cards; k++) {
      const y = 1 - 1.55 * ((k + r()) / cards), q = Math.sqrt(Math.max(0, 1 - y * y)), h = k * 2.4 + r();
      dir.set(Math.cos(h) * q, y, Math.sin(h) * q);
      p.set(cx, cy, cz).addScaledVector(dir, R * (0.72 + r() * 0.3));
      if (p.y < 0.03) p.y = 0.03 + r() * 0.1;
      t.set(r() - 0.5, r() - 0.2, r() - 0.5).cross(dir).normalize(); bt.crossVectors(dir, t).addScaledVector(dir, 0.55).normalize();
      const s = leaf * (0.7 + r() * 0.6), i = P.length / 3;
      const push = (u, v, w) => { P.push(p.x + t.x * u + bt.x * v, p.y + t.y * u + bt.y * v, p.z + t.z * u + bt.z * v);
        N.push(dir.x * 0.8, dir.y * 0.7 + 0.45, dir.z * 0.8); c.copy(a).lerp(b, Math.min(1, Math.max(0, (p.y / (cy + R)) * 0.75 + w))); C.push(c.r, c.g, c.b); };
      const j = r() * 0.22; push(0, -s * 0.5, j - 0.15); push(s * 0.42, 0, j); push(0, s * 0.8, j + 0.22); push(-s * 0.42, 0, j);
      I.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2));
  g.setIndex(I);
  return g;
}

/** Vertex-clustered copy of a mesh for distant instances (keeps UVs). */
export function decimate(geo, cells) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox, sz = bb.getSize(new THREE.Vector3()), step = Math.max(sz.x, sz.y, sz.z) / cells;
  const pos = geo.attributes.position, map = new Map(), rep = new Int32Array(pos.count);
  const keep = [], sum = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = Math.round((x - bb.min.x) / step) + ',' + Math.round((y - bb.min.y) / step) + ',' + Math.round((z - bb.min.z) / step);
    let id = map.get(k);
    if (id === undefined) { id = keep.length; map.set(k, id); keep.push(i); sum.push([0, 0, 0, 0]); }
    const s = sum[id]; s[0] += x; s[1] += y; s[2] += z; s[3]++;
    rep[i] = id;
  }
  const out = new THREE.BufferGeometry();
  for (const [name, at] of Object.entries(geo.attributes)) {
    if (name === 'tangent') continue;
    const arr = new Float32Array(keep.length * at.itemSize);
    keep.forEach((src, id) => { for (let k = 0; k < at.itemSize; k++) arr[id * at.itemSize + k] = name === 'position' ? sum[id][k] / sum[id][3] : at.getComponent(src, k); });
    out.setAttribute(name, new THREE.BufferAttribute(arr, at.itemSize));
  }
  const idx = [], n = geo.index ? geo.index.count : pos.count, at = (i) => rep[geo.index ? geo.index.getX(i) : i];
  for (let i = 0; i < n; i += 3) { const a = at(i), b = at(i + 1), c = at(i + 2); if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  out.setIndex(idx);
  return out;
}
