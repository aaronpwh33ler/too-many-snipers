// Hand-painted tiling ground textures (Gemini-generated, 512px seamless-ish).
// Loaded once and shared; the terrain shader in world.js blends them by slope
// and height. Purely visual — no effect on collision, LOS, or rand() order.
import * as THREE from 'three';
import { reliefOf, dataTex } from './prop-kit.js';

const TEX_IDS = ['grass', 'dirt', 'cliff', 'gravel', 'concrete', 'asphalt'];
const terrainTex = {}; // id -> THREE.Texture
let terrainTexPromise = null;

export function preloadTerrainTextures() {
  if (!terrainTexPromise) {
    const loader = new THREE.TextureLoader();
    terrainTexPromise = Promise.all(TEX_IDS.map((id) =>
      loader.loadAsync(new URL(`../assets/terrain/${id}.png`, import.meta.url).href).then((tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        terrainTex[id] = tex;
      }).catch((e) => console.warn('[terrain] texture failed:', id, e))
    ));
  }
  return terrainTexPromise;
}

export function terrainTexturesReady() {
  return Object.keys(terrainTex).length === TEX_IDS.length;
}

export function getTerrainTex(id) {
  return terrainTex[id] || null;
}

// Normal + height + roughness, derived from the painting on first use.
const relief = {};
export function getTerrainRelief(id) {
  return (relief[id] ??= dataTex(reliefOf(terrainTex[id].image, 512, 512, 1.5), 512, 512));
}
