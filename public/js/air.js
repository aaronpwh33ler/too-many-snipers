// The air itself: light shafts beside trees, mist lying on the river and leaves
// drifting past. All of it is decoration, so it fades out as you zoom a scope
// and the mist stays over water where nobody can hide.
import * as THREE from 'three';
import { mulberry32 } from './rng.js';
import { windTime } from './prop-kit.js';
import { LOW } from './quality.js';

const quad = (attrs, n) => {
  const g = new THREE.InstancedBufferGeometry(); g.instanceCount = n;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [k, a, w] of attrs) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(a), w));
  return g;
};
const NOISE = 'float h1(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); } float n1(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }';

export function buildAir(group, bio, map, seed, { trees, getHeight, riverX, sun }) {
  const A = bio.air, all = [], open = { value: 1 };
  if (!A) return { all, update() {} };
  const r = mulberry32(seed ^ 0x77a1), few = LOW ? 0.45 : 1, U = { uTime: windTime, uOpen: open };
  const add = (attrs, n, opts, vert, frag, uniforms) => {
    const m = new THREE.Mesh(quad(attrs, n), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, ...opts, uniforms: { ...U, ...uniforms }, vertexShader: 'uniform float uTime, uOpen; varying vec2 vU; varying float vA, vR;\n' + vert, fragmentShader: `uniform float uTime; varying vec2 vU; varying float vA, vR; ${NOISE}\n` + frag + '\n' }));
    m.frustumCulled = false; m.renderOrder = 3; m.matrixAutoUpdate = false; group.add(m); all.push(m);
  };
  const tone = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}';

  // Shafts slant down the sun's own direction and turn about it to face you.
  let a = [], b = [], n = Math.round(A.shafts * few);
  const tall = trees.filter((t) => t.type === 'pine');
  for (let i = 0; i < n && tall.length; i++) { const t = tall[(r() * tall.length) | 0], x = t.x + (r() - 0.5) * 5, z = t.z + (r() - 0.5) * 5; a.push(x, getHeight(x, z) - 0.5, z); b.push(14 + r() * 8, 0.5 + r() * 1.1, r()); }
  n = a.length / 3;
  if (n) add([['at', a, 3], ['dim', b, 3]], n, { blending: THREE.AdditiveBlending }, `attribute vec3 at, dim; uniform vec3 sun; void main(){
      vec3 mid = at + sun * dim.x * .5, side = normalize(cross(sun, cameraPosition - mid)); vec3 p = at + sun * dim.x * position.y + side * position.x * dim.y * (1. + .5 * (1. - position.y));
      float d = distance(cameraPosition, mid); vU = vec2(position.x, position.y); vR = dim.z; vA = uOpen * smoothstep(5., 14., d) * (1. - smoothstep(45., 105., d));
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
    `uniform vec3 tint; void main(){ float e = 1. - vU.x * vU.x, s = .55 + .45 * n1(vec2(vU.x * 3.5 + vR * 40., uTime * .12 + vR * 9.));
      float k = vA * e * e * s * smoothstep(0., .4, vU.y) * (1. - smoothstep(.5, 1., vU.y)); gl_FragColor = vec4(tint * k, 1.);${tone}`,
    { sun: { value: sun.clone().normalize() }, tint: { value: new THREE.Color(bio.sun.color).multiplyScalar(LOW ? 0.12 : 0.5) } });

  a = []; b = []; n = Math.round(A.mist * few);
  for (let i = 0; i < n; i++) { const z = ((i + r()) / n * 2 - 1) * map.halfDepth, s = map.scale; a.push(riverX(z / s) * s + (r() - 0.5) * 7, map.waterY + 0.1, z); b.push(9 + r() * 9, 1.6 + r() * 1.8, r()); }
  if (n) add([['at', a, 3], ['dim', b, 3]], n, {}, `attribute vec3 at, dim; void main(){
      vec3 c = at; c.z += sin(uTime * .05 + dim.z * 20.) * 5.; c.x += sin(uTime * .07 + dim.z * 50.) * 1.5; vec3 to = cameraPosition - c; vec2 f = normalize(to.xz + 1e-3);
      vec3 p = c + vec3(f.y, 0., -f.x) * position.x * dim.x + vec3(0., position.y * dim.y, 0.); float d = length(to);
      vU = vec2(position.x, position.y); vR = dim.z; vA = uOpen * smoothstep(6., 22., d) * (1. - smoothstep(120., 260., d)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
    `uniform vec3 tint; void main(){ vec2 q = vec2(vU.x * 2.2 + vR * 30. + uTime * .03, vU.y * 1.6 - uTime * .02); float w = n1(q) * .6 + n1(q * 2.3 + 7.) * .4;
      float e = (1. - vU.x * vU.x) * smoothstep(0., .18, vU.y) * (1. - smoothstep(.25, 1., vU.y + (w - .5) * .5)); gl_FragColor = vec4(tint, vA * e * smoothstep(.15, .8, w) * .42);${tone}`,
    { tint: { value: new THREE.Color(bio.sky.horizon).multiplyScalar(0.95) } });

  // Leaves live in a box that wraps around the camera, so a handful is enough.
  a = []; n = Math.round(A.leaves * few);
  for (let i = 0; i < n; i++) a.push(r(), r(), r(), r());
  if (n) add([['at', a, 4]], n, {}, `attribute vec4 at; void main(){ vec3 B = vec3(34., 13., 34.);
      vec3 o = at.xyz * B + vec3(uTime * (.7 + at.w * .5) + sin(uTime * .8 + at.w * 40.) * .6, -uTime * (.55 + at.w * .4), uTime * .35 + cos(uTime * .7 + at.w * 60.) * .6);
      o = mod(o - cameraPosition, B) - B * .5; float t = uTime * (1.4 + at.w * 2.) + at.w * 30.; vec3 u = vec3(cos(t), sin(t * .7) * .5, sin(t)), v = normalize(cross(u, vec3(sin(t * .6), .4, cos(t * 1.1))));
      float d = length(o); vU = vec2(position.x, position.y); vR = at.w; vA = uOpen * smoothstep(1.5, 3.5, d) * (1. - smoothstep(13., 17., d));
      gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + o + (u * position.x * .035 + v * (position.y - .5) * .12) * step(.02, vA), 1.); }`,
    `uniform vec3 tint; void main(){ float w = sin(3.14159 * pow(vU.y, .8)); if (abs(vU.x) > w || vA < .3) discard; gl_FragColor = vec4(mix(vec3(.62, .36, .05), vec3(.48, .13, .03), vR) * (.7 + .5 * step(0., vU.x)) * tint, 1.);${tone}`,
    { tint: { value: new THREE.Color(1.3, 1.25, 1.1) } });

  return { all, update(camera) { open.value = THREE.MathUtils.smoothstep(camera.fov, 22, 50); for (const m of all) m.visible = open.value > 0.01; } };
}
