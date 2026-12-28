// Hillsides, moors, shores and camps.
import * as THREE from 'three';
import { surf, box, part, gableGeo, opening, bar, legs, unit, trim, wall, prefab, archGeo, hullGeo, variant, shrubGeo, softFoliage, leafMat, stoneGeo } from '../prop-kit.js';
import { modelInstance, stonePaint } from '../prop-models.js';
import { LOW } from '../quality.js';

const CORE = new THREE.SphereGeometry(1, 8, 6), GREY = new THREE.MeshLambertMaterial({ color: 0x7d7f78, flatShading: true });
const CUT = [];
/** A stone cut to order: `w` metres wide, standing on y. */
export function rockAt(g, w, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0) {
  const i = Math.floor(ry * 97 + w * 61) % 8 + (w > 2 ? 8 : 0), m = new THREE.Mesh(CUT[i] ??= stoneGeo(i * 31 + 7, i < 8 ? 12 + (i % 4) : 19), stonePaint() || GREY);
  m.scale.set(w * sx, w * sy, w * sz); m.position.set(x, y, z); m.rotation.y = ry; g.add(m); return m;
}
/** Leafy cover from ready-made shapes. Leaves are full of holes; sightlines test a solid core instead. */
export const shrub = (geos, lo, hi, tall = 1) => (rand) => {
  const g = new THREE.Group(), s = lo + rand() * (hi - lo);
  part(g, geos[(rand() * geos.length) | 0], leafMat).scale.set(s, s * tall * (0.85 + rand() * 0.25), s);
  const proxy = new THREE.Group(); part(proxy, CORE, leafMat, 0, 0.5 * s * tall, 0).scale.set(1.02 * s, 0.66 * s * tall, 1.02 * s);
  g.userData.proxy = proxy; return { g, r: s };
};
const tree = (key, tint, lo, hi) => (rand) => {
  const g = new THREE.Group(), h = lo + rand() * (hi - lo), m = modelInstance(key, { height: h });
  if (m) { m.traverse((o) => { if (o.isMesh) o.material = variant(o.material, { tint }); }); g.add(m); } else { part(g, new THREE.CylinderGeometry(0.16, 0.24, h * 0.5, 6), surf(0x8a8070), 0, h * 0.25, 0); part(g, new THREE.IcosahedronGeometry(h * 0.28, 1), new THREE.MeshLambertMaterial({ color: 0x7a8a45 }), 0, h * 0.68, 0); }
  return g;
};
const GORSE = [61, 67].map((s) => shrubGeo(s, { lobes: 5, cards: 46, leaf: 0.27, lo: 0x2f6a24, hi: 0xf0d418 }));

