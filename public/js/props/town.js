// The hill town: roofs you can climb to, a market, a chapel, and a bridge people live on.
import * as THREE from 'three';
import { surf, box, part, gableGeo, opening, bar, stairs, unit, trim, prefab, pitched, archGeo, shrubGeo, variant } from '../prop-kit.js';
import { modelInstance } from '../prop-models.js';
import { shrub } from './wild.js';

const WALLS = [0xecbd7c, 0xe59b74, 0xf4e6cb, 0xf0d48c, 0xdc8a72, 0xf2c9a4], SHUT = [0x3f7a63, 0x2f6f8f, 0x8a4a34, 0x5d7f54], CLOTH = [0xc8402f, 0x2f7f8f, 0xe0a82f, 0xf2ecdd, 0x7f9a5c, 0xd9762b];
const TILE = surf(0xcd6f4e, 'shingle'), STONE = surf(0xd8cbb2, 'stone'), CREAM = surf(0xf3ead6), GLASS = surf(0x34495a, 'glass'), WOOD = surf(0x9a7048, 'planks'), DARK = surf(0x3a2c22, 'planks'), IRON = surf(0x34383a, 'metal'), POT = surf(0xc56a45, 'plain'), WATER = surf(0x5fb0bd, 'glass'), BRONZE = surf(0x8a6b34, 'metal'), pick = (r, l) => l[(r() * l.length) | 0];
const GREEN = [surf(0x5d8a3a), surf(0x6f9a45)], BLOOM = [surf(0xe0487a), surf(0xf08a3c), surf(0xf4d04a), surf(0xf4f0ea)];

/** Shuttered window with a box of flowers under it. */
function window_(u, x, y, z, s, shut, flowers, h = 1.35) {
  opening(u, x, y, 0.95, h, z, s, CREAM, GLASS); for (const k of [-0.74, 0.74]) box(u, 0.46, h + 0.1, 0.09, shut, x + k, y, s * (z + 0.05), 0.8);
  if (flowers) { box(u, 1.15, 0.2, 0.26, POT, x, y - h / 2 - 0.2, s * (z + 0.18)); for (let i = 0; i < 4; i++) box(u, 0.24, 0.2, 0.22, i % 2 ? flowers : GREEN[0], x - 0.4 + i * 0.27, y - h / 2 - 0.04, s * (z + 0.18)); }
}
const pot = (g, x, z, k, y, r) => { part(g, new THREE.CylinderGeometry(0.24 * k, 0.17 * k, 0.4 * k, 10), POT, x, y + 0.2 * k, z); part(g, new THREE.CylinderGeometry(0.27 * k, 0.27 * k, 0.08 * k, 10), POT, x, y + 0.4 * k, z); const m = part(g, new THREE.IcosahedronGeometry(0.34 * k, 1), GREEN[(r() * 2) | 0], x, y + 0.66 * k, z); m.scale.y = 0.85 + r() * 0.5; if (r() < 0.6) for (let i = 0; i < 5; i++) part(g, new THREE.OctahedronGeometry(0.075), BLOOM[(r() * 4) | 0], x + Math.cos(i * 1.3) * 0.3 * k, y + (0.7 + (i % 3) * 0.1) * k, z + Math.sin(i * 1.3) * 0.3 * k); };

