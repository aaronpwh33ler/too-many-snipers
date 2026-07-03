// Low-poly prop factories. Every prop is a THREE.Group whose origin sits at
// ground level, so placing it is just group.position.y = terrain.heightAt(x, z).

import * as THREE from 'three';
import { hash2 } from './util.js';

export const PROP_TYPES = ['pine', 'tree', 'rock', 'crate', 'container', 'barrel', 'platform'];

// How many looks each type has; `variant` is stored in the map file.
export const VARIANT_COUNT = {
  pine: 3, tree: 3, rock: 4, crate: 1, container: 4, barrel: 3, platform: 1,
};

const mats = {}; // shared materials, keyed by hex+flags
function mat(hex, { rough = 0.9, flat = true } = {}) {
  const key = hex + (flat ? 'f' : '') + rough;
  if (!mats[key]) {
    mats[key] = new THREE.MeshStandardMaterial({
      color: hex, roughness: rough, metalness: 0, flatShading: flat,
    });
  }
  return mats[key];
}

function meshPart(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const PINE_GREENS = [0x2d6a34, 0x38804a, 0x24583a];
const TREE_GREENS = [0x4a8f3c, 0x62a344, 0x3f7c38];
const CONTAINER_COLORS = [0xb3402f, 0x2f6cb3, 0x3d8f4e, 0xc9812e];
const BARREL_COLORS = [0xb03a3a, 0x3a62b0, 0x6b7280];

const builders = {
  pine(v) {
    const g = new THREE.Group();
    const green = mat(PINE_GREENS[v % PINE_GREENS.length]);
    g.add(meshPart(new THREE.CylinderGeometry(0.28, 0.38, 1.6, 6), mat(0x6b4a2a), 0, 0.8, 0));
    g.add(meshPart(new THREE.ConeGeometry(2.0, 2.6, 7), green, 0, 2.5, 0));
    g.add(meshPart(new THREE.ConeGeometry(1.5, 2.2, 7), green, 0, 4.1, 0));
    g.add(meshPart(new THREE.ConeGeometry(1.0, 1.8, 7), green, 0, 5.5, 0));
    return g;
  },
  tree(v) {
    const g = new THREE.Group();
    g.add(meshPart(new THREE.CylinderGeometry(0.32, 0.45, 2.4, 6), mat(0x7a5230), 0, 1.2, 0));
    const canopy = meshPart(new THREE.IcosahedronGeometry(2.1, 0), mat(TREE_GREENS[v % TREE_GREENS.length]), 0, 3.6, 0);
    canopy.rotation.set(v * 0.7, v * 1.3, 0);
    g.add(canopy);
    return g;
  },
  rock(v) {
    const g = new THREE.Group();
    const geo = new THREE.IcosahedronGeometry(1.15, 0);
    // Deterministic lumpy deformation per variant.
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const s = 0.75 + hash2(i * 7 + v * 131, i * 13 + v * 37) * 0.55;
      pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) * s * 0.72, pos.getZ(i) * s);
    }
    geo.computeVertexNormals();
    g.add(meshPart(geo, mat(v % 2 ? 0x8a8d94 : 0x6f7278), 0, 0.62, 0));
    return g;
  },
  crate() {
    const g = new THREE.Group();
    g.add(meshPart(new THREE.BoxGeometry(1.6, 1.6, 1.6), mat(0xa8834f), 0, 0.8, 0));
    g.add(meshPart(new THREE.BoxGeometry(1.68, 0.18, 1.68), mat(0x81633a), 0, 0.8, 0));
    return g;
  },
  container(v) {
    const g = new THREE.Group();
    const body = mat(CONTAINER_COLORS[v % CONTAINER_COLORS.length]);
    g.add(meshPart(new THREE.BoxGeometry(2.5, 2.6, 6.1), body, 0, 1.3, 0));
    // Door end + roof ribs read as "shipping container" at a glance.
    g.add(meshPart(new THREE.BoxGeometry(2.3, 2.4, 0.16), mat(0x1f2430), 0, 1.3, 3.1));
    for (let i = -2; i <= 2; i++) {
      g.add(meshPart(new THREE.BoxGeometry(2.54, 0.1, 0.3), mat(0x1f2430, { rough: 0.8 }), 0, 2.62, i * 1.15));
    }
    return g;
  },
  barrel(v) {
    const g = new THREE.Group();
    const body = mat(BARREL_COLORS[v % BARREL_COLORS.length]);
    g.add(meshPart(new THREE.CylinderGeometry(0.62, 0.62, 1.5, 10), body, 0, 0.75, 0));
    g.add(meshPart(new THREE.CylinderGeometry(0.66, 0.66, 0.12, 10), mat(0x30343c), 0, 0.42, 0));
    g.add(meshPart(new THREE.CylinderGeometry(0.66, 0.66, 0.12, 10), mat(0x30343c), 0, 1.1, 0));
    return g;
  },
  platform() {
    const g = new THREE.Group();
    const wood = mat(0x96703f);
    const leg = new THREE.BoxGeometry(0.4, 3.0, 0.4);
    for (const [lx, lz] of [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]]) {
      g.add(meshPart(leg, mat(0x7a5a32), lx, 1.5, lz));
    }
    g.add(meshPart(new THREE.BoxGeometry(4.6, 0.3, 4.6), wood, 0, 3.15, 0));
    // Half-wall for cover on one edge.
    g.add(meshPart(new THREE.BoxGeometry(4.6, 1.0, 0.22), wood, 0, 3.8, -2.2));
    return g;
  },
};

/** Build a prop group. data: { type, variant } */
export function createProp(type, variant = 0) {
  const build = builders[type];
  if (!build) return null;
  const g = build(variant);
  g.userData.propType = type;
  g.userData.variant = variant;
  return g;
}

/** Red/blue spawn flag marker. Unlit + oversized so it reads at map scale. */
export function createSpawnFlag(side) {
  const color = side === 'red' ? 0xff2f48 : 0x2f6cff;
  const bright = new THREE.MeshBasicMaterial({ color });
  const g = new THREE.Group();
  g.add(meshPart(new THREE.CylinderGeometry(0.16, 0.22, 8.5, 6), mat(0xe8ecf4, { rough: 0.5 }), 0, 4.25, 0));
  const banner = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.8, 0.12), bright);
  banner.position.set(1.65, 7.4, 0);
  g.add(banner);
  const ring = new THREE.Mesh(
    new THREE.CylinderGeometry(3.4, 3.4, 0.5, 28, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
  );
  ring.position.y = 0.3;
  g.add(ring);
  g.userData.spawnSide = side;
  return g;
}
