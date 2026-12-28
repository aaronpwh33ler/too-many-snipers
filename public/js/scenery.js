// Everything you look at but never interact with: light, sky, water, grass,
// distant forest, and the batching that makes a dense map cheap to draw.
import * as THREE from 'three';
import { getRockPaint, getRockRelief, ROCK_MASK } from './terrain-textures.js';
import { mulberry32 } from './rng.js';
import { LOW } from './quality.js';
import { decimate, kinOf, rootColor, surf, boxGeo, softFoliage, windTime, viewZoom, ENV } from './prop-kit.js';
import { GLOW } from './finish.js';

export { LOW };
const rgb = (h) => new THREE.Color(h);

export function sunVector(bio) {
  const c = Math.cos(bio.sun.el);
  // Mostly along the valley, so both players get the same light.
  return new THREE.Vector3(Math.sin(bio.sun.az - 0.35) * c, Math.sin(bio.sun.el), Math.cos(bio.sun.az - 0.35) * c).normalize();
}

export function buildLights(group, bio, map) {
  group.add(new THREE.HemisphereLight(bio.hemi.sky, bio.hemi.ground, bio.hemi.power * (LOW ? 1 : 0.62)));
  const sun = new THREE.DirectionalLight(bio.sun.color, bio.sun.power * (LOW ? 1 : 1.12));
  const R = Math.hypot(map.halfWidth, map.halfDepth) * 0.98;
  sun.position.copy(sunVector(bio)).multiplyScalar(R * 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(LOW ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: R * 0.6, far: R * 3.9 });
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.35;
  sun.shadow.autoUpdate = false; // the world is static; see update() in world.js
  sun.shadow.needsUpdate = true;
  group.add(sun, sun.target);
  return sun;
}

export function buildSky(group, bio) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: rgb(bio.sky.top) }, mid: { value: rgb(bio.sky.mid) }, hor: { value: rgb(bio.sky.horizon) }, sunC: { value: rgb(bio.sun.color) }, lit: { value: rgb(bio.sky.lit ?? 0xfffef9) }, sun: { value: sunVector(bio) }, cover: { value: bio.sky.cloud }, night: { value: bio.night ? 1 : 0 }, disc: { value: 1 }, uTime: windTime },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      varying vec3 vD; uniform vec3 top, mid, hor, sunC, sun, lit; uniform float cover, uTime, disc, night;
      float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+17.0; a*=0.5; } return s; }
      void main(){
        vec3 d = normalize(vD); float y = max(d.y, 0.0);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.2, y)); c = mix(c, top, smoothstep(0.14, 0.75, y));
        float s = max(dot(d, sun), 0.0);
        c += sunC * (0.22 * pow(s, 6.0) + 0.35 * pow(s, 60.0)) * (1.0 - 0.72 * night);
        vec3 clear = c;
        if (night > 0.5) { // one star here and there on a fine grid, and a scarred moon
          vec3 q = d * 135.0, cell = floor(q); float r = h(cell.xy + cell.z * 17.3);
          vec3 o = q - cell - 0.5 - (vec3(h(cell.yz), h(cell.zx + 3.0), h(cell.xy + 7.0)) - 0.5) * 0.6;
          clear += step(0.982, r) * smoothstep(0.17, 0.03, length(o)) * smoothstep(0.05, 0.4, d.y) * (0.65 + 0.35 * sin(uTime * (1.0 + fract(r * 31.0) * 3.0) + r * 900.0)) * vec3(0.8, 0.88, 1.0) * (0.4 + 2.2 * fract(r * 777.0));
          vec3 mx = normalize(cross(sun, vec3(0.0, 1.0, 0.0))), my = cross(mx, sun); vec2 mp = vec2(dot(d, mx), dot(d, my)) * 34.0;
          clear = mix(clear, sunC * (1.9 - 1.1 * smoothstep(0.42, 0.7, n(mp * 2.6 + 5.0) * 0.7 + n(mp * 7.0) * 0.3)), smoothstep(0.99945, 0.9996, s) * disc);
        } else clear = mix(c, sunC * 14.0, smoothstep(0.9995, 0.9998, s) * disc);
        if (d.y > 0.02) {
          vec2 p = d.xz / (d.y + 0.16) * 1.35 + uTime * 0.004;
          float f = fbm(p), g = fbm(p + sun.xz * 0.09);
          float m = smoothstep(1.0 - cover * 0.62 - 0.12, 1.02 - cover * 0.35, f + 0.18) * smoothstep(0.02, 0.2, d.y);
          vec3 puff = mix(mid * 0.72, lit * 1.12, clamp(0.55 + (f - g) * 5.0, 0.0, 1.0)) + sunC * 0.25 * pow(s, 4.0) * (1.0 - 0.6 * night);
          c = mix(clear, puff, m * 0.88);
        } else c = clear;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1450, 32, 20), mat);
  dome.renderOrder = -10; dome.frustumCulled = false;
  group.add(dome);
  return dome;
}

// Prefiltered sky + ground, so glossy surfaces mirror this map's actual sky.
export function skyEnvironment(renderer, dome, bio) {
  const s = new THREE.Scene(), d = new THREE.Mesh(dome.geometry, dome.material);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1400, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(bio.hemi.ground).multiplyScalar(0.7) }));
  floor.position.y = -30; s.add(d, floor);
  dome.material.uniforms.disc.value = 0; // the sun light already makes that highlight
  const gen = new THREE.PMREMGenerator(renderer), rt = gen.fromScene(s, 0.02, 1, 2000);
  dome.material.uniforms.disc.value = 1;
  gen.dispose(); floor.geometry.dispose(); floor.material.dispose();
  return rt.texture;
}

