// Low-poly sculptable terrain: a jittered vertex grid with an elevation
// color ramp (deep dirt -> dirt -> sand -> grass -> rock -> snow) and a
// translucent water plane at level 0.

import * as THREE from 'three';
import { hash2, clamp, lerp, smoothstep } from './util.js';

export const WATER_LEVEL = 0;
export const DEFAULT_HEIGHT = 2;
export const MIN_HEIGHT = -10;
export const MAX_HEIGHT = 26;

const COLOR_STOPS = [
  { h: -10.0, c: new THREE.Color(0.14, 0.09, 0.05) }, // deep dirt
  { h: -1.2,  c: new THREE.Color(0.42, 0.28, 0.14) }, // dirt
  { h:  0.5,  c: new THREE.Color(0.74, 0.66, 0.42) }, // sand at the shoreline
  { h:  2.0,  c: new THREE.Color(0.33, 0.57, 0.26) }, // grass
  { h:  7.5,  c: new THREE.Color(0.45, 0.66, 0.33) }, // bright grass
  { h: 11.0,  c: new THREE.Color(0.50, 0.50, 0.53) }, // rock
  { h: 16.0,  c: new THREE.Color(0.70, 0.71, 0.74) }, // light rock
  { h: 19.0,  c: new THREE.Color(0.95, 0.96, 1.00) }, // snow
];

const TINT_RED = new THREE.Color(1.0, 0.35, 0.35);
const TINT_BLUE = new THREE.Color(0.35, 0.55, 1.0);

function heightColor(h, out) {
  const s = COLOR_STOPS;
  if (h <= s[0].h) return out.copy(s[0].c);
  for (let i = 1; i < s.length; i++) {
    if (h <= s[i].h) {
      const t = smoothstep((h - s[i - 1].h) / (s[i].h - s[i - 1].h));
      return out.copy(s[i - 1].c).lerp(s[i].c, t);
    }
  }
  return out.copy(s[s.length - 1].c);
}

export class Terrain {
  constructor(scene) {
    this.scene = scene;
    this.mesh = null;
    this.water = null;
    this.shape = 'square';
    this.width = 140;
    this.depth = 140;
    this.cols = 96;
    this.rows = 96;
    this.heights = null;      // Float32Array (cols+1)*(rows+1), row-major by z
    this.inside = null;       // Uint8Array per-vertex shape mask
    this.zoneTint = null;     // fn(x, z) -> 'red' | 'blue' | null, or null
  }

  vertexCount() { return (this.cols + 1) * (this.rows + 1); }
  cellW() { return this.width / this.cols; }
  cellD() { return this.depth / this.rows; }

  /** (Re)build geometry. Pass heights to restore a saved map, else flat default. */
  build({ shape, size, heights = null }) {
    this.shape = shape;
    if (shape === 'rectangle') {
      this.width = size;
      this.depth = Math.round(size * 0.62);
    } else {
      this.width = this.depth = size;
    }
    this.cols = 96;
    this.rows = Math.max(24, Math.round(this.cols * this.depth / this.width));

    const vc = this.vertexCount();
    if (heights && heights.length === vc) {
      this.heights = Float32Array.from(heights);
    } else {
      this.heights = new Float32Array(vc).fill(DEFAULT_HEIGHT);
    }

    // Shape mask per vertex (for circle we drop cells whose corners fall outside).
    this.inside = new Uint8Array(vc);
    const rx = this.width / 2, rz = this.depth / 2;
    for (let iz = 0; iz <= this.rows; iz++) {
      for (let ix = 0; ix <= this.cols; ix++) {
        let ok = true;
        if (shape === 'circle') {
          const x = ix / this.cols * 2 - 1;   // -1..1
          const z = iz / this.rows * 2 - 1;
          ok = (x * x + z * z) <= 1.0001;
        }
        this.inside[iz * (this.cols + 1) + ix] = ok ? 1 : 0;
      }
    }

    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
    }
    if (this.water) {
      this.scene.remove(this.water);
      this.water.geometry.dispose();
      this.water.material.dispose();
    }

    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(vc * 3);
    const colors = new Float32Array(vc * 3);

    const halfW = this.width / 2, halfD = this.depth / 2;
    const jx = this.cellW() * 0.28, jz = this.cellD() * 0.28;
    for (let iz = 0; iz <= this.rows; iz++) {
      for (let ix = 0; ix <= this.cols; ix++) {
        const i = iz * (this.cols + 1) + ix;
        let x = -halfW + ix * this.cellW();
        let z = -halfD + iz * this.cellD();
        // Deterministic jitter for an organic low-poly look; keep border verts clean.
        if (ix > 0 && ix < this.cols && iz > 0 && iz < this.rows) {
          x += (hash2(ix, iz) - 0.5) * 2 * jx;
          z += (hash2(ix + 1013, iz + 771) - 0.5) * 2 * jz;
        }
        positions[i * 3] = x;
        positions[i * 3 + 1] = this.heights[i];
        positions[i * 3 + 2] = z;
      }
    }

