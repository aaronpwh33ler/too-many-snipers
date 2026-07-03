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
  { id: 'shadow', name: 'SHADOW', desc: 'Matte-black tactical. The classic.', body: 0x26282b, stock: 0x1b1d1f, scope: 0x17181a, barrelLen: 0.7, suppressor: false },
  { id: 'longbow', name: 'LONGBOW', desc: 'Olive drab with a long can on the end.', body: 0x4a5240, stock: 0x3c4434, scope: 0x30362a, barrelLen: 0.42, suppressor: true },
  { id: 'dune', name: 'DUNE', desc: 'Desert chassis, coyote furniture.', body: 0x9a7f56, stock: 0x8a7048, scope: 0x6e5a3c, barrelLen: 0.72, suppressor: false },
  { id: 'timber', name: 'TIMBER', desc: 'Walnut and blued steel. Grandpa knew best.', body: 0x2a2d31, stock: 0x6b4527, scope: 0x2a2d31, barrelLen: 0.76, suppressor: false },
  { id: 'arctic', name: 'ARCTIC', desc: 'Whiteout finish for snowline work.', body: 0xd8dde2, stock: 0xbfc7ce, scope: 0x8f979e, barrelLen: 0.7, suppressor: false },
];

export const CHAR_COLORS = [
  { id: 'ghost', name: 'GHOST', desc: 'Classic blank. Sticks out — proudly.', color: 0xf0efe9 },
  { id: 'shade', name: 'SHADE', desc: 'Charcoal. Hard to read in the shadows.', color: 0x33343a },
  { id: 'moss', name: 'MOSS', desc: 'Olive. Practically part of the hillside.', color: 0x5d6b3a },
  { id: 'clay', name: 'CLAY', desc: 'Canyon-rock red. At home on bare slopes.', color: 0x9c5a3c },
  { id: 'sky', name: 'SKY', desc: 'Bright blue. A bold, findable choice.', color: 0x4f8fd6 },
  { id: 'sun', name: 'SUN', desc: 'Amber. Golden hour, all hours.', color: 0xd9a43b },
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