// Water knows its own depth per vertex: clear over the shallows, dark in the
// channel, foam where it meets the bank.
export function buildWater(group, bio, map, getHeight, riverX) {
  const s = map.scale, step = 2.2 * s, nz = Math.ceil(560 * s / step), nx = 58, P = [], D = [], I = [];
  const flat = map.base === 'flat', half = flat ? map.halfWidth * 1.05 : 62 * s;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const z = -280 * s + j * step, x = (flat ? 0 : riverX(z / s) * s) + (i / nx * 2 - 1) * half;
    P.push(x, 0, z); D.push(map.waterY - getHeight(x, z));
    if (i < nx && j < nz) { const a = j * (nx + 1) + i, b = a + nx + 1; if (D[a] > -3 || flat) I.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('depth', new THREE.Float32BufferAttribute(D, 1)); g.setIndex(I);
  const mat = new THREE.ShaderMaterial({
    transparent: true, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { deep: { value: rgb(bio.water.deep) }, shal: { value: rgb(bio.water.shallow) }, foamA: { value: bio.water.foam }, sky: { value: rgb(bio.sky.mid) }, hor: { value: rgb(bio.sky.horizon) }, sun: { value: sunVector(bio) }, sunC: { value: rgb(bio.sun.color) }, tRefl: { value: null }, mRefl: { value: new THREE.Matrix4() }, hasRefl: { value: 0 } }]),
    vertexShader: `attribute float depth; varying float vDepth; varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){ vDepth = depth; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D tRefl; uniform mat4 mRefl; uniform float hasRefl; uniform float uTime, foamA; uniform vec3 deep, shal, sky, hor, sun, sunC; varying float vDepth; varying vec3 vW;
      #include <common>
      #include <fog_pars_fragment>
      float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float w(vec2 p){ return n(p*vec2(.55,.32)+vec2(0.,uTime*.55))*.6 + n(p*vec2(1.3,.8)-vec2(uTime*.2,-uTime*.8))*.3 + n(p*3.1+vec2(uTime*.4,uTime))*.12; }
      void main(){
        if (vDepth < -0.25) discard;
        vec2 p = vW.xz; float e = 0.35, c0 = w(p);
        float far = 1.0 / (1.0 + distance(cameraPosition, vW) * 0.012);
        vec3 N = normalize(vec3((c0 - w(p+vec2(e,0.)))*1.1*far, 1.0, (c0 - w(p+vec2(0.,e)))*1.1*far));
        vec3 V = normalize(cameraPosition - vW), R = reflect(-V, N);
        float fr = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        float dep = clamp(vDepth / 4.5, 0.0, 1.0);
        vec3 body = mix(shal, deep, pow(dep, 0.7)) * (0.72 + 0.4 * max(sun.y, 0.0));
        vec3 refl = mix(hor, sky, smoothstep(0.0, 0.5, R.y)) * 0.85;
        if (hasRefl > .5) { // mirrored scene, broken up by the ripples
          vec4 rp = mRefl * vec4(vW, 1.0); refl = mix(refl, texture2D(tRefl, clamp(rp.xy / rp.w + N.xz * vec2(.16, .3), .002, .998)).rgb, .92); }
        vec3 col = mix(body, refl, clamp(fr * 1.35 + .05, 0.0, 0.9));
        col += sunC * pow(max(dot(R, sun), 0.0), 240.0) * 2.2;
        float edge = 1.0 - smoothstep(0.0, 1.15, vDepth + (n(p*1.4 + uTime*.35) - .5) * 1.1);
        float streak = smoothstep(.62, .95, n(p*vec2(1.6,.5)+vec2(0.,uTime*.45))) * smoothstep(.4, .7, n(p*4. + uTime*.3)) * .2;
        col = mix(col, vec3(.93,.97,.96), clamp(edge * .85 + streak, 0., 1.) * foamA);
        ${bio.ice ? `{ // frozen over: pressure cracks, old white floes, drifted snow
          float f1 = n(p * .045 + 3.) * .6 + n(p * .16) * .3 + n(p * .7) * .1; vec2 cp = p + vec2(n(p * .3), n(p * .3 + 9.)) * 2.4; float crack = 0.;
          for (int k = 0; k < 2; k++) { vec2 q = cp * (k == 0 ? .11 : .34) + float(k) * 7., c = floor(q), g = fract(q); float m1 = 9., m2 = 9.;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y), r = o + vec2(h(c + o), h(c + o + 31.)) - g; float d = dot(r, r); if (d < m1) { m2 = m1; m1 = d; } else if (d < m2) m2 = d; }
            crack = max(crack, (1. - smoothstep(.0, k == 0 ? .05 : .035, sqrt(m2) - sqrt(m1))) * (k == 0 ? 1. : .55)); }
          float white = smoothstep(.5, .62, f1 + (n(p * 2.3) - .5) * .12); vec3 V2 = reflect(-V, vec3(0., 1., 0.)); float fr2 = .05 + .95 * pow(1. - max(V.y, 0.), 5.);
          col = mix(deep, shal, .45 + .55 * f1) * (.8 + .3 * max(sun.y, 0.)); col = mix(col, vec3(.82, .93, 1.) * .9, crack * .75);
          vec3 sheen = mix(hor, sky, smoothstep(0., .5, V2.y)) * .9; if (hasRefl > .5) { vec4 rp = mRefl * vec4(vW, 1.0); sheen = mix(sheen, texture2D(tRefl, clamp(rp.xy / rp.w + (n(p * 1.7) - .5) * .02, .002, .998)).rgb, .85); }
          col = mix(col, sheen, fr2 * .8); col = mix(col, vec3(.84, .89, .95), white); }
        gl_FragColor = vec4(col, smoothstep(-.25, -.05, vDepth));` : `gl_FragColor = vec4(col, mix(0.3, 0.97, smoothstep(0.02, 0.8, dep) * (1. - fr) + fr) * smoothstep(-0.25, 0.05, vDepth));`}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.uniforms.uTime = windTime;
  const water = new THREE.Mesh(g, mat);
  water.position.y = map.waterY; water.renderOrder = 1; water.frustumCulled = false;
  group.add(water);
  return water;
}

// Bake same-material meshes (at their matrixWorld) into one.
function mergeMeshes(list, material = null) { // `material`: a white twin that takes each mesh's own colour
  const v = new THREE.Vector3(), nm = new THREE.Matrix3(), P = [], N = [], U = [], C = [], I = [], colored = !material && list[0].material.vertexColors;
  for (const mesh of list) {
    const g = mesh.geometry, ix = g.index, a = g.attributes, n = a.position.count, base = P.length / 3, shade = material && !a.color && rootColor(mesh.material.color);
    nm.getNormalMatrix(mesh.matrixWorld);
    for (let j = 0; j < n; j++) {
      v.fromBufferAttribute(a.position, j).applyMatrix4(mesh.matrixWorld); P.push(v.x, v.y, v.z);
      v.fromBufferAttribute(a.normal, j).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z);
      U.push(a.uv ? a.uv.getX(j) : 0, a.uv ? a.uv.getY(j) : 0);
      if (shade) C.push(...shade); else if (material) C.push(...[a.color.getX(j), a.color.getY(j), a.color.getZ(j), 1].map((k) => Math.round(k * 255))); else if (colored) C.push(a.color.getX(j), a.color.getY(j), a.color.getZ(j));
    }
    for (let i = 0; i < (ix ? ix.count : n); i++) I.push(base + (ix ? ix.getX(i) : i));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
  if (material) g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(C), 4, true));
  else if (colored) g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return new THREE.Mesh(g, material || list[0].material);
}

/** Editor props stay separate objects, so shrink each to one mesh per material. */
export function compact(group) {
  group.updateMatrixWorld(true);
  const by = new Map(), out = new THREE.Group();
  group.traverse((o) => { if (o.isMesh) (by.get(o.material) || by.set(o.material, []).get(o.material)).push(o); });
  for (const list of by.values()) {
    const big = list.length === 1 && list[0].geometry.attributes.position.count > 900 && !list[0].geometry.userData.cards;
    if (big) { const m = new THREE.Mesh(LOW ? simplified(list[0].geometry) : list[0].geometry, list[0].material); m.applyMatrix4(list[0].matrixWorld); out.add(m); } else out.add(mergeMeshes(list));
  }
  out.userData = group.userData;
  return out;
}

// ---------------- Static batching ----------------
// Shared geometry becomes InstancedMeshes (with a decimated far version);
// one-off geometry is merged per material. Both are split into map chunks so
// the camera only pays for what it can see.
const lodCache = new WeakMap();
const CHUNK = 76;
export function simplified(geometry) {
  if (!lodCache.has(geometry)) lodCache.set(geometry, decimate(geometry, 13));
  return lodCache.get(geometry);
}
// Past forty metres a barrel is a dozen pixels tall. Scopes bring the full model back.
const farCache = new WeakMap();
export function distant(geometry, scale = 1, rock = false) {
  if (!farCache.has(geometry)) {
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const r = geometry.boundingSphere.radius * scale, cells = r > 3 && !rock ? 12 : !LOW ? 8 : r < 1.1 ? 4 : r < 2.2 ? 5 : 7; // a stone needs fewer facets than a tree
    let far = geometry.userData.far || null;
    if (!far && !geometry.userData.cards && !geometry.userData.whole && triangles(geometry) >= (!LOW ? 700 : rock ? 110 : 260)) { far = decimate(geometry, cells, true); if (triangles(far) > triangles(geometry) * 0.6) far = null; }
    farCache.set(geometry, far);
  }
  return farCache.get(geometry);
}
const triangles = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
// Many copies of one thing. Every copy is drawn in full while it looks near and
// simplified beyond that, each on its own, so a lot can be large and still cheap.
class Lot {
  constructor(hi, lo, sphere) {
    const n = hi.count, M = hi.instanceMatrix.array, m = new THREE.Matrix4(), s = new THREE.Sphere();
    Object.assign(this, { hi, lo, n, M: M.slice(), C: hi.instanceColor.array.slice(), S: new Float32Array(n * 4), near: new Uint8Array(n), gone: new Uint8Array(n), count: 0, c: hi.boundingSphere.center, r: hi.boundingSphere.radius });
    for (let i = 0; i < n; i++) { s.copy(sphere).applyMatrix4(m.fromArray(M, i * 16)); this.S.set([s.center.x, s.center.y, s.center.z, s.radius], i * 4); }
    this.write();
  }
  /** `far`: how close something must be for its full model. `cos`: only what a scope takes in, or -1 for everything. */
  sort(p, far, dir, cos) {
    const { S, near, n } = this; if (!this.count && p.distanceTo(this.c) - this.r >= far) return;
    let changed = false, count = 0;
    for (let i = 0; i < n; i++) {
      const x = S[i * 4] - p.x, y = S[i * 4 + 1] - p.y, z = S[i * 4 + 2] - p.z, r = S[i * 4 + 3], d = Math.sqrt(x * x + y * y + z * z);
      const on = d - r < far && (cos < 0 || d < 24 || x * dir.x + y * dir.y + z * dir.z + r > cos * d) ? 1 : 0;
      if (near[i] !== on) { near[i] = on; changed = true; } count += on;
    }
    this.count = count; if (changed) this.write();
  }
  write() { // the far list ends with the near ones, so the mirror in the water can draw everything simplified
    const { hi, lo, M, C, near, gone, n } = this; let a = 0, b = 0, c = n - this.count;
    const put = (im, k, i) => { const A = im.instanceMatrix.array, B = im.instanceColor.array, s = gone[i] ? 0 : 1; for (let q = 0; q < 16; q++) A[k * 16 + q] = q === 15 ? 1 : M[i * 16 + q] * s; for (let q = 0; q < 3; q++) B[k * 3 + q] = C[i * 3 + q]; };
    for (let i = 0; i < n; i++) if (near[i]) { put(hi, a++, i); put(lo, c++, i); } else put(lo, b++, i);
    for (const im of [hi, lo]) im.instanceMatrix.needsUpdate = im.instanceColor.needsUpdate = true;
    this.mirrored(false);
  }
  mirrored(on) { const { hi, lo, n, count } = this; hi.count = count; hi.visible = !on && count > 0; lo.count = on ? n : n - count; lo.visible = lo.count > 0 && lo.geometry.index?.count !== 0; }
}
export function batchProps(group, meshes, stoneTint, finish) {
  const inst = new Map(), merge = new Map(), uses = new Map(), pos = new THREE.Vector3(), lots = [];
  for (const { mesh } of meshes) uses.set(mesh.geometry, (uses.get(mesh.geometry) || 0) + 1);
  for (const m of meshes) {
    pos.setFromMatrixPosition(m.mesh.matrixWorld);
    const stony = m.mesh.material.userData.painted, shared = stony || uses.get(m.mesh.geometry) > 3, size = !shared ? CHUNK * 1.8 : triangles(m.mesh.geometry) < 420 ? CHUNK * 1.9 : CHUNK; // light things in fewer, larger lots
    const ck = Math.floor(pos.x / size) + ',' + Math.floor(pos.z / size);
    const k = ck + '|' + m.mesh.material.uuid + (shared ? m.mesh.geometry.uuid : '');
    const bag = shared ? inst : merge;
    if (!bag.has(k)) bag.set(k, []);
    bag.get(k).push(m);
  }
  const kinds = new Map();
  // One or two of something small aren't worth a draw call of their own.
  for (const [k, list] of inst) if (list.length * triangles(list[0].mesh.geometry) < 520 && !list[0].mesh.geometry.userData.cards && !list[0].mesh.material.userData.painted) { inst.delete(k); const q = k.split('|')[0] + '~' + list[0].mesh.material.uuid; (merge.get(q) || merge.set(q, []).get(q)).push(...list); }
  // One-off pieces share a draw call with everything of the same surface, whatever its colour.
  for (const [k, list] of merge) { const p = list[0].mesh.getWorldPosition(pos), mat = list[0].mesh.material, twin = kinOf(mat), white = mat.userData.kin ? mat : twin && finish.apply(twin), q = Math.floor(p.x / (CHUNK * 1.5)) + ',' + Math.floor(p.z / (CHUNK * 1.5)) + '|' + (white || mat).uuid; if (!kinds.has(q)) kinds.set(q, { white, list: [] }); kinds.get(q).list.push(...list); }
  const place = (o) => { o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; group.add(o); return o; };
  const c = new THREE.Color();
  // The tree models are painted emerald; pull them toward the ground's olive.
  const leafy = new THREE.Color(1.06, 0.88, 0.7), white = new THREE.Color(1, 1, 1), stone = new THREE.Color(...stoneTint);
  for (const list of inst.values()) {
    const { geometry, material } = list[0].mesh;
    const far = distant(geometry, list[0].mesh.matrixWorld.getMaxScaleOnAxis(), !!material.userData.painted), make = (geo) => {
      const im = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach(({ mesh, tint, kind }, i) => {
        im.setMatrixAt(i, mesh.matrixWorld);
        im.setColorAt(i, c.setRGB(1 + tint * 0.16, 1 + tint * 0.1, 1 - tint * 0.12).multiplyScalar(0.93 + Math.abs(tint) * 0.12).multiply(kind === 'pine' ? leafy : mesh.material.userData.painted ? stone : white));
      });
      im.computeBoundingSphere();
      return place(im);
    };
    const hi = make(geometry), lot = far && new Lot(hi, make(far), geometry.boundingSphere); if (lot) lots.push(lot);
    list.forEach(({ mesh }, i) => (mesh.userData.drawn ??= []).push(lot ? { lot, i } : { o: hi, i }));
  }
  for (const { white, list } of kinds.values()) {
    const o = place(mergeMeshes(list.map((m) => m.mesh), white)); let from = 0;
    for (const { mesh: { geometry: g, userData } } of list) { const count = g.attributes.position.count; (userData.drawn ??= []).push({ o, from, count }); from += count; }
  }
  return lots;
}

// Take single props out of the batches they were drawn into. Returns the undo.
export function hideDrawn(meshes) {
  const undo = [], none = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const mesh of meshes) for (const { lot, o, i, from, count } of mesh.userData.drawn || []) {
    if (lot) { lot.gone[i] = 1; lot.write(); undo.push(() => { lot.gone[i] = 0; lot.write(); }); } else if (from === undefined) {
      const was = new THREE.Matrix4(); o.getMatrixAt(i, was); o.setMatrixAt(i, none); o.instanceMatrix.needsUpdate = true;
      undo.push(() => { o.setMatrixAt(i, was); o.instanceMatrix.needsUpdate = true; });
    } else {
      const p = o.geometry.attributes.position, was = p.array.slice(from * 3, (from + count) * 3); p.array.fill(0, from * 3, (from + count) * 3); p.needsUpdate = true;
      undo.push(() => { p.array.set(was, from * 3); p.needsUpdate = true; });
    }
  }
  return () => { for (const f of undo.reverse()) f(); undo.length = 0; };
}

// ---------------- Grass ----------------
// Fixed in world space and culled by *apparent* distance (distance x zoom), so
// a scope sees the same grass the hidden player is lying in. It is trampled
// flat around both players: grass must never be a free hiding place.
export const trample = [new THREE.Vector3(0, -999, 0), new THREE.Vector3(0, -999, 0)];
function clumpGeo() {
  const r = mulberry32(9), P = [], N = [], T = [], I = [];
  for (let b = 0; b < 7; b++) {
    const a = r() * 6.28, d = r() * 0.42, x = Math.cos(a * 3 + b) * d, z = Math.sin(a * 3 + b) * d, h = 0.6 + r() * 0.55, w = 0.035 + r() * 0.03, lean = 0.16 + r() * 0.34, cx = Math.cos(a), cz = Math.sin(a), i = P.length / 3;
    const pt = (u, y, l) => { P.push(x - cz * u + cx * l, y, z + cx * u + cz * l); N.push(cx * 0.25, 1, cz * 0.25); T.push(y); };
    pt(-w, 0, 0); pt(w, 0, 0); pt(-w * 0.75, h * 0.55, lean * 0.35); pt(w * 0.75, h * 0.55, lean * 0.35); pt(0, h, lean);
    I.push(i, i + 1, i + 3, i, i + 3, i + 2, i + 2, i + 3, i + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('tip', new THREE.Float32BufferAttribute(T, 1)); g.setIndex(I);
  return g;
}
export function buildGrass(group, bio, map, seed, { getHeight, slopeAt, bare }) {
  const s = map.scale, size = 22, r = mulberry32(seed ^ 0x9e37), chunks = [], geo = clumpGeo();
  const mat = softFoliage(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    base(sh);
    const G = bio.grass; Object.assign(sh.uniforms, { uLo: { value: rgb(G.base) }, uHi: { value: rgb(G.tip) }, uTr: { value: trample }, uAlt: { value: rgb(G.alt?.color ?? G.tip) }, uBud: { value: rgb(G.bud?.color ?? G.tip) }, uMix: { value: new THREE.Vector2(G.alt?.share ?? 0, G.bud?.share ?? 0) } });
    sh.vertexShader = 'attribute float tip; varying float vTip, vRnd, vAlt; uniform float uTime; uniform vec3 uTr[2]; uniform vec2 uMix; float gq(vec2 p){ return fract(sin(dot(p, vec2(12.99,78.23))) * 43758.5); } float gs(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(gq(i),gq(i+vec2(1,0)),f.x),mix(gq(i+vec2(0,1)),gq(i+vec2(1,1)),f.x),f.y); }\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec3 wo = instanceMatrix[3].xyz; vTip = tip; vRnd = gq(wo.xz); vAlt = step(1. - uMix.x, gs(wo.xz * .11) * .75 + gs(wo.xz * .5 + 9.) * .25 + (vRnd - .5) * .12); if (vAlt > .5) { transformed.y *= .82; transformed.xz *= 1.7; }
      float g = sin(uTime*1.6 + wo.x*.11 + wo.z*.16) + .5*sin(uTime*3.7 + wo.x*.7);
      transformed.x += g * .09 * tip * tip; transformed.z += g * .06 * tip * tip;
      for (int k = 0; k < 2; k++) transformed.y *= mix(.22, 1., smoothstep(1.2, 2.6, distance(wo, uTr[k])));
      #include <project_vertex>`);
    sh.fragmentShader = 'uniform vec3 uLo, uHi, uAlt, uBud; uniform vec2 uMix; varying float vTip, vRnd, vAlt;\n' + sh.fragmentShader.replace('#include <color_fragment>', `diffuseColor.rgb = mix(uLo, mix(uHi, uHi * vec3(1.12, .92, .6), vRnd * .8), smoothstep(0.05, 1., vTip)) * (.8 + .35 * vRnd);
      diffuseColor.rgb = mix(diffuseColor.rgb, uAlt * (.7 + .6 * vRnd), vAlt * smoothstep(.12, .6, vTip)); diffuseColor.rgb = mix(diffuseColor.rgb, uBud, step(1. - uMix.y, fract(vRnd * 7.31)) * smoothstep(.62, .85, vTip) * (1. - vAlt));`);
  };
  mat.customProgramCacheKey = () => 'grass2';
  if (!bio.grass.density) return chunks;
  const X = Math.ceil(map.halfWidth / size), Z = Math.ceil(map.halfDepth / size), per = Math.round(size * size * (LOW ? 0.4 : 1.15) * bio.grass.density);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), sc = new THREE.Vector3();
  for (let cx = -X; cx < X; cx++) for (let cz = -Z; cz < Z; cz++) {
    const pts = [];
    for (let i = 0; i < per; i++) {
      const x = (cx + r()) * size, z = (cz + r()) * size, k = r(), a = r(), w = r();
      const b = bare(x, z); if (k < b) continue;
      const y = getHeight(x, z); if (y < map.waterY + 1.2 * s || slopeAt(x, z) > 0.95 || y > bio.snowY * s * 0.86) continue;
      pts.push(x, y - 0.03, z, a * 6.28, (0.65 + w * 0.7) * (1 - b * 0.5));
    }
    const n = pts.length / 5; if (n < 6) continue;
    const im = new THREE.InstancedMesh(geo, mat, n);
    for (let i = 0; i < n; i++) { const o = i * 5; sc.setScalar(pts[o + 4]); sc.y *= bio.grass.height; im.setMatrixAt(i, m.compose(p.set(pts[o], pts[o + 1], pts[o + 2]), q.setFromAxisAngle(up, pts[o + 3]), sc)); }
    im.computeBoundingSphere(); im.receiveShadow = true; im.matrixAutoUpdate = false; im.visible = false;
    group.add(im); chunks.push({ im, n, c: im.boundingSphere.center });
  }
  return chunks;
}

