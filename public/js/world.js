// Procedural battlefields, generated identically on both machines from a seed.
//
// Every map obeys the same core rules:
//  - A low strip splits the map at x = 0; each side is ONE monotonic,
//    concave-up slope facing the enemy — always downhill toward the middle,
//    mathematically incapable of dips — so terrain can never hide a player.
//    The only concealment is props.
//  - The middle strip S-curves hard beyond the playable area and the outer
//    mountains follow it, so the map never visibly ends.
//  - Penetrable props (trees) block sightlines but not bullets.

import * as THREE from 'three';
import { mulberry32, makeNoise } from './rng.js';
import {
  CATALOG,
  makePine, makeDeadTree, makeCityTree, makeRock, makeRuin, makeContainer,
  makeWarehouse, makeSmokestack, makeTank, makeCrates, makePipes, makeBuilding,
  makeCar, makePlatform, makeOrePile, makeTimberStack, makeShed, makeBarrel,
  makeHay, makeSpool, makePallet, makeFence, makePlanter, makeBench,
  makeTuft, makePebble,
} from './props-catalog.js';
import { getTerrainTex, terrainTexturesReady } from './terrain-textures.js';

export { CATALOG };
export const LEVEL_FORMAT = 'tms-level-v1';

export const MAP = {
  halfWidth: 150,   // x extent per side
  halfDepth: 205,   // z extent
  hideMinX: 35,     // hide zone: the upper ravine wall
  hideMaxX: 110,
  hideDepth: 120,   // z extent of the hide zone
};

export const MAP_LIST = [
  { id: 'canyon', name: 'CANYON', desc: 'Steep river gorge. The original.' },
  { id: 'foundry', name: 'FOUNDRY', desc: 'Industrial yards over a dead canal.' },
  { id: 'rooftops', name: 'ROOFTOPS', desc: 'Hillside blocks over a storm channel.' },
  { id: 'quarry', name: 'QUARRY', desc: 'Flooded dig site and timber works.' },
];

// Slope shape + atmosphere per map. All slopes stay monotonic; only the
// steepness, roughness, and dressing change.
const CFG = {
  canyon: { base: -15, amp: 85, pw: 1.5, carve: 4, rough: 1.1, wallNoise: 0.08, waterY: -13, waterColor: 0x4b9dd9, skyTop: 0x6fa8e8, skyHorizon: 0xf5dcb4, fogFar: 980 },
  foundry: { base: -10, amp: 54, pw: 1.3, carve: 3.5, rough: 0.45, wallNoise: 0.04, waterY: -10.5, waterColor: 0x5a7a68, skyTop: 0x93aabb, skyHorizon: 0xf0d9be, fogFar: 880 },
  rooftops: { base: -9, amp: 50, pw: 1.25, carve: 3, rough: 0.4, wallNoise: 0.05, waterY: -9, waterColor: 0x6d8391, skyTop: 0x7fb0dd, skyHorizon: 0xf7ddc0, fogFar: 950 },
  quarry: { base: -16, amp: 80, pw: 1.7, carve: 3, rough: 0.9, wallNoise: 0.06, waterY: -10, waterColor: 0x36c9be, skyTop: 0xc9a468, skyHorizon: 0xf5d4a2, fogFar: 900 },
};

// Per-map tiling-texture recipe: which hand-painted tile goes on flat ground,
// near water, and on steep walls, plus the snow-cap height (in stock units).
const TEX_CFG = {
  canyon:   { ground: 'grass',    groundLo: 'dirt', steep: 'cliff', tile: 13, snowY: 58 },
  quarry:   { ground: 'gravel',   groundLo: 'dirt', steep: 'cliff', tile: 13, snowY: 999 },
  foundry:  { ground: 'asphalt',  groundLo: 'asphalt', steep: 'cliff', tile: 16, snowY: 999 },
  rooftops: { ground: 'concrete', groundLo: 'concrete', steep: 'cliff', tile: 14, snowY: 999 },
};