const standing = prefab(5, (r, i) => { const g = new THREE.Group(), h = 2 + r() * 1.5; rockAt(g, 2.2, 0, -0.3, 0, 0.42 + r() * 0.16, h / 1.35, 0.26 + r() * 0.1, i).rotation.z = (r() - 0.5) * 0.18; return g; });
const cairn = prefab(3, (r) => { const g = new THREE.Group(); let y = -0.1; for (const w of [1.9, 1.6, 1.25, 0.95, 0.65, 0.4]) { rockAt(g, w, (r() - 0.5) * 0.16, y, (r() - 0.5) * 0.16, 1, 0.62, 1, r() * 6.3); y += w * 0.21; } return { g, r: 0.95 }; });
const stones = prefab(6, (r, i) => { const g = new THREE.Group(), n = 2 + (i % 3); for (let k = 0; k < n; k++) { const a = k * 2.3 + r(), d = k ? 0.6 + r() * 0.2 : 0; rockAt(g, (k ? 0.45 : 1.05) + r() * 0.45, Math.cos(a) * d, -0.1, Math.sin(a) * d, 1, 0.75 + r() * 0.4, 1, r() * 6.3); } return { g, r: 0.52 + n * 0.1 }; });
const DRY = 0xc4c0b4;
const drystone = prefab(5, (r) => { // coping stones set on edge along the top
  const g = new THREE.Group(), m = surf(DRY, 'rubble'); box(g, 3.12, 1.06, 0.56, m, 0, 0.37, 0, 2.1);
  for (let x = -1.45; x < 1.5; x += 0.2 + r() * 0.12) { const h = 0.24 + r() * 0.2; box(g, 0.17, h, 0.5 + r() * 0.16, m, x, 0.86 + h / 2, (r() - 0.5) * 0.08, 1.1).rotation.set((r() - 0.5) * 0.3, (r() - 0.5) * 0.4, (r() - 0.5) * 0.5); }
  return g;
});
// A wall whose top has fallen away, as one solid. Holes: [from, to, sill, head].
function broken(g, m, a, b, z, height, r, holes = [], turn = false, t = 0.62) {
  const u = unit(g, 0, 0, 0), bite = a + (0.25 + r() * 0.5) * (b - a), deep = 0.12 + r() * 0.2;
  const put = (x, w, y0, y1, k = 1) => { if (y1 - y0 > 0.05) turn ? box(u, t * k, y1 - y0, w + 0.02, m, z, (y0 + y1) / 2, x, 1.9) : box(u, w + 0.02, y1 - y0, t * k, m, x, (y0 + y1) / 2, z, 1.9); };
  // Uneven columns of stone between the window edges, a bite out of the top, and a loose stone left standing here and there.
  const edges = [a, ...holes.flatMap((q) => [q[0], q[1]]).filter((x) => x > a && x < b), b].sort((p, q) => p - q);
  for (let e = 0; e + 1 < edges.length; e++) for (let x0 = edges[e], end = edges[e + 1]; end - x0 > 0.01;) {
    let w = 0.45 + r() * 0.75; if (end - x0 - w < 0.4) w = end - x0; const x = x0 + w / 2, hole = holes.find((q) => x > q[0] && x < q[1]); x0 += w;
    const h = height(x) * (0.86 + r() * 0.26) * (1 - deep * Math.max(0, 1 - Math.abs(x - bite) / 0.9)), top = hole ? Math.max(h, hole[3] + 0.2) : h;
    if (hole) { put(x, w, -0.5, hole[2]); put(x, w, hole[3], top); } else put(x, w, -0.5, h);
    if (r() < 0.7) { const c = w * (0.3 + r() * 0.35); put(x + (r() < 0.5 ? -1 : 1) * (w - c) / 2, c, top - 0.02, top + 0.12 + r() * 0.3, 0.72 + r() * 0.24); }
  }
}
function croft(rand) { // a cottage without its roof: walk in through the door or the fallen end
  const g = new THREE.Group(), m = surf(0xc6c0b2, 'rubble'), w = 4.3 + rand() * 0.8, d = 2.7, r = rand, low = (x) => 1.5 + 0.9 * Math.abs(x) / w;
  broken(g, m, -w, -0.75, d, low, r, [[-w + 1.6, -w + 2.5, 0.95, 1.7]]); broken(g, m, 0.55, w, d, (x) => 2.3 - x * 0.28, r, [[1.8, 2.7, 0.95, 1.7]]);
  broken(g, m, -w, w, -d, (x) => 1.9 + 0.5 * Math.sin(x * 1.7), r, [[-1.6, -0.7, 0.95, 1.75], [1.7, 2.6, 0.95, 1.75]]);
  broken(g, m, -d, d, -w, (z) => 2.3 + 1.7 * (1 - Math.abs(z) / d), r, [], true, 0.75); broken(g, m, -d, -0.4, w, (z) => 1.2 - z * 0.35, r, [], true);
  const f = unit(g); box(f, 0.7, 1.5, 0.35, m, -w + 0.6, 0.6, -0.85, 1.9); box(f, 0.7, 1.5, 0.35, m, -w + 0.6, 0.6, 0.85, 1.9); box(f, 0.8, 0.4, 2.1, m, -w + 0.6, 1.5, 0, 1.9);
  for (let i = 0; i < 4; i++) rockAt(g, 0.8 + rand() * 0.6, w - 0.5 + rand() * 1.4, -0.15, 0.6 + rand() * 2.2, 1, 0.8, 1, rand() * 6);
  return { g, r: w };
}
function bothy(rand) { // whitewash, slate, a chimney at each end
  const g = new THREE.Group(), w = 8 + rand() * 1.6, d = 4.7, h = 2.5, m = surf(0xf4f0e4, 'plain'), slate = surf(0x59636c, 'shingle'), st = surf(0xb6afa2, 'rubble'), paint = surf([0x7c2f26, 0x2f5566, 0x3f5c3a][(rand() * 3) | 0], 'planks'), frame = surf(0xe9e2d2), glass = surf(0x3a4d57, 'glass');
  box(g, w, h, d, m, 0, h / 2, 0, 5); box(g, w + 0.14, 0.5, d + 0.14, st, 0, 0.25, 0, 2.2); part(g, gableGeo(w - 0.04, 1.95, d - 0.04, 5), m, 0, h - 0.02, 0); part(g, gableGeo(w + 0.1, 2.05, d + 0.7, 2.2), slate, 0, h + 0.02, 0);
  for (const s of [-1, 1]) { box(g, 0.6, 1.5, 1.25, st, s * (w / 2 - 0.32), h + 2.1, 0, 1.6); box(g, 0.72, 0.16, 1.4, st, s * (w / 2 - 0.32), h + 2.9, 0, 1.6); part(g, new THREE.CylinderGeometry(0.13, 0.16, 0.45, 8), surf(0xb26a45), s * (w / 2 - 0.32), h + 3.2, 0);
    opening(g, 0, 1.02, 0.95, 1.85, d / 2, s, frame, paint, { tile: 1, sill: false, cross: false, out: 0.22, inset: 0.15 }); for (const x of [-w * 0.3, w * 0.3]) opening(g, x, 1.35, 0.85, 0.85, d / 2, s, frame, glass); }
  g.userData.smoke = [w / 2 - 0.32, h + 3.5, 0, 0.8, 0.05]; return { g, r: w / 2 };
}
const sm = (k) => k * k * (3 - 2 * k);
function keep(rand) { // what a clan left behind: three sides of a tower
  const g = new THREE.Group(), m = surf(0xb6b0a2, 'rubble'), W = 3.3, top = 8.5 + rand() * 2.5, r = rand;
  const fall = (x, most) => top - most * sm((x + W) / (2 * W)) - 0.5 * Math.sin(x * 2.6) ** 2; broken(g, m, -W, W, -W, (x) => fall(x, 3.2), r, [[-0.5, 0.5, 3.4, 4.7]], false, 0.95); broken(g, m, -W, W, -W, (z) => fall(z, 5.4), r, [[0.4, 1.3, 1.1, 2.2]], true, 0.95);
  broken(g, m, -W, W, W, (z) => 5.6 - 4.1 * sm((z + W) / (2 * W)), r, [[-1.4, -0.4, 3.0, 4.2]], true, 0.95); broken(g, m, -W, -1, W, (x) => 3.2 + x * 0.6, r, [], false, 0.95); broken(g, m, 1, W, W, () => 0.9, r, [], false, 0.95);
  const l = unit(g); box(l, W * 2 - 0.8, 0.3, 0.35, m, 0, 3.0, -W + 0.6, 1.9); for (let i = 0; i < 6; i++) rockAt(g, 0.9 + rand() * 0.9, (rand() - 0.3) * 5, -0.2, W + 0.3 + rand() * 1.7, 1, 0.75, 1, rand() * 6);
  return { g, r: W };
}
const peat = prefab(3, (r) => { const g = new THREE.Group(), m = surf(0x4a3527, 'plain'); for (let y = 0; y < 5; y++) for (let i = 0; i < 6 - (y >> 1); i++) box(g, 0.36, 0.17, 0.9 - y * 0.05, m, (i - (5 - (y >> 1)) / 2) * 0.39, 0.09 + y * 0.18, (r() - 0.5) * 0.09, 1).rotation.y = (r() - 0.5) * 0.14; return g; });
const BOATS = [0x3f6f86, 0xa5483a, 0x5b6f4c];
const rowboat = prefab(3, (r, i) => { const g = new THREE.Group(), w = surf(0x9a7a55, 'planks'); part(g, hullGeo(4.1, 1.55, 0.62), variant(surf(BOATS[i], 'planks'), { both: true }), 0, 0.02, 0); for (const x of [-1, 0.2, 1.2]) box(g, 0.24, 0.05, 1.3 - Math.abs(x) * 0.22, w, x, 0.44, 0, 1); for (const s of [-1, 1]) bar(g, w, [-1.3, 0.62, s * 0.34], [1.5, 0.56, s * 0.42], 0.06); return g; });
const canoe = prefab(2, (r, i) => { const g = new THREE.Group(), u = new THREE.Group(); part(u, hullGeo(4.8, 0.95, 0.46, 0.5), variant(surf([0xb5432f, 0x4c6b4a][i], 'paint'), { both: true })); u.rotation.x = Math.PI; u.position.y = 0.62; g.add(u); for (const x of [-1.4, 1.4]) { bar(g, surf(0x7a5d43, 'planks'), [x, 0, -0.5], [x, 0.62, 0.1], 0.08); bar(g, surf(0x7a5d43, 'planks'), [x, 0, 0.5], [x, 0.62, -0.1], 0.08); } return g; });
function jetty() { const g = new THREE.Group(), w = surf(0x93785a, 'planks'); for (let z = -4.4; z < 4.5; z += 0.36) box(g, 1.75, 0.07, 0.3, w, 0, 1.05, z, 1); for (const s of [-0.75, 0.75]) { box(g, 0.14, 0.18, 9, w, s, 0.9, 0, 1); for (let z = -4.3; z < 4.5; z += 2.1) box(g, 0.2, 3.2, 0.2, w, s * 1.1, 0.3, z, 1); } return g; }
const CANVAS = [0xc98b3f, 0x7b8355, 0x4f7d8a, 0xb85a3c];
const tent = prefab(4, (r, i) => { // two flaps hang open on the dark inside
  const g = new THREE.Group(), c = surf(CANVAS[i], 'plain'), rope = surf(0xd8cfb8), L = 2.7; part(g, gableGeo(L, 1.5, 2.3, 4), c); part(g, gableGeo(L + 0.14, 0.98, 0.78, 4), surf(0x241f1b)); for (const s of [-1, 1]) { box(g, 0.07, 1.62, 0.07, surf(0x8a6a48), s * (L / 2 + 0.06), 0.81, 0); trim(bar(g, rope, [s * L / 2, 1.5, 0], [s * (L / 2 + 1.1), 0.02, 0], 0.025)); for (const x of [-1, 1]) trim(bar(g, rope, [x * L / 2, 0.8, s * 0.55], [x * L / 2 * 1.12, 0.02, s * 1.75], 0.025)); } return g;
});
const TONGUE = new THREE.LatheGeometry([[0, 0], [0.85, 0.1], [1, 0.26], [0.62, 0.58], [0.24, 0.84], [0, 1]].map((p) => new THREE.Vector2(...p)), 7), FLAME = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff6a14).multiplyScalar(LOW ? 1.1 : 2.4) }), HOT = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb52e).multiplyScalar(LOW ? 1.1 : 2.4) });
const campfire = prefab(2, (r) => { const g = new THREE.Group(), l = surf(0x3a2a20, 'planks'); for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; rockAt(g, 0.38 + r() * 0.12, Math.cos(a) * 0.62, -0.04, Math.sin(a) * 0.62, 1, 0.8, 1, a); } for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + 0.3; bar(g, l, [Math.cos(a) * 0.5, 0.05, Math.sin(a) * 0.5], [Math.cos(a) * -0.08, 0.42, Math.sin(a) * -0.08], 0.1); } for (let i = 0; i < 6; i++) { const a = i * 1.26, h = i ? 0.34 + r() * 0.24 : 0.3, d = i ? 0.13 : 0, w = i ? 0.09 + r() * 0.03 : 0.15, f = part(g, TONGUE, i ? FLAME : HOT, Math.cos(a) * d, 0.03, Math.sin(a) * d); f.scale.set(w, h, w); f.rotation.set(Math.sin(a) * -0.22, 0, Math.cos(a) * 0.22); } g.userData.smoke = [0, 0.5, 0, 0.42, 0]; g.userData.lights = [[0, 0.6, 0, '#ff8a3a', 9, 1.1]]; return { g, r: 0.75 }; });
function lookout(rand) { // fire watch: walk between the legs
  const g = new THREE.Group(), w = surf(0x8a6a4a, 'planks'), h = 5.2 + rand() * 1.4, wall_ = surf(0x6f7d5a, 'planks'), glass = surf(0x3a4d57, 'glass'); legs(g, w, 2, 1.55, h, 0.24, 2, 0.12);
  const u = unit(g, 0, h, 0); box(u, 4.4, 0.2, 4.4, w, 0, 0.1, 0, 1.2); box(u, 2.9, 1, 2.9, wall_, 0, 0.7, 0, 1.6); box(u, 2.74, 0.95, 2.74, glass, 0, 1.65, 0); for (const x of [-1.38, 0, 1.38]) for (const z of [-1.38, 0, 1.38]) if (x || z) box(u, 0.12, 1, 0.12, w, x, 1.66, z); part(u, new THREE.ConeGeometry(2.75, 1.15, 4).rotateY(Math.PI / 4), surf(0x7a4a34, 'shingle'), 0, 2.7, 0); box(u, 3.8, 0.1, 3.8, w, 0, 2.15, 0, 1.2);
  for (const s of [-1, 1]) for (const y of [0.55, 1]) { box(u, 4.4, 0.07, 0.07, w, 0, y, s * 2.12); box(u, 0.07, 0.07, 4.4, w, s * 2.12, y, 0); }
  for (const s of [-0.24, 0.24]) trim(bar(g, w, [s, 0, 2.7], [s, h, 2.15], 0.07)); for (let y = 0.3; y < h; y += 0.36) trim(box(g, 0.5, 0.05, 0.05, w, 0, y, 2.7 - 0.55 * y / h));
  return { g, r: 2.2 };
}
function footbridge() { // planks slung between two frames; the river is out of bounds, so it is only ever looked at
  const g = new THREE.Group(), w = surf(0x8f7150, 'planks'), L = 27, y = (x) => 5.2 - 2.1 * (1 - (2 * x / L) ** 2);
  for (let x = -L / 2; x <= L / 2; x += 0.42) box(g, 0.34, 0.07, 1.5, w, x, y(x), 0, 1); for (const s of [-1, 1]) { let a = null; for (let x = -L / 2; x <= L / 2 + 0.01; x += L / 14) { const b = [x, y(x) + 1.05, s * 0.8]; if (a) { bar(g, w, a, b, 0.06); bar(g, w, [a[0], a[1] - 1.05, a[2]], [b[0], b[1] - 1.05, b[2]], 0.09); } bar(g, w, b, [x, y(x), s * 0.8], 0.035); a = b; } for (const e of [-1, 1]) box(g, 0.32, 4.4, 0.32, w, e * L / 2, 5, s * 0.95, 1); }
  for (const e of [-1, 1]) box(g, 0.26, 0.26, 2.5, w, e * L / 2, 7.1, 0, 1); return g;
}
function stonebridge() { const g = new THREE.Group(), m = surf(0xbcb5a5, 'rubble'); part(g, archGeo(40, 6.6, { spans: 3, pier: 2.4, spring: 1.6, rise: 3.4, depth: 3.4, hump: 1.1 }), m, 0, -1.2, 0); for (const s of [-1, 1]) part(g, archGeo(40, 0.95, { spans: 1, pier: 19.9, spring: 0.05, rise: 0.05, depth: 0.4, hump: 1.1 }), m, 0, 5.3, s * 1.62); for (const x of [-6.2, 6.2]) for (const s of [-1, 1]) part(g, new THREE.ConeGeometry(1.3, 5.2, 4).rotateY(Math.PI / 4), m, x, 1.2, s * 1.9); return g; }
const bladeMat = softFoliage(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.03);
const WOOL = (() => { const g = new THREE.IcosahedronGeometry(0.5, 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const f = 1 + 0.09 * Math.sin(p.getX(i) * 23) * Math.sin(p.getY(i) * 21 + 1) * Math.sin(p.getZ(i) * 19 + 2); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f); } g.computeVertexNormals(); return g; })();
const sheep = prefab(4, (r, i) => { const g = new THREE.Group(), w = surf(i % 2 ? 0xe6e0d0 : 0xd6cdb9), k = surf(0x2b2725), down = i > 1; const y = down ? 0.4 : 0.72; part(g, WOOL, w, 0, y, 0).scale.set(0.82, 0.78, 1.25); part(g, WOOL, w, 0, y + 0.18, 0.44).scale.set(0.46, 0.46, 0.46); const h = part(g, new THREE.BoxGeometry(0.17, 0.2, 0.34), k, 0, down ? y + 0.2 : y - (i ? 0.02 : 0.3), 0.76); h.rotation.x = 0.35; for (const s of [-1, 1]) part(g, new THREE.BoxGeometry(0.16, 0.05, 0.08), k, s * 0.15, h.position.y + 0.08, 0.64); if (!down) for (const x of [-0.18, 0.18]) for (const z of [-0.34, 0.34]) box(g, 0.08, 0.5, 0.08, k, x, 0.22, z); return { g, r: 0.55 }; });
const reeds = prefab(4, (r) => { const g = new THREE.Group(), P = [], C = [], a = new THREE.Color(0x5d7038), b = new THREE.Color(0xc9b46a), c = new THREE.Color(); for (let i = 0; i < 34; i++) { const an = r() * 6.283, d = r() ** 0.6 * 0.85, h = 0.8 + r() * 0.95, x = Math.cos(an) * d, z = Math.sin(an) * d, t = r() * 6.283, w = 0.035 + r() * 0.03, lx = (r() - 0.5) * 0.5, lz = (r() - 0.5) * 0.5; P.push(x - Math.cos(t) * w, 0, z - Math.sin(t) * w, x + Math.cos(t) * w, 0, z + Math.sin(t) * w, x + lx, h, z + lz); for (const k of [0, 0, 1]) { c.copy(a).lerp(b, k * 0.8 + r() * 0.2); C.push(c.r, c.g, c.b); } } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); q.computeVertexNormals(); part(g, q, bladeMat); for (let i = 0; i < 3; i++) { const x = (r() - 0.5) * 1.1, z = (r() - 0.5) * 1.1, h = 1.1 + r() * 0.5; box(g, 0.02, h, 0.02, surf(0x7d8246), x, h / 2, z); part(g, new THREE.CylinderGeometry(0.035, 0.035, 0.22, 5), surf(0x5a3a22), x, h, z); } return g; });

