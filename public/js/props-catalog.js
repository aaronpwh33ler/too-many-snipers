// The prop catalog: every placeable object in the game, as small factory
// functions of a PRNG. Each placed prop carries its own variant seed, so both
// multiplayer peers (and the editor) build the same object from the same file.
// A builder's leading draws set its size; add new cosmetic draws at the end or
// saved maps will change shape.

import * as THREE from 'three';
import { mulberry32 } from './rng.js';
import { surf, box, part, boxGeo, gableGeo, shrubGeo, softFoliage, sprigTex, rockDetail, ENV } from './prop-kit.js';
import { LOW } from './quality.js';
import { getRockPaint, ROCK_MASK, terrainTexturesReady } from './terrain-textures.js';
import { GLTFLoader } from '../lib/GLTFLoader.js';

// ---------------- Real prop models (Meshy GLBs in /assets/props) ----------------
// When a model is loaded, its builder returns a scaled clone instead of the
// procedural placeholder. IMPORTANT: each builder draws the exact same rand()
// sequence on both paths — multiplayer determinism depends on the call order.
const MODEL_KEYS = ['deadTree', 'rock', 'rockCluster', 'crates', 'barrel', 'platform'];
// Trees and logs built in Blender (tools/blender): leaf cards that share one
// painted sheet, each with an authored far version.
const NATURE_KEYS = ['pine', 'cityTree', 'log'];
let carMats = null;
let natureMat = null, natureTex = null;
export const natureTexture = () => natureTex;
const propModels = {}; // key -> normalized template (grounded at y=0, centered)
let propModelsPromise = null;

export function preloadPropModels() {
  if (!propModelsPromise) {
    const loader = new GLTFLoader();
    const nature = new THREE.TextureLoader().loadAsync(new URL('../assets/props/nature.webp', import.meta.url).href).then((t) => {
      t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; natureTex = t;
      natureMat = softFoliage(new THREE.MeshLambertMaterial({ color: LOW ? 0xb4bd96 : 0xffffff, map: t, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 }), 0.006);
      return Promise.all(NATURE_KEYS.map((key) => loader.loadAsync(new URL(`../assets/props/${key}.glb`, import.meta.url).href).then(({ scene }) => {
        const near = scene.getObjectByName('near').geometry, far = scene.getObjectByName('far').geometry;
        near.userData.cards = true; near.userData.far = far; near.computeBoundingBox();
        const wrap = new THREE.Group(); wrap.add(new THREE.Mesh(near, natureMat));
        wrap.userData.size = near.boundingBox.getSize(new THREE.Vector3());
        propModels[key] = wrap;
      })));
    }).catch((e) => console.warn('[props] nature models failed, using procedural:', e));
    const car = loader.loadAsync(new URL('../assets/props/car.glb', import.meta.url).href).then(({ scene }) => {
      const near = scene.getObjectByName('near'), src = near.material; near.geometry.userData.far = scene.getObjectByName('far').geometry;
      src.map.anisotropy = 8;
      // One sheet, any paint: its alpha marks bodywork, and only that takes the colour.
      carMats = CARS.map((color) => {
        const m = LOW ? new THREE.MeshLambertMaterial({ color, map: src.map }) : new THREE.MeshStandardMaterial({ color, map: src.map, roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap, roughness: 1, metalness: 1, envMapIntensity: 0.85 });
        m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'vec4 sheet = texture2D(map, vMapUv); diffuseColor = vec4(sheet.rgb * mix(vec3(1.), diffuseColor.rgb, saturate(sheet.a * 2. - 1.)), 1.);'); };
        m.customProgramCacheKey = () => 'car-paint'; return m;
      });
      const wrap = new THREE.Group(); near.geometry.computeBoundingBox(); wrap.add(new THREE.Mesh(near.geometry, src)); wrap.userData.size = near.geometry.boundingBox.getSize(new THREE.Vector3());
      propModels.car = wrap;
    }).catch((e) => console.warn('[props] car failed, using procedural:', e));
    propModelsPromise = Promise.all([nature, car, ...MODEL_KEYS.map((key) =>
      loader.loadAsync(new URL(`../assets/props/${key}.glb`, import.meta.url).href).then((gltf) => {
        const scene = gltf.scene;
        scene.updateMatrixWorld(true);
        scene.traverse((o) => {
          if (o.isMesh) {
            o.material.side = THREE.DoubleSide;
            o.material.transparent = false;
            o.material.opacity = 1;
            o.material.depthWrite = true;
            o.material.envMapIntensity = ENV;
            if (key === 'barrel') o.material.roughness = 0.45; // the only metal model
          }
        });
        const box = new THREE.Box3().setFromObject(scene);
        scene.position.x -= (box.min.x + box.max.x) / 2;
        scene.position.z -= (box.min.z + box.max.z) / 2;
        scene.position.y -= box.min.y; // ground at y = 0
        const wrap = new THREE.Group();
        wrap.add(scene);
        wrap.userData.size = box.getSize(new THREE.Vector3());
        propModels[key] = wrap;
      }).catch((e) => console.warn('[props] model failed, using procedural:', key, e))
    )]);
  }
  return propModelsPromise;
}

export function propModelsReady() {
  return Object.keys(propModels).length > 0;
}

// Scaled clone of a loaded model, or null → caller builds the procedural prop.
function modelInstance(key, { height = null, width = null } = {}) {
  const tpl = propModels[key];
  if (!tpl) return null;
  const inst = tpl.clone(true);
  const size = tpl.userData.size;
  let sc = 1;
  if (height) sc = height / (size.y || 1);
  else if (width) sc = width / (Math.max(size.x, size.z) || 1);
  inst.scale.setScalar(sc);
  return inst;
}

const lamb = (col) => new THREE.MeshLambertMaterial({ color: col, flatShading: true });
const trunkMat = lamb(0x5a4632);
const rockMat = lamb(0x7d7f78);
const woodMat = lamb(0x9a7444);
const darkWood = lamb(0x6e4f2c);
const pineColors = [0x39562e, 0x466b35, 0x2f4a28].map((col) => lamb(col));
const barrelColors = [0xc26a2e, 0x3a6ea8, 0x5d6b3a, 0x8a4438].map((col) => lamb(col));