/** The roof is a room of its own: steps up the side, a parapet to lean on, shade at the back. */
function rowhouse(rand) {
  const g = new THREE.Group(), i = (rand() * WALLS.length) | 0, m = surf(WALLS[i], 'plain'), shut = surf(pick(rand, SHUT), 'planks'), w = 7 + rand() * 1.3, d = 6.2, H = 3.15, F = d / 2, T = 0.3, ph = 0.9, u = unit(g), bloom = pick(rand, BLOOM);
  box(u, w, H + 0.4, d, m, 0, H / 2 - 0.2, 0, 4); box(u, w + 0.16, 0.75, d + 0.16, STONE, 0, 0.1, 0, 2.4); box(u, w + 0.2, 0.14, d + 0.2, CREAM, 0, H - 0.1, 0);
  for (const s of [-1, 1]) { const x = s * w * 0.16; opening(u, x, 1.12, 1.05, 2.15, F, s, CREAM, shut, { tile: 1, sill: false, cross: false, out: 0.24, inset: 0.15 }); window_(u, -s * w * 0.27, 1.75, F, s, shut, bloom); if (s > 0) { const aw = box(u, 1.9, 0.07, 1.05, surf(pick(rand, CLOTH), 'planks'), x, 2.62, F + 0.5, 1); aw.rotation.x = 0.34; } else box(u, 1.5, 0.12, 0.7, TILE, x, 2.55, -F - 0.35, 1.4).rotation.x = -0.3; }
  for (const s of [-1, 1]) box(g, w, ph, T, m, 0, H + ph / 2, s * (F - T / 2), 4); box(g, T, ph, d - T * 2, m, -w / 2 + T / 2, H + ph / 2, 0, 4); box(g, T, ph, d - T * 2 - 1.4, m, w / 2 - T / 2, H + ph / 2, -0.7, 4);
  for (const s of [-1, 1]) trim(box(g, w + 0.1, 0.1, T + 0.12, TILE, 0, H + ph + 0.04, s * (F - T / 2), 1.6)); trim(box(g, T + 0.12, 0.1, d, TILE, -w / 2 + T / 2, H + ph + 0.04, 0, 1.6));
  const st = unit(g, w / 2 + 0.6, 0, F - 5.25, 0, true), n = 11; for (let k = 0; k < n; k++) { const h = (k + 1) * H / n; box(st, 1.15, h + 0.4, 3.9 / n + 0.02, STONE, 0, h / 2 - 0.2, (k + 0.5) * 3.9 / n, 2.4); } box(g, 1.15, H + 0.4, 1.35, STONE, w / 2 + 0.6, H / 2 - 0.2, F - 0.68, 2.4);
  if (rand() < 0.62) { // room on the roof
    const rw = w * 0.5, rd = 3, r = unit(g, -w / 2 + rw / 2 + 0.05, H, -F + rd / 2 + 0.05), c = surf(WALLS[(i + 2) % WALLS.length], 'plain'); box(r, rw, 2.5, rd, c, 0, 1.25, 0, 4); const hat = new THREE.Group(); r.add(hat); pitched(hat, rw + 0.5, rd, 2.5, 0.85, TILE, 0.12, 0.3); part(r, gableGeo(rw - 0.02, 0.84, rd - 0.02, 4), c, 0, 2.48, 0); for (const s of [-1, 1]) window_(r, s * -0.5, 1.4, rd / 2, s, shut, s > 0 ? bloom : null, 1.1); opening(r, rw * 0.28, 1.0, 0.8, 1.95, rd / 2, 1, CREAM, shut, { tile: 1, sill: false, cross: false, out: 0.22, inset: 0.14 });
    box(r, 0.5, 1.2, 0.5, c, -rw * 0.3, 3.2, -0.3, 2); g.userData.smoke = [-w / 2 + rw * 0.2, H + 4, -F + 1.2, 0.5, 0.05];
  } else { const x0 = -w / 2 + 1.9, z0 = -0.9; for (const x of [-1.4, 1.4]) for (const z of [-1.4, 1.4]) box(g, 0.13, 2.35, 0.13, WOOD, x0 + x, H + 1.17, z0 + z, 0.6); for (let k = 0; k < 7; k++) trim(box(g, 0.08, 0.12, 3.5, WOOD, x0 - 1.5 + k * 0.5, H + 2.42, z0, 0.6)); for (let k = 0; k < 7; k++) { const v = trim(part(g, new THREE.IcosahedronGeometry(0.42, 0), k % 3 ? GREEN[k % 2] : bloom, x0 - 1.4 + rand() * 2.8, H + 2.5, z0 - 1.4 + rand() * 2.8)); v.scale.y = 0.4; } }
  const p = unit(g); for (const [x, z, k] of [[w / 2 - 0.75, -F + 0.7, 1.1], [w * 0.12, F - 0.7, 0.8], [w * 0.12 + 0.55, F - 0.65, 0.65]]) pot(p, x, z, k, H, rand); const q = unit(g); pot(q, w * 0.16 - 0.95, F + 0.4, 1.1, 0, rand); pot(q, w * 0.16 + 0.95, F + 0.4, 0.95, 0, rand);
  return { g, r: w / 2 };
}
/** Chapel with its bell tower standing beside it. */
function belltower(rand) {
  const g = new THREE.Group(), m = surf(0xf2dfb8, 'plain'), n = unit(g, 0, 0, -1.6), W = 6.6, L = 10, H = 5.4, F = L / 2; box(n, W, H + 0.4, L, m, 0, H / 2 - 0.2, 0, 4); box(n, W + 0.24, 0.9, L + 0.24, STONE, 0, 0.15, 0, 2.4); const roof = new THREE.Group(); roof.rotation.y = Math.PI / 2; n.add(roof); pitched(roof, L + 0.5, W, H, 2, TILE, 0.16, 0.45);
  for (const s of [-1, 1]) { const f = new THREE.Shape(); f.moveTo(-W / 2, 0); f.lineTo(W / 2, 0); f.lineTo(0, 2); f.closePath(); part(n, new THREE.ExtrudeGeometry(f, { depth: 0.3, bevelEnabled: false }), m, 0, H, s * (F - 0.15) - 0.15); part(n, new THREE.CylinderGeometry(0.75, 0.75, 0.2, 16).rotateX(Math.PI / 2), CREAM, 0, H - 0.3, s * (F + 0.06)); part(n, new THREE.CylinderGeometry(0.58, 0.58, 0.26, 16).rotateX(Math.PI / 2), GLASS, 0, H - 0.3, s * (F + 0.06)); opening(n, 0, 1.45, 1.7, 2.8, F, s, STONE, DARK, { tile: 1, sill: false, cross: false, out: 0.3, inset: 0.18 }); }
  const side = new THREE.Group(); side.rotation.y = Math.PI / 2; n.add(side); for (const s of [-1, 1]) for (const x of [-3, 0, 3]) opening(side, x, 2.9, 0.8, 2.1, W / 2, s, CREAM, GLASS);
  const t = unit(g, W / 2 + 2.25, 0, 1.6), B = 3.9, T = 12.6, k = STONE; box(t, B, T + 0.4, B, m, 0, T / 2 - 0.2, 0, 4); box(t, B + 0.3, 1.3, B + 0.3, k, 0, 0.3, 0, 2.4); for (const y of [5.4, 9.4, T]) box(t, B + 0.36, 0.26, B + 0.36, CREAM, 0, y, 0); for (const x of [-1, 1]) for (const z of [-1, 1]) { for (let y = 1.4; y < T - 0.4; y += 1.1) box(t, 0.5, 0.5, 0.5, k, x * (B / 2 - 0.2), y, z * (B / 2 - 0.2), 1.4); box(t, 0.85, 3, 0.85, m, x * (B / 2 - 0.45), T + 1.5, z * (B / 2 - 0.45), 3); }
  box(t, B, 0.7, B, m, 0, T + 3.2, 0, 3); box(t, B + 0.5, 0.24, B + 0.5, CREAM, 0, T + 3.6, 0); part(t, new THREE.ConeGeometry(B * 0.76, 2.5, 4).rotateY(Math.PI / 4), TILE, 0, T + 4.95, 0); box(t, 0.07, 1.5, 0.07, IRON, 0, T + 6.8, 0); box(t, 0.6, 0.07, 0.07, IRON, 0, T + 7.1, 0); part(t, new THREE.LatheGeometry([[0, 1], [0.32, 0.95], [0.42, 0.4], [0.68, 0], [0.6, 0]].map((p) => new THREE.Vector2(...p)), 12), BRONZE, 0, T + 1.3, 0); box(t, B - 0.6, 0.16, 0.2, DARK, 0, T + 2.4, 0);
  for (const r of [0, 1, 2, 3]) { const f = new THREE.Group(); f.rotation.y = r * Math.PI / 2; t.add(f); part(f, new THREE.CylinderGeometry(0.95, 0.95, 0.12, 18).rotateX(Math.PI / 2), CREAM, 0, 7.5, B / 2 + 0.05); part(f, new THREE.TorusGeometry(0.95, 0.08, 5, 18), IRON, 0, 7.5, B / 2 + 0.1); bar(f, IRON, [0, 7.5, B / 2 + 0.14], [0.05, 8.15, B / 2 + 0.14], 0.09); bar(f, IRON, [0, 7.5, B / 2 + 0.14], [0.42, 7.3, B / 2 + 0.14], 0.09); if (r % 2 === 0) opening(f, 0, 3.4, 0.6, 1.3, B / 2, 1, CREAM, GLASS); }
  return { g, r: 6 };
}
/** Striped awning over crates of fruit. */
const market = prefab(5, (r, i) => {
  const g = new THREE.Group(), a = surf(CLOTH[i], 'plain'), b = surf(0xf6efe0, 'plain'), W = 2.7; for (const x of [-1, 1]) for (const z of [-1, 1]) box(g, 0.09, z > 0 ? 2.15 : 2.6, 0.09, WOOD, x * W / 2, z > 0 ? 1.07 : 1.3, z * 0.85, 0.6);
  for (let k = 0; k < 6; k++) { const s = box(g, (W + 0.4) / 6, 0.05, 2.25, k % 2 ? a : b, (k - 2.5) * (W + 0.4) / 6, 2.38, 0.08, 0); s.rotation.x = 0.24; box(g, (W + 0.4) / 6, 0.24, 0.04, k % 2 ? a : b, (k - 2.5) * (W + 0.4) / 6, 2.0, 1.2); }
  box(g, W, 0.75, 1.0, WOOD, 0, 0.37, 0.25, 0.9); const FR = [0xd94a2f, 0xf0a030, 0x7fae3f, 0xf2d24a, 0x8a3f6a, 0xe8703a].map((c) => surf(c)); for (let k = 0; k < 6; k++) { const c = new THREE.Group(); c.position.set(-0.95 + (k % 3) * 0.95, k < 3 ? 0.82 : 0.98, k < 3 ? 0.55 : 0.02); c.rotation.x = 0.3; g.add(c); box(c, 0.84, 0.16, 0.48, WOOD, 0, 0, 0, 0.6); for (let q = 0; q < 8; q++) part(c, new THREE.IcosahedronGeometry(0.105, 0), FR[(k + i) % 6], -0.3 + (q % 4) * 0.2, 0.12, q < 4 ? -0.1 : 0.1); }
  if (i % 2) { box(g, 0.6, 0.45, 0.5, WOOD, W / 2 + 0.45, 0.22, 0.3, 0.6); part(g, new THREE.ConeGeometry(0.3, 0.5, 8), FR[i], W / 2 + 0.45, 0.62, 0.3); } return g;
});
const cafe = prefab(4, (r, i) => {
  const g = new THREE.Group(), c = surf(CLOTH[(i * 2) % 6], 'plain'), w = surf(0xf6efe0, 'plain'), seat = surf(SHUT[i % 4], 'planks'); part(g, new THREE.CylinderGeometry(0.46, 0.46, 0.05, 14), CREAM, 0, 0.74, 0); part(g, new THREE.CylinderGeometry(0.045, 0.045, 2.5, 8), IRON, 0, 1.25, 0); part(g, new THREE.CylinderGeometry(0.3, 0.34, 0.09, 10), IRON, 0, 0.05, 0);
  for (let k = 0; k < 8; k++) part(g, new THREE.ConeGeometry(1.35, 0.5, 2, 1, true, k * Math.PI / 4, Math.PI / 4), variant(k % 2 ? c : w, { both: true }), 0, 2.45, 0); for (let k = 0; k < 3; k++) { const u = new THREE.Group(), a = k * 2.1 + r() * 0.5; u.position.set(Math.cos(a) * 0.85, 0, Math.sin(a) * 0.85); u.rotation.y = -a - Math.PI / 2; g.add(u); box(u, 0.42, 0.05, 0.42, seat, 0, 0.45, 0, 0.6); box(u, 0.42, 0.4, 0.05, seat, 0, 0.72, -0.2, 0.6); for (const x of [-0.18, 0.18]) for (const z of [-0.18, 0.18]) box(u, 0.04, 0.45, 0.04, IRON, x, 0.22, z); }
  return { g, r: 0.6 };
});
const gardenwall = prefab(6, (r, i) => { const g = new THREE.Group(), L = 3.12, h = 1.05, m = surf(WALLS[2 + (i % 2) * 3], 'plain'); box(g, L, h + 0.4, 0.34, m, 0, h / 2 - 0.2, 0, 3.12); box(g, L, 0.5, 0.42, STONE, 0, 0.02, 0, 2.4); for (const s of [-1, 1]) box(g, L, 0.07, 0.28, TILE, 0, h + 0.06, s * 0.13, 1.4).rotation.x = s * 0.42; if (i > 2) for (let k = 0; k < 2 + (i % 2); k++) pot(g, -1.1 + k * 0.95 + r() * 0.3, 0, 0.62, h + 0.1, r); return g; });
const fountain = prefab(1, () => { const g = new THREE.Group(), s = surf(0xe2d6bf, 'stone'); part(g, new THREE.CylinderGeometry(2.15, 2.25, 0.8, 16), s, 0, 0.22, 0); part(g, new THREE.TorusGeometry(2.08, 0.14, 6, 24).rotateX(Math.PI / 2), CREAM, 0, 0.64, 0); part(g, new THREE.CylinderGeometry(1.9, 1.9, 0.04, 20), WATER, 0, 0.625, 0); part(g, new THREE.CylinderGeometry(0.24, 0.36, 1.3, 10), s, 0, 1.1, 0); part(g, new THREE.CylinderGeometry(1.0, 0.3, 0.34, 16), s, 0, 1.7, 0); part(g, new THREE.CylinderGeometry(0.9, 0.9, 0.04, 16), WATER, 0, 1.88, 0); part(g, new THREE.CylinderGeometry(0.13, 0.2, 0.8, 8), s, 0, 2.2, 0); part(g, new THREE.CylinderGeometry(0.5, 0.16, 0.22, 12), s, 0, 2.6, 0); part(g, new THREE.SphereGeometry(0.2, 10, 8), s, 0, 2.85, 0); for (let k = 0; k < 6; k++) { const a = k * 1.047; bar(g, surf(0xc4ecf0, 'glass'), [Math.cos(a) * 0.98, 1.86, Math.sin(a) * 0.98], [Math.cos(a) * 1.3, 0.66, Math.sin(a) * 1.3], 0.05); } return { g, r: 2.2 }; });
const scooter = prefab(6, (r, i) => { const g = new THREE.Group(), m = surf([0xc8402f, 0x7fb8b0, 0xf0d48c, 0xf2ecdd, 0x3f6f9a, 0xe08a3c][i], 'paint'), k = surf(0x2a2422), t = surf(0x1f2224, 'rubber'); for (const z of [-0.58, 0.6]) part(g, new THREE.CylinderGeometry(0.22, 0.22, 0.12, 12).rotateZ(Math.PI / 2), t, 0, 0.22, z); box(g, 0.34, 0.1, 0.62, m, 0, 0.3, 0.08); const b = part(g, new THREE.SphereGeometry(0.34, 10, 7), m, 0, 0.52, -0.5); b.scale.set(0.62, 0.8, 1.25); box(g, 0.3, 0.12, 0.72, k, 0, 0.82, -0.42); box(g, 0.4, 0.66, 0.07, m, 0, 0.66, 0.42).rotation.x = -0.24; part(g, new THREE.CylinderGeometry(0.035, 0.035, 0.75, 6), IRON, 0, 0.76, 0.52, -0.26); bar(g, IRON, [-0.32, 1.12, 0.42], [0.32, 1.12, 0.42], 0.05); part(g, new THREE.SphereGeometry(0.1, 8, 6), CREAM, 0, 1.08, 0.52); part(g, new THREE.CylinderGeometry(0.17, 0.17, 0.4, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), m, 0, 0.3, 0.6); g.rotation.z = 0.12; const u = new THREE.Group(); u.add(g); return u; });
const pots = prefab(5, (r, i) => { const g = new THREE.Group(); for (let k = 0; k < 2 + (i % 3); k++) { const a = k * 2.3 + r(); pot(g, Math.cos(a) * 0.42 * (k ? 1.2 : 0.3), Math.sin(a) * 0.42 * (k ? 1.2 : 0.3), 0.75 + r() * 0.6, 0, r); } return { g, r: 0.6 }; });
function laundry(rand) { // sheets drying: they hide you, they won't stop a bullet
  const g = new THREE.Group(), L = 4.6; for (const s of [-1, 1]) { const p = unit(g, s * L / 2, 0, 0); box(p, 0.1, 2.35, 0.1, WOOD, 0, 1.17, 0, 0.6); box(p, 0.08, 0.08, 0.9, WOOD, 0, 2.2, 0, 0.6); } for (const z of [-0.35, 0.35]) trim(bar(g, CREAM, [-L / 2, 2.2, z], [L / 2, 2.2, z], 0.02));
  const TONE = [0xf6f1e6, 0xf6f1e6, 0xbfd3dc, 0xe3a39a, 0xf0d9a0, 0x9fb7a0]; for (const z of [-0.35, 0.35]) for (let x = -L / 2 + 0.55; x < L / 2 - 0.4;) { const w = 0.5 + rand() * 0.75, h = 0.6 + rand() * 0.75; if (rand() < 0.72 && x + w < L / 2 - 0.1) box(g, w, h, 0.035, surf(pick(rand, TONE), 'plain'), x + w / 2, 2.18 - h / 2, z, 1.6).rotation.x = (rand() - 0.5) * 0.12; x += w + 0.12; }
  return { g, r: 0.1 };
}
const FLOWERS = [71, 79].map((s) => shrubGeo(s, { lobes: 5, cards: 48, leaf: 0.27, lo: 0x3f7a2c, hi: 0xff5fa8 })), CANE = [83].map((s) => shrubGeo(s, { lobes: 4, cards: 52, leaf: 0.3, lo: 0x3c6a2a, hi: 0xb9d670 }));
function cypress(rand) {
  const g = new THREE.Group(), h = 5.5 + rand() * 4, m = modelInstance('pine', { height: h }); if (m) { m.scale.x *= 0.44; m.scale.z *= 0.44; g.add(m); } else part(g, new THREE.ConeGeometry(0.7, h, 7), GREEN[0], 0, h / 2, 0); return g;
}
/** Bridge over the channel with a street of houses on its back. */
function housebridge() {
  const g = new THREE.Group(), L = 40, H = 6.4, m = surf(0xdccdb0, 'stone'); part(g, archGeo(L, H, { spans: 3, pier: 2.6, spring: 1.2, rise: 3.7, depth: 8.4, tile: 2.8 }), m, 0, -1.2, 0); for (const x of [-6.8, 6.8]) for (const s of [-1, 1]) part(g, new THREE.ConeGeometry(1.4, 5.4, 4).rotateY(Math.PI / 4), m, x, 1.3, s * 4.3); const Y = H - 1.2; for (const s of [-1, 1]) box(g, L, 0.35, 0.4, CREAM, 0, Y + 0.1, s * 4.25);
  let x = -L / 2 + 0.8, i = 0; const r = (() => { let q = 7; return () => { q = q * 16807 % 2147483647; return q / 2147483647; }; })();
  while (x < L / 2 - 2) { const w = 3 + r() * 1.5, h = 3 + r() * 2.4, c = x + w / 2; if (Math.abs(c) < 2.3) { box(g, 4.6, 0.5, 8.4, m, 0, Y + 4.1, 0, 2.6); for (const X of [-2.1, -0.7, 0.7, 2.1]) for (const s of [-1, 1]) box(g, 0.34, 4, 0.5, m, X, Y + 2, s * 3.9, 2); const p = new THREE.Group(); g.add(p); pitched(p, 5, 8.4, Y + 4.3, 1.6, TILE, 0.14, 0.3); x = 2.5; continue; }
    const W = surf(WALLS[i % 6], 'plain'), sh = surf(SHUT[i % 4], 'planks'), u = new THREE.Group(); u.position.set(c, Y, 0); g.add(u); box(u, w - 0.04, h, 8.5, W, 0, h / 2, 0, 4); const p = new THREE.Group(); u.add(p); pitched(p, w + 0.12, 8.5, h, 1.5, TILE, 0.14, 0.35); part(u, gableGeo(w - 0.06, 1.48, 8.4, 4), W, 0, h - 0.02, 0); for (const s of [-1, 1]) { box(u, w - 0.5, h * 0.52, 0.7, W, 0, h * 0.5, s * 4.55, 4); for (const k of [-1, 1]) bar(u, DARK, [k * (w / 2 - 0.5), h * 0.24, s * 4.8], [k * (w / 2 - 0.5), -0.35, s * 4.2], 0.13); for (const k of w > 3.7 ? [-0.8, 0.8] : [0]) window_(u, k, h * 0.54, 4.9, s, sh, i % 2 ? BLOOM[i % 4] : null, 1.05); } x += w; i++; }
  return { g, r: 20 };
}

