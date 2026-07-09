// Chameleon-style character: a smooth, faceless mannequin built from spheres
// and capsules, in selectable colors — plus a stable of low-poly bolt rifles.
// Characters face -Z at yaw 0 (camera convention). The rifle hangs on a pitch
// pivot so enemies visibly track their aim; `muzzle` anchors glints/tracers.

import * as THREE from 'three';

// Reference heights per pose, shared with game/bot logic.
export const POSE_HEIGHTS = {
  stand: { eye: 1.55, head: 1.62 },
  crouch: { eye: 1.05, head: 1.1 },
  prone: { eye: 0.45, head: 0.4 },
};

export const GUNS = [
  { id: 'ghillie', name: 'GHILLIE', desc: 'Wrapped in burlap. The original.', body: 0x8a7048, stock: 0x6e5a3c, scope: 0x4a4438, barrelLen: 0.7, suppressor: false },
  { id: 'woodland', name: 'WOODLAND', desc: 'Green-and-brown forest camo.', body: 0x4a5a38, stock: 0x3c4a30, scope: 0x2f3a26, barrelLen: 0.7, suppressor: false },
  { id: 'desert', name: 'DESERT', desc: 'Sand camo for open country.', body: 0xb09a6a, stock: 0x9a8558, scope: 0x7d6c48, barrelLen: 0.7, suppressor: false },
  { id: 'urban', name: 'URBAN', desc: 'Gray digital blocks.', body: 0x8a8d90, stock: 0x6e7174, scope: 0x54575a, barrelLen: 0.7, suppressor: false },
  { id: 'overcast', name: 'OVERCAST', desc: 'Deep gray-green for bad weather.', body: 0x4a5248, stock: 0x3a423a, scope: 0x2c332c, barrelLen: 0.7, suppressor: false },
  { id: 'arctic', name: 'ARCTIC', desc: 'Whiteout finish for snowline work.', body: 0xd8dde2, stock: 0xbfc7ce, scope: 0x8f979e, barrelLen: 0.7, suppressor: false },
  { id: 'nighthawk', name: 'NIGHTHAWK', desc: 'Matte black, teal trim.', body: 0x26282b, stock: 0x1b1d1f, scope: 0x17181a, barrelLen: 0.7, suppressor: false },
  { id: 'ironworks', name: 'IRONWORKS', desc: 'Ember orange over rusted steel.', body: 0x9c4a2e, stock: 0x6e3a26, scope: 0x4a4448, barrelLen: 0.7, suppressor: false },
  { id: 'cowboy', name: 'COWBOY', desc: 'Sun-bleached walnut and dust.', body: 0x8a6a3c, stock: 0x6b4527, scope: 0x3a3d40, barrelLen: 0.7, suppressor: false },
];

// Operative skins. ids match the character GLBs in /assets (and the rifles);
// skins without a delivered model yet render as the ghillie stand-in.
export const CHAR_COLORS = [
  { id: 'ghillie', name: 'GHILLIE', desc: 'Burlap-wrapped. The original.', color: 0x8a7d5a },
  { id: 'woodland', name: 'WOODLAND', desc: 'Boonie hat and forest blotches.', color: 0x4a5a38 },
  { id: 'desert', name: 'DESERT', desc: 'Tan kit, gaiter, ballistic shades.', color: 0xb09a6a },
  { id: 'urban', name: 'URBAN', desc: 'Gray blocks, backward cap.', color: 0x8a8d90 },
  { id: 'overcast', name: 'OVERCAST', desc: 'Watch cap and soot-gray kit.', color: 0x4a5248 },
  { id: 'arctic', name: 'ARCTIC', desc: 'Fur-trimmed parka, goggles up.', color: 0xd8dde2 },
  { id: 'nighthawk', name: 'NIGHTHAWK', desc: 'Matte black, teal trim.', color: 0x26282b },
  { id: 'ironworks', name: 'IRONWORKS', desc: 'Rust-orange work jacket.', color: 0x9c4a2e },
  { id: 'cowboy', name: 'COWBOY', desc: 'Duster, shemagh, and dust.', color: 0x8a6a3c },
];

export const gunById = (id) => GUNS.find((g) => g.id === id) || GUNS[0];
export const charById = (id) => CHAR_COLORS.find((c) => c.id === id) || CHAR_COLORS[0];