// Ferns at the foot of the trees. They join the grass list, so they share its
// culling and get trodden flat around players; kept under grass-check height.
export function buildFerns(group, seed, per, trees, tex, getHeight, waterY, tint = [1, 1, 1]) {
  if (!tex || !per) return [];
  const r = mulberry32(seed ^ 0x3f21), P = [], N = [], U = [], C = [], I = [], chunks = [], cells = new Map();
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * 6.283 + r() * 0.4, L = 0.75 + r() * 0.2, cs = Math.cos(a), sn = Math.sin(a), o = P.length / 3;
    for (let i = 0; i < 4; i++) { const t = i / 3, d = L * t, y = 0.04 + 0.36 * Math.sin(t * 2.2) / 0.99, w = 0.27 * (i ? 1 : 0.7);
      for (const s of [-1, 1]) { P.push(cs * d - sn * s * w, y - 0.03, sn * d + cs * s * w); N.push(cs * 0.3, 0.95, sn * 0.3); U.push((3 + 0.5 + s * 0.31) / 4, 1 - (0.02 + t * 0.96) / 2); const g = 0.5 + 0.65 * t; C.push(g, g, g * 0.9); } }
    for (let i = 0; i < 3; i++) { const q = o + i * 2; I.push(q, q + 1, q + 3, q, q + 3, q + 2); }
  }
  const geo = new THREE.BufferGeometry(); geo.setIndex(I);
  for (const [n, a, k] of [['position', P, 3], ['normal', N, 3], ['uv', U, 2], ['color', C, 3]]) geo.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
  const mat = softFoliage(new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 })), base = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => { base(sh); sh.uniforms.uTr = { value: trample }; sh.vertexShader = 'uniform vec3 uTr[2];\n' + sh.vertexShader.replace('#include <project_vertex>', 'for (int k = 0; k < 2; k++) transformed.y *= mix(.18, 1., smoothstep(1.4, 2.8, distance(instanceMatrix[3].xyz, uTr[k])));\n#include <project_vertex>'); };
  mat.customProgramCacheKey = () => 'fern2';
  for (const t of trees) for (let i = 0; i < per; i++) {
    const a = r() * 6.283, d = (1.1 + r() * 1.9) * (t.scale || 1), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d, y = getHeight(x, z), s = 0.75 + r() * 0.3, turn = r() * 6.283;
    if (y < waterY + 1) continue;
    const k = Math.floor(x / 44) + ',' + Math.floor(z / 44); if (!cells.has(k)) cells.set(k, []); cells.get(k).push([x, y, z, s, turn]);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  for (const list of cells.values()) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach(([x, y, z, s, turn], i) => { im.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, turn), new THREE.Vector3(s, s, s))); im.setColorAt(i, c.setRGB((0.95 + s * 0.35) * tint[0], 1.15 * tint[1], 0.75 * tint[2])); });
    im.computeBoundingSphere(); im.receiveShadow = true; im.matrixAutoUpdate = false; im.visible = false; group.add(im); chunks.push({ im, n: list.length, c: im.boundingSphere.center });
  }
  return chunks;
}

