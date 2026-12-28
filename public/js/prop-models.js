// Loads the real models behind some props and hands out copies of them.
import * as THREE from 'three';
import { softFoliage, rockDetail, decimate, ENV } from './prop-kit.js';
import { LOW } from './quality.js';
import { getRockPaint, ROCK_MASK, rockMix, rockSun, terrainTexturesReady } from './terrain-textures.js';
import { GLTFLoader } from '../lib/GLTFLoader.js';

// Meshy GLBs in /assets/props.
// When a model is loaded, its builder returns a scaled clone instead of the
// procedural placeholder. IMPORTANT: each builder draws the exact same rand()
// sequence on both paths — multiplayer determinism depends on the call order.
const MODEL_KEYS = ['deadTree', 'rock', 'rockCluster', 'crates', 'barrel', 'platform'];
// Trees and logs built in Blender (tools/blender): leaf cards that share one
// painted sheet, each with an authored far version.
const NATURE_KEYS = ['pine', 'cityTree', 'log'];
export const CARS = [0xb1402f, 0x3d6a95, 0xc4c6c3, 0x4a5054, 0xb39a45, 0x5c7a5e];
let carMats = null;
export const carPaint = (i) => carMats[i];
let natureMat = null, natureTex = null;
export const natureTexture = () => natureTex;
export const natureMaterial = () => natureMat;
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
// `lite` is for stones the size of a fist or a football: a fraction of the triangles.
const lites = new Map();
export function modelInstance(key, { height = null, width = null, lite = 0 } = {}) {
  const tpl = propModels[key];
  if (!tpl) return null;
  const inst = tpl.clone(true);
  if (lite) inst.traverse((o) => { if (!o.isMesh) return; const k = o.geometry.uuid + lite; if (!lites.has(k)) lites.set(k, decimate(o.geometry, lite)); o.geometry = lites.get(k); });
  const size = tpl.userData.size;
  let sc = 1;
  if (height) sc = height / (size.y || 1);
  else if (width) sc = width / (Math.max(size.x, size.z) || 1);
  inst.scale.setScalar(sc);
  return inst;
}

/** The boulders' paint for cut stones, or null while the models aren't loaded. */
let cutStone = null;
export function stonePaint() {
  if (!cutStone) propModels.rock?.traverse((o) => { if (o.isMesh) { cutStone = o.material.clone(); cutStone.userData = {}; cutStone.map = null; cutStone.vertexColors = true; cutStone.color.setRGB(0.25, 0.245, 0.23); rockPaintOn(cutStone); } });
  return cutStone;
}

function rockPaintOn(m) {
  if (m.userData.painted || !terrainTexturesReady()) return;
  m.userData.painted = true; m.onBeforeCompile = (sh) => rockDetail(sh, getRockPaint(), ROCK_MASK, rockMix, rockSun);
  m.customProgramCacheKey = () => 'painted-rock3'; m.needsUpdate = true;
}
// Boulders take the same painted rock as the cliffs; patched once.
export function paintRocks() {
  if (terrainTexturesReady()) for (const key of ['rock', 'rockCluster']) propModels[key]?.traverse((o) => { if (o.isMesh) rockPaintOn(o.material); });
}