export function makePine(rand) {
  // Draw the full random sequence first (identical on both paths).
  const h = 5 + rand() * 5;
  const matIdx = (rand() * pineColors.length) | 0;
  const tiers = 2 + ((rand() * 2) | 0);
  const tierJit = [];
  for (let t = 0; t < tiers; t++) tierJit.push(0.8 + rand() * 0.4);

  const inst = modelInstance('pine', { height: 1.6 + h * 0.55 * ((tiers - 1) / tiers) + h * 0.5 });
  if (inst) { const g = new THREE.Group(); g.add(inst); return g; }

  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.2, 5), trunkMat);
  trunk.position.y = 1.1;
  g.add(trunk);
  const mat = pineColors[matIdx];
  for (let t = 0; t < tiers; t++) {
    const frac = t / tiers;
    const cone = new THREE.Mesh(new THREE.ConeGeometry((2.6 - frac * 1.3) * tierJit[t], h * 0.5, 6), mat);
    cone.position.y = 1.6 + frac * h * 0.55;
    g.add(cone);
  }
  return g;
}

export function makeDeadTree(rand) {
  const h = 3.5 + rand() * 2.5;
  const lean = (rand() - 0.5) * 0.25;

  const inst = modelInstance('deadTree', { height: h });
  if (inst) { const g = new THREE.Group(); g.add(inst); return g; }

  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.4, h, 5), trunkMat);
  trunk.position.y = h / 2;
  trunk.rotation.z = lean;
  g.add(trunk);
  const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, h * 0.5, 4), trunkMat);
  branch.position.set(0.5, h * 0.65, 0);
  branch.rotation.z = -0.9;
  g.add(branch);
  return g;
}

export function makeCityTree(rand) {
  const blobR = 1.5 + rand() * 0.8;
  const colIdx = (rand() * 3) | 0;

  const inst = modelInstance('cityTree', { height: 3.1 + blobR });
  if (inst) { const g = new THREE.Group(); g.add(inst); return g; }

  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 2.4, 5), trunkMat);
  trunk.position.y = 1.2;
  g.add(trunk);
  const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(blobR, 0), pineColors[colIdx]);
  blob.position.y = 3.1;
  g.add(blob);
  return g;
}

export function makeRock(rand) {
  const r = 0.9 + rand() * 2.1;
  const squash = 0.55 + rand() * 0.5;

  // Variant picked from r (already deterministic): small rocks use the
  // cluster model, big ones the boulder.
  const inst = modelInstance(r < 1.6 ? 'rockCluster' : 'rock', { width: r * 2 });
  if (inst) { const g = new THREE.Group(); g.add(inst); return { g, r }; }

  const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), rockMat);
  rock.scale.y = squash;
  rock.position.y = r * 0.12;
  const g = new THREE.Group();
  g.add(rock);
  return { g, r };
}

export function makeRuin(rand) {
  const g = new THREE.Group();
  const len = 4 + rand() * 5, h = 1.5 + rand() * 1.1, m = surf(0xc9c0ae, 'stone');
  // Broken courses: the wall steps down toward its ends.
  const wing = rand() < 0.5, len2 = wing ? 2.5 + rand() * 3 : 0, h2 = wing ? 1.2 + rand() * 1.2 : 0;
  const n = Math.max(3, Math.round(len / 1.3)), w = len / n;
  for (let i = 0; i < n; i++) {
    const hh = h * (i === 0 || i === n - 1 ? 0.55 + rand() * 0.45 : 0.82 + rand() * 0.34);
    box(g, w + 0.02, hh, 0.6, m, -len / 2 + w * (i + 0.5), hh / 2, 0, 2.6);
  }
  if (wing) {
    const k = Math.max(2, Math.round(len2 / 1.3)), d = len2 / k;
    for (let i = 0; i < k; i++) { const hh = h2 * (1 - (i / k) * 0.55 * rand()); box(g, 0.6, hh, d + 0.02, m, len / 2 - 0.3, hh / 2, d * (i + 0.5), 2.6); }
  }
  for (let i = 0; i < 5; i++) {
    const s = 0.2 + rand() * 0.32, b = box(g, s * 1.5, s, s, m, (rand() - 0.5) * len, s * 0.4, 0.55 + rand() * 0.9, 2.6);
    b.rotation.set(rand() * 0.5, rand() * 3, rand() * 0.5);
  }
  return { g, r: len / 2 };
}

const CONTAINER = [0xb5432f, 0x2f648f, 0x55794a, 0xbd8b35, 0x8a6552];
export function makeContainer(rand) {
  const g = new THREE.Group(), dark = surf(0x33363a), steel = surf(0x8d9296, 'metal');
  const one = (y, ox, oz, col) => {
    const m = surf(col, 'corrugated'), edge = surf(new THREE.Color(col).multiplyScalar(0.62).getHex());
    box(g, 5.9, 2.4, 2.3, m, ox, y + 1.3, oz, 2.4);
    for (const sx of [-2.95, 2.95]) for (const sz of [-1.13, 1.13]) box(g, 0.14, 2.6, 0.16, edge, ox + sx, y + 1.3, oz + sz);
    for (const sy of [0.08, 2.52]) for (const sz of [-1.13, 1.13]) box(g, 6, 0.16, 0.16, edge, ox, y + sy, oz + sz);
    for (const sy of [0.08, 2.52]) for (const sx of [-2.95, 2.95]) box(g, 0.14, 0.16, 2.3, edge, ox + sx, y + sy, oz);
    for (const z of [-0.75, -0.3, 0.3, 0.75]) box(g, 0.05, 2.2, 0.05, steel, ox + 3, y + 1.3, oz + z);
    box(g, 0.03, 2.3, 0.03, dark, ox + 2.98, y + 1.3, oz);
  };
  const col = CONTAINER[(rand() * 5) | 0];
  one(0, 0, 0, col);
  if (rand() < 0.35) { const c2 = CONTAINER[(rand() * 5) | 0]; const ox = rand() * 0.6 - 0.3; one(2.6, ox, rand() * 0.4 - 0.2, c2); }
  return g;
}

