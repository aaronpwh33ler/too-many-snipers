// High-tier image pipeline: the scene renders to an HDR buffer, then ambient
// occlusion, height fog, light shafts and bloom are combined and tone mapped.
// The fast tier skips all of this and tone maps straight to the screen.
import * as THREE from 'three';
import { sunVector } from './scenery.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const DEPTH = `
  uniform sampler2D tDepth; uniform mat4 invProj; uniform vec2 nf;
  float raw(vec2 p){ return texture2D(tDepth, p).x; }
  float viewZ(float d){ return (nf.x * nf.y) / ((nf.y - nf.x) * d - nf.y); }
  vec3 viewPos(vec2 p, float d){ vec4 v = invProj * vec4(vec3(p, d) * 2. - 1., 1.); return v.xyz / v.w; }`;

export class Post {
  constructor(renderer, world) {
    this.r = renderer; this.world = world;
    this.ao = this.shafts = this.bloom = true;
    const hdr = { type: THREE.HalfFloatType, depthBuffer: false };
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.scene.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.aoA = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }); this.aoB = this.aoA.clone();
    this.shaft = new THREE.WebGLRenderTarget(4, 4, hdr);
    this.mips = Array.from({ length: 5 }, () => new THREE.WebGLRenderTarget(4, 4, hdr));
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;

    const bio = world.bio, D = { tDepth: { value: this.scene.depthTexture }, invProj: { value: new THREE.Matrix4() }, nf: { value: new THREE.Vector2() } };
    this.D = D;
    const mat = (uniforms, fragmentShader, extra) => new THREE.ShaderMaterial({ vertexShader: VS, uniforms, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...extra });

    this.mAO = mat({ ...D, proj: { value: new THREE.Matrix4() } }, `varying vec2 vUv; uniform mat4 proj; ${DEPTH}
      void main(){
        float d = raw(vUv); if (d >= 1.) { gl_FragColor = vec4(1.); return; }
        vec3 p = viewPos(vUv, d), n = normalize(cross(dFdx(p), dFdy(p)));
        float zoom = proj[1][1] / 1.43, near = -p.z / zoom;          // apparent distance, so a scope keeps its contact shadows
        float R = clamp(near * .22, .9, 4.5), a = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) * 6.283, occ = 0.;
        for (int i = 0; i < 12; i++) {
          float f = (float(i) + .5) / 12., t = a + float(i) * 2.4, z = 1. - f * .92, s = sqrt(1. - z * z);
          vec3 up = abs(n.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.), tx = normalize(cross(up, n)), ty = cross(n, tx);
          vec3 q = p + (tx * cos(t) * s + ty * sin(t) * s + n * z) * R * mix(.15, 1., f * f) + n * .02 * R;
          vec4 c = proj * vec4(q, 1.); vec2 u = c.xy / c.w * .5 + .5; float sz = viewZ(raw(u));
          occ += step(q.z + .02 * R, sz) * smoothstep(0., 1., R / max(abs(p.z - sz), 1e-3));
        }
        gl_FragColor = vec4(vec3(mix(pow(1. - occ / 12., 2.2), 1., smoothstep(90., 230., near))), 1.);
      }`);
    this.mBlur = mat({ ...D, t: { value: null }, px: { value: new THREE.Vector2() } }, `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; ${DEPTH}
      void main(){ float z = viewZ(raw(vUv)), s = 0., w = 0.;
        for (int x = -2; x <= 1; x++) for (int y = -2; y <= 1; y++) { vec2 u = vUv + (vec2(x, y) + .5) * px; float k = exp(-abs(viewZ(raw(u)) - z) * 6. / max(-z * .05, .3)) + 1e-4; s += texture2D(t, u).x * k; w += k; }
        gl_FragColor = vec4(vec3(s / w), 1.); }`);
    this.mDown = mat({ t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } }, `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first;
      vec4 tap(vec2 o){ vec3 c = min(texture2D(t, vUv + o * px).rgb, vec3(40.)); float l = max(c.r, max(c.g, c.b));
        if (first > .5) c *= smoothstep(2.1, 3.6, l);            // only true light sources pass
        return vec4(c, 1.) / (1. + l * first); }                 // weigh down single hot pixels
      void main(){ vec4 s = tap(vec2(0.)) * 4. + tap(vec2(-1.)) + tap(vec2(1.)) + tap(vec2(1., -1.)) + tap(vec2(-1., 1.)); gl_FragColor = vec4(s.rgb / s.a, 1.); }`);
    this.mUp = mat({ t: { value: null }, px: { value: new THREE.Vector2() } }, `varying vec2 vUv; uniform sampler2D t; uniform vec2 px;
      void main(){ vec3 s = vec3(0.); for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture2D(t, vUv + vec2(x, y) * px).rgb * float((2 - abs(x)) * (2 - abs(y))); gl_FragColor = vec4(s / 16., 1.); }`, { blending: THREE.AdditiveBlending, transparent: true });
    this.mShaft = mat({ ...D, sun: { value: new THREE.Vector3() } }, `varying vec2 vUv; uniform vec3 sun; ${DEPTH}
      void main(){ vec2 st = (sun.xy - vUv) / 32.; float j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))), s = 0., w = 1.; vec2 u = vUv + st * j;
        for (int i = 0; i < 32; i++) { vec2 c = clamp(u, 0., 1.); s += step(1., raw(c)) * w * (1. - smoothstep(.0, .55, distance(c, sun.xy))); w *= .965; u += st; }
        gl_FragColor = vec4(vec3(s / 32. * sun.z), 1.); }`);
    this.mOut = mat({
      ...D, t: { value: this.scene.texture }, tAO: { value: this.aoB.texture }, tB: { value: this.mips[0].texture }, tS: { value: this.shaft.texture }, on: { value: new THREE.Vector3(1, 1, 1) },
      camW: { value: new THREE.Matrix4() }, sun: { value: sunVector(bio) }, sunC: { value: new THREE.Color(bio.sun.color) }, haze: { value: new THREE.Color(bio.sky.horizon) }, fogP: { value: new THREE.Vector3(bio.mist, 15 * world.map.scale, world.map.waterY) },
    }, `varying vec2 vUv; uniform sampler2D t, tAO, tB, tS; uniform vec3 on, sun, sunC, haze, fogP; uniform mat4 camW; ${DEPTH}
      void main(){
        vec3 c = texture2D(t, vUv).rgb; float d = raw(vUv);
        vec3 v = viewPos(vUv, d), dir = normalize((camW * vec4(v, 0.)).xyz); float dist = d >= 1. ? 1400. : length(v), lum = dot(c, vec3(.3, .59, .11));
        float ao = on.x > .5 ? texture2D(tAO, vUv).x : 1.;
        c *= mix(mix(vec3(.16, .18, .24), vec3(1.), ao), vec3(1.), smoothstep(.9, 2.4, lum) * .6);   // cool, never black
        // Mist pools in the valley: density falls off with height, integrated along the ray.
        float h0 = camW[3].y - fogP.z, k = dir.y / fogP.y, f = abs(k) < 1e-4 ? dist : (1. - exp(-clamp(k * dist, -30., 30.))) / k;
        float od = fogP.x * exp(-h0 / fogP.y) * max(f, 0.), s = max(dot(dir, sun), 0.);
        c = mix(c, haze * .92 + sunC * (.12 + .75 * pow(s, 8.)), min(1. - exp(-od), .45));
        if (on.z > .5) c += sunC * texture2D(tS, vUv).rgb * (.25 + .75 * pow(s, 3.));
        if (on.y > .5) c += texture2D(tB, vUv).rgb * .2;
        c *= 1. - .22 * smoothstep(.45, .95, length(vUv - .5) * 1.25);
        c = max(mix(vec3(dot(c, vec3(.3, .59, .11))), c, 1.1), 0.); c = .4 * pow(c / .4, vec3(1.1));   // a touch of grade
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`, { toneMapped: true });
    this.resize();
  }

  resize() {
    const s = this.r.getDrawingBufferSize(new THREE.Vector2()), w = s.x, h = s.y, z = (rt, k) => rt.setSize(Math.max(2, w / k | 0), Math.max(2, h / k | 0));
    z(this.scene, 1); z(this.aoA, 2); z(this.aoB, 2); z(this.shaft, 4); this.mips.forEach((m, i) => z(m, 2 << i));
  }

  pass(mat, target, src) {
    if (src) { mat.uniforms.t.value = src.texture; mat.uniforms.px.value.set(1 / src.width, 1 / src.height); }
    this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.quad, this.cam);
  }

  render(scene, camera) {
    const r = this.r, auto = r.autoClear;
    r.setRenderTarget(this.scene); r.render(scene, camera);
    this.D.invProj.value.copy(camera.projectionMatrixInverse); this.D.nf.value.set(camera.near, camera.far);
    r.autoClear = false;
    if (this.ao) { this.mAO.uniforms.proj.value.copy(camera.projectionMatrix); this.pass(this.mAO, this.aoA); this.pass(this.mBlur, this.aoB, this.aoA); }
    const sv = this.mOut.uniforms.sun.value, p = sv.clone().multiplyScalar(1000).add(camera.position).project(camera);
    const facing = camera.getWorldDirection(new THREE.Vector3()).dot(sv), off = Math.max(Math.abs(p.x), Math.abs(p.y));
    const power = this.shafts && facing > 0 ? Math.max(0, 1 - Math.max(0, off - 0.9) / 1.1) : 0;
    if (power > 0) { this.mShaft.uniforms.sun.value.set(p.x / 2 + 0.5, p.y / 2 + 0.5, power * 0.9); this.pass(this.mShaft, this.shaft); }
    if (this.bloom) {
      const m = this.mips;
      m.forEach((t, i) => { this.mDown.uniforms.first.value = i ? 0 : 1; this.pass(this.mDown, t, i ? m[i - 1] : this.scene); });
      for (let i = m.length - 1; i > 0; i--) this.pass(this.mUp, m[i - 1], m[i]);
    }
    // Thin the mist through a scope: it sets the mood, it must never hide a player.
    this.mOut.uniforms.fogP.value.x = this.world.bio.mist * Math.min(1, 0.25 + camera.fov / 90);
    this.mOut.uniforms.on.value.set(this.ao, this.bloom, power > 0); this.mOut.uniforms.camW.value.copy(camera.matrixWorld);
    this.quad.material = this.mOut; r.setRenderTarget(null); r.render(this.quad, this.cam);
    r.autoClear = auto;
  }

  dispose() { for (const t of [this.scene, this.aoA, this.aoB, this.shaft, ...this.mips]) t.dispose(); }
}
