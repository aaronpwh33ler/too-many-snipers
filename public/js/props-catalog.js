// The prop catalog: every placeable object in the game, as small factory
// functions parameterized by a PRNG. Extracted from world.js so the map
// editor can build pixel-identical props from a pinned per-instance seed
// while the game's legacy scatter keeps feeding them its shared seeded
// stream (rand() call order inside each builder is unchanged — determinism
// across multiplayer peers depends on it).

import * as THREE from 'three';

const lamb = (col) => new THREE.MeshLambertMaterial({ color: col, flatShading: true });
const trunkMat = lamb(0x5a4632);
const rockMat = lamb(0x7d7f78);
const wallMat = lamb(0x8f8577);
const woodMat = lamb(0x9a7444);
const darkWood = lamb(0x6e4f2c);
const pineColors = [0x39562e, 0x466b35, 0x2f4a28].map((col) => lamb(col));
const containerColors = [0xa63c2e, 0x2e5d8a, 0x4e7042, 0x8a6a2e, 0x77574d].map((col) => lamb(col));
const buildingColors = [0x8d8478, 0x7a8288, 0x9a8d72, 0x6e6a66, 0x8a7d6e].map((col) => lamb(col));
const carColors = [0x9c3d32, 0x3d5e8a, 0x8f9295, 0x3f4245, 0x7d7440].map((col) => lamb(col));
const barrelColors = [0xc26a2e, 0x3a6ea8, 0x5d6b3a, 0x8a4438].map((col) => lamb(col));

export function makePine(rand) {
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

export function makeDeadTree(rand) {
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

export function makeCityTree(rand) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 2.4, 5), trunkMat);
  trunk.position.y = 1.2;
  g.add(trunk);
  const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5 + rand() * 0.8, 0), pineColors[(rand() * 3) | 0]);
  blob.position.y = 3.1;
  g.add(blob);
  return g;
}

export function makeRock(rand) {
  const r = 0.9 + rand() * 2.1;
  const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), rockMat);
  rock.scale.y = 0.55 + rand() * 0.5;
  rock.position.y = r * 0.12;
  const g = new THREE.Group();
  g.add(rock);
  return { g, r };
}

export function makeRuin(rand) {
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

export function makeContainer(rand) {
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

export function makeWarehouse(rand) {
  const g = new THREE.Group();
  const w = 10 + rand() * 6, d = 8 + rand() * 5, h = 5 + rand() * 2.5;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambCached(0x8d9091));
  body.position.y = h / 2;
  g.add(body);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, 1.2, d * 0.5), lambCached(0x6e7173));
  roof.position.y = h + 0.6;
  g.add(roof);
  return { g, r: Math.max(w, d) / 2 };
}

export function makeSmokestack(rand) {
  const g = new THREE.Group();
  const h = 16 + rand() * 8;
  const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.4, h, 8), lambCached(0x6e4438));
  stack.position.y = h / 2;
  g.add(stack);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1, 8), lambCached(0x4a2e26));
  band.position.y = h * 0.85;
  g.add(band);
  return g;
}

export function makeTank(rand) {
  const g = new THREE.Group();
  const r = 2 + rand() * 1.2, h = 3.5 + rand() * 2;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10), lambCached(0x9aa2a6));
  body.position.y = h / 2;
  g.add(body);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), lambCached(0x8a9296));
  dome.position.y = h;
  g.add(dome);
  return { g, r };
}

export function makeCrates(rand) {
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

export function makePipes(rand) {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 6, 8), lambCached(0x8a5a3c));
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(0, 0.4 + (i === 2 ? 0.7 : 0), i === 2 ? 0 : (i - 0.5) * 0.85);
    g.add(pipe);
  }
  return g;
}

export function makeBuilding(rand) {
  const g = new THREE.Group();
  const w = 6 + rand() * 6, d = 6 + rand() * 6, h = 7 + rand() * 10;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), buildingColors[(rand() * buildingColors.length) | 0]);
  body.position.y = h / 2;
  g.add(body);
  const ac = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1, 1.6), lambCached(0x5f6266));
  ac.position.set((rand() - 0.5) * w * 0.4, h + 0.5, (rand() - 0.5) * d * 0.4);
  g.add(ac);
  return { g, r: Math.max(w, d) / 2 };
}

export function makeCar(rand) {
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

export function makePlatform(rand) {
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

export function makeOrePile(rand) {
  const g = new THREE.Group();
  const r = 1.8 + rand() * 1.6;
  const pile = new THREE.Mesh(new THREE.ConeGeometry(r, r * 0.9, 7), lambCached(0x6b5a44));
  pile.position.y = r * 0.45;
  g.add(pile);
  return { g, r };
}

export function makeTimberStack(rand) {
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

export function makeShed(rand) {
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

export function makeBarrel(rand) {
  const g = new THREE.Group();
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.95, 9), barrelColors[(rand() * barrelColors.length) | 0]);
  b.position.y = 0.48;
  g.add(b);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.08, 9), lambCached(0x3a3d40));
  rim.position.y = 0.6;
  g.add(rim);
  return g;
}