// A window or door is a real frame around its pane, never sheets of paper on a
// wall: at 200 m the depth buffer can't tell apart faces a few cm from each
// other, and they flicker. Keep every visible layer 6 cm or more from the next.
// `face` is the wall's z, `s` the way it faces.
function opening(g, x, y, w, h, face, s, trim, fill, { bars = 0.12, tile = 0, sill = true, out = 0.2, inset = 0.08, cross = true } = {}) {
  const z = (d) => s * (face + d / 2 - 0.03), deep = (d) => d + 0.06;
  for (const k of [-1, 1]) box(g, bars, h + bars * 2, deep(out), trim, x + k * (w + bars) / 2, y, z(out));
  box(g, w, bars, deep(out), trim, x, y + (h + bars) / 2, z(out));
  if (sill) box(g, w, bars, deep(out), trim, x, y - (h + bars) / 2, z(out));
  box(g, w, h, deep(inset), fill, x, y, z(inset), tile);
  if (cross) box(g, 0.05, h, deep(inset + 0.07), trim, x, y, z(inset + 0.07));
}

export function makeWarehouse(rand) {
  const g = new THREE.Group();
  const w = 10 + rand() * 6, d = 8 + rand() * 5, h = 5 + rand() * 2.5;
  const wall = surf([0xa9b0ae, 0x9a8f7c, 0x7f949c, 0xa5745a][(rand() * 4) | 0], 'corrugated');
  const base = surf(0x9b958a, 'plain'), dark = surf(0x3b3f42), trim = surf(0xd8d3c6);
  box(g, w, h, d, wall, 0, h / 2, 0, 3.4);
  box(g, w + 0.16, 1, d + 0.16, base, 0, 0.5, 0, 4);
  part(g, gableGeo(w + 0.7, d * 0.17, d + 0.9, 3), surf(0x6f6a66, 'corrugated'), 0, h, 0);
  const doors = w > 12.5 ? [-w * 0.24, w * 0.24] : [0];
  for (const s of [-1, 1]) {
    for (const x of doors) {
      opening(g, x, 1.65, 3.1, 3.3, d / 2, s, trim, surf(0x66706f, 'corrugated'), { bars: 0.2, tile: 1.6, sill: false, cross: false, out: 0.24, inset: 0.15 });
      box(g, 3.8, 0.16, 1.3, dark, x, 3.85, s * (d / 2 + 0.6));
    }
    for (let x = -w / 2 + 1.6; x < w / 2 - 1; x += 2.6) box(g, 1.7, 0.7, 0.2, dark, x, h - 0.75, s * (d / 2 - 0.02));
  }
  for (let i = 0; i < 2; i++) { const vx = (i - 0.5) * w * 0.5; part(g, new THREE.CylinderGeometry(0.42, 0.42, 0.9, 10), trim, vx, h + d * 0.17, 0); part(g, new THREE.CylinderGeometry(0.1, 0.62, 0.35, 10), dark, vx, h + d * 0.17 + 0.6, 0); }
  return { g, r: Math.max(w, d) / 2 };
}

export function makeSmokestack(rand) {
  const g = new THREE.Group(), h = 16 + rand() * 8;
  part(g, new THREE.CylinderGeometry(0.9, 1.4, h, 14), surf(0xa8644c, 'stone'), 0, h / 2, 0);
  box(g, 3.6, 1.6, 3.6, surf(0xa39c90, 'plain'), 0, 0.8, 0, 3);
  for (const [f, c] of [[0.97, 0xd9d4c8], [0.86, 0xb5432f], [0.76, 0xd9d4c8]]) { const r = 1.4 - 0.5 * f + 0.05; part(g, new THREE.CylinderGeometry(r, r + 0.03, h * 0.09, 14), surf(c), 0, h * f, 0); }
  for (let y = 1.8; y < h - 1; y += 0.9) box(g, 0.5, 0.05, 0.05, surf(0x44484a), 0, y, 1.5 - (y / h) * 0.5);
  return g;
}

export function makeTank(rand) {
  const g = new THREE.Group(), r = 2 + rand() * 1.2, h = 3.5 + rand() * 2;
  const m = surf([0xc6ccc9, 0xd2c4a4, 0x9fb0b4][(rand() * 3) | 0], 'plain'), dark = surf(0x4d5356);
  part(g, new THREE.CylinderGeometry(r, r, h, 20), m, 0, h / 2, 0);
  part(g, new THREE.CylinderGeometry(r * 0.12, r * 1.02, r * 0.3, 20), m, 0, h + r * 0.15, 0);
  for (const y of [0.15, h * 0.5, h]) part(g, new THREE.CylinderGeometry(r + 0.06, r + 0.06, 0.12, 20), dark, 0, y, 0);
  for (const x of [-0.25, 0.25]) box(g, 0.06, h + 0.6, 0.06, dark, x, h / 2 + 0.3, r + 0.22);
  for (let y = 0.4; y < h; y += 0.45) box(g, 0.5, 0.05, 0.05, dark, 0, y, r + 0.22);
  part(g, new THREE.CylinderGeometry(0.16, 0.16, 1.6, 8), dark, r + 0.5, 0.55, 0, 0, 0, Math.PI / 2);
  return { g, r };
}

export function makeCrates(rand) {
  const g = new THREE.Group();
  const n = 2 + ((rand() * 3) | 0);
  for (let i = 0; i < n; i++) {
    const s = 1 + rand() * 0.5;
    const dark = rand() < 0.5;
    const x = rand() * 2 - 1;
    const z = rand() * 2 - 1;
    const y = i > 2 ? s : 0;
    const inst = modelInstance('crates', { width: s });
    if (inst) {
      inst.position.set(x, y, z);
      inst.rotation.y = dark ? 0.5 : 0; // reuse the material draw as a yaw variant
      g.add(inst);
    } else {
      const box = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), dark ? darkWood : woodMat);
      box.position.set(x, s / 2 + y, z);
      g.add(box);
    }
  }
  return g;
}

