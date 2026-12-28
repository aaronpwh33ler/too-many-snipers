// The city after dark. Lamps and signs list the light they throw (see finish.js).
import * as THREE from 'three';
import { surf, box, part, boxGeo, opening, bar, unit, trim, prefab, stairs, archGeo, signBoard, NEON_COLORS } from '../prop-kit.js';

const CONC = [0x5d6472, 0x6d5f68, 0x4f6070, 0x74695f, 0x585872], pick = (r, l) => l[(r() * l.length) | 0];
const STEEL = surf(0x4a5058, 'metal'), DARK = surf(0x22252b), WARM = surf(0xffd9a0, null, 3.2), COOL = surf(0xbfe0ff, null, 2.6), HOT = surf(0xff3b30, null, 4);
// Whole bays and floors only, so windows never get sliced at a corner.
function block(g, w, h, d, mat, x, y, z, r) {
  const geo = boxGeo(w, h, d), uv = geo.attributes.uv, floors = Math.max(1, Math.round(h / 3.1)), bays = [d, d, w, w, w, w].map((v) => Math.max(1, Math.round(v / 3)) / 4), oy = (r() * 4 | 0) / 4, ox = (r() * 4 | 0) / 4;
  for (let i = 0; i < 24; i++) { const f = i >> 2, top = f === 2 || f === 3; uv.setXY(i, top ? 0.004 : ox + uv.getX(i) * bays[f], top ? 0.004 : oy + uv.getY(i) * floors / 4); }
  return part(g, geo, mat, x, y + h / 2, z);
}
// Shop window glowing across the ground floor, with a door in it.
function shopfront(g, w, face, s, r, lights, warm) {
  const pane = surf(warm, null, 1.5), z = (k) => s * (face + k); box(g, w - 0.7, 2.3, 0.3, pane, 0, 1.55, z(0.02)); box(g, w, 0.4, 0.5, DARK, 0, 0.2, z(0.05)); box(g, w, 0.3, 0.5, DARK, 0, 2.85, z(0.05));
  const n = Math.max(2, Math.round(w / 1.5)); for (let i = 0; i <= n; i++) box(g, 0.12, 2.6, 0.46, DARK, (i / n - 0.5) * (w - 0.2), 1.5, z(0.05)); box(g, 1.1, 2.3, 0.44, surf(0x2f3640, 'planks'), (r() < 0.5 ? -1 : 1) * w * 0.24, 1.15, z(0.06));
  for (let i = 0; i < 3; i++) box(g, 0.5 + r() * 0.6, 0.5 + r() * 0.7, 0.2, surf(0x3a2c2a), (r() - 0.5) * w * 0.7, 0.85, z(0.12)); lights.push([0, 1.4, z(2.2), '#' + warm.toString(16).padStart(6, '0'), 9, 0.95]);
}
function highrise(rand) {
  const g = new THREE.Group(), w = 9 + rand() * 4, d = 9 + rand() * 4, h = 11 + rand() * rand() * 24, m = surf(pick(rand, CONC), 'night'), cap = surf(0x3b3f48, 'plain'), L = [], base = surf(0x33363e, 'plain');
  box(g, w + 0.3, 3.3, d + 0.3, base, 0, 1.65, 0, 3); block(g, w, h - 3.2, d, m, 0, 3.2, 0, rand); let top = h, W = w, D = d;
  if (h > 20) { W = w * 0.72; D = d * 0.72; const u = 5 + rand() * 6; box(g, w + 0.4, 0.5, d + 0.4, cap, 0, h + 0.1, 0, 3); block(g, W, u, D, m, 0, h, 0, rand); top = h + u; }
  box(g, W + 0.4, 0.55, D + 0.4, cap, 0, top + 0.1, 0, 3); box(g, 2.4, 2, 2.4, cap, (rand() - 0.5) * W * 0.4, top + 1.2, (rand() - 0.5) * D * 0.4, 3); for (let i = 0; i < 3; i++) box(g, 1.1, 0.8, 0.9, STEEL, (rand() - 0.5) * W * 0.7, top + 0.7, (rand() - 0.5) * D * 0.7);
  if (rand() < 0.45) { const x = W * 0.28, z = -D * 0.28; for (const a of [-0.6, 0.6]) for (const b of [-0.6, 0.6]) box(g, 0.1, 1.7, 0.1, DARK, x + a, top + 1.1, z + b); part(g, new THREE.CylinderGeometry(0.95, 0.95, 1.7, 12), surf(0x6a5140, 'planks'), x, top + 2.8, z); part(g, new THREE.ConeGeometry(1.05, 0.7, 12), DARK, x, top + 4, z); }
  else { box(g, 0.12, 5, 0.12, STEEL, -W * 0.3, top + 2.8, D * 0.2); part(g, new THREE.SphereGeometry(0.16, 8, 6), HOT, -W * 0.3, top + 5.4, D * 0.2); }
  for (const s of [-1, 1]) { shopfront(g, w - 0.8, d / 2 + 0.15, s, rand, L, pick(rand, [0xffc27a, 0xffb0c8, 0xa8d8ff, 0xffe0a8])); const i = (rand() * 8) | 0; signBoard(g, 'neon', i, Math.min(w - 1.4, 5.2), 1.25, 0, 3.85, s * (d / 2 + 0.32)); L.push([0, 3.6, s * (d / 2 + 2.4), NEON_COLORS.neon[i], 12, 0.8]);
    if (rand() < 0.75) { const k = (rand() * 8) | 0, y = Math.min(h - 3, 8.4), q = signBoard(g, 'slim', k, 1.25, 5, s * (w / 2 + 0.75), y, s * (d / 2 - 1), 0, 0.3); q.rotation.y = 0; box(g, 0.9, 0.1, 0.12, STEEL, s * (w / 2 + 0.3), y + 1.8, s * (d / 2 - 1)); box(g, 0.9, 0.1, 0.12, STEEL, s * (w / 2 + 0.3), y - 1.8, s * (d / 2 - 1)); L.push([s * (w / 2 + 1.5), 6, s * (d / 2 - 1), NEON_COLORS.slim[k], 11, 0.6]); } }
  g.userData.lights = L; return { g, r: Math.max(w, d) / 2 };
}
function shop(rand) {
  const g = new THREE.Group(), w = 7 + rand() * 3, d = 6 + rand() * 1.6, two = rand() < 0.6, h = two ? 6.6 : 3.7, L = [], c = pick(rand, CONC), aw = surf(pick(rand, [0xa2283c, 0x1f6f78, 0x8a5a1f, 0x4b3a86]), 'planks');
  box(g, w, 3.2, d, surf(0x3f434c, 'brick'), 0, 1.6, 0, 2); if (two) block(g, w, h - 3.1, d, surf(c, 'night'), 0, 3.1, 0, rand); box(g, w + 0.4, 0.6, d + 0.4, surf(0x363a43, 'plain'), 0, h + 0.2, 0, 3); box(g, 1.3, 0.9, 1, STEEL, -w * 0.25, h + 0.9, 0); box(g, 1, 0.6, 1, STEEL, w * 0.2, h + 0.8, -d * 0.2);
  for (const s of [-1, 1]) { shopfront(g, w - 0.5, d / 2, s, rand, L, pick(rand, [0xffc27a, 0xffd9a0, 0xff9fc0, 0x9fe8e0])); const a = box(g, w - 0.4, 0.1, 1.5, aw, 0, 3.1, s * (d / 2 + 0.72), 1.2); a.rotation.x = s * 0.24; const i = (rand() * 8) | 0; signBoard(g, 'neon', i, Math.min(w - 1.2, 5.4), 1.3, 0, two ? 4 : 4.35, s * (d / 2 + 0.24)); L.push([0, 3.4, s * (d / 2 + 2.2), NEON_COLORS.neon[i], 13, 0.9]); }
  g.userData.lights = L; return { g, r: w / 2 };
}
function billboard(rand) {
  const g = new THREE.Group(), i = (rand() * 4) | 0, h = 4.6 + rand() * 2, L = [[0, 1.6, 3, NEON_COLORS.ad[i], 15, 1.15], [0, 1.6, -3, NEON_COLORS.ad[i], 15, 1.15]];
  for (const x of [-2.6, 2.6]) { box(g, 0.34, h + 4, 0.34, STEEL, x, (h + 4) / 2 - 0.2, 0); for (const s of [-1, 1]) trim(bar(g, STEEL, [x, h - 0.4, 0], [x, 0.1, s * 1.5], 0.14)); }
  const u = unit(g, 0, h, 0); signBoard(u, 'ad', i, 8.4, 4.2, 0, 2.1, 0, 0, 0.5); box(u, 8.8, 0.22, 0.8, STEEL, 0, -0.1, 0); box(u, 8.8, 0.22, 0.8, STEEL, 0, 4.3, 0); for (const x of [-3, 0, 3]) for (const s of [-1, 1]) { bar(u, DARK, [x, -0.1, 0], [x, -0.35, s * 1.1], 0.07); box(u, 0.5, 0.14, 0.2, COOL, x, -0.3, s * 1.1); }
  g.userData.lights = L; return { g, r: 4 };
}
const GLOWS = [[0xff5a7a, '#ff5a7a'], [0x38d8ff, '#38d8ff'], [0x7dff9a, '#7dff9a'], [0xffc04a, '#ffc04a']];
const vending = prefab(4, (r, i) => { const g = new THREE.Group(), [c, l] = GLOWS[i]; box(g, 1.05, 1.95, 0.85, surf([0x8f1f35, 0x1f4f7a, 0x1f6a4a, 0x8a5a14][i], 'paint'), 0, 0.98, 0); for (const s of [-1, 1]) { box(g, 0.72, 1.1, 0.08, surf(0xe8f2ff, null, 1.1), -0.1, 1.2, s * 0.44); for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) box(g, 0.11, 0.22, 0.1, surf([0xd9432f, 0x2f8fd9, 0xf0c02f, 0x3fae5a][(x + y) % 4]), -0.36 + x * 0.17, 0.84 + y * 0.36, s * 0.48); box(g, 0.86, 0.24, 0.08, surf(c, null, 2.6), 0, 1.84, s * 0.44); } g.userData.lights = [[0, 1, 1.4, l, 6.5, 0.9], [0, 1, -1.4, l, 6.5, 0.6]]; return g; });
function stall(rand) { // noodle stand: a lit counter under a cloth roof
  const g = new THREE.Group(), cloth = surf(pick(rand, [0xb52a34, 0x2a6a9a, 0xc27a1f]), 'planks'), w = surf(0x6d4c33, 'planks'), W = 3.4; for (const x of [-1, 1]) for (const z of [-1, 1]) box(g, 0.12, 2.6, 0.12, w, x * W / 2, 1.3, z * 0.95);
  const c = unit(g); box(c, W - 0.1, 0.95, 0.6, w, 0, 0.48, 0.75, 1.2); box(c, W + 0.1, 0.07, 0.85, surf(0xb58a5a, 'planks'), 0, 0.98, 0.8, 1.2); for (let i = 0; i < 4; i++) part(c, new THREE.CylinderGeometry(0.13, 0.08, 0.12, 8), surf(0xe8e2d4), -1.2 + i * 0.75, 1.08, 0.85); const k = unit(g); box(k, W - 0.6, 0.85, 0.5, STEEL, 0, 0.43, -0.7); part(k, new THREE.CylinderGeometry(0.28, 0.26, 0.4, 10), STEEL, -0.7, 1.05, -0.7); part(k, new THREE.CylinderGeometry(0.22, 0.2, 0.3, 10), STEEL, 0.3, 1, -0.7);
  const t = unit(g); for (const s of [-1, 1]) box(t, W + 0.7, 0.08, 1.45, cloth, 0, 2.72, s * 0.66, 1.4).rotation.x = s * 0.26; for (const s of [-1, 1]) for (let x = -1.3; x <= 1.4; x += 0.65) part(t, new THREE.SphereGeometry(0.17, 8, 6), surf(0xff6a3a, null, 2.6), x, 2.3, s * 1.25).scale.y = 1.25; for (const x of [-1, 0, 1]) { const s = unit(g, x, 0, 1.55); part(s, new THREE.CylinderGeometry(0.19, 0.19, 0.07, 10), surf(0x9a2f2a), 0, 0.62, 0); part(s, new THREE.CylinderGeometry(0.04, 0.12, 0.6, 6), STEEL, 0, 0.3, 0); }
  g.userData.lights = [[0, 2, 1.4, '#ffa45a', 10, 1.35], [0, 2, -1.2, '#ffa45a', 7, 0.8]]; g.userData.smoke = [-0.7, 2.7, -0.7, 0.4, 0]; return { g, r: 1.9 };
}
function busstop(rand) { const g = new THREE.Group(), i = (rand() * 4) | 0, gl = surf(0x3f5a6a, 'glass'); for (const x of [-1.7, 1.7]) box(g, 0.1, 2.5, 0.1, STEEL, x, 1.25, 0.6); box(g, 3.6, 0.95, 0.08, gl, 0, 0.75, -0.7); box(g, 3.7, 0.12, 1.7, STEEL, 0, 2.5, 0); box(g, 3.2, 0.05, 0.16, COOL, 0, 2.4, 0.2); const b = unit(g); box(b, 2.2, 0.08, 0.45, surf(0x7a6a5a, 'planks'), 0.3, 0.5, -0.4, 1); for (const x of [-0.6, 1.2]) box(b, 0.08, 0.5, 0.4, STEEL, x, 0.25, -0.4); const a = unit(g, -1.78, 0, -0.1); box(a, 0.24, 2.2, 1.3, DARK, 0, 1.2, 0); signBoard(a, 'ad', i, 1.15, 1.9, 0.02, 1.25, 0, Math.PI / 2, 0.34); g.userData.lights = [[0, 2, 0.6, '#cfe4ff', 8.5, 1], [-2.6, 1.2, 0, NEON_COLORS.ad[i], 6, 0.8]]; return { g, r: 2 }; }
const traffic = prefab(3, (r, i) => { const g = new THREE.Group(); part(g, new THREE.CylinderGeometry(0.08, 0.11, 5, 8), STEEL, 0, 2.5, 0); box(g, 0.1, 0.1, 3.4, STEEL, 0, 4.9, 1.7); for (const [y, z] of [[4.5, 3.1], [3, 0.3]]) { box(g, 0.34, 1, 0.34, DARK, 0, y, z); for (let k = 0; k < 3; k++) for (const s of [-1, 1]) part(g, new THREE.CylinderGeometry(0.11, 0.11, 0.1, 10).rotateZ(Math.PI / 2), k === i ? surf([0xff3b30, 0xffb020, 0x3bff8a][k], null, 4) : surf(0x2a2f2c), s * 0.2, y + 0.3 - k * 0.3, z); } g.userData.lights = [[0, 3.5, 2.4, ['#ff5a4a', '#ffb84a', '#4aff9a'][i], 7, 0.55]]; return g; });
const dumpster = prefab(3, (r, i) => { const g = new THREE.Group(), m = surf([0x2f5a4a, 0x3a4a66, 0x5a4a3a][i], 'corrugated'); box(g, 2.1, 1.15, 1.2, m, 0, 0.72, 0, 1.6); box(g, 2.2, 0.1, 1.3, DARK, 0, 1.34, i === 1 ? -0.1 : 0).rotation.x = i === 1 ? 0.3 : 0.06; for (const x of [-0.8, 0.8]) for (const z of [-0.45, 0.45]) part(g, new THREE.CylinderGeometry(0.1, 0.1, 0.1, 8).rotateZ(Math.PI / 2), DARK, x, 0.1, z); return g; });
const BAG = (() => { const q = new THREE.IcosahedronGeometry(0.36, 1), p = q.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), f = y > 0.2 ? 0.72 : 1.05 + 0.1 * Math.sin(p.getX(i) * 31 + p.getZ(i) * 17); p.setXYZ(i, p.getX(i) * f, y * (y > 0.2 ? 1.25 : 0.85), p.getZ(i) * f); } q.computeVertexNormals(); return q; })();
const rubbish = prefab(4, (r, i) => { const g = new THREE.Group(); for (let k = 0; k < 3 + i; k++) { const a = r() * 6.3, d = k < 3 ? 0.42 : 0.15; const b = part(g, BAG, surf([0x23262b, 0x2f3a33, 0x3a3230][k % 3], 'rubber'), Math.cos(a) * d + (k % 2 ? 0.2 : -0.2), k < 3 ? 0.28 : 0.72, Math.sin(a) * d); b.rotation.y = r() * 6; b.scale.setScalar(0.85 + r() * 0.35); } if (i % 2) box(g, 0.6, 0.45, 0.5, surf(0x9a7a52, 'planks'), 0.75, 0.22, 0.2, 1).rotation.y = 0.5; return g; });
function metro() { // stairs down to the subway, railed off and lit
  const g = new THREE.Group(), r = surf(0x1f5a4a, 'paint'); for (const s of [-1, 1]) { box(g, 0.22, 1.05, 4.2, surf(0x5d6472, 'stone'), s * 1.35, 0.52, 0, 2); box(g, 0.1, 0.08, 4.2, r, s * 1.35, 1.32, 0); for (let z = -2; z <= 2; z += 0.5) box(g, 0.05, 0.3, 0.05, r, s * 1.35, 1.18, z); } box(g, 2.9, 1.05, 0.22, surf(0x5d6472, 'stone'), 0, 0.52, -2.1, 2); box(g, 2.5, 0.1, 4, surf(0x0c0d12), 0, 0.12, 0); for (let i = 0; i < 4; i++) box(g, 2.5, 0.12, 0.4, surf(0x4a4f5a), 0, 0.22 - i * 0.02, 1.8 - i * 0.45);
  for (const x of [-1.35, 1.35]) { box(g, 0.14, 2.6, 0.14, r, x, 1.3, 2.05); part(g, new THREE.SphereGeometry(0.26, 12, 8), surf(0xa8ffd0, null, 2.6), x, 2.8, 2.05); } box(g, 2.8, 0.6, 0.18, r, 0, 2.3, 2.05); signBoard(g, 'neon', 5, 2.2, 0.55, 0, 2.3, 2.05, 0, 0.32); g.userData.lights = [[0, 2.4, 2.8, '#9dffc8', 9.5, 1.1]]; return g;
}
const citylamp = prefab(1, () => { const g = new THREE.Group(); part(g, new THREE.CylinderGeometry(0.06, 0.11, 6, 8), STEEL, 0, 3, 0); for (const s of [-1, 1]) { bar(g, STEEL, [0, 5.7, 0], [0, 6.1, s * 1.3], 0.07); box(g, 0.3, 0.1, 0.75, STEEL, 0, 6.1, s * 1.5); box(g, 0.24, 0.06, 0.6, WARM, 0, 6.03, s * 1.5); } g.userData.lights = [[0, 5.8, 0, '#ffcf96', 14, 1.25]]; return g; });
const bollard = prefab(2, (r, i) => { const g = new THREE.Group(); for (const x of [-1.2, 0, 1.2]) { part(g, new THREE.CylinderGeometry(0.13, 0.15, 0.85, 10), STEEL, x, 0.42, 0); part(g, new THREE.CylinderGeometry(0.135, 0.135, 0.1, 10), i ? WARM : COOL, x, 0.74, 0); } g.userData.lights = [[0, 0.8, 0, i ? '#ffd9a0' : '#bfe0ff', 4, 0.5]]; return g; });
const acunit = prefab(2, (r, i) => { const g = new THREE.Group(); box(g, 1.7, 1.15, 1, surf(0x7d868e, 'plain'), 0, 0.62, 0, 2); for (const x of [-0.4, 0.4]) part(g, new THREE.CylinderGeometry(0.34, 0.34, 0.1, 14).rotateX(Math.PI / 2), DARK, x, 0.68, 0.5); box(g, 1.8, 0.1, 1.1, STEEL, 0, 0.06, 0); if (i) bar(g, STEEL, [0.85, 0.3, 0], [1.6, 0.1, 0.2], 0.12); return g; });
const kiosk = prefab(3, (r, i) => { const g = new THREE.Group(), m = surf([0x1f5a6a, 0x7a2a3a, 0x3a4a2a][i], 'planks'), n = (i * 3 + 1) % 8; box(g, 2.4, 2.4, 2, m, 0, 1.2, 0, 1.4); for (const s of [-1, 1]) { box(g, 1.9, 1.05, 0.14, surf(0xffe0b0, null, 1.6), 0, 1.45, s * 1); box(g, 2.2, 0.1, 0.5, STEEL, 0, 0.9, s * 1.15); for (let x = -0.7; x < 0.8; x += 0.35) box(g, 0.24, 0.34, 0.1, surf([0xd9432f, 0x2f8fd9, 0xf0e0c0][Math.round((x + 0.7) / 0.35) % 3]), x, 1.2, s * 1.08); box(g, 2.6, 0.08, 0.9, m, 0, 2.15, s * 1.35, 1).rotation.x = s * 0.3; signBoard(g, 'neon', n, 2.1, 0.52, 0, 2.62, s * 0.95, 0, 0.2); } box(g, 2.7, 0.16, 2.3, DARK, 0, 2.42, 0); g.userData.lights = [[0, 1.6, 2, '#ffd9a0', 8, 1.1], [0, 1.6, -2, '#ffd9a0', 8, 0.9], [0, 2.6, 2.2, NEON_COLORS.neon[n], 7, 0.6]]; return { g, r: 1.5 }; });
function lantern_line() { const g = new THREE.Group(), wire = surf(0x2a2c30); for (const x of [-4.5, 4.5]) box(g, 0.1, 4.4, 0.1, STEEL, x, 2.2, 0); let a = [-4.5, 4.3, 0]; for (let i = 1; i <= 10; i++) { const x = -4.5 + i * 0.9, y = 4.3 - 0.75 * (1 - (x / 4.5) ** 2), b = [x, y, 0]; trim(bar(g, wire, a, b, 0.03)); if (i < 10) trim(part(g, new THREE.SphereGeometry(0.2, 8, 6), surf(i % 2 ? 0xff5a3a : 0xffc04a, null, 2.4), x, y - 0.26, 0)); a = b; } g.userData.lights = [[-2.4, 3.4, 0, '#ff8a5a', 8, 0.8], [2.4, 3.4, 0, '#ffb060', 8, 0.8]]; return g; }
function viaduct() { // the late train crossing the river
  const g = new THREE.Group(), c = surf(0x6a6f7c, 'plain'), L = 96; for (const x of [-38, -19, 0, 19, 38]) { box(g, 1.7, 20, 2.6, c, x, 6, 0, 4); box(g, 3.2, 1.4, 5.2, c, x, 15.4, 0, 4); } box(g, L, 1.1, 5.4, c, 0, 16.6, 0, 4); for (const s of [-1, 1]) { box(g, L, 0.8, 0.25, c, 0, 17.5, s * 2.6, 4); box(g, L, 0.08, 0.12, surf(0x38d8ff, null, 2.2), 0, 16.9, s * 2.78); }
  for (let i = 0; i < 4; i++) { const x = -24 + i * 12.4; box(g, 12, 2.7, 2.7, surf(0xb9c2cc, 'paint'), x, 18.9, 0); box(g, 11.2, 0.95, 2.86, surf(0xffe6b0, null, 1.7), x, 19.25, 0); for (let k = -5; k <= 5; k += 1.45) box(g, 0.22, 1.05, 2.96, surf(0x7d8792), x + k, 19.25, 0); box(g, 12, 0.35, 2.84, surf(0xc22f4a, 'paint'), x, 18.2, 0); box(g, 0.6, 2.2, 2.2, DARK, x + 6.2, 18.8, 0); } return { g, r: 48 };
}