// Loose stones, twigs and scraps underfoot. Far too low to hide anyone, so they
// live and die with the grass: drawn near the eye, or near what the scope sees.
const chip = (w, h, d, seed) => { const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position, r = mulberry32(seed), k = new Map(); for (let i = 0; i < p.count; i++) { const id = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(2)).join(); if (!k.has(id)) k.set(id, 0.75 + r() * 0.5); const f = k.get(id); p.setXYZ(i, p.getX(i) * w * f, p.getY(i) * h * f, p.getZ(i) * d * f); } g.computeVertexNormals(); return g; };
const BITS = { stone: chip(0.13, 0.08, 0.11, 3), slab: chip(0.24, 0.05, 0.17, 8), twig: new THREE.CylinderGeometry(0.012, 0.018, 0.55, 4).rotateZ(Math.PI / 2), plank: new THREE.BoxGeometry(0.6, 0.03, 0.1), scrap: new THREE.BoxGeometry(0.17, 0.012, 0.13), leaf: new THREE.CircleGeometry(0.07, 5).rotateX(-Math.PI / 2), lump: chip(0.3, 0.12, 0.26, 12) };
export function buildClutter(group, bio, map, seed, { getHeight, slopeAt, finish }) {
  const list = bio.clutter; if (!list) return [];
  const r = mulberry32(seed ^ 0x2c17), size = 26, X = Math.ceil(map.halfWidth / size), Z = Math.ceil(map.halfDepth / size), out = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), tilt = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3(), c = new THREE.Color();
  for (const [kind, perHa, colors, lo = 0.7, hi = 1.5] of list) {
    const mat = finish.apply(new THREE.MeshLambertMaterial({ color: 0xffffff, side: kind === 'leaf' ? THREE.DoubleSide : THREE.FrontSide })), per = Math.round(perHa * size * size / 1e4 * (LOW ? 0.55 : 1));
    for (let cx = -X; cx < X; cx++) for (let cz = -Z; cz < Z; cz++) {
      const at = [];
      for (let i = 0; i < per; i++) {
        const x = (cx + r()) * size, z = (cz + r()) * size, y = getHeight(x, z), k = lo + r() * (hi - lo), a = r() * 6.283, tone = r(), pickd = colors[(r() * colors.length) | 0];
        if (y < map.waterY - 1 || slopeAt(x, z) > 1.1) continue;
        nrm.set(getHeight(x - 0.4, z) - getHeight(x + 0.4, z), 0.8, getHeight(x, z - 0.4) - getHeight(x, z + 0.4)).normalize();
        at.push([m.compose(new THREE.Vector3(x, y + 0.012, z), tilt.setFromUnitVectors(up, nrm).multiply(q.setFromAxisAngle(up, a)), new THREE.Vector3(k, k, k)).clone(), c.set(pickd).multiplyScalar(0.8 + tone * 0.4).clone()]);
      }
      if (!at.length) continue;
      const im = new THREE.InstancedMesh(BITS[kind], mat, at.length); at.forEach(([M, C], i) => { im.setMatrixAt(i, M); im.setColorAt(i, C); });
      im.computeBoundingSphere(); im.receiveShadow = true; im.matrixAutoUpdate = false; im.visible = false; group.add(im); out.push({ im, n: at.length, c: im.boundingSphere.center });
    }
  }
  return out;
}

