// The battlefield: terrain, placed props, collision, and sightlines.
//
// buildWorld(seed, mapId)         stock map: landform and layout from the seed.
// buildWorld(seed, mapId, level)  authored map: a tms-level-v1 file supplies the
//                                 props, spawns, arena shape and sculpting.
//
// Both peers in a multiplayer match call this with the same arguments, so
// everything that affects play must come from `rand`, never Math.random.
// Purely visual dressing (grass, distant forest) uses its own PRNG streams.

import * as THREE from 'three';
import { mulberry32, makeNoise } from './rng.js';
import { CATALOG, buildProp, paintRocks, natureTexture } from './props-catalog.js';
import { BIOMES, makeLandform, sstep, clamp, lerp } from './terrain-gen.js';
import { generateProps } from './mapgen.js';
import { getTerrainTex, getTerrainRelief, terrainTexturesReady } from './terrain-textures.js';
import { LOW, buildLights, buildSky, buildWater, batchProps, hideDrawn, buildGrass, buildFerns, buildFarForest, groundMaterial, simplified, skyEnvironment, sunVector, trample } from './scenery.js';
import { windTime, viewZoom } from './prop-kit.js';
import { buildAir } from './air.js';
import { PARTS } from './body.js';
import { POSE_HEIGHTS } from './soldier.js';

export { CATALOG };
export const LEVEL_FORMAT = 'tms-level-v1';
export const GEN = 2; // landform generation written into new levels

export const MAP = {
  halfWidth: 150,   // x extent per side
  halfDepth: 205,   // z extent
  hideMinX: 35,     // hide zone
  hideMaxX: 110,
  hideDepth: 120,
};

export const MAP_LIST = [
  { id: 'canyon', name: 'CANYON', desc: 'Forested river gorge.' },
  { id: 'foundry', name: 'FOUNDRY', desc: 'Freight yards over a dead canal.' },
  { id: 'rooftops', name: 'ROOFTOPS', desc: 'Terraced town above a storm channel.' },
  { id: 'quarry', name: 'QUARRY', desc: 'Cut stone benches around a flooded pit.' },
];

// Shape constants of the original (gen 1) slope, for maps saved before gen 2.
const GEN1 = {
  canyon: { base: -15, amp: 85, pw: 1.5, carve: 4, rough: 1.1, wallNoise: 0.08 },
  foundry: { base: -10, amp: 54, pw: 1.3, carve: 3.5, rough: 0.45, wallNoise: 0.04 },
  rooftops: { base: -9, amp: 50, pw: 1.25, carve: 3, rough: 0.4, wallNoise: 0.05 },
  quarry: { base: -16, amp: 80, pw: 1.7, carve: 3, rough: 0.9, wallNoise: 0.06 },
};

const SWAY = 0.09; // metres of clearance a sightline needs past foliage
const STEP_UP = 0.6; // tallest ledge you can walk onto

// Grid lines: 2 m cells over the arena, stretching out to the horizon.
function axis(half) {
  const n = Math.ceil(half / 2), lines = [];
  for (let i = -n; i <= n; i++) lines.push(i * 2);
  let step = 2.6, v = n * 2;
  while (v < 1050) { v += step; step *= 1.2; lines.push(v); lines.unshift(-v); }
  const pre = (lines.length - (2 * n + 1)) / 2;
  const find = (x) => {
    if (x >= -n * 2 && x < n * 2) return pre + Math.floor((x + n * 2) / 2);
    let lo = 0, hi = lines.length - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (lines[m] <= x) lo = m; else hi = m - 1; }
    return lo;
  };
  return { lines, find, n: lines.length };
}