const PIPE = new THREE.CylinderGeometry(0.42, 0.42, 6, 14, 1, true), PIPE_IN = new THREE.CylinderGeometry(0.35, 0.35, 6, 14, 1, true);
const pipeIn = new THREE.MeshLambertMaterial({ color: 0x2a211c, side: THREE.BackSide });
export function makePipes(rand) {
  const g = new THREE.Group(), c = surf([0xa4704e, 0x8d9696, 0x9a5a40][(rand() * 3) | 0], 'plain');
  for (const [y, z] of [[0.42, -0.86], [0.42, 0], [0.42, 0.86], [1.15, -0.43], [1.15, 0.43]]) {
    part(g, PIPE, c, 0, y, z, 0, 0, Math.PI / 2); part(g, PIPE_IN, pipeIn, 0, y, z, 0, 0, Math.PI / 2);
  }
  for (const x of [-1.8, 1.8]) box(g, 0.2, 0.16, 3, surf(0x8a6a44, 'planks'), x, 0.06, 0, 1);
  return g;
}

const PAINT = [0xd9cbb0, 0xc98f6a, 0xb9c3bd, 0xd8b77a, 0xc7a694, 0xa9b6c2];
export function makeBuilding(rand) {
  const g = new THREE.Group();
  const w = 6 + rand() * 6, d = 6 + rand() * 6, h = 7 + rand() * 10;
  const m = surf(PAINT[(rand() * PAINT.length) | 0], 'facade'), trim = surf(0xe5dfd2, 'plain'), dark = surf(0x4a4d50);
  const floors = Math.max(2, Math.round(h / 3.2)), geo = boxGeo(w, h, d);
  // Whole bays and floors only, so windows never get sliced at a corner.
  const uv = geo.attributes.uv, bays = [d, d, w, w, w, w].map((v) => Math.max(1, Math.round(v / 3)) / 4), oy = (rand() * 4 | 0) / 4;
  for (let i = 0; i < 24; i++) { const f = i >> 2, top = f === 2 || f === 3; uv.setXY(i, top ? 0.01 : uv.getX(i) * bays[f], top ? 0.01 : oy + uv.getY(i) * floors / 4); }
  part(g, geo, m, 0, h / 2, 0);
  box(g, w + 0.2, 0.7, d + 0.2, surf(0xa59c8c, 'stone'), 0, 0.35, 0, 2.6);
  for (const [bw, bd, x, z] of [[w + 0.5, 0.32, 0, d / 2 + 0.1], [w + 0.5, 0.32, 0, -d / 2 - 0.1], [0.32, d + 0.5, w / 2 + 0.1, 0], [0.32, d + 0.5, -w / 2 - 0.1, 0]]) box(g, bw, 0.95, bd, trim, x, h + 0.25, z, 3);
  box(g, w - 0.2, 0.16, d - 0.2, surf(0x6d6860, 'plain'), 0, h + 0.02, 0, 4);
  for (const s of [-1, 1]) {
    opening(g, 0, 1.1, 1.1, 2.2, d / 2, s, trim, surf([0x5d3a2a, 0x2f4c58, 0x39513a][(rand() * 3) | 0], 'planks'), { bars: 0.2, tile: 1, sill: false, cross: false, out: 0.25, inset: 0.17 });
    box(g, 2.6, 0.12, 1.1, surf([0xb5432f, 0x3f6f6a, 0xc9a24a][(rand() * 3) | 0]), 0, 2.75, s * (d / 2 + 0.55)).rotation.x = s * 0.22;
    if (h > 9) for (let f = 1; f < floors; f += 2) { const bx = w * 0.27 * (f % 4 === 1 ? 1 : -1); box(g, 2, 0.14, 1, trim, bx, (f * h) / floors + 0.1, s * (d / 2 + 0.5)); box(g, 1.86, 0.75, 0.06, dark, bx, (f * h) / floors + 0.53, s * (d / 2 + 0.9)); }
  }
  box(g, 2.2, 2.2, 2.4, trim, (rand() - 0.5) * w * 0.4, h + 1.1, (rand() - 0.5) * d * 0.4, 3);
  part(g, new THREE.CylinderGeometry(0.75, 0.75, 1.5, 10), surf(0x8a6a4c, 'planks'), w * 0.28, h + 1.4, -d * 0.28);
  box(g, 1.2, 0.8, 0.9, dark, -w * 0.3, h + 0.5, d * 0.28);
  return { g, r: Math.max(w, d) / 2 };
}

export function makeHouse(rand) {
  const g = new THREE.Group(), w = 7 + rand() * 3, d = 5.6 + rand() * 1.4, h = rand() < 0.4 ? 3.1 : 5.6;
  const m = surf(PAINT[(rand() * PAINT.length) | 0], 'plain'), trim = surf(0xefe9dc), glass = surf(0x3a4d57, 'glass'), door = surf([0x6b3f2a, 0x2f5a5c, 0x7a2e26][(rand() * 3) | 0], 'planks');
  const rh = d * 0.36, roof = surf([0x9c4c36, 0x5f5a58, 0x7d5a42][(rand() * 3) | 0], 'shingle');
  box(g, w, h, d, m, 0, h / 2, 0, 5);
  box(g, w + 0.16, 0.6, d + 0.16, surf(0xa59c8c, 'stone'), 0, 0.3, 0, 2.6);
  part(g, gableGeo(w - 0.02, rh - 0.08, d - 0.02, 5), m, 0, h - 0.02, 0);
  part(g, gableGeo(w + 0.9, rh, d + 1, 2.4), roof, 0, h + 0.02, 0);
  box(g, 0.8, 1.9, 0.8, surf(0xa8644c, 'stone'), w * 0.3, h + rh * 0.8, d * 0.12, 1.6);
  for (const s of [-1, 1]) {
    for (let f = 0; f < (h > 4 ? 2 : 1); f++) for (const x of [-w * 0.31, 0, w * 0.31]) {
      if (f === 0 && x === 0) continue;
      const y = 1.55 + f * 2.6;
      opening(g, x, y, 1, 1.2, d / 2, s, trim, glass);
      for (const k of [-0.83, 0.83]) box(g, 0.36, 1.4, 0.2, door, x + k, y, s * (d / 2 + 0.01), 1);
    }
    opening(g, 0, 1.1, 0.95, 2, d / 2, s, trim, door, { tile: 1, sill: false, cross: false, out: 0.24, inset: 0.16 }); box(g, 1.6, 0.22, 0.9, surf(0xa39c90, 'plain'), 0, 0.11, s * (d / 2 + 0.5), 2);
  }
  return { g, r: Math.max(w, d) / 2 };
}