// What stands on the hills beyond the arena: forest, scrub or a city's towers.
export function buildFarForest(group, bio, map, seed, getHeight, slopeAt) {
  const r = mulberry32(seed ^ 0x51ab), g = new THREE.BufferGeometry(), P = [], cone = (y, rad, h) => { for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283, b = (i + 1) / 6 * 6.283; P.push(Math.cos(b) * rad, y, Math.sin(b) * rad, Math.cos(a) * rad, y, Math.sin(a) * rad, 0, y + h, 0); } };
  cone(0.08, 0.27, 0.5); cone(0.34, 0.21, 0.42); cone(0.6, 0.14, 0.4);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals();
  const F = bio.far; if (!F.trees) return;
  if (F.kind === 'towers') { // the rest of the city, lights on
    const b = boxGeo(0.62, 1, 0.62).translate(0, 0.5, 0), uv = b.attributes.uv; for (let i = 0; i < uv.count; i++) { const side = i < 8 || i > 15; uv.setXY(i, side ? uv.getX(i) : 0.004, side ? uv.getY(i) * 2 : 0.004); }
    const N = Math.round(F.trees * (LOW ? 0.6 : 1)), tw = new THREE.InstancedMesh(b, bio.night ? surf(0x5d6480, 'night') : surf(0xffffff, 'glazed'), N), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), K = new THREE.Color(), hues = bio.night ? [0xffffff] : [0xf2f4f6, 0xc9d6de, 0xe0d2bc, 0xaebcc8, 0xd0b79c]; let got = 0;
    for (let i = 0; i < N * 8 && got < N; i++) { const a = r() * 6.283, d = 1.04 + r() ** 1.3 * 1.5, x = Math.cos(a) * map.halfWidth * d * 1.2, z = Math.sin(a) * map.halfDepth * d * 1.1, t = r(), w = 13 + r() * 12; if (Math.abs(x) < map.halfWidth * 0.95 && Math.abs(z) < map.halfDepth * 0.97) continue; const y = getHeight(x, z); if (y < map.waterY + 2 || slopeAt(x, z) > 0.9) continue; tw.setColorAt(got, K.setHex(hues[(r() * hues.length) | 0])); tw.setMatrixAt(got++, M.compose(new THREE.Vector3(x, y - 3, z), Q.setFromAxisAngle(Y, (r() - 0.5) * 0.3), new THREE.Vector3(w, 16 + t * t * 62, w))); }
    tw.count = got; tw.frustumCulled = false; tw.matrixAutoUpdate = false; group.add(tw); return;
  }
  const snowy = F.snowy ? new THREE.Color(0.9, 0.95, 1.02) : null, squat = F.kind === 'scrub' ? 0.42 : 1;
  const n = Math.round(F.trees * (LOW ? 0.5 : 1)), im = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: F.leaf ?? 0x4c6b35 }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  let k = 0;
  for (let i = 0; i < n * 9 && k < n; i++) {
    const a = r() * 6.283, d = 1.02 + Math.pow(r(), 1.5) * 2.1, x = Math.cos(a) * map.halfWidth * d * 1.25, z = Math.sin(a) * map.halfDepth * d * 1.1, t = r(), h = (8 + r() * 8) * map.scale * squat;
    if (Math.abs(x) < map.halfWidth * 0.94 && Math.abs(z) < map.halfDepth * 0.96) continue;
    const y = getHeight(x, z); if (y < map.waterY + 2 || slopeAt(x, z) > 1.25 || y > bio.snowY * map.scale + t * 24) continue;
    im.setMatrixAt(k, m.compose(p.set(x, y - 0.4, z), q.setFromAxisAngle(up, t * 6.28), sc.set(h, h * (0.9 + t * 0.4), h))); c.setHSL(0.24 + t * 0.04, 0.32, 0.4 + t * 0.35); if (snowy) c.setHSL(0.24, 0.05, 0.8).lerp(snowy, 0.4 + t * 0.6).multiplyScalar(1.5); im.setColorAt(k, c); k++;
  }
  im.count = k; im.frustumCulled = false; im.matrixAutoUpdate = false; group.add(im);
}

