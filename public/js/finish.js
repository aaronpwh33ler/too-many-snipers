// The finish a map lays over everything standing on it: snow or dust on what
// faces the sky, rain-darkened stone, and pools of lamp light after dark.
// Purely visual, one patch for every material, compiled in only where a map asks.
import * as THREE from 'three';

const NOISE = 'float fh(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); } float fn2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(fh(i),fh(i+vec2(1,0)),f.x),mix(fh(i+vec2(0,1)),fh(i+vec2(1,1)),f.x),f.y); }';

/** GLSL: lamp light reaching a world position, from the map-wide light sheet. */
export const GLOW = `uniform sampler2D uGlow; uniform vec4 uGlowB;
  vec3 lampLight(vec3 p, float up){ vec4 g = texture2D(uGlow, (p.xz - uGlowB.xy) * uGlowB.zw); return g.rgb * (1. - smoothstep(2.5, 12., p.y - g.a)) * (.74 + .26 * up); }`;

export class Finish {
  /** cover: { color, amount, from, to } where from/to say how flat a face must lie to catch it. */
  constructor({ cover = null, wet = 0 } = {}, map) {
    this.cover = cover; this.wet = wet; this.map = map; this.lights = []; this.night = false; this.done = new Map();
    this.uniforms = { uGlow: { value: null }, uGlowB: { value: new THREE.Vector4() } };
    if (cover) Object.assign(this.uniforms, { uCov: { value: new THREE.Vector4(...new THREE.Color(cover.color).toArray(), cover.amount) }, uCovR: { value: new THREE.Vector2(cover.from, cover.to) } });
  }

  get plain() { return !this.cover && !this.wet && !this.night; }

  /** A copy of `mat` with this map's finish. People get the light but not the snow. */
  apply(mat, bare = false) {
    if (this.plain || bare && !this.night || !mat.isMeshLambertMaterial && !mat.isMeshStandardMaterial) return mat;
    const key = mat.uuid + bare; if (this.done.has(key)) return this.done.get(key);
    const m = mat.clone(), cover = this.cover && !bare && !mat.userData.nocover, wet = bare ? 0 : this.wet, night = this.night, pbr = mat.isMeshStandardMaterial, name = mat.customProgramCacheKey;
    m.onBeforeCompile = (sh, r) => {
      mat.onBeforeCompile(sh, r); Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = 'varying vec3 vFw, vFn;\n' + sh.vertexShader.replace('#include <project_vertex>', `
        { vec4 fw = vec4(transformed, 1.); vec3 fn = objectNormal;
          #ifdef USE_INSTANCING
            fw = instanceMatrix * fw; fn = mat3(instanceMatrix) * fn;
          #endif
          vFw = (modelMatrix * fw).xyz; vFn = mat3(modelMatrix) * fn; }
        #include <project_vertex>`);
      let f = `varying vec3 vFw, vFn; float fCov = 0.; ${NOISE} ${cover ? 'uniform vec4 uCov; uniform vec2 uCovR;' : ''} ${night ? GLOW : ''}\n` + sh.fragmentShader;
      f = f.replace('#include <color_fragment>', `#include <color_fragment>
        { float fup = normalize(vFn).y;
          ${wet ? `diffuseColor.rgb *= 1. - ${(wet * 0.42).toFixed(3)} * (.55 + .45 * max(fup, 0.));` : ''}
          ${cover ? 'float fz = fn2(vFw.xz * 1.9 + vFw.y); fCov = smoothstep(uCovR.x, uCovR.y, fup + (fz - .5) * .4) * uCov.a; diffuseColor.rgb = mix(diffuseColor.rgb, uCov.rgb * (.9 + .2 * fz), fCov);' : ''} }`);
      if (night) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * lampLight(vFw, normalize(vFn).y);');
      if (pbr && (cover || wet)) f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor * ${(1 - wet * 0.62).toFixed(3)}, .82, fCov);`).replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor *= 1. - fCov;');
      sh.fragmentShader = f;
    };
    m.customProgramCacheKey = () => name.call(mat) + `|finish ${cover ? 1 : 0}${wet} ${night}`;
    this.done.set(key, m); return m;
  }

  dress(group, bare = false) { group.traverse((o) => { if (o.isMesh && !Array.isArray(o.material)) o.material = this.apply(o.material, bare); }); return group; }

  /** Note the lamps a prop carries: [x, y, z, colour, reach, power] in its own frame. */
  collect(g) {
    if (!g.userData.lights) return;
    const v = new THREE.Vector3(), k = g.scale.x;
    for (const [x, y, z, color, reach, power = 1] of g.userData.lights) { v.set(x, y, z).applyMatrix4(g.matrixWorld); this.lights.push([v.x, v.z, color, reach * k, power]); }
  }

  /** Paint every collected lamp onto one sheet covering the arena, two metres to a texel. */
  light(getHeight) {
    const X = this.map.halfWidth + 14, Z = this.map.halfDepth + 14, w = Math.ceil(X), h = Math.ceil(Z), sum = new Float32Array(w * h * 3), c = new THREE.Color();
    for (const [x, z, color, reach, power] of this.lights) {
      c.set(color); const i0 = Math.max(0, Math.floor((x - reach + X) / 2)), i1 = Math.min(w - 1, Math.ceil((x + reach + X) / 2)), j0 = Math.max(0, Math.floor((z - reach + Z) / 2)), j1 = Math.min(h - 1, Math.ceil((z + reach + Z) / 2));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.hypot((i + 0.5) * 2 - X - x, (j + 0.5) * 2 - Z - z) / reach; if (d >= 1) continue;
        const k = power * (1 - d * d) ** 2, o = (j * w + i) * 3; sum[o] += c.r * k; sum[o + 1] += c.g * k; sum[o + 2] += c.b * k;
      }
    }
    const out = new Uint16Array(w * h * 4), H = THREE.DataUtils.toHalfFloat, soft = (v) => v / (1 + v * 0.28); // a crowd of lamps never burns out
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const o = j * w + i; for (let k = 0; k < 3; k++) out[o * 4 + k] = H(soft(sum[o * 3 + k])); out[o * 4 + 3] = H(getHeight((i + 0.5) * 2 - X, (j + 0.5) * 2 - Z)); }
    const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    this.uniforms.uGlow.value?.dispose(); this.uniforms.uGlow.value = t; this.uniforms.uGlowB.value.set(-X, -Z, 1 / (w * 2), 1 / (h * 2));
  }

  dispose() { this.uniforms.uGlow.value?.dispose(); for (const m of this.done.values()) m.dispose(); }
}
