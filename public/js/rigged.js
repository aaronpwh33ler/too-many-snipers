// Rigged character pipeline: loads the Meshy/Mixamo ghillie GLB (one skeleton,
// nine animation clips) and hands out animated instances for the enemy model
// and the menu preview. Clips: {stand,crouch,prone} x {aim, fire, death}.

import * as THREE from 'three';
import { GLTFLoader } from '../lib/GLTFLoader.js';
import * as SkeletonUtils from '../lib/SkeletonUtils.js';
import { buildGun } from './soldier.js';
import { Hold } from './hold.js';

// Character GLBs available in /assets — add ids here as Aaron delivers them.
const CHARACTER_IDS = ['ghillie', 'arctic', 'cowboy', 'woodland', 'urban', 'overcast', 'desert', 'nighthawk', 'ironworks'];
const charAssets = {}; // id -> { gltf, normScale }
const charLoads = {};

const RIG_HEIGHT = 2.07;        // normalized character height (~15% over the old 1.8m)
const RIG_HEIGHT_REF = 1.8;     // height the gun grip was originally tuned against
const WEAPON_SCALE = RIG_HEIGHT / RIG_HEIGHT_REF; // keep rifles proportional to the character

// ---------------- Real rifle models (Meshy GLBs) ----------------
const GUN_MODEL_IDS = ['ghillie', 'woodland', 'desert', 'urban', 'overcast', 'arctic', 'nighthawk', 'ironworks', 'cowboy'];
const GUN_LENGTH = 1.25;   // meters, normalized
const GUN_FLIP = Math.PI;  // orient templates muzzle-toward--Z (Meshy exports face +Z)
const gunAssets = {};
const gunLoads = {};

// Models are 1-5 MB each, so only what is on screen gets fetched.
export function loadGun(id) {
  if (!GUN_MODEL_IDS.includes(id)) id = 'ghillie';
  return (gunLoads[id] ??= new GLTFLoader().loadAsync(`./assets/guns/sniper_${id}.glb`).then((g) => {
        g.scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(g.scene);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        // Template: centered at origin, barrel along Z, GUN_LENGTH long.
        const inner = new THREE.Group();
        g.scene.position.sub(center);
        inner.add(g.scene);
        if (size.x >= size.y && size.x >= size.z) inner.rotation.y = Math.PI / 2;
        else if (size.y >= size.x && size.y >= size.z) inner.rotation.x = Math.PI / 2;
        const len = Math.max(size.x, size.y, size.z);
        inner.scale.setScalar(GUN_LENGTH / len);
        inner.rotation.y += GUN_FLIP;
        inner.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.material.side = THREE.DoubleSide;
            o.material.transparent = false;
            o.material.opacity = 1;
            o.material.depthWrite = true;
            o.material.envMapIntensity = 0.5;
          }
        });
        inner.traverse((o) => { if (o.isMesh) {
          const m = o.material, painted = !!m.metalnessMap; // its own maps say what is steel and what is cloth
          m.roughness = painted ? 1 : 0.5; m.metalness = painted ? 1 : 0.15; // otherwise oiled steel, not chalk
          if (painted) m.envMapIntensity = 1.1; // bare metal is lit by what it reflects
          for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
        } });
        gunAssets[id] = inner;
      }).catch((e) => { delete gunLoads[id]; console.warn('[guns] failed to load', id, e); }));
}

export function gunsReady() {
  return Object.keys(gunAssets).length > 0;
}

// Normalized instance: centered origin, barrel toward -Z, muzzle anchor at the tip.
export function buildRealGun(id) {
  const tpl = gunAssets[id] || Object.values(gunAssets)[0];
  if (!tpl) return null;
  const group = new THREE.Group();
  group.add(tpl.clone(true));
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.065, -GUN_LENGTH / 2 - 0.03);
  group.add(muzzle);
  group.userData.muzzle = muzzle;
  return { group, muzzle };
}

export function loadCharacter(id) {
  if (!CHARACTER_IDS.includes(id)) id = 'ghillie';
  return (charLoads[id] ??= new GLTFLoader().loadAsync(`./assets/${id}.glb`).then((g) => {
        // Normalize to ~1.8m tall regardless of export units. precise=true makes
        // Box3 apply bone transforms, which is where Mixamo hides its cm scale.
        g.scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(g.scene, true);
        const h = box.max.y - box.min.y;
        // Render both faces — thin AI-generated shells (hoods, scarves) look
        // see-through from behind with backface culling. Also force materials
        // opaque: Meshy exports arrive flagged transparent + no depth write,
        // which makes the body render see-through at some rotation angles.
        g.scene.traverse((o) => {
          if (o.isMesh || o.isSkinnedMesh) {
            o.material.side = THREE.DoubleSide;
            o.material.transparent = false;
            o.material.opacity = 1;
            o.material.depthWrite = true;
            o.material.envMapIntensity = 0.5;
          }
        });
        charAssets[id] = { gltf: g, normScale: h > 0 ? RIG_HEIGHT / h : 1 };
      }).catch((e) => { delete charLoads[id]; console.warn(`[rigged] failed to load ${id}.glb`, e); }));
}