// ---------------- Ground shader ----------------
// A map's `ground`: five textures (ground, patch, cliff, road, slab) with a tint
// each and how much bare patch, plus these where it wants something else.
const GROUND = {
  vary: [[0.78, 0.86, 0.8], [1.3, 1.16, 0.86]], // the open ground drifts between these two shades
  litter: [0.62, 0.55, 0.48],                   // what gathers under props, on the patch texture
  rocks: [1, 1],                                // how much of the layered and the mossy rock to let in
  grey: 0, cliff: [0.17, 0.34], shore: 0, wet: 0, // calmer cliffs; how steep before rock shows; shore of road texture; rain
  size: [5.5, 6, 5, 7],                         // metres per tile of ground, patches, roads, slabs
  low: null,                                    // [r, g, b, metres]: what cliffs are made of near the water
};
const v3 = (a) => `vec3(${a.map((v) => v.toFixed(3)).join()})`, f1 = (v) => v.toFixed(3);
export function groundMaterial(def, map, getTex, getRelief, finish) {
  const bio = def.bio, G = { ...GROUND, ...def.ground }, HI = !LOW, night = finish.night;
  const mat = HI ? new THREE.MeshStandardMaterial({ color: 0xffffff, envMapIntensity: ENV }) : new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.rk = { value: getRockPaint() }; if (HI) sh.uniforms.rr = { value: getRockRelief() };
    G.tex.forEach((t, i) => { if (i === 2) return; sh.uniforms['t' + i] = { value: getTex(t) }; if (HI) sh.uniforms['r' + i] = { value: getRelief(t) }; });
    Object.assign(sh.uniforms, { tint: { value: G.tint.map((c) => new THREE.Vector3(...c)) }, uP: { value: G.patch }, uWater: { value: map.waterY }, uSnow: { value: bio.snowY * map.scale }, uPud: { value: bio.puddles }, uMud: { value: bio.mud || 0 }, uSkyH: { value: rgb(bio.sky.horizon) }, uSkyT: { value: rgb(bio.sky.mid) }, uTime: windTime, uZoom: viewZoom, uSunD: { value: sunVector(bio) } }, night ? finish.uniforms : {});
    sh.vertexShader = `attribute vec3 mask; ${G.lane ? 'attribute float lane; varying float vLane;' : ''} varying vec3 vMask; varying vec3 vWp; varying vec3 vWn;\n` + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n vMask = mask; vWp = position; vWn = normal; ${G.lane ? 'vLane = lane;' : ''}`);
    sh.fragmentShader = `${HI ? 'uniform sampler2D r0,r1,r3,r4; uniform highp sampler2DArray rr;' : ''} uniform float uPud, uMud, uTime, uZoom; uniform vec3 uSkyH, uSkyT, uSunD; float gPud = 0.; float gRough = .92; vec3 gBend = vec3(0.);
      uniform highp sampler2DArray rk; uniform sampler2D t0,t1,t3,t4; uniform vec3 tint[5]; uniform float uP,uWater,uSnow; varying vec3 vMask, vWp, vWn; ${G.lane ? 'varying float vLane;' : ''}
      float gh(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float gn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x),f.y); }