export const TOWN = {
  rowhouse: { make: rowhouse, open: true, foot: 5, pad: [5, 3.7], label: 'House with roof terrace' },
  belltower: { make: belltower, open: true, foot: 7.6, pad: [6.6, 6.6], label: 'Chapel and bell tower' },
  market: { of: 'wood', make: market, box: true, foot: 1.9, label: 'Market stall' },
  cafe: { of: 'wood', make: cafe, block: () => 0.5, foot: 1.5, label: 'Café table' },
  gardenwall: { make: gardenwall, box: true, align: true, foot: 1.6, slope: 0.5, sink: 0.05, label: 'Garden wall' },
  fountain: { make: fountain, block: () => 2.25, foot: 2.6, label: 'Fountain' },
  scooter: { of: 'metal', make: scooter, box: true, foot: 0.9, label: 'Scooter' },
  pots: { make: pots, block: () => 0.6, foot: 0.8, label: 'Flower pots' },
  laundry: { of: 'dirt', make: laundry, open: true, penetrable: true, foot: 2.4, slope: 0.4, label: 'Washing line' },
  bougainvillea: { of: 'dirt', make: shrub(FLOWERS, 0.7, 1.25, 1.05), block: () => 0, penetrable: true, foot: 1, sink: 0.12, label: 'Bougainvillea' },
  cane: { of: 'dirt', make: shrub(CANE, 0.55, 0.95, 1.2), block: () => 0, penetrable: true, foot: 0.8, sink: 0.12, label: 'Garden shrub' },
  cypress: { of: 'wood', make: cypress, block: () => 0.4, penetrable: true, foot: 1.1, sway: 0.004, sink: 0.15, label: 'Cypress' },
  housebridge: { make: housebridge, box: true, afloat: true, foot: 10, label: 'Bridge of houses' },
};
