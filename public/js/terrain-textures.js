// Hand-painted tiling ground textures: six Gemini-generated, the rest painted by
// tools/paint-rocks.py and tools/paint-grounds.py.
// Loaded once and shared; the terrain shader in world.js blends them by slope
// and height. Purely visual — no effect on collision, LOS, or rand() order.
import * as THREE from 'three';
import { reliefOf, dataTex } from './prop-kit.js';

const TEX = { grass: 'png', dirt: 'png', cliff: 'png', gravel: 'png', concrete: 'png', asphalt: 'png', rock2: 'jpg', rock3: 'jpg', snow: 'jpg', sand: 'jpg', heath: 'jpg' };
const ROCKS = ['cliff', 'rock2', 'rock3']; // blended through noise on every cliff and boulder
const terrainTex = {}; // id -> THREE.Texture
let terrainTexPromise = null;

export function preloadTerrainTextures() {
  if (!terrainTexPromise) {
    const loader = new THREE.TextureLoader();
    terrainTexPromise = Promise.all(Object.entries(TEX).map(([id, ext]) =>
      loader.loadAsync(new URL(`../assets/terrain/${id}.${ext}`, import.meta.url).href).then((tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        terrainTex[id] = tex;
      }).catch((e) => console.warn('[terrain] texture failed:', id, e))
    ));
  }
  return terrainTexPromise;
}

export function terrainTexturesReady() {
  return Object.keys(terrainTex).length === Object.keys(TEX).length;
}

export function getTerrainTex(id) {
  return terrainTex[id] || null;
}

// Normal + height + roughness, derived from the painting on first use.
const relief = {};
export function getTerrainRelief(id) {
  return (relief[id] ??= dataTex(reliefOf(terrainTex[id].image, 512, 512, 1.5), 512, 512));
}

// The three rock paintings (and their relief) as layers of one texture, so the
// shaders can mix them without spending extra texture slots.
const N = 512;
function layered(fill, srgb) {
  const data = new Uint8Array(N * N * 4 * ROCKS.length);
  ROCKS.forEach((id, i) => data.set(fill(terrainTex[id].image), i * N * N * 4));
  const t = new THREE.DataArrayTexture(data, N, N, ROCKS.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  return t;
}
function pixels(img) {
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true }); g.translate(0, N); g.scale(1, -1); g.drawImage(img, 0, 0, N, N); // rows start at the bottom
  return g.getImageData(0, 0, N, N).data;
}
let rockPaint, rockRelief;
export const getRockPaint = () => (rockPaint ??= layered(pixels, true));
export const getRockRelief = () => (rockRelief ??= layered((img) => reliefOf(img, N, N, 1.5), false));

/** Per map: how much of rocks 2 and 3 boulders may take. Set when a world is built. */
export const rockMix = { value: new THREE.Vector2(1, 1) }, rockSun = { value: new THREE.Vector3(0, 1, 0) };

/** GLSL: how much of rocks 2 and 3 shows at a world position. Broad patches
 *  with ragged, brushy edges. Needs a value-noise function `gn(vec2)`. */
export const ROCK_MASK = `
  vec2 rockMask(vec3 p){ vec2 q = p.xz + p.y * vec2(.62, -.47);
    float fine = gn(q * 1.1) * .5 + gn(q * 3.7 + 5.) * .3 + gn(q * 11.) * .2 - .5;
    float a = gn(q * .034 + 11.) * .68 + gn(q * .13 + 3.) * .32, b = gn(q * .041 + 47.) * .66 + gn(q * .15 + 29.) * .34;
    return vec2(smoothstep(.50, .57, a + fine * .20), smoothstep(.53, .60, b + fine * .24)); }`;