export const WILD = {
  birch: { of: 'wood', make: tree('cityTree', 0xe8f0b0, 4.6, 7), block: () => 0.4, penetrable: true, foot: 2, sway: 0.004, sink: 0.1, label: 'Birch' },
  rowan: { of: 'wood', make: tree('cityTree', 0xff9a6a, 3.6, 5), block: () => 0.4, penetrable: true, foot: 1.8, sway: 0.004, sink: 0.1, label: 'Rowan' },
  gorse: { of: 'dirt', make: shrub(GORSE, 0.95, 1.55, 0.92), block: () => 0, penetrable: true, foot: 1.1, sink: 0.12, label: 'Gorse' },
  reeds: { of: 'dirt', make: reeds, decor: true, foot: 0.8, sink: 0.05, label: 'Reeds' },
  sheep: { of: 'dirt', make: sheep, block: () => 0.5, foot: 0.9, slope: 0.7, sink: 0.03, label: 'Sheep' },
  stones: { make: stones, block: (r) => r, mesh: true, foot: 0.95, sink: 0.08, label: 'Stones' },
  standing: { make: standing, box: true, foot: 1.2, sink: 0.2, label: 'Standing stone' },
  cairn: { make: cairn, block: (r) => r * 0.9, foot: 1.2, slope: 0.6, sink: 0.15, label: 'Cairn' },
  drystone: { make: drystone, box: true, align: true, foot: 1.6, slope: 0.55, sink: 0.12, label: 'Drystone wall' },
  croft: { make: croft, open: true, foot: 5.4, pad: [5, 3.4], sink: 0.05, label: 'Roofless croft' },
  bothy: { make: bothy, box: true, foot: 5.2, pad: [5, 3], label: 'Bothy' },
  keep: { make: keep, open: true, foot: 5, pad: [4, 4], sink: 0.1, label: 'Ruined tower' },
  peat: { of: 'dirt', make: peat, box: true, align: true, foot: 1.5, slope: 0.36, sink: 0.05, label: 'Peat stack' },
  rowboat: { of: 'wood', make: rowboat, box: true, align: true, foot: 1.9, pad: [2, 0.7], sink: 0.05, label: 'Rowing boat' },
  canoe: { of: 'wood', make: canoe, box: true, align: true, foot: 2, pad: [2.4, 0.5], label: 'Canoe' },
  jetty: { of: 'wood', make: jetty, box: true, afloat: true, foot: 3, label: 'Jetty' },
  tent: { of: 'dirt', make: tent, box: true, align: true, penetrable: true, foot: 1.9, slope: 0.32, sink: 0.04, label: 'Tent' },
  campfire: { make: campfire, block: (r) => r, foot: 1.1, slope: 0.2, sink: 0.03, label: 'Campfire' },
  lookout: { of: 'wood', make: lookout, open: true, foot: 3.2, slope: 0.7, pad: [2.4, 2.4], label: 'Fire lookout' },
  footbridge: { of: 'wood', make: footbridge, airy: true, afloat: true, foot: 6, label: 'Rope bridge' },
  stonebridge: { make: stonebridge, box: true, afloat: true, foot: 8, label: 'Stone bridge' },
};
