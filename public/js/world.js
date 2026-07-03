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

export function buildWorld(seed, mapId = 'canyon') {
  const cfg = CFG[mapId] || CFG.canyon;
  const rand = mulberry32(seed);
  const { fbm } = makeNoise(rand);

  function getHeight(x, z) {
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
    return h + rim;
  }

  const group = new THREE.Group();
  const colliders = [];     // terrain + props — bullets test against these
  const propColliders = []; // props only — cheap sightline tests
  const circles = [];       // 2D movement blockers {x, z, r}

  // --- Terrain mesh with faceted per-face coloring ---
  const W = 680, D = 660;
  let terrainGeo = new THREE.PlaneGeometry(W, D, 132, 128);
  terrainGeo.rotateX(-Math.PI / 2);
  {
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      posAttr.setY(i, getHeight(posAttr.getX(i), posAttr.getZ(i)));
    }
  }
  terrainGeo = terrainGeo.toNonIndexed();
  terrainGeo.computeVertexNormals();
  {
    const posAttr = terrainGeo.attributes.position;
    const colors = new Float32Array(posAttr.count * 3);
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

    for (let f = 0; f < posAttr.count; f += 3) {
      const y = (posAttr.getY(f) + posAttr.getY(f + 1) + posAttr.getY(f + 2)) / 3;
      paint(y);
      const jitter = 0.94 + rand() * 0.12;
      for (let v = 0; v < 3; v++) {
        colors[(f + v) * 3] = c.r * jitter;
        colors[(f + v) * 3 + 1] = c.g * jitter;
        colors[(f + v) * 3 + 2] = c.b * jitter;
      }
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  const terrain = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
  );
  terrain.matrixAutoUpdate = false;
  terrain.receiveShadow = true;
  group.add(terrain);
  colliders.push(terrain);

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
    new THREE.PlaneGeometry(400, 660).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: cfg.waterColor, transparent: true, opacity: 0.9 })
  );
  water.position.set(0, cfg.waterY, 0);
  water.updateMatrix();
  water.matrixAutoUpdate = false;
  group.add(water); // visual only — sits below every sightline

  // ---------------- Prop builders ----------------
  const lamb = (col) => new THREE.MeshLambertMaterial({ color: col, flatShading: true });
  const trunkMat = lamb(0x5a4632);
  const rockMat = lamb(0x7d7f78);
  const wallMat = lamb(0x8f8577);
  const woodMat = lamb(0x9a7444);
  const darkWood = lamb(0x6e4f2c);
  const pineColors = [0x39562e, 0x466b35, 0x2f4a28].map((col) => lamb(col));

  // penetrable props (trees) block sightlines but NOT bullets.
  // decor props are visual only — no colliders, no LOS impact (keep them small).
  const _box = new THREE.Box3();
  function addProp(mesh, x, z, blockRadius, penetrable = false, decor = false) {
    mesh.position.set(x, getHeight(x, z), z);
    mesh.rotation.y = rand() * Math.PI * 2;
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

  function makePine() {
    const g = new THREE.Group();
    const h = 5 + rand() * 5;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.2, 5), trunkMat);
    trunk.position.y = 1.1;
    g.add(trunk);
    const mat = pineColors[(rand() * pineColors.length) | 0];
    const tiers = 2 + ((rand() * 2) | 0);
    for (let t = 0; t < tiers; t++) {
      const frac = t / tiers;
      const cone = new THREE.Mesh(new THREE.ConeGeometry((2.6 - frac * 1.3) * (0.8 + rand() * 0.4), h * 0.5, 6), mat);
      cone.position.y = 1.6 + frac * h * 0.55;
      g.add(cone);
    }
    return g;
  }

  function makeDeadTree() {
    const g = new THREE.Group();
    const h = 3.5 + rand() * 2.5;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.4, h, 5), trunkMat);
    trunk.position.y = h / 2;
    trunk.rotation.z = (rand() - 0.5) * 0.25;
    g.add(trunk);
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, h * 0.5, 4), trunkMat);
    branch.position.set(0.5, h * 0.65, 0);
    branch.rotation.z = -0.9;
    g.add(branch);
    return g;
  }

  function makeCityTree() {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 2.4, 5), trunkMat);
    trunk.position.y = 1.2;
    g.add(trunk);
    const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5 + rand() * 0.8, 0), pineColors[(rand() * 3) | 0]);
    blob.position.y = 3.1;
    g.add(blob);
    return g;
  }

  function makeRock() {
    const r = 0.9 + rand() * 2.1;
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), rockMat);
    rock.scale.y = 0.55 + rand() * 0.5;
    rock.position.y = r * 0.12;
    const g = new THREE.Group();
    g.add(rock);
    return { g, r };
  }

  function makeRuin() {
    const g = new THREE.Group();
    const len = 4 + rand() * 5;
    const h = 1.5 + rand() * 1.1;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.6), wallMat);
    wall.position.y = h / 2;
    g.add(wall);
    if (rand() < 0.5) {
      const len2 = 2.5 + rand() * 3;
      const h2 = 1.2 + rand() * 1.2;
      const wall2 = new THREE.Mesh(new THREE.BoxGeometry(0.6, h2, len2), wallMat);
      wall2.position.set(len / 2 - 0.3, h2 / 2, len2 / 2);
      g.add(wall2);
    }
    return { g, r: len / 2 };
  }

  // --- industrial ---
  const containerColors = [0xa63c2e, 0x2e5d8a, 0x4e7042, 0x8a6a2e, 0x77574d].map((col) => lamb(col));
  function makeContainer() {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 2.4), containerColors[(rand() * containerColors.length) | 0]);
    box.position.y = 1.3;
    g.add(box);
    if (rand() < 0.35) { // stacked pair
      const top = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 2.4), containerColors[(rand() * containerColors.length) | 0]);
      top.position.set(rand() * 0.6 - 0.3, 3.9, rand() * 0.4 - 0.2);
      g.add(top);
    }
    return g;
  }

  function makeWarehouse() {
    const g = new THREE.Group();
    const w = 10 + rand() * 6, d = 8 + rand() * 5, h = 5 + rand() * 2.5;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lamb(0x8d9091));
    body.position.y = h / 2;
    g.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, 1.2, d * 0.5), lamb(0x6e7173));
    roof.position.y = h + 0.6;
    g.add(roof);
    return { g, r: Math.max(w, d) / 2 };
  }

  function makeSmokestack() {
    const g = new THREE.Group();
    const h = 16 + rand() * 8;
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.4, h, 8), lamb(0x6e4438));
    stack.position.y = h / 2;
    g.add(stack);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1, 8), lamb(0x4a2e26));
    band.position.y = h * 0.85;
    g.add(band);
    return g;
  }

  function makeTank() {
    const g = new THREE.Group();
    const r = 2 + rand() * 1.2, h = 3.5 + rand() * 2;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10), lamb(0x9aa2a6));
    body.position.y = h / 2;
    g.add(body);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), lamb(0x8a9296));
    dome.position.y = h;
    g.add(dome);
    return { g, r };
  }

  function makeCrates() {
    const g = new THREE.Group();
    const n = 2 + ((rand() * 3) | 0);
    for (let i = 0; i < n; i++) {
      const s = 1 + rand() * 0.5;
      const box = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), rand() < 0.5 ? woodMat : darkWood);
      box.position.set(rand() * 2 - 1, s / 2 + (i > 2 ? s : 0), rand() * 2 - 1);
      g.add(box);
    }
    return g;
  }

  function makePipes() {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 6, 8), lamb(0x8a5a3c));
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(0, 0.4 + (i === 2 ? 0.7 : 0), i === 2 ? 0 : (i - 0.5) * 0.85);
      g.add(pipe);
    }
    return g;
  }

  // --- city ---
  const buildingColors = [0x8d8478, 0x7a8288, 0x9a8d72, 0x6e6a66, 0x8a7d6e].map((col) => lamb(col));
  function makeBuilding() {
    const g = new THREE.Group();
    const w = 6 + rand() * 6, d = 6 + rand() * 6, h = 7 + rand() * 10;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), buildingColors[(rand() * buildingColors.length) | 0]);
    body.position.y = h / 2;
    g.add(body);
    const ac = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1, 1.6), lamb(0x5f6266));
    ac.position.set((rand() - 0.5) * w * 0.4, h + 0.5, (rand() - 0.5) * d * 0.4);
    g.add(ac);
    return { g, r: Math.max(w, d) / 2 };
  }

  const carColors = [0x9c3d32, 0x3d5e8a, 0x8f9295, 0x3f4245, 0x7d7440].map((col) => lamb(col));
  function makeCar() {
    const g = new THREE.Group();
    const mat = carColors[(rand() * carColors.length) | 0];
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.65, 4.2), mat);
    body.position.y = 0.65;
    g.add(body);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 2.2), mat);
    cab.position.set(0, 1.2, 0.1);
    g.add(cab);
    return g;
  }

  // --- quarry ---
  function makePlatform() {
    const g = new THREE.Group();
    const h = 2.2 + rand() * 1.8;
    const wDeck = 3.5 + rand() * 2;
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

  function makeOrePile() {
    const g = new THREE.Group();
    const r = 1.8 + rand() * 1.6;
    const pile = new THREE.Mesh(new THREE.ConeGeometry(r, r * 0.9, 7), lamb(0x6b5a44));
    pile.position.y = r * 0.45;
    g.add(pile);
    return { g, r };
  }

  function makeTimberStack() {
    const g = new THREE.Group();
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 3 - row; i++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 4.5, 7), woodMat);
        log.rotation.z = Math.PI / 2;
        log.position.set(0, 0.25 + row * 0.42, (i - (2 - row) / 2) * 0.5);
        g.add(log);
      }
    }
    return g;
  }

  function makeShed() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.6, 3), darkWood);
    body.position.y = 1.3;
    g.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.2, 3.6), woodMat);
    roof.position.y = 2.8;
    roof.rotation.z = 0.12;
    g.add(roof);
    return g;
  }

  // --- small detail props (Rec Room-style dressing) ---
  const barrelColors = [0xc26a2e, 0x3a6ea8, 0x5d6b3a, 0x8a4438].map((col) => lamb(col));
  function makeBarrel() {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.95, 9), barrelColors[(rand() * barrelColors.length) | 0]);
    b.position.y = 0.48;
    g.add(b);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.08, 9), lamb(0x3a3d40));
    rim.position.y = 0.6;
    g.add(rim);
    return g;
  }

  function makeHay() {
    const g = new THREE.Group();
    const bale = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 0.95), lamb(0xd9c26a));
    bale.position.y = 0.48;
    g.add(bale);
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 0.97), lamb(0x8a6a2e));
    band.position.y = 0.55;
    g.add(band);
    return g;
  }

  function makeSpool() {
    const g = new THREE.Group();
    for (const y of [0.08, 1.0]) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.14, 12), woodMat);
      disc.position.y = y;
      g.add(disc);
    }
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.9, 9), darkWood);
    core.position.y = 0.54;
    g.add(core);
    return g;
  }

  function makePallet() {
    const g = new THREE.Group();
    const p = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 1.5), woodMat);
    p.position.y = 0.12;
    g.add(p);
    if (rand() < 0.5) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.8, 0.9), lamb(0xa88a5c));
      box.position.y = 0.6;
      g.add(box);
    }
    return g;
  }

  function makeFence() {
    const g = new THREE.Group();
    for (const px of [-1.4, 1.4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.2, 0.14), darkWood);
      post.position.set(px, 0.6, 0);
      g.add(post);
    }
    for (const py of [0.5, 0.95]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.12, 0.1), woodMat);
      rail.position.y = py;
      g.add(rail);
    }
    return g;
  }

  function makePlanter() {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 0.7), lamb(0x8a5a3c));
    box.position.y = 0.3;
    g.add(box);
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), pineColors[(rand() * 3) | 0]);
    bush.position.y = 0.85;
    g.add(bush);
    return g;
  }

  function makeBench() {
    const g = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 0.5), woodMat);
    seat.position.y = 0.5;
    g.add(seat);
    for (const px of [-0.7, 0.7]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.5), darkWood);
      leg.position.set(px, 0.25, 0);
      g.add(leg);
    }
    return g;
  }

  function makeTuft() {
    const g = new THREE.Group();
    const n = 2 + ((rand() * 2) | 0);
    for (let i = 0; i < n; i++) {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.5 + rand() * 0.4, 4), pineColors[(rand() * 3) | 0]);
      blade.position.set(rand() * 0.5 - 0.25, 0.25, rand() * 0.5 - 0.25);
      g.add(blade);
    }
    return g;
  }

  function makePebble() {
    const r = 0.2 + rand() * 0.3;
    const p = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), rockMat);
    p.scale.y = 0.6;
    const g = new THREE.Group();
    g.add(p);
    return g;
  }

  // ---------------- Scatter per map ----------------
  function scatterSide(sideSign) {
    const pz = () => (rand() * 2 - 1) * (MAP.hideDepth + 15);
    const upperX = () => sideSign * (MAP.hideMinX + 4 + rand() * (MAP.hideMaxX - MAP.hideMinX - 8));
    const slopeX = () => sideSign * (16 + rand() * Math.max(8, MAP.hideMinX - 22));

    if (mapId === 'foundry') {
      for (let i = 0; i < 24; i++) addProp(makeContainer(), upperX(), pz(), 3.2);
      for (let i = 0; i < 5; i++) { const { g, r } = makeWarehouse(); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 4; i++) { const { g, r } = makeTank(); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 2; i++) addProp(makeSmokestack(), upperX(), pz(), 1.5);
      for (let i = 0; i < 13; i++) addProp(makeCrates(), upperX(), pz(), 1.4);
      for (let i = 0; i < 7; i++) addProp(makePipes(), upperX(), pz(), 1.2);
      for (let i = 0; i < 6; i++) addProp(makeDeadTree(), upperX(), pz(), 0.5, true);
      for (let i = 0; i < 14; i++) addProp(makeBarrel(), upperX(), pz(), 0.5);
      for (let i = 0; i < 10; i++) addProp(makePallet(), upperX(), pz(), 0.8);
      for (let i = 0; i < 4; i++) addProp(makeSpool(), upperX(), pz(), 0.8);
      for (let i = 0; i < 8; i++) addProp(makeFence(), upperX(), pz(), 1.4);
      for (let i = 0; i < 12; i++) addProp(makeTuft(), upperX(), pz(), 0, false, true);
      for (let i = 0; i < 6; i++) addProp(makeContainer(), slopeX(), pz(), 3.2);
      for (let i = 0; i < 7; i++) addProp(makeCrates(), slopeX(), pz(), 1.4);
      for (let i = 0; i < 5; i++) addProp(makeBarrel(), slopeX(), pz(), 0.5);
      for (let i = 0; i < 4; i++) addProp(makeDeadTree(), slopeX(), pz(), 0.5, true);
    } else if (mapId === 'rooftops') {
      for (let i = 0; i < 15; i++) { const { g, r } = makeBuilding(); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 15; i++) addProp(makeCar(), upperX(), pz(), 1.6);
      for (let i = 0; i < 9; i++) { const { g, r } = makeRuin(); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 16; i++) addProp(makeCityTree(), upperX(), pz(), 0.6, true);
      for (let i = 0; i < 3; i++) addProp(makeShed(), upperX(), pz(), 1.8);
      for (let i = 0; i < 9; i++) addProp(makePlanter(), upperX(), pz(), 0.8);
      for (let i = 0; i < 7; i++) addProp(makeBench(), upperX(), pz(), 0.9);
      for (let i = 0; i < 8; i++) addProp(makeFence(), upperX(), pz(), 1.4);
      for (let i = 0; i < 5; i++) addProp(makeBarrel(), upperX(), pz(), 0.5);
      for (let i = 0; i < 18; i++) addProp(makeTuft(), upperX(), pz(), 0, false, true);
      for (let i = 0; i < 7; i++) addProp(makeCar(), slopeX(), pz(), 1.6);
      for (let i = 0; i < 8; i++) addProp(makeCityTree(), slopeX(), pz(), 0.6, true);
      for (let i = 0; i < 4; i++) { const { g, r } = makeRuin(); addProp(g, slopeX(), pz(), r); }
    } else if (mapId === 'quarry') {
      for (let i = 0; i < 9; i++) { const { g, r } = makePlatform(); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 11; i++) { const { g, r } = makeOrePile(); addProp(g, upperX(), pz(), r * 0.9); }
      for (let i = 0; i < 9; i++) addProp(makeTimberStack(), upperX(), pz(), 1.8);
      for (let i = 0; i < 4; i++) addProp(makeShed(), upperX(), pz(), 1.8);
      for (let i = 0; i < 15; i++) { const { g, r } = makeRock(); addProp(g, upperX(), pz(), r * 0.9); }
      for (let i = 0; i < 9; i++) addProp(makePine(), upperX(), pz(), 1.0, true);
      for (let i = 0; i < 9; i++) addProp(makeBarrel(), upperX(), pz(), 0.5);
      for (let i = 0; i < 5; i++) addProp(makeSpool(), upperX(), pz(), 0.8);
      for (let i = 0; i < 6; i++) addProp(makePallet(), upperX(), pz(), 0.8);
      for (let i = 0; i < 5; i++) addProp(makeHay(), upperX(), pz(), 0.8);
      for (let i = 0; i < 14; i++) addProp(makePebble(), upperX(), pz(), 0, false, true);
      for (let i = 0; i < 9; i++) { const { g, r } = makeRock(); addProp(g, slopeX(), pz(), r * 0.9); }
      for (let i = 0; i < 4; i++) { const { g, r } = makeOrePile(); addProp(g, slopeX(), pz(), r * 0.9); }
      for (let i = 0; i < 3; i++) { const { g, r } = makePlatform(); addProp(g, slopeX(), pz(), r); }
    } else { // canyon
      for (let i = 0; i < 48; i++) addProp(makePine(), upperX(), pz(), 1.0, true);
      for (let i = 0; i < 24; i++) { const { g, r } = makeRock(); addProp(g, upperX(), pz(), r * 0.9); }
      for (let i = 0; i < 9; i++) { const { g, r } = makeRuin(); addProp(g, upperX(), pz(), r); }
      for (let i = 0; i < 6; i++) addProp(makeDeadTree(), upperX(), pz(), 0.5, true);
      for (let i = 0; i < 6; i++) addProp(makeHay(), upperX(), pz(), 0.8);
      for (let i = 0; i < 5; i++) addProp(makeFence(), upperX(), pz(), 1.4);
      for (let i = 0; i < 30; i++) addProp(makeTuft(), upperX(), pz(), 0, false, true);
      for (let i = 0; i < 12; i++) addProp(makePebble(), upperX(), pz(), 0, false, true);
      for (let i = 0; i < 18; i++) addProp(makePine(), slopeX(), pz(), 1.0, true);
      for (let i = 0; i < 11; i++) { const { g, r } = makeRock(); addProp(g, slopeX(), pz(), r * 0.9); }
      for (let i = 0; i < 12; i++) addProp(makeTuft(), slopeX(), pz(), 0, false, true);
    }
  }
  scatterSide(-1);
  scatterSide(1);

  // Flavor along the middle strip — never enough to hide behind.
  for (let i = 0; i < 8; i++) {
    const mx = (rand() * 2 - 1) * 20, mz = (rand() * 2 - 1) * (MAP.halfDepth - 20);
    if (mapId === 'foundry') addProp(makePipes(), mx, mz, 1.2);
    else if (mapId === 'rooftops') { if (i < 4) addProp(makeCar(), mx, mz, 1.6); }
    else { const { g, r } = makeRock(); addProp(g, mx, mz, r * 0.9); }
  }

  // --- Exposure sampling: "can the enemy half see this spot at all?" ---
  const raycaster = new THREE.Raycaster();
  function samplePoints(sideSign) {
    const pts = [];
    for (const fx of [0.12, 0.35, 0.6, 0.85]) {
      for (const fz of [-0.8, -0.4, 0, 0.4, 0.8]) {
        const x = sideSign * (MAP.hideMinX + fx * (MAP.hideMaxX - MAP.hideMinX));
        const z = fz * MAP.hideDepth;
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
    const x = sideSign * (MAP.hideMinX + 10 + rnd() * (MAP.hideMaxX - MAP.hideMinX - 20));
    const z = (rnd() * 2 - 1) * (MAP.hideDepth - 10);
    const p = new THREE.Vector3(x, getHeight(x, z), z);
    // Never return a point inside a prop — the bot (and spawns) sit exactly
    // where they're placed, so shove the point clear of walls/buildings first.
    resolveCollisions(p, 0.7, p.y);
    resolveCollisions(p, 0.7, p.y); // second pass in case the push landed in a neighbor
    p.y = getHeight(p.x, p.z);
    return p;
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
    randomPointOnSide, resolveCollisions, supportHeight,
    sky: cfg.skyHorizon, fogFar: cfg.fogFar,
  };
}