export function riggedReady() {
  return Object.keys(charAssets).length > 0;
}

// Check whether a character has a given clip (e.g. the optional 'menu_idle').
export function riggedHasClip(charId, clipName) {
  const asset = charAssets[charId];
  return !!(asset && asset.gltf.animations.some((a) => a.name === clipName));
}

// Build one animated instance. Returns a handle the game drives.
// opts.displayClip: a clip to align the gun to AND loop (for the menu idle pose).
export function buildRigged(pose = 'stand', gunId = 'ghillie', charId = 'ghillie', opts = {}) {
  const asset = charAssets[charId] || charAssets.ghillie || Object.values(charAssets)[0];
  const gltf = asset.gltf;
  const normScale = asset.normScale;
  const findClip = (name) => gltf.animations.find((a) => a.name === name) || null;
  // Only align the gun to a display clip the character actually has.
  const displayClip = opts.displayClip && findClip(opts.displayClip) ? opts.displayClip : null;
  const model = SkeletonUtils.clone(gltf.scene);
  const wrapper = new THREE.Group();
  wrapper.rotation.order = 'YXZ'; // yaw, then slope tilt
  // Mixamo models face +Z; the game's convention is -Z at yaw 0.
  model.rotation.y = Math.PI;
  model.scale.setScalar(normScale);
  wrapper.add(model);

  wrapper.traverse((o) => {
    o.userData.soldierRoot = wrapper;
    if (o.isMesh || o.isSkinnedMesh) {
      o.userData.lethal = true;
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false; // skinned bounds don't follow the pose; never vanish
    }
  });

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const stance of ['stand', 'crouch', 'prone']) {
    for (const kind of ['aim', 'fire', 'death']) {
      const clip = findClip(`${stance}_${kind}`);
      if (clip) actions[`${stance}_${kind}`] = mixer.clipAction(clip);
    }
  }
  if (displayClip) actions[displayClip] = mixer.clipAction(findClip(displayClip));

  // Both hands on the rifle, whatever the body is doing: see hold.js.
  let handBone = null;
  model.traverse((o) => { if (o.isBone && /RightHand$/.test(o.name)) handBone = handBone || o; });
  let muzzle = null, gunGroup = null, grip = null;
  if (handBone) {
    const gun = buildRealGun(gunId) || buildGun(gunId);
    const first = actions[displayClip] || actions.stand_aim; // the clips also set the skeleton's scale
    if (first) { first.play(); mixer.update(0.01); first.stop(); }
    wrapper.updateMatrixWorld(true);
    grip = new Hold(wrapper, model, gun.group, WEAPON_SCALE);
    gun.group.traverse((o) => { o.userData.soldierRoot = wrapper; o.castShadow = true; });
    muzzle = gun.muzzle;
    gunGroup = gun.group;
  } else {
    muzzle = new THREE.Object3D();
    muzzle.position.set(0, 1.2, -0.6);
    wrapper.add(muzzle);
  }

  const handle = {
    group: wrapper,
    mixer,
    muzzle,
    gun: gunGroup,
    pose,
    current: null,
    clip: '',
    hold: grip,
    nod: 0,

    // Advance the clips, then put the hands back on the rifle.
    update(dt) {
      mixer.update(dt); const head = grip?.bones.Head;
      if (head && this.nod) { wrapper.updateMatrixWorld(true); grip.spin(head, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0).applyQuaternion(wrapper.quaternion), -this.nod)); } // chin down
      grip?.update(dt, this.clip);
    },

    play(name, { loop = true, fade = 0.25, hold = false } = {}) {
      const next = actions[name];
      if (!next) return;
      next.reset();
      next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      next.clampWhenFinished = hold;
      if (this.current && this.current !== next) {
        next.crossFadeFrom(this.current, fade, false);
      }
      next.play();
      this.current = next; this.clip = name;
    },

    setPose(p) {
      this.pose = p;
      this.play(`${p}_aim`, { loop: true, fade: 0.2 });
    },

    fire() {
      grip?.fire();
      const name = `${this.pose}_fire`;
      if (!actions[name]) return;
      this.play(name, { loop: false, fade: 0.08, hold: true }); // held, or the body flicks to its rest pose before aiming again
      const onDone = (e) => {
        if (e.action === actions[name]) {
          this.mixer.removeEventListener('finished', onDone);
          this.play(`${this.pose}_aim`, { loop: true, fade: 0.15 });
        }
      };
      this.mixer.addEventListener('finished', onDone);
    },

    die() {
      this.play(`${this.pose}_death`, { loop: false, fade: 0.1, hold: true });
    },
  };

  if (displayClip) handle.play(displayClip, { loop: true, fade: 0 });
  else handle.setPose(pose);
  handle.update(0.01);
  return handle;
}