const CARS = [0xb1402f, 0x3d6a95, 0xc4c6c3, 0x4a5054, 0xb39a45, 0x5c7a5e];
const CAR_FRONT = Math.PI / 2;
const WHEEL = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 12).rotateZ(Math.PI / 2), HUB = new THREE.CylinderGeometry(0.17, 0.17, 0.26, 8).rotateZ(Math.PI / 2);
const cabin = (w, h, l, slopeF, slopeB) => {
  const b = new THREE.BoxGeometry(w, h, l), p = b.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * 0.84); p.setZ(i, p.getZ(i) + (p.getZ(i) < 0 ? slopeF : -slopeB)); }
  b.computeVertexNormals(); return b;
};
const CABIN = cabin(1.66, 0.62, 2.35, 0.62, 0.38), GLASS = cabin(1.69, 0.44, 2.28, 0.46, 0.28);
export function makeCar(rand) {
  const pick = (rand() * CARS.length) | 0, inst = modelInstance('car', { width: 4.6 });
  if (inst) { const g = new THREE.Group(); inst.children[0].material = carMats[pick]; inst.rotation.y = CAR_FRONT; g.add(inst); return g; }
  const g = new THREE.Group(), m = surf(CARS[pick], 'paint'), dark = surf(0x1f2326, 'rubber'), glass = surf(0x2d3d46, 'glass'), chrome = surf(0xb9bdbd, 'metal');
  box(g, 1.86, 0.52, 4.2, m, 0, 0.66, 0); box(g, 1.8, 0.16, 4.1, dark, 0, 0.38, 0);
  part(g, CABIN, m, 0, 1.21, 0.22); part(g, GLASS, glass, 0, 1.2, 0.22);
  for (const x of [-0.84, 0.84]) for (const z of [-1.32, 1.32]) { part(g, WHEEL, dark, x, 0.36, z); part(g, HUB, chrome, x, 0.36, z); }
  for (const z of [-2.13, 2.13]) { box(g, 1.8, 0.2, 0.14, chrome, 0, 0.5, z); for (const x of [-0.66, 0.66]) box(g, 0.34, 0.16, 0.08, surf(z < 0 ? 0xf3ecd2 : 0xa02a20, 'glass'), x, 0.76, z * 0.992); }
  return g;
}

export function makePlatform(rand) {
  const h = 2.2 + rand() * 1.8;
  const wDeck = 3.5 + rand() * 2;

  const inst = modelInstance('platform', { height: h + 1.1 });
  if (inst) { const g = new THREE.Group(); g.add(inst); return { g, r: wDeck / 2 }; }

  const g = new THREE.Group();
  for (const [px, pz] of [[-wDeck / 2 + 0.3, -1.2], [wDeck / 2 - 0.3, -1.2], [-wDeck / 2 + 0.3, 1.2], [wDeck / 2 - 0.3, 1.2]]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, h, 6), darkWood);
    post.position.set(px, h / 2, pz);
    g.add(post);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(wDeck, 0.25, 3), woodMat);
  deck.position.y = h;
  g.add(deck);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(wDeck, 0.12, 0.12), darkWood);
  rail.position.set(0, h + 0.9, -1.45);
  g.add(rail);
  return { g, r: wDeck / 2 };
}

export function makeOrePile(rand) {
  const g = new THREE.Group(), r = 1.8 + rand() * 1.6;
  const geo = new THREE.ConeGeometry(r, r * 0.9, 16, 5), p = geo.attributes.position, k = rand() * 50;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), f = 1 + 0.13 * Math.sin(a * 3 + k) + 0.08 * Math.sin(a * 7 + k * 2 + p.getY(i) * 3);
    p.setX(i, p.getX(i) * f); p.setZ(i, p.getZ(i) * f); if (p.getY(i) > r * 0.3) p.setY(i, r * 0.3 + (p.getY(i) - r * 0.3) * 0.6);
  }
  geo.computeVertexNormals();
  part(g, geo, surf([0xb08a5a, 0x8f7a62, 0xa39a8a][(rand() * 3) | 0], 'plain'), 0, r * 0.43, 0);
  return { g, r };
}

const LOG = new THREE.CylinderGeometry(0.25, 0.25, 4.5, 10);
export function makeTimberStack() {
  const g = new THREE.Group(), bark = surf(0x8a6646, 'planks');
  for (let row = 0; row < 4; row++) for (let i = 0; i < 5 - row; i++) part(g, LOG, bark, ((row * 7 + i * 3) % 5 - 2) * 0.06, 0.28 + row * 0.43, (i - (4 - row) / 2) * 0.5, 0, 0, Math.PI / 2);
  for (const x of [-1.5, 1.5]) for (const z of [-1.35, 1.35]) box(g, 0.12, 1.5, 0.12, darkWood, x, 0.75, z);
  return g;
}

export function makeShed(rand) {
  const g = new THREE.Group(), wall = surf([0x9a7a58, 0x7f8a78, 0x94604a][(rand() * 3) | 0], 'planks'), trim = surf(0xd8cfbc), dark = surf(0x33383a);
  box(g, 3.6, 2.4, 3, wall, 0, 1.2, 0, 1.8);
  part(g, gableGeo(3.56, 0.86, 2.96, 1.8), wall, 0, 2.38, 0); part(g, gableGeo(4.2, 0.95, 3.7, 2.4), surf(0x6b5f56, 'shingle'), 0, 2.42, 0);
  opening(g, -0.7, 0.93, 0.92, 1.85, 1.5, 1, trim, surf(0x5d4632, 'planks'), { bars: 0.1, tile: 1, sill: false, cross: false, out: 0.14, inset: 0.07 });
  for (const [x, s] of [[0.85, 1], [0, -1]]) opening(g, x, 1.4, 0.8, 0.7, 1.5, s, trim, dark, { bars: 0.09, out: 0.15 });
  return g;
}