// A MeshLambert material whose diffuse is the hand-painted tiles blended by
// slope + world height in the shader. Keeps three's lighting / shadows / fog;
// only the base color is swapped for the texture blend.
function buildTexturedTerrainMat(mapId, s, cfg, map) {
  const T = TEX_CFG[mapId] || TEX_CFG.canyon;
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGround = { value: getTerrainTex(T.ground) };
    shader.uniforms.uGroundLo = { value: getTerrainTex(T.groundLo) };
    shader.uniforms.uSteep = { value: getTerrainTex(T.steep) };
    shader.uniforms.uTile = { value: T.tile };
    shader.uniforms.uLowY = { value: (cfg.waterY + 5) * s };
    shader.uniforms.uSnowY = { value: T.snowY * s };
    shader.uniforms.uS = { value: s };
    shader.vertexShader = 'varying vec3 vWpos;\nvarying vec3 vWnorm;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  vWpos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vWnorm = normalize(mat3(modelMatrix) * normal);');
    shader.fragmentShader =
      'uniform sampler2D uGround;\nuniform sampler2D uGroundLo;\nuniform sampler2D uSteep;\n' +
      'uniform float uTile;\nuniform float uLowY;\nuniform float uSnowY;\nuniform float uS;\n' +
      'varying vec3 vWpos;\nvarying vec3 vWnorm;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 tuv = vWpos.xz / uTile;
        // Two-scale sampling breaks up the visible repeat of a small tile.
        vec3 gCol = mix(texture2D(uGround, tuv).rgb, texture2D(uGround, tuv * 0.37 + 0.5).rgb, 0.28);
        vec3 gLo  = texture2D(uGroundLo, tuv).rgb;
        vec3 cCol = mix(texture2D(uSteep, tuv).rgb, texture2D(uSteep, tuv * 0.41 + 0.2).rgb, 0.3);
        float lowF = smoothstep(uLowY + 8.0 * uS, uLowY - 4.0 * uS, vWpos.y);
        vec3 base = mix(gCol, gLo, lowF);
        float steep = smoothstep(0.16, 0.46, 1.0 - clamp(vWnorm.y, 0.0, 1.0));
        vec3 col = mix(base, cCol, steep);
        float snowF = smoothstep(uSnowY, uSnowY + 10.0 * uS, vWpos.y) * (1.0 - 0.6 * steep);
        col = mix(col, vec3(0.90, 0.93, 0.96), snowF);
        float macro = texture2D(uGround, tuv * 0.09).g;   // large-scale variation, lighten-only
        col *= mix(1.0, 1.18, macro);
        diffuseColor.rgb = col * 1.22;   // textures upload as sRGB → already linear here
      }`);
  };
  mat.customProgramCacheKey = () => 'tms-terrain-' + mapId;
  return mat;
}

// buildWorld(seed, mapId) — stock procedural battlefield (legacy path,
// rand() call order must never change: multiplayer peers rebuild it from
// the seed alone).
// buildWorld(seed, mapId, level) — authored battlefield: terrain still comes
// from (seed, mapId), but props/spawns come from a tms-level-v1 file (see
// README §9). Both peers receive the same level JSON, so determinism holds.
export function buildWorld(seed, mapId = 'canyon', level = null) {
  const cfg = CFG[mapId] || CFG.canyon;
  const rand = mulberry32(seed);
  const { fbm } = makeNoise(rand);

  // --- Arena geometry -------------------------------------------------
  // Authored levels may shrink the battlefield and change its footprint;
  // stock maps are always the full-size rectangle (scale 1). All playable
  // extents live on this per-world `map` object — game code should read it
  // instead of the module-level MAP constants.
  const shape = (level && level.arena && level.arena.shape) || 'rectangle';
  const s = THREE.MathUtils.clamp((level && level.arena && level.arena.scale) || 1, 0.4, 1);
  // base 'valley' = the stock ravine formula; 'flat' = a blank sculpting
  // canvas at grass level with boundary rims (dig ~13 units to hit water).
  const base = (level && level.arena && level.arena.base) === 'flat' ? 'flat' : 'valley';
  const zRatio = shape === 'rectangle' ? 1 : MAP.halfWidth / MAP.halfDepth; // square/circle: depth = width
  const map = {
    shape,
    scale: s,
    base,
    halfWidth: MAP.halfWidth * s,
    halfDepth: MAP.halfDepth * zRatio * s,
    hideMinX: MAP.hideMinX * s,
    hideMaxX: MAP.hideMaxX * s,
    hideDepth: MAP.hideDepth * zRatio * s,
    waterY: cfg.waterY * s,
  };

  // --- Sculpted terrain offsets ----------------------------------------
  // A coarse height-delta grid over the playable area, painted in the map
  // editor and carried in the level file. getHeight() adds it, so every
  // downstream system (sightlines, exposure, movement, spawns) respects
  // sculpted terrain automatically. null on stock procedural maps.
  const offGrid = {
    cols: Math.max(24, Math.round(map.halfWidth * 2 / 5)),
    rows: Math.max(24, Math.round(map.halfDepth * 2 / 5)),
  };
  let offsets = null;
  if (level) {
    offsets = new Float32Array((offGrid.cols + 1) * (offGrid.rows + 1));
    const ho = level.heightOffsets;
    if (ho && ho.cols === offGrid.cols && ho.rows === offGrid.rows && Array.isArray(ho.data)) {
      offsets.set(ho.data);
    }
  }
  function offsetAt(wx, wz) {
    if (!offsets) return 0;
    const u = THREE.MathUtils.clamp((wx + map.halfWidth) / (map.halfWidth * 2) * offGrid.cols, 0, offGrid.cols - 1e-6);
    const v = THREE.MathUtils.clamp((wz + map.halfDepth) / (map.halfDepth * 2) * offGrid.rows, 0, offGrid.rows - 1e-6);
    const ix = u | 0, iz = v | 0, fx = u - ix, fz = v - iz;
    const c1 = offGrid.cols + 1;
    const a = offsets[iz * c1 + ix], b = offsets[iz * c1 + ix + 1];
    const cA = offsets[(iz + 1) * c1 + ix], d = offsets[(iz + 1) * c1 + ix + 1];
    return (a * (1 - fx) + b * fx) * (1 - fz) + (cA * (1 - fx) + d * fx) * fz;
  }

  // The stock height formula in full-size coordinates; smaller arenas
  // sample it scaled so the ravine and rims compress proportionally.
  function baseHeight(wx, wz) {
    if (base === 'flat') {
      // Blank canvas: near-level ground with a hint of texture, walled in
      // by rim mountains that follow the arena footprint.
      let h = 2 * s + (fbm(wx / 18 + 40, wz / 18 + 40, 2) - 0.5) * 0.9 * s;
      const rimN = 0.75 + 0.5 * fbm(wx / 42 + 9, wz / 42 + 9, 3);
      if (shape === 'circle') {
        const r = Math.hypot(wx, wz);
        h += THREE.MathUtils.smoothstep(r, map.halfWidth * 0.96, map.halfWidth * 1.5) * 32 * s * rimN;
      } else {
        const rimX = THREE.MathUtils.smoothstep(Math.abs(wx), map.halfWidth * 0.94, map.halfWidth * 1.5);
        const rimZ = THREE.MathUtils.smoothstep(Math.abs(wz), map.halfDepth * 0.94, map.halfDepth * 1.5);
        h += Math.max(rimX, rimZ) * 32 * s * rimN;
      }
      return h;
    }
    const x = wx / s, z = wz / s;
    // the middle strip S-curves out of sight beyond the playable area
    const env = 10 + 110 * THREE.MathUtils.smoothstep(Math.abs(z), 145, 290);
    const meander = Math.sin(z * 0.0075) * env;
    const axc = Math.abs(x - meander);
    // tight, steep ravine: full wall height packed into a ~95m run
    const t = THREE.MathUtils.clamp((axc - 10) / 95, 0, 1);
    const wallShape = 1 + ((fbm(z / 130 + 7, x < 0 ? 3.1 : 9.7, 3) - 0.5) * 2) * cfg.wallNoise;
    let h = cfg.base + cfg.amp * Math.pow(t, cfg.pw) * wallShape;
    h += -cfg.carve * (1 - THREE.MathUtils.smoothstep(axc, 0, 14)); // channel carve
    h += (fbm(x / 13 + 40, z / 13 + 40, 2) - 0.5) * cfg.rough;      // fine roughness only
    const rimX = THREE.MathUtils.smoothstep(Math.abs(x), 114, 150) * 26;
    const endM = THREE.MathUtils.smoothstep(Math.abs(z), 195, 300) * 42 * THREE.MathUtils.smoothstep(axc, 18, 70);
    const rim = Math.max(rimX, endM) * (0.72 + 0.55 * fbm(x / 42 + 3, z / 42 + 3, 3));
    let out = (h + rim) * s;
    // Square/circle arenas end sooner than the stock formula's mountains,
    // so raise their own rims from the arena boundary outward.
    if (shape === 'circle') {
      const r = Math.hypot(wx, wz);
      out += THREE.MathUtils.smoothstep(r, map.halfWidth * 0.96, map.halfWidth * 1.5) * 34 * s *
        (0.75 + 0.5 * fbm(wx / 42 + 9, wz / 42 + 9, 3));
    } else if (shape === 'square') {
      out += THREE.MathUtils.smoothstep(Math.abs(wz), map.halfDepth * 0.92, map.halfDepth * 1.55) * 30 * s *
        (0.75 + 0.5 * fbm(wx / 42 + 9, wz / 42 + 9, 3));
    }
    return out;
  }

  function getHeight(x, z) {
    return offsets ? baseHeight(x, z) + offsetAt(x, z) : baseHeight(x, z);
  }

  // Smooth surface normal sampled analytically from the height field (central
  // differences). Consistent for the initial build AND editor re-sculpts, so
  // the terrain shades as one soft surface instead of hard triangle facets.
  const _sn = new THREE.Vector3();
  function surfaceNormal(x, z) {
    const e = 0.75 * s;
    const hL = getHeight(x - e, z), hR = getHeight(x + e, z);
    const hD = getHeight(x, z - e), hU = getHeight(x, z + e);
    return _sn.set(hL - hR, 2 * e, hD - hU).normalize();
  }

  const group = new THREE.Group();
  const colliders = [];     // terrain + props — bullets test against these
  const propColliders = []; // props only — cheap sightline tests
  const circles = [];       // 2D movement blockers {x, z, r}

  // --- Terrain mesh with faceted per-face coloring ---
  const W = 680 * s, D = 660 * s;
  let terrainGeo = new THREE.PlaneGeometry(W, D, 132, 128);
  terrainGeo.rotateX(-Math.PI / 2);
  {
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      posAttr.setY(i, getHeight(posAttr.getX(i), posAttr.getZ(i)));
    }
  }
  terrainGeo = terrainGeo.toNonIndexed();
  {
    // Smooth normals from the height field (not per-face) → soft shading.
    const pos = terrainGeo.attributes.position;
    const nor = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const n = surfaceNormal(pos.getX(i), pos.getZ(i));
      nor[i * 3] = n.x; nor[i * 3 + 1] = n.y; nor[i * 3 + 2] = n.z;
    }
    terrainGeo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  }

  const c = new THREE.Color();
  const grass = new THREE.Color(0x5d7a3a);
  const tan = new THREE.Color(0x9a8a64);
  const dirt = new THREE.Color(0x6e5b3e);
  const rock = new THREE.Color(0x83807a);
  const snow = new THREE.Color(0xe8ecef);
  const asphalt = new THREE.Color(0x6b6d68);
  const concrete = new THREE.Color(0x8f938e);
  const sludge = new THREE.Color(0x474d42);
  const lot = new THREE.Color(0x8f8474);
  const channel = new THREE.Color(0x9aa0a3);
  const qLight = new THREE.Color(0xd0a866);
  const qDark = new THREE.Color(0xa07946);
  const qPale = new THREE.Color(0xc9b489);

  // y is in full-size (stock) height units — divide world y by `s` first.
  const paint = (y) => {
    if (mapId === 'foundry') {
      c.copy(asphalt).lerp(concrete, THREE.MathUtils.smoothstep(y, 2, 30) * 0.55);
      c.lerp(dirt, Math.max(0, (fbm(y * 0.3 + 5, y, 2) - 0.6)) * 0.8); // oil-stain mottling
      if (y < -7) c.lerp(sludge, 0.75);
    } else if (mapId === 'rooftops') {
      c.copy(asphalt).lerp(lot, THREE.MathUtils.smoothstep(y, 3, 26) * 0.6);
      if (y > 30) c.lerp(rock, Math.min((y - 30) / 14, 1) * 0.6);
      if (y < cfg.waterY + 3) c.copy(channel); // concrete storm channel
    } else if (mapId === 'quarry') {
      // banded benches painted onto a smooth slope
      c.copy(qLight).lerp(qDark, (Math.sin(y * 0.85) + 1) * 0.5 * 0.55);
      if (y > 40) c.lerp(qPale, Math.min((y - 40) / 15, 1) * 0.7);
      if (y < cfg.waterY - 1) c.lerp(dirt, 0.7);
    } else { // canyon
      c.copy(tan).lerp(grass, THREE.MathUtils.smoothstep(y, 0, 22) * 0.85);
      if (y > 44) c.lerp(rock, Math.min((y - 44) / 10, 1) * 0.85);
      if (y > 58) c.lerp(snow, Math.min((y - 58) / 8, 1) * 0.9);
      if (y < -9) c.lerp(dirt, Math.min((-9 - y) / 5, 1) * 0.85);
    }
  };

  // Per-face brightness jitter is rolled once at build (and kept, so the
  // editor can repaint sculpted faces without re-rolling their look).
  const faceJitter = new Float32Array(terrainGeo.attributes.position.count / 3);
  {
    const posAttr = terrainGeo.attributes.position;
    const colors = new Float32Array(posAttr.count * 3);
    for (let f = 0; f < posAttr.count; f += 3) {
      const y = (posAttr.getY(f) + posAttr.getY(f + 1) + posAttr.getY(f + 2)) / 3;
      paint(y / s);
      const jitter = 0.94 + rand() * 0.12;
      faceJitter[f / 3] = jitter;
      for (let v = 0; v < 3; v++) {
        colors[(f + v) * 3] = c.r * jitter;
        colors[(f + v) * 3 + 1] = c.g * jitter;
        colors[(f + v) * 3 + 2] = c.b * jitter;
      }
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  // Material: when the hand-painted tiles are loaded, blend them across the
  // surface by slope + height in the shader (keeps three's lighting, shadows,
  // fog). Otherwise fall back to the faceted vertex-color look.
  let terrainMat;
  if (terrainTexturesReady()) {
    terrainMat = buildTexturedTerrainMat(mapId, s, cfg, map);
  } else {
    terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  }
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.matrixAutoUpdate = false;
  terrain.receiveShadow = true;
  group.add(terrain);
  colliders.push(terrain);

  // Editor support: after mutating `offsets`, re-derive heights, colors,
  // and normals for every terrain face touching the given world-space box.
  function updateTerrainRegion(minX, minZ, maxX, maxZ) {
    const pos = terrainGeo.attributes.position;
    const col = terrainGeo.attributes.color;
    const nor = terrainGeo.attributes.normal;
    for (let f = 0; f < pos.count; f += 3) {
      let touch = false;
      for (let v = 0; v < 3 && !touch; v++) {
        const x = pos.getX(f + v), z = pos.getZ(f + v);
        touch = x >= minX && x <= maxX && z >= minZ && z <= maxZ;
      }
      if (!touch) continue;
      for (let v = 0; v < 3; v++) {
        pos.setY(f + v, getHeight(pos.getX(f + v), pos.getZ(f + v)));
      }
      const y = (pos.getY(f) + pos.getY(f + 1) + pos.getY(f + 2)) / 3;
      paint(y / s);
      const j = faceJitter[f / 3];
      for (let v = 0; v < 3; v++) col.setXYZ(f + v, c.r * j, c.g * j, c.b * j);
      for (let v = 0; v < 3; v++) {
        const n = surfaceNormal(pos.getX(f + v), pos.getZ(f + v));
        nor.setXYZ(f + v, n.x, n.y, n.z);
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    nor.needsUpdate = true;
    terrainGeo.computeBoundingSphere();
  }

  // --- Gradient sky dome (horizon glow → sky) ---
  {
    const skyGeo = new THREE.SphereGeometry(1200, 24, 12);
    const top = new THREE.Color(cfg.skyTop), horizon = new THREE.Color(cfg.skyHorizon);
    const pos = skyGeo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const cc = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const t = THREE.MathUtils.clamp((pos.getY(i) / 1200) * 1.7, 0, 1);
      cc.copy(horizon).lerp(top, t);
      cols[i * 3] = cc.r; cols[i * 3 + 1] = cc.g; cols[i * 3 + 2] = cc.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const dome = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false,
    }));
    dome.renderOrder = -1;
    group.add(dome);
  }

  // --- Water / channel floor ---
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(400 * s, 660 * s).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: cfg.waterColor, transparent: true, opacity: 0.9 })
  );
  water.position.set(0, map.waterY, 0);
  water.updateMatrix();
  water.matrixAutoUpdate = false;
  group.add(water); // visual only — sits below every sightline

  // ---------------- Props (builders live in props-catalog.js) ----------------
  // penetrable props (trees) block sightlines but NOT bullets.
  // decor props are visual only — no colliders, no LOS impact (keep them small).
  const _box = new THREE.Box3();
  // rot: authored levels pin the Y rotation; the legacy scatter passes nothing
  // and keeps consuming rand() here (call order is load-bearing).
  function addProp(mesh, x, z, blockRadius, penetrable = false, decor = false, rot = null) {
    mesh.position.set(x, getHeight(x, z), z);
    mesh.rotation.y = rot == null ? rand() * Math.PI * 2 : rot;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    mesh.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (!decor) {
          o.userData.penetrable = penetrable;
          colliders.push(o);
          propColliders.push(o);
        }
      }
    });
    if (!decor && blockRadius > 0) {
      // top of the prop = a standable surface (trees excluded — you climb
      // crates, not canopies)
      let top = -Infinity;
      if (!penetrable) {
        _box.setFromObject(mesh);
        top = _box.max.y;
      }
      circles.push({ x, z, r: blockRadius, top });
    }
  }
  // ---------------- Scatter per map ----------------
  function scatterSide(sideSign) {
    const pz = () => (rand() * 2 - 1) * (map.hideDepth + 15);
    const upperX = () => sideSign * (map.hideMinX + 4 + rand() * (map.hideMaxX - map.hideMinX - 8));
    const slopeX = () => sideSign * (16 + rand() * Math.max(8, map.hideMinX - 22));

    if (mapId === 'foundry') {
      for (let i = 0; i < 24; i++) addProp(makeContainer(rand), upperX(), pz(), 3.2);
      for (let i = 0; i < 5; i++) { const { g, r } = makeWarehouse(rand); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 4; i++) { const { g, r } = makeTank(rand); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 2; i++) addProp(makeSmokestack(rand), upperX(), pz(), 1.5);
      for (let i = 0; i < 13; i++) addProp(makeCrates(rand), upperX(), pz(), 1.4);
      for (let i = 0; i < 7; i++) addProp(makePipes(rand), upperX(), pz(), 1.2);
      for (let i = 0; i < 6; i++) addProp(makeDeadTree(rand), upperX(), pz(), 0.5, true);
      for (let i = 0; i < 14; i++) addProp(makeBarrel(rand), upperX(), pz(), 0.5);
      for (let i = 0; i < 10; i++) addProp(makePallet(rand), upperX(), pz(), 0.8);
      for (let i = 0; i < 4; i++) addProp(makeSpool(rand), upperX(), pz(), 0.8);
      for (let i = 0; i < 8; i++) addProp(makeFence(rand), upperX(), pz(), 1.4);
      for (let i = 0; i < 12; i++) addProp(makeTuft(rand), upperX(), pz(), 0, false, true);
      for (let i = 0; i < 6; i++) addProp(makeContainer(rand), slopeX(), pz(), 3.2);
      for (let i = 0; i < 7; i++) addProp(makeCrates(rand), slopeX(), pz(), 1.4);
      for (let i = 0; i < 5; i++) addProp(makeBarrel(rand), slopeX(), pz(), 0.5);
      for (let i = 0; i < 4; i++) addProp(makeDeadTree(rand), slopeX(), pz(), 0.5, true);
    } else if (mapId === 'rooftops') {
      for (let i = 0; i < 15; i++) { const { g, r } = makeBuilding(rand); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 15; i++) addProp(makeCar(rand), upperX(), pz(), 1.6);
      for (let i = 0; i < 9; i++) { const { g, r } = makeRuin(rand); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 16; i++) addProp(makeCityTree(rand), upperX(), pz(), 0.6, true);
      for (let i = 0; i < 3; i++) addProp(makeShed(rand), upperX(), pz(), 1.8);
      for (let i = 0; i < 9; i++) addProp(makePlanter(rand), upperX(), pz(), 0.8);
      for (let i = 0; i < 7; i++) addProp(makeBench(rand), upperX(), pz(), 0.9);
      for (let i = 0; i < 8; i++) addProp(makeFence(rand), upperX(), pz(), 1.4);
      for (let i = 0; i < 5; i++) addProp(makeBarrel(rand), upperX(), pz(), 0.5);
      for (let i = 0; i < 18; i++) addProp(makeTuft(rand), upperX(), pz(), 0, false, true);
      for (let i = 0; i < 7; i++) addProp(makeCar(rand), slopeX(), pz(), 1.6);
      for (let i = 0; i < 8; i++) addProp(makeCityTree(rand), slopeX(), pz(), 0.6, true);
      for (let i = 0; i < 4; i++) { const { g, r } = makeRuin(rand); addProp(g, slopeX(), pz(), r); }
    } else if (mapId === 'quarry') {
      for (let i = 0; i < 9; i++) { const { g, r } = makePlatform(rand); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 11; i++) { const { g, r } = makeOrePile(rand); addProp(g, upperX(), pz(), r * 0.9); }
      for (let i = 0; i < 9; i++) addProp(makeTimberStack(rand), upperX(), pz(), 1.8);
      for (let i = 0; i < 4; i++) addProp(makeShed(rand), upperX(), pz(), 1.8);
      for (let i = 0; i < 15; i++) { const { g, r } = makeRock(rand); addProp(g, upperX(), pz(), r * 0.9); }
      for (let i = 0; i < 9; i++) addProp(makePine(rand), upperX(), pz(), 1.0, true);
      for (let i = 0; i < 9; i++) addProp(makeBarrel(rand), upperX(), pz(), 0.5);
      for (let i = 0; i < 5; i++) addProp(makeSpool(rand), upperX(), pz(), 0.8);
      for (let i = 0; i < 6; i++) addProp(makePallet(rand), upperX(), pz(), 0.8);
      for (let i = 0; i < 5; i++) addProp(makeHay(rand), upperX(), pz(), 0.8);
      for (let i = 0; i < 14; i++) addProp(makePebble(rand), upperX(), pz(), 0, false, true);
      for (let i = 0; i < 9; i++) { const { g, r } = makeRock(rand); addProp(g, slopeX(), pz(), r * 0.9); }
      for (let i = 0; i < 4; i++) { const { g, r } = makeOrePile(rand); addProp(g, slopeX(), pz(), r * 0.9); }
      for (let i = 0; i < 3; i++) { const { g, r } = makePlatform(rand); addProp(g, slopeX(), pz(), r); }
    } else { // canyon
      for (let i = 0; i < 48; i++) addProp(makePine(rand), upperX(), pz(), 1.0, true);
      for (let i = 0; i < 24; i++) { const { g, r } = makeRock(rand); addProp(g, upperX(), pz(), r * 0.9); }
      for (let i = 0; i < 9; i++) { const { g, r } = makeRuin(rand); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 6; i++) addProp(makeDeadTree(rand), upperX(), pz(), 0.5, true);
      for (let i = 0; i < 6; i++) addProp(makeHay(rand), upperX(), pz(), 0.8);
      for (let i = 0; i < 5; i++) addProp(makeFence(rand), upperX(), pz(), 1.4);
      for (let i = 0; i < 30; i++) addProp(makeTuft(rand), upperX(), pz(), 0, false, true);
      for (let i = 0; i < 12; i++) addProp(makePebble(rand), upperX(), pz(), 0, false, true);
      for (let i = 0; i < 18; i++) addProp(makePine(rand), slopeX(), pz(), 1.0, true);
      for (let i = 0; i < 11; i++) { const { g, r } = makeRock(rand); addProp(g, slopeX(), pz(), r * 0.9); }
      for (let i = 0; i < 12; i++) addProp(makeTuft(rand), slopeX(), pz(), 0, false, true);
    }
  }
  if (level && Array.isArray(level.props)) {
    // Authored level: build exactly what the file lists, in file order.
    // Each prop's look is pinned by its own variant seed `v`, so editing one
    // prop never re-rolls the appearance of the others.
    for (let i = 0; i < level.props.length; i++) {
      const p = level.props[i];
      const entry = CATALOG[p.type];
      if (!entry) continue; // ignore unknown types from newer files
      const pr = mulberry32((p.v ?? ((i + 1) * 2654435761 ^ seed)) >>> 0);
      const made = entry.make(pr);
      const scale = p.scale > 0 ? p.scale : 1;
      if (scale !== 1) made.g.scale.setScalar(scale);
      const radius = entry.block(made.r || 0) * scale;
      addProp(made.g, p.x, p.z, radius, !!entry.penetrable, !!entry.decor, p.rot ?? pr() * Math.PI * 2);
    }
  } else {
    scatterSide(-1);
    scatterSide(1);

    // Flavor along the middle strip — never enough to hide behind.
    for (let i = 0; i < 8; i++) {
      const mx = (rand() * 2 - 1) * 20, mz = (rand() * 2 - 1) * (map.halfDepth - 20);
      if (mapId === 'foundry') addProp(makePipes(rand), mx, mz, 1.2);
      else if (mapId === 'rooftops') { if (i < 4) addProp(makeCar(rand), mx, mz, 1.6); }
      else { const { g, r } = makeRock(rand); addProp(g, mx, mz, r * 0.9); }
    }
  }

  // --- Exposure sampling: "can the enemy half see this spot at all?" ---
  const raycaster = new THREE.Raycaster();
  function samplePoints(sideSign) {
    const pts = [];
    for (const fx of [0.12, 0.35, 0.6, 0.85]) {
      for (const fz of [-0.8, -0.4, 0, 0.4, 0.8]) {
        const x = sideSign * (map.hideMinX + fx * (map.hideMaxX - map.hideMinX));
        const z = fz * map.hideDepth;
        pts.push(new THREE.Vector3(x, getHeight(x, z) + 1.8, z));
      }
    }
    return pts;
  }
  const samples = { '-1': samplePoints(-1), '1': samplePoints(1) };

  const _dir = new THREE.Vector3();
  function losClear(from, to) {
    _dir.subVectors(to, from);
    const dist = _dir.length();
    if (dist < 2) return true;
    // Terrain occlusion: march the analytic height field (cheap).
    const steps = Math.ceil(dist / 4);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = from.x + _dir.x * t;
      const y = from.y + _dir.y * t;
      const z = from.z + _dir.z * t;
      if (getHeight(x, z) > y) return false;
    }
    // Prop occlusion: raycast against props only.
    raycaster.set(from, _dir.clone().normalize());
    raycaster.far = dist - 1.2;
    return raycaster.intersectObjects(propColliders, false).length === 0;
  }

  function exposureCount(pos, enemySideSign, headHeight = 1.15) {
    const eyes = samples[String(enemySideSign)];
    const head = new THREE.Vector3(pos.x, pos.y + headHeight, pos.z);
    const chest = new THREE.Vector3(pos.x, pos.y + headHeight * 0.55, pos.z);
    let count = 0;
    for (const eye of eyes) {
      if (losClear(eye, head) || losClear(eye, chest)) count++;
    }
    return count;
  }

  function randomPointOnSide(sideSign, rnd = Math.random) {
    const x = sideSign * (map.hideMinX + 10 + rnd() * (map.hideMaxX - map.hideMinX - 20));
    const z = (rnd() * 2 - 1) * (map.hideDepth - 10);
    const p = new THREE.Vector3(x, getHeight(x, z), z);
    // Never return a point inside a prop — the bot (and spawns) sit exactly
    // where they're placed, so shove the point clear of walls/buildings first.
    resolveCollisions(p, 0.7, p.y);
    resolveCollisions(p, 0.7, p.y); // second pass in case the push landed in a neighbor
    p.y = getHeight(p.x, p.z);
    return p;
  }

  // Player spawn for the hide phase. Authored levels may pin spawn points
  // per side (A = negative x, B = positive x); otherwise fall back to the
  // stock random pick. Authored points are clamped into the hide zone and
  // shoved out of props, same as random ones.
  function spawnPointOnSide(sideSign, rnd = Math.random) {
    const list = level && level.spawns && (sideSign < 0 ? level.spawns.A : level.spawns.B);
    if (list && list.length) {
      const sp = list[(rnd() * list.length) | 0];
      const x = sideSign * THREE.MathUtils.clamp(Math.abs(sp.x), map.hideMinX + 2, map.hideMaxX - 2);
      const z = THREE.MathUtils.clamp(sp.z, -map.hideDepth + 2, map.hideDepth - 2);
      const p = new THREE.Vector3(x, getHeight(x, z), z);
      resolveCollisions(p, 0.7, p.y);
      resolveCollisions(p, 0.7, p.y);
      p.y = getHeight(p.x, p.z);
      return p;
    }
    return randomPointOnSide(sideSign, rnd);
  }

  // Push out of prop sides — but only when the prop's top is above step height,
  // so you can walk (or land) on anything at or below your feet.
  function resolveCollisions(p, radius = 0.6, feetY = -Infinity) {
    for (const cc of circles) {
      if (cc.top !== -Infinity && cc.top <= feetY + 0.6) continue; // walkable from here
      const dx = p.x - cc.x, dz = p.z - cc.z;
      const d2 = dx * dx + dz * dz;
      const min = cc.r + radius;
      if (d2 < min * min && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        p.x = cc.x + (dx / d) * min;
        p.z = cc.z + (dz / d) * min;
      }
    }
  }

  // Highest surface underfoot at (x, z) that is reachable from feetY —
  // terrain, or the top of any prop you're over and at/below step height.
  function supportHeight(x, z, feetY) {
    let ground = getHeight(x, z);
    for (const cc of circles) {
      if (cc.top === -Infinity || cc.top <= ground) continue;
      if (cc.top > feetY + 0.6) continue;
      const dx = x - cc.x, dz = z - cc.z;
      if (dx * dx + dz * dz < cc.r * cc.r) ground = cc.top;
    }
    return ground;
  }

  return {
    group, getHeight, colliders, circles, exposureCount, losClear,
    randomPointOnSide, spawnPointOnSide, resolveCollisions, supportHeight,
    sky: cfg.skyHorizon, fogFar: cfg.fogFar,
    map, // per-world arena geometry — read this, not the MAP constants
    // Extras for the map editor: it re-registers authored props through
    // addProp, sculpts `offsets` (then calls updateTerrainRegion), and
    // needs the raw collections + sample eyes to visualize exposure.
    propColliders, addProp, samples, cfg, terrain,
    offsets, offGrid, offsetAt, baseHeight, updateTerrainRegion,
  };
}