    // Index only the cells fully inside the shape mask.
    const indices = [];
    for (let iz = 0; iz < this.rows; iz++) {
      for (let ix = 0; ix < this.cols; ix++) {
        const a = iz * (this.cols + 1) + ix;
        const b = a + 1;
        const c = a + (this.cols + 1);
        const d = c + 1;
        if (!(this.inside[a] && this.inside[b] && this.inside[c] && this.inside[d])) continue;
        // Alternate the quad diagonal for a nicer triangulation pattern.
        if ((ix + iz) % 2 === 0) indices.push(a, c, b, b, c, d);
        else indices.push(a, c, d, a, d, b);
      }
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.95,
      metalness: 0,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.mesh.name = 'terrain';
    this.scene.add(this.mesh);

    // Water plane.
    const waterGeo = this.shape === 'circle'
      ? new THREE.CircleGeometry(this.width / 2 - 0.01, 48)
      : new THREE.PlaneGeometry(this.width - 0.02, this.depth - 0.02);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x2470b8,
      transparent: true,
      opacity: 0.72,
      roughness: 0.35,
      metalness: 0.1,
    });
    this.water = new THREE.Mesh(waterGeo, waterMat);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = WATER_LEVEL;
    this.water.name = 'water';
    this.scene.add(this.water);

    this.refreshColors();
  }

  /** Recompute all vertex colors (elevation ramp + optional side tint). */
  refreshColors() {
    const colors = this.mesh.geometry.attributes.color;
    const positions = this.mesh.geometry.attributes.position;
    const c = new THREE.Color();
    for (let i = 0; i < this.vertexCount(); i++) {
      heightColor(this.heights[i], c);
      if (this.zoneTint) {
        const side = this.zoneTint(positions.getX(i), positions.getZ(i));
        if (side === 'red') c.lerp(TINT_RED, 0.28);
        else if (side === 'blue') c.lerp(TINT_BLUE, 0.28);
      }
      colors.setXYZ(i, c.r, c.g, c.b);
    }
    colors.needsUpdate = true;
  }

  /**
   * Apply a brush stroke at world point p.
   * mode: raise | lower | smooth | flatten. strength 0..1.
   * flattenTo: target height for flatten mode.
   */
  sculpt(p, { mode, radius, strength, flattenTo = DEFAULT_HEIGHT }) {
    const positions = this.mesh.geometry.attributes.position;
    const cw = this.cellW(), cd = this.cellD();
    const halfW = this.width / 2, halfD = this.depth / 2;

    const minIx = Math.max(0, Math.floor((p.x - radius + halfW) / cw) - 1);
    const maxIx = Math.min(this.cols, Math.ceil((p.x + radius + halfW) / cw) + 1);
    const minIz = Math.max(0, Math.floor((p.z - radius + halfD) / cd) - 1);
    const maxIz = Math.min(this.rows, Math.ceil((p.z + radius + halfD) / cd) + 1);

    const cols1 = this.cols + 1;
    let touched = false;

    for (let iz = minIz; iz <= maxIz; iz++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        const i = iz * cols1 + ix;
        if (!this.inside[i]) continue;
        const dx = positions.getX(i) - p.x;
        const dz = positions.getZ(i) - p.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d > radius) continue;
        const fall = smoothstep(1 - d / radius);
        let h = this.heights[i];
        if (mode === 'raise') {
          h += strength * 0.9 * fall;
        } else if (mode === 'lower') {
          h -= strength * 0.9 * fall;
        } else if (mode === 'flatten') {
          h = lerp(h, flattenTo, clamp(strength * 1.6, 0, 1) * fall);
        } else if (mode === 'smooth') {
          // Average of the 4-neighbourhood.
          let sum = 0, n = 0;
          if (ix > 0)          { sum += this.heights[i - 1]; n++; }
          if (ix < this.cols)  { sum += this.heights[i + 1]; n++; }
          if (iz > 0)          { sum += this.heights[i - cols1]; n++; }
          if (iz < this.rows)  { sum += this.heights[i + cols1]; n++; }
          if (n) h = lerp(h, sum / n, clamp(strength * 1.6, 0, 1) * fall);
        }
        h = clamp(h, MIN_HEIGHT, MAX_HEIGHT);
        if (h !== this.heights[i]) {
          this.heights[i] = h;
          positions.setY(i, h);
          touched = true;
        }
      }
    }

    if (touched) {
      positions.needsUpdate = true;
      this.refreshColors(); // cheap enough at this vertex count
      this.mesh.geometry.computeBoundingSphere();
    }
    return touched;
  }

  /** Bilinear terrain height at world (x, z), ignoring the small jitter. */
  heightAt(x, z) {
    const u = clamp((x + this.width / 2) / this.cellW(), 0, this.cols - 0.001);
    const v = clamp((z + this.depth / 2) / this.cellD(), 0, this.rows - 0.001);
    const ix = Math.floor(u), iz = Math.floor(v);
    const fx = u - ix, fz = v - iz;
    const cols1 = this.cols + 1;
    const a = this.heights[iz * cols1 + ix];
    const b = this.heights[iz * cols1 + ix + 1];
    const c = this.heights[(iz + 1) * cols1 + ix];
    const d = this.heights[(iz + 1) * cols1 + ix + 1];
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
  }

  setHeights(heights) {
    this.heights.set(heights);
    const positions = this.mesh.geometry.attributes.position;
    for (let i = 0; i < this.vertexCount(); i++) positions.setY(i, this.heights[i]);
    positions.needsUpdate = true;
    this.refreshColors();
    this.mesh.geometry.computeBoundingSphere();
  }

  serializeHeights() {
    return Array.from(this.heights, h => Math.round(h * 100) / 100);
  }
}