// Build a rifle pointing -Z, grip near the origin. Returns { group, muzzle }.
export function buildGun(id) {
  const cfg = gunById(id);
  const group = new THREE.Group();
  const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
  const bodyMat = mat(cfg.body), stockMat = mat(cfg.stock), scopeMat = mat(cfg.scope);

  const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); mesh.userData.lethal = true; group.add(mesh); return mesh; };

  add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.62), bodyMat), 0, 0, -0.16); // receiver
  add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.13, 0.34), stockMat), 0, -0.02, 0.32); // buttstock
  add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.09), stockMat), 0, -0.1, 0.12); // grip
  add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.14), bodyMat), 0, -0.09, -0.18); // magazine

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, cfg.barrelLen, 8), bodyMat);
  barrel.rotation.x = Math.PI / 2;
  add(barrel, 0, 0.01, -0.47 - cfg.barrelLen / 2);
  let tipZ = -0.47 - cfg.barrelLen;

  if (cfg.suppressor) {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.42, 8), stockMat);
    can.rotation.x = Math.PI / 2;
    add(can, 0, 0.01, tipZ - 0.19);
    tipZ -= 0.4;
  }

  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.3, 8), scopeMat);
  scope.rotation.x = Math.PI / 2;
  add(scope, 0, 0.1, -0.14);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, 0.03), scopeMat), 0, 0.06, -0.06); // scope rings
  add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, 0.03), scopeMat), 0, 0.06, -0.24);
  const bolt = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), scopeMat);
  add(bolt, 0.07, 0.02, 0.02); // bolt knob

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.01, tipZ - 0.05);
  group.add(muzzle);
  group.userData.muzzle = muzzle;
  return { group, muzzle };
}

// Build the mannequin in a pose, holding a gun. Returns { group, riflePivot, muzzle }.
export function buildSoldier(colorHex = 0xf0efe9, pose = 'crouch', gunId = 'shadow') {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: colorHex });

  const sphere = (r, x, y, z) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), mat);
    m.position.set(x, y, z);
    m.userData.lethal = true;
    group.add(m);
    return m;
  };
  const capsule = (r, len, x, y, z, rx = 0, rz = 0) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 12), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, 0, rz);
    m.userData.lethal = true;
    group.add(m);
    return m;
  };

  let riflePos;
  if (pose === 'stand') {
    capsule(0.13, 0.42, -0.14, 0.42, 0);            // legs
    capsule(0.13, 0.42, 0.14, 0.42, 0);
    capsule(0.25, 0.42, 0, 1.06, 0);                // torso
    sphere(0.23, 0, 1.6, -0.02);                    // head
    capsule(0.09, 0.34, -0.29, 1.2, -0.16, -1.1);   // arms reaching to the rifle
    capsule(0.09, 0.3, 0.28, 1.16, -0.1, -0.9);
    riflePos = new THREE.Vector3(0.05, 1.32, -0.16);
  } else if (pose === 'prone') {
    capsule(0.22, 0.42, 0, 0.2, 0.18, Math.PI / 2); // torso lying flat
    capsule(0.11, 0.44, -0.13, 0.13, 0.72, Math.PI / 2); // legs stretched back
    capsule(0.11, 0.44, 0.13, 0.13, 0.72, Math.PI / 2);
    sphere(0.2, 0, 0.34, -0.28);                    // head up, looking forward
    capsule(0.08, 0.36, -0.27, 0.15, -0.4, Math.PI / 2); // arms forward
    capsule(0.08, 0.36, 0.27, 0.15, -0.4, Math.PI / 2);
    riflePos = new THREE.Vector3(0.05, 0.32, -0.52);
  } else { // crouch
    sphere(0.18, -0.17, 0.2, 0.06);                 // folded haunches
    sphere(0.18, 0.17, 0.2, 0.06);
    const torso = capsule(0.24, 0.32, 0, 0.62, 0.02);
    torso.rotation.x = 0.28;
    sphere(0.22, 0, 1.04, -0.06);                   // head
    capsule(0.08, 0.3, -0.27, 0.72, -0.2, -1.2);    // arms
    capsule(0.08, 0.26, 0.26, 0.68, -0.12, -1.0);
    riflePos = new THREE.Vector3(0.05, 0.84, -0.14);
  }

  const riflePivot = new THREE.Group();
  riflePivot.position.copy(riflePos);
  group.add(riflePivot);

  const gun = buildGun(gunId);
  riflePivot.add(gun.group);

  group.traverse((o) => {
    o.userData.soldierRoot = group;
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });
  return { group, riflePivot, muzzle: gun.muzzle };
}