export const NIGHTCITY = {
  highrise: { make: highrise, box: true, foot: 6.9, pad: [6.4, 6.4], label: 'Lit tower' },
  shop: { make: shop, box: true, foot: 5.2, pad: [4.8, 3.8], label: 'Neon shop' },
  billboard: { of: 'metal', make: billboard, open: true, foot: 3.4, pad: [3.4, 1], label: 'Billboard' },
  vending: { of: 'metal', make: vending, box: true, foot: 1, label: 'Vending machine' },
  stall: { of: 'wood', make: stall, open: true, foot: 2.3, label: 'Noodle stand' },
  busstop: { of: 'metal', make: busstop, open: true, foot: 2.3, label: 'Bus stop' },
  traffic: { of: 'metal', make: traffic, block: () => 0.2, foot: 0.9, slope: 0.5, label: 'Traffic light' },
  dumpster: { of: 'metal', make: dumpster, box: true, align: true, foot: 1.5, label: 'Dumpster' },
  rubbish: { of: 'dirt', make: rubbish, box: true, align: true, foot: 0.95, label: 'Rubbish bags' },
  metro: { make: metro, box: true, foot: 2.8, pad: [1.6, 2.4], label: 'Subway entrance' },
  citylamp: { of: 'metal', make: citylamp, block: () => 0.2, foot: 0.8, slope: 0.5, label: 'City lamp' },
  bollard: { of: 'metal', make: bollard, box: true, align: true, foot: 1.4, label: 'Bollards' },
  acunit: { of: 'metal', make: acunit, box: true, align: true, foot: 1.2, label: 'Cooling unit' },
  kiosk: { of: 'wood', make: kiosk, box: true, foot: 1.9, label: 'Kiosk' },
  lanterns: { of: 'metal', make: lantern_line, open: true, foot: 1.5, pad: [1, 1], label: 'Lantern string' },
  viaduct: { make: viaduct, box: true, afloat: true, foot: 14, label: 'Elevated railway' },
};