export function makeBarrel(rand) {
  const colIdx = (rand() * barrelColors.length) | 0;

  const inst = modelInstance('barrel', { height: 1.05 });
  if (inst) {
    const g = new THREE.Group();
    inst.rotation.y = colIdx * 2.1; // reuse the color draw as a yaw variant
    g.add(inst);
    return g;
  }

  const g = new THREE.Group();
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.95, 9), barrelColors[colIdx]);
  b.position.y = 0.48;
  g.add(b);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.08, 9), surf(0x3a3d40));
  rim.position.y = 0.6;
  g.add(rim);
  return g;
}

export function makeHay() {
  const g = new THREE.Group(), m = surf(0xe0c468, 'planks');
  box(g, 1.4, 0.95, 0.95, m, 0, 0.48, 0, 0.8);
  for (const x of [-0.35, 0.35]) box(g, 0.05, 1.03, 1.03, surf(0x8a5f34), x, 0.48, 0);
  return g;
}

const DISC = new THREE.CylinderGeometry(0.75, 0.75, 0.12, 18), CORE = new THREE.CylinderGeometry(0.38, 0.38, 0.9, 12);
export function makeSpool() {
  const g = new THREE.Group(), w = surf(0xb48d5c, 'planks');
  part(g, DISC, w, 0, 0.08, 0); part(g, DISC, w, 0, 1, 0); part(g, CORE, surf(0x2c2f31), 0, 0.54, 0);
  return g;
}

export function makePallet(rand) {
  const g = new THREE.Group(), w = surf(0xb48d5c, 'planks'), loaded = rand() < 0.5;
  for (const z of [-0.62, -0.31, 0, 0.31, 0.62]) box(g, 1.5, 0.04, 0.22, w, 0, 0.16, z, 1);
  for (const x of [-0.66, 0, 0.66]) box(g, 0.12, 0.13, 1.5, w, x, 0.07, 0, 1);
  if (loaded) for (let y = 0; y < 3; y++) for (let i = 0; i < 2; i++) box(g, y % 2 ? 1.25 : 0.62, 0.28, y % 2 ? 0.62 : 1.25, surf(0xcfc3a8, 'plain'), y % 2 ? 0 : (i - 0.5) * 0.65, 0.33 + y * 0.29, y % 2 ? (i - 0.5) * 0.65 : 0, 1.5);
  return g;
}

export function makeFence() {
  const g = new THREE.Group(), w = surf(0x9c7d58, 'planks');
  for (const x of [-1.45, 0, 1.45]) box(g, 0.15, 1.25, 0.15, w, x, 0.6, 0, 1);
  for (const [y, t] of [[0.42, 0.02], [0.78, -0.015], [1.08, 0.01]]) box(g, 3.1, 0.13, 0.06, w, 0, y, 0.09, 1).rotation.z = t;
  return g;
}

const PLANT = shrubGeo(77, { lobes: 3, cards: 34, spread: 0.36, leaf: 0.24 });
export const leafMat = softFoliage(new THREE.MeshLambertMaterial({ color: LOW ? 0xc9d8a4 : 0xffffff, vertexColors: true, side: THREE.DoubleSide, map: sprigTex(), alphaTest: 0.5 }), 0.012);
export function makePlanter() {
  const g = new THREE.Group();
  box(g, 1.5, 0.55, 0.75, surf(0xb9b1a2, 'plain'), 0, 0.28, 0, 2); box(g, 1.6, 0.1, 0.85, surf(0xd0c9ba), 0, 0.55, 0);
  part(g, PLANT, leafMat, 0, 0.48, 0).scale.set(0.75, 0.62, 0.42);
  return g;
}

export function makeBench() {
  const g = new THREE.Group(), w = surf(0xa8794a, 'planks'), d = surf(0x3b4042);
  for (const z of [-0.17, 0, 0.17]) box(g, 1.8, 0.05, 0.14, w, 0, 0.48, z, 1);
  for (const y of [0.68, 0.86]) box(g, 1.8, 0.13, 0.05, w, 0, y, -0.27, 1);
  for (const x of [-0.72, 0.72]) { box(g, 0.07, 0.48, 0.46, d, x, 0.24, 0); box(g, 0.07, 0.5, 0.06, d, x, 0.7, -0.24); }
  return g;
}

const TUFT = shrubGeo(5, { lobes: 1, cards: 26, leaf: 0.5, hi: 0xc6d676 });
export function makeTuft(rand) { const g = new THREE.Group(); part(g, TUFT, leafMat).scale.setScalar(0.5 + rand() * 0.25); return g; }
export function makePebble(rand) {
  const r = 0.2 + rand() * 0.3, g = new THREE.Group(), inst = modelInstance('rockCluster', { width: r * 2.4 });
  if (inst) g.add(inst); else part(g, new THREE.IcosahedronGeometry(r, 0), rockMat);
  return g;
}