export function makeHay(rand) {
  const g = new THREE.Group();
  const bale = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 0.95), lambCached(0xd9c26a));
  bale.position.y = 0.48;
  g.add(bale);
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 0.97), lambCached(0x8a6a2e));
  band.position.y = 0.55;
  g.add(band);
  return g;
}

export function makeSpool(rand) {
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

export function makePallet(rand) {
  const g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 1.5), woodMat);
  p.position.y = 0.12;
  g.add(p);
  if (rand() < 0.5) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.8, 0.9), lambCached(0xa88a5c));
    box.position.y = 0.6;
    g.add(box);
  }
  return g;
}

export function makeFence(rand) {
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

export function makePlanter(rand) {
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 0.7), lambCached(0x8a5a3c));
  box.position.y = 0.3;
  g.add(box);
  const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), pineColors[(rand() * 3) | 0]);
  bush.position.y = 0.85;
  g.add(bush);
  return g;
}

export function makeBench(rand) {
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

export function makeTuft(rand) {
  const g = new THREE.Group();
  const n = 2 + ((rand() * 2) | 0);
  for (let i = 0; i < n; i++) {
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.5 + rand() * 0.4, 4), pineColors[(rand() * 3) | 0]);
    blade.position.set(rand() * 0.5 - 0.25, 0.25, rand() * 0.5 - 0.25);
    g.add(blade);
  }
  return g;
}

export function makePebble(rand) {
  const r = 0.2 + rand() * 0.3;
  const p = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), rockMat);
  p.scale.y = 0.6;
  const g = new THREE.Group();
  g.add(p);
  return g;
}

// One-color materials that used to be created inline per world; cached so
// repeated builds (and the editor) don't allocate duplicates.
const _matCache = new Map();
function lambCached(col) {
  if (!_matCache.has(col)) _matCache.set(col, lamb(col));
  return _matCache.get(col);
}

/**
 * The authoritative list of level-file prop types.
 * make(rand) -> { g, r? }; block(r) -> movement-blocker radius used by
 * authored levels (mirrors the radii the stock scatter passes to addProp).
 * penetrable = blocks sightlines but not bullets (trees); decor = visual only.
 */
export const CATALOG = {
  pine:        { make: (r) => ({ g: makePine(r) }),        block: () => 1.0, penetrable: true, label: 'Pine' },
  deadTree:    { make: (r) => ({ g: makeDeadTree(r) }),    block: () => 0.5, penetrable: true, label: 'Dead tree' },
  cityTree:    { make: (r) => ({ g: makeCityTree(r) }),    block: () => 0.6, penetrable: true, label: 'City tree' },
  rock:        { make: makeRock,                           block: (r) => r * 0.9, label: 'Boulder' },
  ruin:        { make: makeRuin,                           block: (r) => r, label: 'Ruin wall' },
  container:   { make: (r) => ({ g: makeContainer(r) }),   block: () => 3.2, label: 'Container' },
  warehouse:   { make: makeWarehouse,                      block: (r) => r, label: 'Warehouse' },
  tank:        { make: makeTank,                           block: (r) => r, label: 'Tank' },
  smokestack:  { make: (r) => ({ g: makeSmokestack(r) }),  block: () => 1.5, label: 'Smokestack' },
  crates:      { make: (r) => ({ g: makeCrates(r) }),      block: () => 1.4, label: 'Crates' },
  pipes:       { make: (r) => ({ g: makePipes(r) }),       block: () => 1.2, label: 'Pipes' },
  building:    { make: makeBuilding,                       block: (r) => r, label: 'Building' },
  car:         { make: (r) => ({ g: makeCar(r) }),         block: () => 1.6, label: 'Car' },
  shed:        { make: (r) => ({ g: makeShed(r) }),        block: () => 1.8, label: 'Shed' },
  platform:    { make: makePlatform,                       block: (r) => r, label: 'Lookout deck' },
  orePile:     { make: makeOrePile,                        block: (r) => r * 0.9, label: 'Ore pile' },
  timberStack: { make: (r) => ({ g: makeTimberStack(r) }), block: () => 1.8, label: 'Timber' },
  barrel:      { make: (r) => ({ g: makeBarrel(r) }),      block: () => 0.5, label: 'Barrel' },
  hay:         { make: (r) => ({ g: makeHay(r) }),         block: () => 0.8, label: 'Hay bale' },
  spool:       { make: (r) => ({ g: makeSpool(r) }),       block: () => 0.8, label: 'Spool' },
  pallet:      { make: (r) => ({ g: makePallet(r) }),      block: () => 0.8, label: 'Pallet' },
  fence:       { make: (r) => ({ g: makeFence(r) }),       block: () => 1.4, label: 'Fence' },
  planter:     { make: (r) => ({ g: makePlanter(r) }),     block: () => 0.8, label: 'Planter' },
  bench:       { make: (r) => ({ g: makeBench(r) }),       block: () => 0.9, label: 'Bench' },
  tuft:        { make: (r) => ({ g: makeTuft(r) }),        block: () => 0, decor: true, label: 'Grass tuft' },
  pebble:      { make: (r) => ({ g: makePebble(r) }),      block: () => 0, decor: true, label: 'Pebble' },
};