${ROCK_MASK}
${night ? GLOW : ''}
      vec3 rock1(vec2 p, float l, float s, float far, vec2 dx, vec2 dy){
        ${LOW ? 'float k = 1. / mix(s, s * 2.6, step(.5, far)); return textureGrad(rk, vec3(p * k, l), dx * k, dy * k).rgb;' : `
        mat2 R = mat2(.8,-.6,.6,.8); float m = l == 1. ? 0. : 1., f = 1. / (s * 3.7); // sandstone stays level, so no rotated copy
        vec2 q = m > 0. ? R * p : p, qx = m > 0. ? R * dx : dx, qy = m > 0. ? R * dy : dy;
        return mix(textureGrad(rk, vec3(p / s, l), dx / s, dy / s).rgb, textureGrad(rk, vec3(q * f, l), qx * f, qy * f).rgb, mix(.34, .72, far));`} }
      // One rock painting projected from three sides. Skips sides that barely face us.
      vec3 rockAll(vec3 p, vec3 w, float l, float s, float far, vec3 dx, vec3 dy){ vec3 c = vec3(0.); float t = 0.;
        if (w.x > .06) { c += rock1(p.zy, l, s, far, dx.zy, dy.zy) * w.x; t += w.x; } if (w.z > .06) { c += rock1(p.xy, l, s, far, dx.xy, dy.xy) * w.z; t += w.z; }
        if (w.y > .06) { c += rock1(p.xz, l, s, far, dx.xz, dy.xz) * w.y; t += w.y; } return c / t; }
      vec3 tile(sampler2D t, vec2 p, float s, float far){ // rotate + rescale a second sample to hide the repeat
        ${LOW ? 'float k = 1. / mix(s, s * 2.6, step(.5, far)); return textureGrad(t, p * k, dFdx(p) * k, dFdy(p) * k).rgb;' : ''}
        vec2 q = mat2(.8,-.6,.6,.8) * p;
        return mix(texture2D(t, p/s).rgb, texture2D(t, q/(s*3.7)).rgb, mix(.38, .78, far)); }
      // Sunlight focused by the ripples: two drifting cell patterns, kept where both agree.
      float caustic(vec2 p){ float a = 0.; for (int i = 0; i < 2; i++) { vec2 q = p * (1. + float(i) * .37) + uTime * vec2(.35, -.27) * (1. - 2. * float(i));
        vec2 w = q + .55 * vec2(gn(q * .9 + uTime * .3), gn(q * .9 + 9. - uTime * .25)); vec2 c = floor(w), f = fract(w); float m1 = 9., m2 = 9.;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y); vec2 r = o + vec2(gh(c + o), gh(c + o + 31.)) - f; float d = dot(r, r); if (d < m1) { m2 = m1; m1 = d; } else if (d < m2) m2 = d; }
        a += pow(1. - smoothstep(0., .5, sqrt(m2) - sqrt(m1)), 3.); } return a * .5; }
      float lum(vec3 c){ return dot(c, vec3(.3,.59,.11)); }
      ` + sh.fragmentShader.replace('#include <color_fragment>', `
      vec3 wn = normalize(vWn); float dist = distance(cameraPosition, vWp) * uZoom, far = smoothstep(25., 160., dist);
      float n1 = gn(vWp.xz*.045), n2 = gn(vWp.xz*.21+7.), n3 = gn(vWp.xz*1.3);
      float steep = 1. - wn.y;
      vec3 A = tile(t0, vWp.xz, ${f1(G.size[0])}, far) * tint[0], B = tile(t1, vWp.xz, ${f1(G.size[1])}, far) * tint[1];
      A *= mix(${v3(G.vary[0])}, ${v3(G.vary[1])}, n1*.65 + n2*.35);
      vec3 bw = pow(abs(wn), vec3(5.)); bw /= bw.x+bw.y+bw.z;      // cliffs are projected from the side
      vec3 C = vec3(.2); vec2 rm = rockMask(vWp) * vec2(${f1(G.rocks[0])}, ${f1(G.rocks[1])}); vec3 rdx = dFdx(vWp), rdy = dFdy(vWp);
      if (steep > .08) { ${LOW ? `vec2 rs = smoothstep(.36, .64, rm); // one painting nearly everywhere, two only where they meet
        if (rs.x < 1. && rs.y < 1.) C = rockAll(vWp, bw, 0., 11., far, rdx, rdy);
        if (rs.x > 0. && rs.y < 1.) C = mix(C, rockAll(vWp, bw, 1., 11., far, rdx, rdy), rs.x);
        if (rs.y > 0.) C = mix(C, rockAll(vWp, bw, 2., 11., far, rdx, rdy), rs.y);` : `
        C = rockAll(vWp, bw, 0., 12., far, rdx, rdy);
        if (rm.x > .01) C = mix(C, rockAll(vWp, bw, 1., 9., far, rdx, rdy), rm.x);
        if (rm.y > .01) C = mix(C, rockAll(vWp, bw, 2., 8., far, rdx, rdy), rm.y);`} }
      ${G.grey ? `C = mix(C, vec3(lum(C)), ${f1(G.grey)});` : ''} C *= tint[2];
      ${G.low ? `C = mix(C, ${v3(G.low.slice(0, 3))} * (.62 + lum(C) * .9), smoothstep(${f1(G.low[3])}, ${f1(G.low[3] * 0.6)}, vWp.y - uWater));` : ''}
      C = mix(C, lum(C) * tint[2] * .95, .14 + .3 * smoothstep(80., 420., dist));   // calm the tile at range
      C *= .82 + .34 * smoothstep(.2,.8, gn(vec2(vWp.y*.55 + n1*3., n2*2.)));  // strata
      vec3 D = tile(t3, vWp.xz, ${f1(G.size[2])}, far) * tint[3], E = tile(t4, vWp.xz, ${f1(G.size[3])}, far) * tint[4];
      float patchy = smoothstep(1.-uP-.13, 1.-uP+.13, n1*.55 + n2*.33 + n3*.12 + steep*.7);
      float shore = 1. - smoothstep(uWater+.6, uWater+3.2 + n2*2., vWp.y);
      vec3 col = ${G.shore ? 'mix(mix(A, B, patchy), D, shore)' : 'mix(A, B, max(patchy, shore))'};
      col = mix(col, ${G.litterOn === 'ground' ? 'A' : 'B'} * ${v3(G.litter)}, clamp(vMask.z, 0., 1.) * .72);          // leaf litter + contact shade under props
      float slab = smoothstep(.42,.58, vMask.y + (n3-.5)*.25); 
      vec2 jt = abs(fract(vWp.xz/4.)-.5); float joint = smoothstep(.485,.5, max(jt.x,jt.y)) * (1.-far);
      col = mix(col, E * (1. - .4*joint) * (.86+.24*n2), slab * (1. - .35*smoothstep(.62,.8,n2)));
      float rd = smoothstep(.36,.62, vMask.x + (n3-.5)*.4 + (n2-.5)*.15);
      col = mix(col, D * (.86+.25*n2), rd);
      ${G.lane ? `{ // painted lines, worn through by traffic
        float al = abs(vLane), px = fwidth(vLane) + .02, dash = step(fract(vWp.z / 5.), .46), w = smoothstep(px, 0., al - .07) * dash + smoothstep(px, 0., abs(al - 2.55) - .06);
        col = mix(col, vec3(${G.lane}), clamp(w, 0., 1.) * rd * (.5 + .5 * smoothstep(.3, .6, n3 * .6 + n2 * .4)) * (1. - smoothstep(60., 190., dist))); }` : ''}
      // Wet, rutted paths: two worn tracks either side of the crown.
      float level = 1. - smoothstep(.02, .07, steep), mud = uMud * rd * smoothstep(.36, .56, n1*.62 + n2*.38 + level*.10), rut = uMud * rd * smoothstep(.62,.78,vMask.x) * (1. - smoothstep(.86,.97,vMask.x)) * (.6 + .4*n3);
      col = mix(col, mix(vec3(lum(col)), col, .72) * vec3(.52,.47,.43), mud * .85); col *= 1. - .34 * rut;
      float cl = smoothstep(${f1(G.cliff[0])}, ${f1(G.cliff[1])}, steep + (n2-.5)*.14 + (n3-.5)*.09 + (lum(C)-.25)*.12);
      col = mix(col, C, cl);
      float snow = smoothstep(uSnow-10., uSnow+22., vWp.y + (n1-.5)*18. + (n2-.5)*10.) * (1. - smoothstep(.26,.5,steep + (n3-.5)*.12));
      col = mix(col, vec3(.86,.9,.95), snow);
      float damp = 1. - smoothstep(uWater-.1, uWater+.9 + n2*.5, vWp.y);
      col *= 1. - .42 * damp;
      gRough = mix(.95, .8, cl); gRough = mix(gRough, .78, max(slab, rd * step(.1, uPud)) * (1.-cl)); gRough = mix(gRough, .76, max(mud, rut * .6) * (1.-cl)); gRough = mix(gRough, .6, snow); gRough = mix(gRough, .22, damp);
      // Standing water collects in low spots of paved ground.
      float pud = uPud * smoothstep(.60 - uMud*.05, .70 - uMud*.05, n1*.55 + gn(vWp.xz*.11+40.)*.45 + (n3-.5)*.05 + rut*.10) * max(slab, rd) * (1. - smoothstep(.01, .04, steep));
      col *= 1. - .55 * smoothstep(.0, .3, pud); gRough = mix(gRough, .09, smoothstep(.12, .3, pud)); gPud = smoothstep(.12, .4, pud);
      ${G.wet ? `col *= 1. - ${f1(G.wet * 0.34)}; gRough = mix(gRough, ${LOW ? '.6' : '.34'}, ${f1(G.wet)} * (.35 + .65 * max(slab, rd)) * (1. - pud));` : ''}
      float sub = uWater - vWp.y;
      if (sub > 0.) col *= 1. + 3.4 * caustic(vWp.xz * .8) * smoothstep(0., .25, sub) * exp(-sub * .22) * (1. - smoothstep(60., 200., dist));
      ${HI ? `{ float nearN = (1. - smoothstep(45., 150., dist)) * (1. - smoothstep(.1, .3, pud)) * (1. - .8 * damp); // relief from the painted tiles
        if (nearN > .01) {
          vec2 a = mix(texture2D(r0, vWp.xz/${f1(G.size[0])}).xy, texture2D(r1, vWp.xz/${f1(G.size[1])}).xy, max(patchy, shore)); a = mix(a, texture2D(r4, vWp.xz/${f1(G.size[3])}).xy, slab); a = mix(a, texture2D(r3, vWp.xz/${f1(G.size[2])}).xy, rd);
          a = (a * 2. - 1.) * (1. - cl) * (1. - snow);
          float rl = rm.y > .5 ? 2. : rm.x > .5 ? 1. : 0., rs = 1. / (rl == 2. ? 8. : rl == 1. ? 9. : 12.); vec3 rp = vWp * rs, ra = rdx * rs, rb = rdy * rs;
          vec2 cz = textureGrad(rr, vec3(rp.zy, rl), ra.zy, rb.zy).xy * 2. - 1., cx = textureGrad(rr, vec3(rp.xy, rl), ra.xy, rb.xy).xy * 2. - 1., cy = textureGrad(rr, vec3(rp.xz, rl), ra.xz, rb.xz).xy * 2. - 1.;
          gBend = vec3(a.x, 0., a.y) + cl * 1.5 * (vec3(0., cz.y, cz.x) * bw.x + vec3(cx.x, cx.y, 0.) * bw.z + vec3(cy.x, 0., cy.y) * bw.y);
          gBend *= nearN * .85; } }` : ''}
      ${LOW ? `{ float nearN = (1. - smoothstep(16., 48., dist)) * (1. - snow) * (1. - pud); // relief: the painting again, a step nearer the sun
        if (nearN > .01) { float a, b;
          if (cl > .5) { vec3 k = bw.x > max(bw.y, bw.z) ? vec3(1., 0., 0.) : bw.z > bw.y ? vec3(0., 0., 1.) : vec3(0., 1., 0.), S = uSunD - wn * dot(uSunD, wn);
            #define SIDE(v) ((v).zy * k.x + (v).xz * k.y + (v).xy * k.z)
            vec2 u = SIDE(vWp) / 11., e = SIDE(S) * .0085, gx = SIDE(rdx) / 11., gy = SIDE(rdy) / 11.; float l = rm.y > .5 ? 2. : rm.x > .5 ? 1. : 0.;
            a = lum(textureGrad(rk, vec3(u, l), gx, gy).rgb); b = lum(textureGrad(rk, vec3(u + e, l), gx, gy).rgb);
          } else { vec2 u = vWp.xz, e = uSunD.xz * .045, gx = rdx.xz, gy = rdy.xz;
            #define STEP(t, s) a = lum(textureGrad(t, u / s, gx / s, gy / s).rgb); b = lum(textureGrad(t, (u + e) / s, gx / s, gy / s).rgb)
            if (slab > .5) { STEP(t4, ${f1(G.size[3])}); } else if (rd > .5 ${G.shore ? '|| shore > .5' : ''}) { STEP(t3, ${f1(G.size[2])}); } else if (max(patchy, ${G.shore ? '0.' : 'shore'}) > .5) { STEP(t1, ${f1(G.size[1])}); } else { STEP(t0, ${f1(G.size[0])}); } }
          col *= 1. + clamp((a - b) * 2.4, -.42, .5) * nearN; } }` : ''}
      ${night ? 'vec3 lamp = lampLight(vWp, wn.y);' : ''}
      diffuseColor.rgb = col * 1.12;`).replace('#include <normal_fragment_maps>', HI ? 'normal = normalize((viewMatrix * vec4(normalize(vWn + gBend), 0.)).xyz);' : '').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;');
    if (night) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float graze = pow(1. - max(normalize(cameraPosition - vWp).y, 0.), 3.); totalEmissiveRadiance += lamp * (diffuseColor.rgb + (${f1(G.wet * 0.05)} + .22 * gPud) * (.35 + graze)); }`);
    if (LOW) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{ float dn = max(normalize(cameraPosition - vWp).y, 0.); outgoingLight = mix(outgoingLight, mix(uSkyH, uSkyT, dn) * .62, gPud * (.16 + .5 * pow(1. - dn, 2.))); }
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'tms-ground9' + LOW + def.id;
  return mat;
}