// --- wild cover ---
const SHRUBS = [11, 23, 37].map((s, i) => shrubGeo(s, { lobes: 4 + (i % 2), hi: [0xc0dc72, 0xd4dc7a, 0xa6cc6a][i] }));
const LEAN_SHRUB = new THREE.SphereGeometry(1, 8, 6);
export function makeBush(rand) {
  const g = new THREE.Group(), s = 1.05 + rand() * 0.75, i = (rand() * 3) | 0;
  part(g, SHRUBS[i], leafMat).scale.set(s, s * (0.85 + rand() * 0.25), s);
  // Leaf cards are full of holes; sightlines test this solid core instead.
  const proxy = new THREE.Group(); part(proxy, LEAN_SHRUB, leafMat, 0, 0.5 * s, 0).scale.set(1.02 * s, 0.66 * s, 1.02 * s);
  g.userData.proxy = proxy;
  return { g, r: s };
}
export function makeOutcrop(rand) {
  const g = new THREE.Group(), r = 2.6 + rand() * 2.2;
  for (const [f, x, z] of [[1, 0, 0], [0.62, r * 0.8, r * 0.3 * (rand() - 0.5)], [0.5, -r * 0.55, r * 0.62]]) {
    const inst = modelInstance('rock', { width: r * 2 * f }) || new THREE.Mesh(new THREE.IcosahedronGeometry(r * f, 1), rockMat);
    inst.position.set(x, -0.12 * r * f, z); inst.rotation.y = rand() * 6.28; inst.scale.y *= 0.95 + rand() * 0.5;
    g.add(inst);
  }
  return { g, r: r * 1.25 };
}
const TRUNK = new THREE.CylinderGeometry(0.3, 0.42, 5.4, 10), STUB = new THREE.CylinderGeometry(0.07, 0.12, 0.8, 6), STUMP = new THREE.CylinderGeometry(0.42, 0.6, 0.75, 10), RING = new THREE.CylinderGeometry(0.4, 0.4, 0.04, 10);
export function makeLog() {
  const inst = modelInstance('log'); if (inst) { const w = new THREE.Group(); w.add(inst); return w; }
  const g = new THREE.Group(), b = surf(0x7a5d43, 'planks');
  part(g, TRUNK, b, 0, 0.36, 0, 0, 0, Math.PI / 2 + 0.02); part(g, STUB, b, 0.9, 0.8, 0.1, 0.3, 0, -0.5); part(g, STUB, b, -1.2, 0.55, 0.4, 1.2, 0, 0.2);
  return g;
}
export function makeStump() { const g = new THREE.Group(); part(g, STUMP, surf(0x7a5d43, 'planks'), 0, 0.34, 0); part(g, RING, surf(0xd0aa74), 0, 0.72, 0); return g; }

// --- built cover ---
const JERSEY = (() => { const s = new THREE.Shape(); [[-0.34, 0], [0.34, 0], [0.32, 0.2], [0.13, 0.42], [0.1, 0.95], [-0.1, 0.95], [-0.13, 0.42], [-0.32, 0.2]].forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); return new THREE.ExtrudeGeometry(s, { depth: 2.8, bevelEnabled: false }).translate(0, 0, -1.4).rotateY(Math.PI / 2); })();
export function makeBarrier(rand) { const g = new THREE.Group(); part(g, JERSEY, surf(rand() < 0.75 ? 0xc3beb2 : 0xc98a3a)); return g; }
const BAG = new THREE.SphereGeometry(0.42, 8, 6).scale(1, 0.36, 0.6);
export function makeSandbags() {
  const g = new THREE.Group(), m = surf(0xb7a070, 'plain');
  for (let y = 0; y < 4; y++) for (let i = 0; i < 5 - (y > 2 ? 1 : 0); i++) { const a = -0.62 + (i + (y % 2) * 0.5) * 0.31; part(g, BAG, m, Math.sin(a) * 2.2, 0.14 + y * 0.25, 2 - Math.cos(a) * 2.2, 0, -a, 0); }
  return g;
}
const TIRE = new THREE.TorusGeometry(0.4, 0.17, 7, 14).rotateX(Math.PI / 2);
export function makeTires(rand) { const g = new THREE.Group(), m = surf(0x2b2d2e, 'rubber'); for (const [x, z, n] of [[0, 0, 4], [1.05, 0.2, 2 + ((rand() * 2) | 0)], [0.4, 0.95, 2]]) for (let y = 0; y < n; y++) part(g, TIRE, m, x - 0.4 + (rand() - 0.5) * 0.12, 0.17 + y * 0.31, z - 0.3 + (rand() - 0.5) * 0.12); return g; }
const POST = new THREE.CylinderGeometry(0.07, 0.11, 5.4, 8), POLE = new THREE.CylinderGeometry(0.13, 0.19, 9, 8);
export function makeLamp() { const g = new THREE.Group(), d = surf(0x3a4244, 'metal'); part(g, POST, d, 0, 2.7, 0); box(g, 0.08, 0.08, 1.3, d, 0, 5.35, 0.6); box(g, 0.3, 0.14, 0.62, d, 0, 5.33, 1.2); box(g, 0.24, 0.05, 0.5, surf(0xffdca0, null, 7), 0, 5.24, 1.2); return g; }
export function makePole() { const g = new THREE.Group(), w = surf(0x7d6248, 'planks'); part(g, POLE, w, 0, 4.5, 0); for (const y of [8.4, 7.7]) { box(g, 2.2, 0.12, 0.14, w, 0, y, 0, 1); for (const x of [-0.95, -0.4, 0.4, 0.95]) box(g, 0.1, 0.18, 0.1, surf(0xcfd6d2), x, y + 0.14, 0); } return g; }
export function makeStoneBlock(rand) {
  const g = new THREE.Group(), w = 2.2 + rand() * 1.2, h = 1.5 + rand() * 0.9, d = 1.7 + rand() * 0.8, m = surf([0xdcc49a, 0xcdb48a, 0xe2d2b0][(rand() * 3) | 0], 'plain');
  box(g, w, h, d, m, 0, h / 2, 0, 3); if (rand() < 0.45) box(g, w * 0.8, h * 0.75, d * 0.85, m, (rand() - 0.5) * 0.5, h * 1.375, 0, 3).rotation.y = (rand() - 0.5) * 0.4;
  return g;
}
export function makeDigger(rand) {
  const g = new THREE.Group(), y = surf(0xd99a2b, 'paint'), d = surf(0x2c2f31, 'metal'), gl = surf(0x34454e, 'glass');
  for (const x of [-1.25, 1.25]) { box(g, 0.62, 0.85, 3.9, d, x, 0.45, 0); for (const z of [-1.4, -0.5, 0.5, 1.4]) part(g, HUB, surf(0x6a6f70), x, 0.42, z).scale.set(3.1, 1.6, 1.6); }
  box(g, 2.7, 1.1, 3.2, y, 0, 1.6, 0.4); box(g, 2.5, 0.8, 1.2, d, 0, 1.7, 1.95); box(g, 1.1, 1.5, 1.5, y, -0.75, 2.7, -0.45); box(g, 1.24, 0.9, 1.24, gl, -0.75, 2.85, -0.45); box(g, 0.9, 0.9, 1.64, gl, -0.75, 2.85, -0.45);
  const lift = 0.5 + rand() * 0.25;
  box(g, 0.42, 0.5, 4.2, y, 0.35, 3.1, -2.7).rotation.x = lift; box(g, 0.34, 2.6, 0.42, y, 0.35, 2.9, -4.7).rotation.x = 0.28; box(g, 1.1, 0.9, 0.9, d, 0.35, 1.35, -4.9);
  return g;
}