export function buildWorld(seed, mapId = 'canyon', level = null) {
  if (!BIOMES[mapId]) mapId = 'canyon';
  const bio = BIOMES[mapId], rand = mulberry32(seed), { fbm } = makeNoise(rand);
  const gen = level ? (level.gen || 1) : GEN;

  // --- Arena geometry ---
  const arena = (level && level.arena) || {};
  const shape = arena.shape || 'rectangle';
  const s = clamp(arena.scale || 1, 0.4, 1);
  const base = arena.base === 'flat' ? 'flat' : 'valley';
  const zRatio = shape === 'rectangle' ? 1 : MAP.halfWidth / MAP.halfDepth;
  const map = {
    shape, scale: s, base, gen,
    halfWidth: MAP.halfWidth * s, halfDepth: MAP.halfDepth * zRatio * s,
    hideMinX: MAP.hideMinX * s, hideMaxX: MAP.hideMaxX * s, hideDepth: MAP.hideDepth * zRatio * s,
    waterY: bio.waterY * s,
  };
  const land = makeLandform(rand, fbm, mapId, gen, GEN1[mapId]);

  // --- Sculpted offsets (map editor), a coarse height-delta grid ---
  const offGrid = { cols: Math.max(24, Math.round(map.halfWidth * 2 / 5)), rows: Math.max(24, Math.round(map.halfDepth * 2 / 5)) };
  let offsets = null;
  if (level) {
    offsets = new Float32Array((offGrid.cols + 1) * (offGrid.rows + 1));
    const ho = level.heightOffsets;
    if (ho && ho.cols === offGrid.cols && ho.rows === offGrid.rows && Array.isArray(ho.data)) offsets.set(ho.data);
  }
  function offsetAt(x, z) {
    if (!offsets) return 0;
    const u = clamp((x / map.halfWidth + 1) / 2 * offGrid.cols, 0, offGrid.cols - 1e-6), v = clamp((z / map.halfDepth + 1) / 2 * offGrid.rows, 0, offGrid.rows - 1e-6);
    const i = u | 0, j = v | 0, c = offGrid.cols + 1, o = j * c + i;
    return lerp(lerp(offsets[o], offsets[o + 1], u - i), lerp(offsets[o + c], offsets[o + c + 1], u - i), v - j);
  }

  // Landform before sculpting and levelling, in world metres.
  function baseHeight(x, z) {
    const ax = Math.abs(x), az = Math.abs(z);
    const out = shape === 'circle' ? Math.hypot(x, z) - map.halfWidth * 1.15 : Math.max(ax - map.halfWidth * 1.12, az - map.halfDepth * 1.12);
    const rim = () => 0.75 + 0.5 * fbm(x / 42 + 9, z / 42 + 9, 3);
    let h;
    if (base === 'flat') {
      h = 2 * s + (fbm(x / 18 + 40, z / 18 + 40, 2) - 0.5) * 0.9 * s;
      const e = shape === 'circle' ? sstep(Math.hypot(x, z), map.halfWidth * 0.96, map.halfWidth * 1.5)
        : Math.max(sstep(ax, map.halfWidth * 0.94, map.halfWidth * 1.5), sstep(az, map.halfDepth * 0.94, map.halfDepth * 1.5));
      h += e * 32 * s * rim();
    } else {
      h = land.height(x / s, z / s) * s;
      if (shape === 'circle') h += sstep(Math.hypot(x, z), map.halfWidth * 0.96, map.halfWidth * 1.5) * 34 * s * rim();
      else if (shape === 'square') h += sstep(az, map.halfDepth * 0.92, map.halfDepth * 1.55) * 30 * s * rim();
    }
    if (out <= 0) return h;
    const dr = base === 'flat' ? 999 : Math.abs(x / s - land.riverX(z / s));
    return h + land.farRange(x / s, z / s, out / s) * s * sstep(dr, 25, 170);
  }

  // --- Height grid. Feet, bullets, sightlines and the mesh all read this one
  // triangulated surface, so what you see is exactly what blocks you. ---
  const GX = axis(map.halfWidth + 4), GZ = axis(map.halfDepth + 4), W = GX.n, D = GZ.n;
  const H0 = new Float32Array(W * D), H = new Float32Array(W * D);
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) H0[j * W + i] = baseHeight(GX.lines[i], GZ.lines[j]);

  function getHeight(x, z) {
    const i = GX.find(x), j = GZ.find(z), o = j * W + i;
    const u = clamp((x - GX.lines[i]) / (GX.lines[i + 1] - GX.lines[i]), 0, 1), v = clamp((z - GZ.lines[j]) / (GZ.lines[j + 1] - GZ.lines[j]), 0, 1);
    return u + v <= 1 ? H[o] + (H[o + 1] - H[o]) * u + (H[o + W] - H[o]) * v
      : H[o + W + 1] + (H[o + W] - H[o + W + 1]) * (1 - u) + (H[o + 1] - H[o + W + 1]) * (1 - v);
  }
  const slopeAt = (x, z) => Math.hypot(getHeight(x + 1.2, z) - getHeight(x - 1.2, z), getHeight(x, z + 1.2) - getHeight(x, z - 1.2)) / 2.4;

  // Level ground under big rigid props, blended back into the hill.
  let pads = [];
  function applyPads() {
    for (const p of pads) {
      const R = Math.hypot(p.hx, p.hz) + p.skirt, c = Math.cos(p.rot), n = Math.sin(p.rot);
      for (let j = GZ.find(p.z - R); j <= GZ.find(p.z + R) + 1; j++) for (let i = GX.find(p.x - R); i <= GX.find(p.x + R) + 1; i++) {
        const dx = GX.lines[i] - p.x, dz = GZ.lines[j] - p.z;
        const d = Math.hypot(Math.max(0, Math.abs(dx * c - dz * n) - p.hx), Math.max(0, Math.abs(dx * n + dz * c) - p.hz));
        if (d < p.skirt) { const k = j * W + i; H[k] = lerp(p.h, H[k], sstep(d, 0, p.skirt)); }
      }
    }
  }
  function bake() {
    H.set(H0);
    if (offsets) for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) H[j * W + i] += offsetAt(GX.lines[i], GZ.lines[j]);
    applyPads();
  }
  function levelGround(props) {
    pads = [];
    bake();
    if (gen < 2) return;
    for (const p of props) {
      const e = CATALOG[p.type];
      if (!e || !e.box || e.align || e.foot < 2.5) continue;
      const k = p.scale || 1, hw = { container: [3.3, 1.6], building: [6.4, 6.4], house: [5.2, 3.8], warehouse: [8, 6.5] }[p.type] || [e.foot * 0.75, e.foot * 0.75];
      pads.push({ x: p.x, z: p.z, rot: p.rot || 0, hx: hw[0] * k + 1, hz: hw[1] * k + 1, skirt: 5, h: getHeight(p.x, p.z) });
    }
    applyPads();
  }
  bake();

  const group = new THREE.Group();

  // --- Terrain mesh ---
  const P = new Float32Array(W * D * 3), N = new Float32Array(W * D * 3), M = new Float32Array(W * D * 3), idx = new Uint32Array((W - 1) * (D - 1) * 6);
  for (let j = 0, q = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const o = j * W + i; P[o * 3] = GX.lines[i]; P[o * 3 + 2] = GZ.lines[j];
    if (i < W - 1 && j < D - 1) { idx[q++] = o; idx[q++] = o + W; idx[q++] = o + 1; idx[q++] = o + W; idx[q++] = o + W + 1; idx[q++] = o + 1; }
  }
  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  terrainGeo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  terrainGeo.setAttribute('mask', new THREE.BufferAttribute(M, 3)); // road, slab, litter
  terrainGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  if (base !== 'flat') for (let o = 0; o < W * D; o++) {
    const x = P[o * 3] / s, z = P[o * 3 + 2] / s;
    if (Math.abs(x) < 190 && Math.abs(z) < 260) { M[o * 3] = land.road(x, z); M[o * 3 + 1] = land.paved(x, z); }
  }
  function refreshMesh(i0 = 0, i1 = W - 1, j0 = 0, j1 = D - 1) {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const o = j * W + i, l = Math.max(i - 1, 0), r = Math.min(i + 1, W - 1), u = Math.max(j - 1, 0), d = Math.min(j + 1, D - 1);
      P[o * 3 + 1] = H[o];
      const nx = -(H[j * W + r] - H[j * W + l]) / (GX.lines[r] - GX.lines[l]), nz = -(H[d * W + i] - H[u * W + i]) / (GZ.lines[d] - GZ.lines[u]), q = 1 / Math.hypot(nx, 1, nz);
      N[o * 3] = nx * q; N[o * 3 + 1] = q; N[o * 3 + 2] = nz * q;
    }
    terrainGeo.attributes.position.needsUpdate = terrainGeo.attributes.normal.needsUpdate = true;
  }
  const terrain = new THREE.Mesh(terrainGeo, terrainTexturesReady() ? groundMaterial(mapId, bio, map, getTerrainTex, getTerrainRelief)
    : new THREE.MeshLambertMaterial({ color: bio.grass.tip }));
  terrain.receiveShadow = terrain.castShadow = true;
  terrain.frustumCulled = false;
  group.add(terrain);

  // Editor: re-derive the ground after mutating `offsets` inside this box.
  function updateTerrainRegion(minX, minZ, maxX, maxZ) {
    bake();
    refreshMesh(Math.max(GX.find(minX) - 2, 0), Math.min(GX.find(maxX) + 3, W - 1), Math.max(GZ.find(minZ) - 2, 0), Math.min(GZ.find(maxZ) + 3, D - 1));
  }

  // ---------------- Props & collision ----------------
  // blockers: one per solid or sight-blocking prop. `meshes` are detached
  // collision meshes (world matrices only), tested after a cheap 2D reject.
  const blockers = [];
  const _hit = { nx: 0, nz: 0, d: 0 }, _b2 = new THREE.Box3();
  const _box = new THREE.Box3(), _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _n = new THREE.Vector3();

  // Seat a prop on the ground: buried a little so edges never float, tilted
  // with the slope if it's something that would lie on it.
  function seat(g, type, x, z, rot, scale = 1) {
    const e = CATALOG[type];
    g.position.set(x, getHeight(x, z) - (e.sink || 0) * scale - (e.mesh ? Math.min(slopeAt(x, z), 1.2) * e.foot * scale * 0.22 : 0), z);
    if (scale !== 1 || g.scale.x !== 1) g.scale.setScalar(scale);
    g.quaternion.setFromAxisAngle(_up, rot);
    if (e.align) {
      let d = 1.1, hx, hz;
      if (e.foot >= 2) { // long things rest on their ends, not on the middle
        d = e.foot * scale * 0.72; const c = Math.cos(rot), n = Math.sin(rot), F = getHeight(x + n * d, z + c * d), B = getHeight(x - n * d, z - c * d), w = d * 0.5, R = getHeight(x + c * w, z - n * w), L = getHeight(x - c * w, z + n * w);
        const along = F - B, across = (R - L) * 2; hx = n * along + c * across; hz = c * along - n * across;
        g.position.y += (F + B + R + L) / 4 - getHeight(x, z);
      } else { hx = getHeight(x + d, z) - getHeight(x - d, z); hz = getHeight(x, z + d) - getHeight(x, z - d); }
      g.quaternion.premultiply(_q.setFromUnitVectors(_up, _n.set(-hx, 2 * d, -hz).normalize()));
    }
    g.updateMatrixWorld(true);
  }

  // Sightlines are tested thousands of times a second; dense models use a
  // simplified copy there. Bullets always test the real mesh.
  function sightMesh(m) {
    const g = m.geometry;
    if (g.userData.cards || (g.index ? g.index.count : g.attributes.position.count) < 2700) return m; // leaf cards can't be simplified
    const o = new THREE.Mesh(g.userData.far || simplified(g), m.material);
    o.matrixWorld.copy(m.matrixWorld);
    return o;
  }

  const visible = (g) => { const out = []; g.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };

  function register(g, type, r = 0) {
    const e = CATALOG[type];
    if (e.decor) return;
    const src = g.userData.proxy || g, meshes = [];
    if (src !== g) { src.position.copy(g.position); src.quaternion.copy(g.quaternion); src.scale.copy(g.scale); src.updateMatrixWorld(true); }
    src.traverse((o) => { if (o.isMesh) meshes.push(o); });
    _box.makeEmpty();
    for (const m of meshes) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); _box.union(_b2.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld)); }
    if (src !== g) _box.expandByScalar(0.6); // leaves reach past the solid core
    const c = _box.getCenter(new THREE.Vector3()), b = {
      type, meshes, sight: meshes.map(sightMesh), look: src === g ? meshes : visible(g), penetrable: !!e.penetrable, cx: c.x, cz: c.z, rad: Math.hypot(_box.max.x - _box.min.x, _box.max.z - _box.min.z) / 2,
      y0: _box.min.y, y1: _box.max.y, x: g.position.x, z: g.position.z, r: 0, obb: null, top: e.penetrable ? -Infinity : _box.max.y, solidMesh: !!e.mesh,
    };
    if (b.look !== meshes) { // sightline culling must cover every leaf as drawn, sway included
      _box.makeEmpty();
      for (const m of b.look) { m.updateWorldMatrix(true, false); if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); _box.union(_b2.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld)); }
      b.y0 = Math.min(b.y0, _box.min.y - 0.2); b.y1 = Math.max(b.y1, _box.max.y + 0.2);
      for (const x of [_box.min.x, _box.max.x]) for (const z of [_box.min.z, _box.max.z]) b.rad = Math.max(b.rad, Math.hypot(x - b.cx, z - b.cz) + 0.2);
    }
    if (e.box) {
      // Footprint in the prop's own frame.
      const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), loc = new THREE.Box3(), mm = new THREE.Matrix4();
      for (const m of meshes) loc.union(_b2.copy(m.geometry.boundingBox).applyMatrix4(mm.multiplyMatrices(inv, m.matrixWorld)));
      _v.set(0, 0, 1).applyQuaternion(g.quaternion); const yaw = Math.atan2(_v.x, _v.z), k = g.scale.x, cs = Math.cos(yaw), sn = Math.sin(yaw);
      const lx = (loc.min.x + loc.max.x) / 2 * k, lz = (loc.min.z + loc.max.z) / 2 * k;
      b.obb = { x: b.x + lx * cs + lz * sn, z: b.z - lx * sn + lz * cs, hx: (loc.max.x - loc.min.x) / 2 * k, hz: (loc.max.z - loc.min.z) / 2 * k, c: cs, s: sn };
      if (e.deck) b.top = surfaceOf(b, b.obb.x, b.obb.z, Infinity) ?? b.top; // stand on the deck, not the handrail
    } else b.r = e.block(r) * g.scale.x;
    blockers.push(b);
  }

  const down = new THREE.Raycaster();
  function surfaceOf(b, x, z, below) {
    down.set(_v.set(x, Math.min(b.y1 + 1, below + 0.01), z), _n.set(0, -1, 0)); down.far = 60;
    let y = null;
    for (const m of b.meshes) { const h = down.intersectObject(m, false)[0]; if (h && (y === null || h.point.y > y)) y = h.point.y; }
    return y;
  }

  const placed = [];
  function litter() { // shade and debris under props grounds them visually
    for (let o = 2; o < M.length; o += 3) M[o] = 0;
    for (const p of placed) {
      const e = CATALOG[p.type], R = e.foot * (p.scale || 1) * (e.penetrable ? 1.5 : 1) + 0.8, a = e.decor ? 0 : e.penetrable ? 0.85 : 0.6;
      for (let j = GZ.find(p.z - R); j <= GZ.find(p.z + R) + 1; j++) for (let i = GX.find(p.x - R); i <= GX.find(p.x + R) + 1; i++) {
        const o = (j * W + i) * 3 + 2, d = Math.hypot(GX.lines[i] - p.x, GZ.lines[j] - p.z);
        M[o] = Math.max(M[o], a * (1 - sstep(d, R * 0.35, R)));
      }
    }
    terrainGeo.attributes.mask.needsUpdate = true;
  }
  const dress = (opts = {}) => generateProps({
    rand: opts.rand || rand, land, mapId, map, density: opts.density || 1, ground: getHeight, steep: slopeAt,
  });

  let props = level && Array.isArray(level.props) ? level.props.filter((p) => CATALOG[p.type]) : dress();
  // No car parked with its wheels in the air: the ground under it must be near enough flat.
  const parks = (p) => {
    const c = Math.cos(p.rot || 0), n = Math.sin(p.rot || 0), h = (a, b) => getHeight(p.x + n * a + c * b, p.z + c * a - n * b), q = [h(1.6, 0.8), h(1.6, -0.8), h(-1.6, 0.8), h(-1.6, -0.8)], mid = (q[0] + q[1] + q[2] + q[3]) / 4;
    return Math.abs(q[0] - q[1] - q[2] + q[3]) / 4 < 0.12 && Math.abs(h(0, 0) - mid) < 0.2 && Math.abs(q[0] + q[1] - q[2] - q[3]) < 2.6;
  };
  let lods = [], batched = [];
  {
    paintRocks();
    levelGround(props);
    if (!level) props = props.filter((p) => p.type !== 'car' || parks(p));
    refreshMesh();
    const bag = [];
    props.forEach((p, i) => {
      const { g, r } = buildProp(p.type, p.v ?? ((i + 1) * 2654435761 ^ seed)), scale = p.scale > 0 ? p.scale : 1;
      seat(g, p.type, p.x, p.z, p.rot ?? 0, scale);
      register(g, p.type, r);
      placed.push(p);
      const tint = ((p.v >>> 0) % 1000) / 500 - 1;
      g.traverse((o) => { if (o.isMesh) bag.push({ mesh: o, tint: CATALOG[p.type].penetrable || CATALOG[p.type].mesh ? tint : 0, kind: p.type === 'pine' ? 'pine' : p.type === 'rock' || p.type === 'outcrop' || p.type === 'pebble' ? 'stone' : '' }); });
    });
    litter();
    lods = batchProps(group, bag, bio.stone);
    batched = bag;
  }

  // --- Sky, light, water, vegetation ---
  const sun = buildLights(group, bio, map);
  const dome = buildSky(group, bio);
  buildFarForest(group, bio, map, seed, getHeight, slopeAt);
  let water = null, grass = [];
  function bare(x, z) {
    const o = (GZ.find(z + 1) * W + GX.find(x + 1)) * 3;
    const n = fbm(x / 9 + 60, z / 9 + 60, 2); // meadow texture: thick here, thin there
    return clamp(Math.max(M[o] * 2, M[o + 1] * 1.05, M[o + 2] * 0.9) + sstep(0.62 - n, 0, 0.35) * 0.75, 0, 1);
  }
  function refreshScenery() {
    for (const o of [water, ...grass.map((g) => g.im)]) if (o) { group.remove(o); if (o.dispose) o.dispose(); }
    water = buildWater(group, bio, map, getHeight, land.riverX);
    grass = buildGrass(group, bio, map, seed, { getHeight, slopeAt, bare });
    if (bio.air) grass.push(...buildFerns(group, seed, LOW ? 1 : bio.air.ferns, placed.filter((p) => p.type === 'pine' || p.type === 'cityTree'), natureTexture(), getHeight, map.waterY));
    sun.shadow.needsUpdate = true;
  }
  refreshScenery();
  const air = buildAir(group, bio, map, seed, { trees: placed, getHeight, riverX: land.riverX, sun: sunVector(bio) });

  // ---------------- Queries ----------------
  const ray = new THREE.Raycaster(), _d = new THREE.Vector3(), _o = new THREE.Vector3();
  const nearSeg = (b, ox, oz, dx, dz, len2) => {
    const t = len2 > 0 ? clamp(((b.cx - ox) * dx + (b.cz - oz) * dz) / len2, 0, 1) : 0, x = ox + dx * t - b.cx, z = oz + dz * t - b.cz;
    return x * x + z * z < b.rad * b.rad;
  };

  function losClear(from, to) {
    _d.subVectors(to, from);
    const dist = _d.length(), dx = _d.x, dy = _d.y, dz = _d.z;
    if (dist < 2) return true;
    const steps = Math.ceil(dist / 2.5);
    for (let i = 1; i < steps; i++) { const t = i / steps; if (getHeight(from.x + dx * t, from.z + dz * t) > from.y + dy * t) return false; }
    ray.set(_o.copy(from), _d.divideScalar(dist));
    const l2 = dx * dx + dz * dz, lo = Math.min(from.y, to.y), hi = Math.max(from.y, to.y);
    for (const b of blockers) {
      if (b.y0 > hi || b.y1 < lo || !nearSeg(b, from.x, from.z, dx, dz, l2)) continue;
      // Forgive the ledge you peek over, but not foliage you are standing in:
      // a bush that hides you from view has to count as hiding you.
      ray.far = dist - (b.penetrable ? 0.2 : 1.2);
      for (const m of b.sight) if (ray.intersectObject(m, false).length) return false;
    }
    return true;
  }

  // First thing a bullet stops on. Trees are concealment, not cover.
  function trace(from, dir, far = 1500) {
    ray.set(from, dir); ray.far = far;
    const l2 = (dir.x ** 2 + dir.z ** 2) * far * far, hits = ray.intersectObject(terrain, false);
    for (const b of blockers) if (!b.penetrable && nearSeg(b, from.x, from.z, dir.x * far, dir.z * far, l2)) for (const m of b.meshes) { const h = ray.intersectObject(m, false)[0]; if (h) hits.push(h); }
    return hits.reduce((a, h) => (!a || h.distance < a.distance ? h : a), null);
  }

  // "Can the enemy half see this spot at all?" 20 virtual eyes per side.
  function samplePoints(sg) {
    const pts = [];
    for (const fx of [0.12, 0.35, 0.6, 0.85]) for (const fz of [-0.8, -0.4, 0, 0.4, 0.8]) {
      const p = new THREE.Vector3(sg * lerp(map.hideMinX, map.hideMaxX, fx), 0, fz * map.hideDepth);
      for (let k = 0; k < 3; k++) resolveCollisions(p, 0.8, getHeight(p.x, p.z)); // an eye buried in a building sees nothing
      p.y = getHeight(p.x, p.z) + 1.8; pts.push(p);
    }
    return pts;
  }
  const samples = {};
  const refreshSamples = () => { samples['-1'] = samplePoints(-1); samples['1'] = samplePoints(1); };
  refreshSamples();

  const _h = new THREE.Vector3(), _c = new THREE.Vector3();
  // These checks cast many rays, too many for one frame. Each is a job that
  // pauses after every ray, so the game can spread it out; finish() runs it whole.
  const finish = (job) => { let r; do r = job.next(); while (!r.done); return r.value; };
  function* exposureJob(pos, enemySideSign, headHeight = 1.15) {
    const x = pos.x, y = pos.y, z = pos.z; let count = 0;
    for (const eye of samples[String(enemySideSign)]) {
      _h.set(x, y + headHeight, z); _c.set(x, y + headHeight * 0.55, z);
      if (losClear(eye, _h) || losClear(eye, _c)) count++;
      yield;
    }
    return count;
  }
  const exposureCount = (...a) => finish(exposureJob(...a));

  // ---------------- Fairness: can these two players really see each other? ----------------
  // Stricter than losClear: tests the models exactly as drawn, leaves included,
  // and keeps clear of grass-height ground between the players.
  function clearView(from, to, solid = false) { // solid: see through leaves
    _d.subVectors(to, from);
    const dist = _d.length(), dx = _d.x, dy = _d.y, dz = _d.z;
    // Fine steps near both players, where a small ridge can fill the view.
    for (let d = 0.3; d < dist - 0.05; d += d < 8 || dist - d < 8 ? 0.2 : 1) {
      const t = d / dist, grass = d > 2.8 && dist - d > 2.8 && !solid ? 0.45 : 0.04; // trampled flat around both players
      if (getHeight(from.x + dx * t, from.z + dz * t) + grass > from.y + dy * t) return false;
    }
    ray.set(_o.copy(from), _d.divideScalar(dist)); ray.far = dist - 0.03;
    const l2 = dx * dx + dz * dz, lo = Math.min(from.y, to.y), hi = Math.max(from.y, to.y);
    for (const b of blockers) {
      if ((solid && b.penetrable) || b.y0 > hi || b.y1 < lo || !nearSeg(b, from.x, from.z, dx, dz, l2)) continue;
      for (const m of b.look) if (ray.intersectObject(m, false).length) return false;
      if (!b.penetrable) continue;
      // Leaves sway: a gap only counts if it stays open when they move.
      const f = SWAY / Math.sqrt(l2 || 1);
      for (const [side, up] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ray.ray.origin.set(from.x - dz * f * side, from.y + SWAY * up, from.z + dx * f * side);
        const hit = b.look.some((m) => ray.intersectObject(m, false).length);
        if (hit) return false;
      }
      ray.ray.origin.copy(from);
    }
    return true;
  }
  // Props standing between a camera and someone's body, or that the camera is inside.
  function inTheWay(eye, feet) {
    const found = new Set(), dx = feet.x - eye.x, dz = feet.z - eye.z, flat = Math.hypot(dx, dz) || 1, a = new THREE.Vector3(), b = new THREE.Vector3(), far = 1.6 / flat;
    const near = blockers.filter((o) => !(Math.abs(o.top - feet.y) < 0.5 && eye.y > o.top + 0.2 && overlap(o, feet.x, feet.z, 0.3)) && (o.cx - eye.x) ** 2 + (o.cz - eye.z) ** 2 < (o.rad + flat + 2) ** 2);
    for (const o of near) {
      if (eye.y > o.y0 - 0.3 && eye.y < o.y1 + 0.3 && (o.obb || o.r) && overlap(o, eye.x, eye.z, 0.45)) { found.add(o); continue; }
      const both = o.look.some((m) => m.material.side !== THREE.DoubleSide); // one-sided walls only stop a ray from the front
      test: for (const side of [0, 0.55, -0.55, 1.1, -1.1]) for (const h of [0.15, 0.9, 1.5, 2]) {
        // A full-width corridor from the lens to the body, not a cone: things beside the lens fill the picture.
        a.set(eye.x - (dz / flat) * side * 0.5, eye.y, eye.z + (dx / flat) * side * 0.5); b.set(feet.x - (dz / flat) * side, feet.y + h, feet.z + (dx / flat) * side);
        b.addScaledVector(_d.set(dx, 0, dz), -0.12 * Math.min(1, far)); // anything they are leaning on may stay
        const len = a.distanceTo(b);
        for (const [p, q] of both ? [[a, b], [b, a]] : [[a, b]]) { ray.set(_o.copy(p), _d.subVectors(q, p).normalize()); ray.far = len; if (o.look.some((m) => ray.intersectObject(m, false).length)) { found.add(o); break test; } }
      }
    }
    return [...found];
  }
  const hide = (list) => { sun.shadow.needsUpdate = true; const undo = hideDrawn(list.flatMap((b) => b.look)); return () => { undo(); sun.shadow.needsUpdate = true; }; };

  // For sounds: what a bullet hit, what you are standing on, how far the water is.
  const typeOf = (mesh) => blockers.find((b) => b.meshes.includes(mesh))?.type || null;
  const standingOn = (p) => (p.y - getHeight(p.x, p.z) < 0.25 ? (land.paved(p.x / s, p.z / s) > 0.5 || land.road(p.x / s, p.z / s) > 0.7 ? 'stone' : null) : blockers.find((b) => b.top !== -Infinity && Math.abs(b.top - p.y) < 0.4 && overlap(b, p.x, p.z, 0.05))?.type || 'stone');
  const riverDistance = (p) => (base === 'flat' ? 999 : Math.abs(p.x - land.riverX(p.z / s) * s));
  const eyeOf = (p) => new THREE.Vector3(p.pos.x, p.pos.y + POSE_HEIGHTS[p.pose].eye, p.pos.z);
  const _pt = new THREE.Vector3();
  function* showsPart(eye, who, yaw) {
    const c = Math.cos(yaw), n = Math.sin(yaw);
    for (const part of Object.values(PARTS[who.pose])) {
      let whole = true;
      for (const [x, y, z] of part) {
        whole = clearView(eye, _pt.set(who.pos.x + x * c + z * n, who.pos.y + y, who.pos.z - x * n + z * c));
        yield;
        if (!whole) break;
      }
      if (whole) return true;
    }
    return false;
  }
  // `a` sees a whole head, arm or leg of `b`, however b turns while hunting for a.
  function* sees(a, b, turns = [0, 0.45, -0.45]) {
    const eye = eyeOf(a), yaw = Math.atan2(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
    for (const t of turns) if (!(yield* showsPart(eye, b, yaw + t))) return false;
    return true;
  }
  function* fairPairJob(a, b, turns) { return (yield* sees(a, b, turns)) && (yield* sees(b, a, turns)); }
  const fairPair = (a, b, turns) => finish(fairPairJob(a, b, turns));

  // Standing lookouts on the far side that would make a fair fight with this
  // spot. A spot with several is always answerable by the other player.
  const lookout = (sg, i) => { const p = samples[String(sg)][i]; return { pos: new THREE.Vector3(p.x, p.y - 1.8, p.z), pose: 'stand' }; };
  const fairFromJob = (who, enemySide, i) => fairPairJob(who, lookout(enemySide, i));
  const fairFrom = (who, enemySide, i) => finish(fairFromJob(who, enemySide, i));
  function fairCount(who, enemySide, enough = 20) {
    let n = 0;
    for (let i = 0; i < 20 && n < enough; i++) if (fairFrom(who, enemySide, i)) n++;
    return n;
  }

  // How much of the far side opens up from here, in degrees. Each bearing is open if
  // someone standing near, midway or far back along it would show. Peering out of a
  // slit scores a few degrees however well the few spots opposite it can see in.
  const STEP_DEG = 2.5, _far = new THREE.Vector3();
  function* openJob(who, enemySide, enough = Infinity) {
    const eye = eyeOf(who), near = Math.abs(eye.x) + map.hideMinX, zone = map.hideMaxX - map.hideMinX, k = STEP_DEG * Math.PI / 180;
    const lo = Math.atan2(-map.hideDepth - eye.z, near), hi = Math.atan2(map.hideDepth - eye.z, near); let deg = 0;
    // From the middle outwards, so an open spot is known to be open quickly.
    const n = Math.max(1, Math.round((hi - lo) / k)), mid = n >> 1;
    for (let j = 0; j < n && deg < enough; j++) {
      const i = mid + (j % 2 ? -(j + 1 >> 1) : j >> 1), a = lo + (i + 0.5) * k;
      for (const f of [0.12, 0.45, 0.85]) {
        const dx = near + zone * f, z = eye.z + Math.tan(a) * dx, x = eye.x + enemySide * dx;
        if (Math.abs(z) > map.hideDepth) continue;
        const open = clearView(eye, _far.set(x, getHeight(x, z) + 1.6, z));
        yield;
        if (open) { deg += STEP_DEG; break; }
      }
    }
    return deg;
  }
  const openAngle = (...a) => finish(openJob(...a));

  // Nearest place to `who` that passes `ok`. Falls back to standing up, then to
  // the lookouts, which a legal opponent is guaranteed to have in view.
  function nearestFair(who, sg, ok, budgetMs = 1500) {
    const t0 = performance.now(), c = { pos: new THREE.Vector3(), pose: who.pose };
    for (const reach of [[1.5, 14], [16, 70]]) for (const pose of who.pose === 'stand' ? ['stand'] : [who.pose, 'stand'])
      for (let r = reach[0]; r <= reach[1]; r += r < 14 ? 1.6 : 6) for (let k = 0; k < 10; k++) {
        if (performance.now() - t0 > budgetMs) break;
        const a = k * 0.628 + r, x = who.pos.x + Math.cos(a) * r, z = who.pos.z + Math.sin(a) * r;
        if (Math.sign(x) !== sg || Math.abs(x) < map.hideMinX || Math.abs(x) > map.hideMaxX || Math.abs(z) > map.hideDepth) continue;
        settle(c.pos.set(x, 0, z)); c.pose = pose;
        if (!blockers.some((b) => overlap(b, c.pos.x, c.pos.z, 0.3)) && ok(c)) return c;
      }
    for (let i = 0; i < 20; i++) { const p = lookout(sg, i); if (ok(p)) return p; }
    return null;
  }

  function settle(p) {
    for (let k = 0; k < 4; k++) resolveCollisions(p, 0.7, getHeight(p.x, p.z));
    p.x = Math.sign(p.x || 1) * clamp(Math.abs(p.x), map.hideMinX, map.hideMaxX); p.z = clamp(p.z, -map.hideDepth, map.hideDepth);
    p.y = getHeight(p.x, p.z);
    return p;
  }
  function randomPointOnSide(sg, rnd = Math.random) {
    const p = new THREE.Vector3();
    for (let k = 0; k < 8; k++) {
      settle(p.set(sg * lerp(map.hideMinX + 5, map.hideMaxX - 5, rnd()), 0, (rnd() * 2 - 1) * (map.hideDepth - 5)));
      if (p.y > map.waterY + 0.5 && !blockers.some((b) => overlap(b, p.x, p.z, 0.3) || (b.type === 'bush' && (b.cx - p.x) ** 2 + (b.cz - p.z) ** 2 < 4))) break;
    }
    return p;
  }
  // Authored levels may pin spawn points per side (A: x < 0, B: x > 0).
  function spawnPointOnSide(sg, rnd = Math.random) {
    const list = level && level.spawns && (sg < 0 ? level.spawns.A : level.spawns.B);
    if (!list || !list.length) return randomPointOnSide(sg, rnd);
    const sp = list[(rnd() * list.length) | 0];
    return settle(new THREE.Vector3(sg * Math.abs(sp.x), 0, sp.z));
  }

  // Penetration of a circle into a blocker's footprint, or null.
  function overlap(b, x, z, radius) {
    if (b.obb) {
      const o = b.obb, dx = x - o.x, dz = z - o.z, lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c;
      const px = o.hx + radius - Math.abs(lx), pz = o.hz + radius - Math.abs(lz);
      if (px <= 0 || pz <= 0) return null;
      const ax = px < pz ? Math.sign(lx) || 1 : 0, az = px < pz ? 0 : Math.sign(lz) || 1;
      _hit.nx = ax * o.c + az * o.s; _hit.nz = -ax * o.s + az * o.c; _hit.d = Math.min(px, pz);
      return _hit;
    }
    if (!b.r) return null;
    const dx = x - b.x, dz = z - b.z, d = Math.hypot(dx, dz), min = b.r + radius;
    if (d >= min) return null;
    _hit.nx = d > 1e-4 ? dx / d : 1; _hit.nz = d > 1e-4 ? dz / d : 0; _hit.d = min - d;
    return _hit;
  }

  function resolveCollisions(p, radius = 0.6, feetY = -Infinity) {
    for (const b of blockers) {
      if ((b.x - p.x) ** 2 + (b.z - p.z) ** 2 > (b.rad + 6) ** 2) continue;
      if (b.top !== -Infinity && b.top <= feetY + STEP_UP) continue;
      const o = overlap(b, p.x, p.z, radius);
      if (!o) continue;
      if (b.solidMesh) { // boulders: climb wherever the face is low enough to step up
        const y = surfaceOf(b, p.x - o.nx * 0.45, p.z - o.nz * 0.45, Infinity);
        if (y === null || y <= feetY + STEP_UP) continue;
      }
      p.x += o.nx * o.d; p.z += o.nz * o.d;
    }
  }

  // Highest surface underfoot that is reachable from feetY.
  function supportHeight(x, z, feetY) {
    let y = getHeight(x, z);
    for (const b of blockers) {
      if (b.top === -Infinity || (b.x - x) ** 2 + (b.z - z) ** 2 > (b.rad + 1) ** 2 || !overlap(b, x, z, 0.05)) continue;
      if (b.solidMesh) { const t = surfaceOf(b, x, z, Infinity); if (t !== null && t > y && t <= feetY + STEP_UP) y = t; }
      else if (b.top > y && b.top <= feetY + STEP_UP) y = b.top;
    }
    return y;
  }

  // ---------------- Per-frame: wind, level of detail, shadows ----------------
  const view = { thin: false }, fog = new THREE.Fog(bio.sky.horizon, bio.fog.near, bio.fog.far);
  function update(dt, camera) {
    windTime.value += dt;
    // Apparent distance: a 9x scope makes a far hillside "near" again.
    const zoom = Math.tan(camera.fov * Math.PI / 360) / 0.7, p = camera.position;
    viewZoom.value = Math.min(1, zoom);
    // Phones have no height mist, so plain haze separates near from far. It
    // clears through a scope.
    if (LOW) { const k = sstep(zoom, 0.25, 0.8); fog.near = lerp(bio.fog.near, 55, k); fog.far = lerp(bio.fog.far, bio.fog.far * 0.7, k); }
    for (const l of lods) { const near = Math.max(0, p.distanceTo(l.c) - l.r) * zoom < (view.thin ? 24 : LOW ? 42 : 70); if (l.hi.visible !== near) { l.hi.visible = near; l.lo.visible = !near; } }
    air.update(camera);
    const reach = (LOW ? 48 : 95) * (view.thin ? 0.55 : 1);
    for (const g of grass) {
      const d = Math.max(0, p.distanceTo(g.c) - 14) * zoom;
      g.im.visible = d < reach;
      if (g.im.visible) g.im.count = Math.max(1, Math.round(g.n * (1 - sstep(d, reach * 0.35, reach) * 0.92)));
    }
    // The map is static, so its shadows are too: redrawing them on a timer only
    // makes a hitch. They refresh on demand (sun.shadow.needsUpdate).
  }

  // ---------------- Planar reflection ----------------
  // The valley mirrored in the water: a second, cheaper view (far models, no
  // grass) from below the surface, at reduced size and every other frame.
  let mirror = null, tick = 0;
  function reflect(renderer, scene, camera, hide = []) {
    if (LOW || !water || (tick++ % 2 && mirror?.ready)) return;
    const y = map.waterY, size = renderer.getDrawingBufferSize(new THREE.Vector2());
    mirror ??= { cam: new THREE.PerspectiveCamera(), rt: new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType }), ready: false };
    const { cam, rt } = mirror, w = Math.max(2, size.x * 0.4 | 0), h = Math.max(2, size.y * 0.4 | 0);
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    camera.updateMatrixWorld();
    const pos = camera.getWorldPosition(new THREE.Vector3()), dir = camera.getWorldDirection(new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    if (pos.y <= y + 0.1) return;
    cam.position.set(pos.x, 2 * y - pos.y, pos.z); cam.up.set(up.x, -up.y, up.z).negate();
    cam.lookAt(pos.x + dir.x, 2 * y - pos.y - dir.y, pos.z + dir.z);
    cam.near = camera.near; cam.far = camera.far; cam.updateMatrixWorld(); cam.projectionMatrix.copy(camera.projectionMatrix);
    water.material.uniforms.mRefl.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // Clip everything below the surface (oblique near plane).
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(y + 0.05)).applyMatrix4(cam.matrixWorldInverse), c = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), P = cam.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + P[8]) / P[0], (Math.sign(c.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    c.multiplyScalar(2 / c.dot(q)); P[2] = c.x; P[6] = c.y; P[10] = c.z + 1; P[14] = c.w;
    const off = [water, ...air.all, ...grass.map((g) => g.im), ...hide].filter((o) => o && o.visible), swap = lods.filter((l) => l.hi.visible);
    for (const o of off) o.visible = false;
    for (const l of swap) { l.hi.visible = false; l.lo.visible = true; }
    const auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = auto;
    for (const o of off) o.visible = true;
    for (const l of swap) { l.hi.visible = true; l.lo.visible = false; }
    water.material.uniforms.tRefl.value = rt.texture; water.material.uniforms.hasRefl.value = 1; mirror.ready = true;
  }
  function stopReflecting() { if (water) water.material.uniforms.hasRefl.value = 0; if (mirror) mirror.ready = false; }

  function dispose() {
    mirror?.rt.dispose();
    group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
    terrainGeo.dispose(); terrain.material.dispose(); sun.shadow.map?.dispose();
  }

  return {
    group, getHeight, slopeAt, exposureCount, losClear, trace, randomPointOnSide, spawnPointOnSide, resolveCollisions, supportHeight,
    mapId, typeOf, standingOn, riverDistance, fairPair, fairFrom, fairCount, nearestFair, fairPairJob, fairFromJob, exposureJob, openJob, openAngle, clearView, inTheWay, hide,
    map, bio, props, blockers, samples, terrain, sun, update, reflect, stopReflecting, dispose, trample,
    environment: (renderer) => skyEnvironment(renderer, dome, bio),
    view, fog, sky: bio.sky.horizon,
    // Map editor hooks: it owns its prop meshes and re-registers them here.
    offsets, offGrid, offsetAt, baseHeight, updateTerrainRegion, seat, dress, refreshScenery, refreshSamples,
    setProps(list) { // [{ data, mesh, r }]
      blockers.length = 0; placed.length = 0;
      levelGround(list.map((e) => e.data)); refreshMesh();
      for (const { data, mesh, r } of list) { seat(mesh, data.type, data.x, data.z, data.rot || 0, data.scale || 1); register(mesh, data.type, r); placed.push(data); }
      litter(); refreshSamples(); sun.shadow.needsUpdate = true;
    },
  };
}