/**
 * make(rand) -> group | { g, r }.
 * block(r): movement radius for round props; `box: true` props use their own
 *   oriented footprint instead, so you can stand flush against a wall.
 * penetrable: blocks sight but not bullets. decor: visual only.
 * foot: clearance radius the map generator keeps around it.
 * align: tilts with the slope. sink: metres buried so edges never float.
 */
export const CATALOG = {
  pine: { make: makePine, block: () => 0.7, penetrable: true, foot: 1.9, sway: 0.004, sink: 0.15, label: 'Pine' },
  cityTree: { make: makeCityTree, block: () => 0.5, penetrable: true, foot: 2.1, sway: 0.004, sink: 0.1, label: 'Broadleaf tree' },
  deadTree: { make: makeDeadTree, block: () => 0.5, penetrable: true, foot: 1.4, sink: 0.1, label: 'Dead tree' },
  bush: { make: makeBush, block: () => 0, penetrable: true, foot: 1.1, sink: 0.12, label: 'Bush' },
  rock: { make: makeRock, block: (r) => r * 0.95, mesh: true, foot: 2, sink: 0.25, label: 'Boulder' },
  outcrop: { make: makeOutcrop, block: (r) => r, mesh: true, foot: 5, sink: 0.4, label: 'Rock outcrop' },
  ruin: { make: makeRuin, box: true, foot: 3.6, sink: 0.25, label: 'Ruin wall' },
  log: { make: makeLog, box: true, align: true, foot: 2.6, sink: 0.05, label: 'Fallen log' },
  stump: { make: makeStump, block: () => 0.5, foot: 0.8, sink: 0.05, label: 'Stump' },
  sandbags: { make: makeSandbags, box: true, align: true, foot: 1.8, sink: 0.03, label: 'Sandbags' },
  barrier: { make: makeBarrier, box: true, align: true, foot: 1.6, sink: 0.03, label: 'Concrete barrier' },
  container: { make: makeContainer, box: true, foot: 3.5, label: 'Container' },
  warehouse: { make: makeWarehouse, box: true, foot: 8.5, label: 'Warehouse' },
  building: { make: makeBuilding, box: true, foot: 6.6, label: 'Apartment block' },
  house: { make: makeHouse, box: true, foot: 5.4, label: 'House' },
  shed: { make: makeShed, box: true, foot: 2.6, label: 'Shed' },
  tank: { make: makeTank, block: (r) => r, foot: 3.3, label: 'Tank' },
  smokestack: { make: makeSmokestack, box: true, foot: 2.6, label: 'Smokestack' },
  platform: { make: makePlatform, box: true, deck: true, foot: 3, label: 'Lookout deck' },
  stoneBlock: { make: makeStoneBlock, box: true, foot: 2.5, sink: 0.1, label: 'Cut stone' },
  orePile: { make: makeOrePile, block: (r) => r, mesh: true, foot: 3, sink: 0.2, label: 'Spoil heap' },
  digger: { make: makeDigger, box: true, foot: 4.4, label: 'Excavator' },
  timberStack: { make: makeTimberStack, box: true, align: true, foot: 2.6, label: 'Timber' },
  crates: { make: makeCrates, box: true, foot: 1.8, label: 'Crates' },
  pipes: { make: makePipes, box: true, align: true, foot: 3.2, label: 'Pipes' },
  car: { make: makeCar, box: true, align: true, foot: 2.3, label: 'Car' },
  barrel: { make: makeBarrel, block: () => 0.45, foot: 0.7, label: 'Barrel' },
  tires: { make: makeTires, box: true, foot: 1.2, label: 'Tires' },
  spool: { make: makeSpool, block: () => 0.75, foot: 1, label: 'Spool' },
  pallet: { make: makePallet, box: true, align: true, foot: 1.2, label: 'Pallet' },
  hay: { make: makeHay, box: true, align: true, foot: 1, label: 'Hay bale' },
  fence: { make: makeFence, box: true, align: true, foot: 1.6, sink: 0.05, label: 'Fence' },
  planter: { make: makePlanter, box: true, foot: 1, label: 'Planter' },
  bench: { make: makeBench, box: true, foot: 1.1, label: 'Bench' },
  lamp: { make: makeLamp, block: () => 0.2, foot: 0.8, label: 'Street lamp' },
  pole: { make: makePole, block: () => 0.3, foot: 0.9, sink: 0.2, label: 'Utility pole' },
  tuft: { make: makeTuft, decor: true, foot: 0.5, label: 'Grass tuft' },
  pebble: { make: makePebble, decor: true, foot: 0.4, label: 'Pebble' },
};

/** Build one prop from its variant seed. Returns { g, r }. */
export function buildProp(type, seed) {
  const made = CATALOG[type].make(mulberry32(seed >>> 0));
  return made.isObject3D ? { g: made, r: 0 } : made;
}

// Boulders take the same painted rock as the cliffs; patched once.
export function paintRocks() {
  if (terrainTexturesReady()) for (const key of ['rock', 'rockCluster']) propModels[key]?.traverse((o) => {
    if (!o.isMesh || o.material.userData.painted) return;
    o.material.userData.painted = true;
    o.material.onBeforeCompile = (sh) => rockDetail(sh, getRockPaint(), ROCK_MASK);
    o.material.customProgramCacheKey = () => 'painted-rock';
    o.material.needsUpdate = true;
  });
}
