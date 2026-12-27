// The camera after a kill. 'reveal' shows the loser where the shot came from.
// 'bullet' closes the match: ride the round from the muzzle to the target.
// All of it plays at full speed.
import * as THREE from 'three';
import * as sfx from './audio.js';
import { POSE_HEIGHTS } from './soldier.js';

export const REVEAL_TIME = 5.6, BULLET_TIME = 5;
const LAUNCH = 0.4, FLIGHT = 0.55, ARRIVE = 0.13, IMPACT = LAUNCH + FLIGHT + ARRIVE;
const $ = (id) => document.getElementById(id), UP = new THREE.Vector3(0, 1, 0);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = THREE.MathUtils.clamp, ease = (t) => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };

function bulletMesh() {
  const g = new THREE.LatheGeometry([[0, 0], [0.012, 0], [0.0135, 0.006], [0.0135, 0.045], [0.0115, 0.062], [0.007, 0.078], [0, 0.088]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
  g.rotateX(-Math.PI / 2); // nose toward -Z
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xe39a4e, metalness: 0.55, roughness: 0.28, emissive: 0x6b3510, emissiveIntensity: 0.55 }));
  m.scale.setScalar(1.7);
  return m;
}

// Ragged smoke, not a neat ball.
let puffMap = null;
function puffTex() {
  if (puffMap) return puffMap;
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 128;
  for (let i = 0; i < 34; i++) {
    const a = i * 2.4, r = 34 * Math.sqrt(i / 34), x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, s = 14 + (i * 7) % 13, k = g.createRadialGradient(x, y, 0, x, y, s), v = 205 + (i * 37) % 50;
    k.addColorStop(0, `rgba(${v},${v},${v},.34)`); k.addColorStop(1, `rgba(${v},${v},${v},0)`); g.fillStyle = k; g.fillRect(0, 0, 128, 128);
  }
  puffMap = new THREE.CanvasTexture(c); puffMap.colorSpace = THREE.SRGBColorSpace; return puffMap;
}

export class KillCam {
  // shooter / victim: { feet, pose, rig, yaw }. from, to: the bullet's path.
  constructor(game, kind, { from, to, shooter, victim, onImpact, onFall }) {
    Object.assign(this, { game, kind, from: from.clone(), to: to.clone(), shooter, victim, onImpact, onFall, t: 0, fov: 70, hit: false, bits: [], own: [] });
    this.eye = game.camera.position.clone(); this.q0 = game.camera.quaternion.clone(); this.fov0 = game.camera.fov;
    this.pos = this.eye.clone(); this.look = this.to.clone(); this.roll = 0;
    this.dir = this.to.clone().sub(this.from); this.dist = this.dir.length(); this.dir.normalize();
    this.side = new THREE.Vector3().crossVectors(this.dir, UP).normalize();
    document.body.classList.add('cine');
    if (kind === 'bullet') this.setupBullet(); else this.setupReveal();
  }

  // The spot around `target` with the least in the way, there and at any `also`
  // points. `front` is the direction to look back from.
  viewOf(target, front, dist, angles, also = []) {
    const w = this.game.world, a0 = Math.atan2(front.x, front.z), p = new THREE.Vector3(); let best = null, most = -1;
    for (const d of [dist, dist * 0.7]) for (const up of [0.4, 1, 1.8]) for (const a of angles) {
      p.set(target.x + Math.sin(a0 + a) * d, target.y + up, target.z + Math.cos(a0 + a) * d);
      p.y = Math.max(p.y, w.getHeight(p.x, p.z) + 0.75); // over the grass
      if (!w.clearView(p, target)) continue;
      let n = w.clearView(target, p) ? 2 : 0; for (const q of also) if (w.clearView(p, q)) n += 1.5;
      if (n > most) { most = n; best = p.clone(); if (n >= 2 + also.length * 1.5) return best; }
    }
    return best || p.copy(target).addScaledVector(front, dist * 0.65).addScaledVector(UP, 0.8).clone();
  }

  chest(who, k = 0.72) { return who.feet.clone().addScaledVector(UP, POSE_HEIGHTS[who.pose].head * k); }

  // ---------------- "They shot you from here" ----------------
  setupReveal() {
    this.goal = this.chest(this.shooter);
    const back = this.eye.clone().sub(this.goal).setY(0).normalize();
    this.close = this.viewOf(this.goal, back, 4.6, [0.45, -0.45, 0.8, -0.8, 0.1, 1.3, -1.3]);
    this.faceQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(this.eye, this.goal, UP));
    this.tight = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(5.5 / this.dist)), 3.5, 40); // they fill about a third of the view
    $('spotDist').textContent = `${Math.round(this.dist)} metres, ${{ stand: 'standing', crouch: 'crouching', prone: 'prone' }[this.shooter.pose]}`;
  }
  reveal(cam) {
    const t = this.t, turn = ease((t - 0.45) / 0.9), fly = ease((t - 2.5) / 1.3);
    const slump = ease(t / 0.45) * (1 - turn);
    if (!fly) {
      cam.position.copy(this.eye); cam.position.y -= slump * 0.35;
      cam.quaternion.slerpQuaternions(this.q0, this.faceQ, turn); cam.rotateZ(slump * 0.35);
      this.fov = THREE.MathUtils.lerp(this.fov0, this.tight, ease((t - 0.95) / 0.8));
    } else {
      cam.position.lerpVectors(this.eye, this.close, fly); cam.position.y += Math.sin(fly * Math.PI) * Math.min(14, this.dist * 0.07);
      const drift = Math.max(0, t - 3.6) * 0.12; cam.position.addScaledVector(this.side, drift * fly);
      cam.position.y = Math.max(cam.position.y, this.game.world.getHeight(cam.position.x, cam.position.z) + 0.35);
      cam.lookAt(this.goal);
      this.fov = THREE.MathUtils.lerp(this.tight, 46, Math.min(1, fly * 1.6));
    }
    this.label = turn > 0.9;
  }

  // ---------------- The last shot ----------------
  setupBullet() {
    const g = this.game, w = g.world, glow = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    for (const x of [...g.tracers, ...g.effects]) { x.ttl = 0; (x.obj || x.line).visible = false; } // sized to be seen from across the map
    this.bullet = bulletMesh(); this.add(this.bullet);
    const trail = new THREE.ConeGeometry(0.016, 1, 12, 1, true); trail.rotateX(-Math.PI / 2); trail.translate(0, 0, 0.5);
    this.trail = new THREE.Mesh(trail, glow(0xfff1d6, 0.3)); this.add(this.trail);
    this.aim = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), this.dir);
    // Out in front of the muzzle, looking back at the shooter.
    const spot = (k) => this.from.clone().addScaledVector(this.dir, 1.25).addScaledVector(this.side, k).addScaledVector(UP, 0.05);
    this.muzzleCam = [0.6, -0.6, 0.35, -0.35].map(spot).find((p) => p.y > w.getHeight(p.x, p.z) + 0.25 && w.clearView(p, this.from)) || spot(0.3).addScaledVector(UP, 0.5);
    // Beside the target, so the body is thrown across the frame.
    this.front = this.dir.clone().negate().setY(0).normalize();
    // It has to see where they'll land, too.
    const land = [0.7, 1.4].map((d) => { const q = this.victim.feet.clone().addScaledVector(this.front, -d); q.y = w.supportHeight(q.x, q.z, q.y + 0.5) + 0.35; return q; });
    this.hitCam = this.viewOf(this.to, this.front, 3.1, [1.05, -1.05, 1.35, -1.35, 0.7, -0.7, 0.35, -0.35, 1.7, -1.7], land);
    this.low = this.chest(this.victim, 0.35); this.low.y = Math.min(this.low.y, this.victim.feet.y + 0.35);
    this.blast(this.from, this.dir, 1);
    // Streaks of air that rush by on the way.
    const line = new THREE.BoxGeometry(0.006, 0.006, 2.6);
    this.air = Array.from({ length: 16 }, (_, i) => { const m = new THREE.Mesh(line, glow(0xffffff, 0.2)), an = i * 2.4, rad = 0.35 + (i % 5) * 0.28; m.userData = { x: Math.cos(an) * rad, y: Math.sin(an) * rad, z: i / 16 }; this.add(m); return m; });
    sfx.bulletCam(FLIGHT, IMPACT);
    this.ride(0);
  }
  add(o) { o.frustumCulled = false; this.game.scene.add(o); this.own.push(o); }

  // A burst of light, sparks and dust, thrown along `dir`.
  blast(at, dir, muzzle) {
    const g = this.game, hot = g.post ? 2.2 : 1;
    const puff = (color, size, v, { grow = 1, life = 0.6, drag = 5, fall = 3, add = false, alpha = 0.8 } = {}) => {
      const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: add ? g.glintTexture : puffTex(), color, transparent: true, opacity: alpha, depthWrite: false, rotation: Math.random() * 6.3, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));
      if (add) o.material.color.multiplyScalar(hot);
      o.position.copy(at); o.scale.setScalar(size); this.bits.push({ o, v, age: 0, grow, life, drag, fall, alpha }); this.add(o);
    };
    const fling = (along, wide) => dir.clone().multiplyScalar(along).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.35, Math.random() - 0.5).multiplyScalar(wide));
    puff(0xffe2a8, muzzle ? 0.26 : 0.6, new THREE.Vector3(), { add: true, life: 0.07, grow: 4, fall: 0, alpha: 1 });
    if (muzzle) {
      for (let i = 0; i < 7; i++) puff(0xffb050, 0.12 - i * 0.01, dir.clone().multiplyScalar(2 + i * 1.6), { add: true, life: 0.09, fall: 0, grow: 3, alpha: 1 });
      for (let i = 0; i < 12; i++) puff(0xd8d2c4, 0.09 + Math.random() * 0.1, fling(1 + Math.random() * 5, 3.4), { life: 0.75, grow: 4.5, fall: -0.4, alpha: 0.3 });
      return;
    }
    for (let i = 0; i < 26; i++) puff(i % 2 ? 0xffd48a : 0xfff0cf, 0.03 + Math.random() * 0.03, fling(i % 3 ? 5 + Math.random() * 9 : -3 - Math.random() * 4, 7), { add: true, life: 0.22 + Math.random() * 0.25, drag: 3, fall: 9, grow: 0, alpha: 1 });
    for (let i = 0; i < 22; i++) puff([0xc9b083, 0xa08a62, 0x7d7054][i % 3], 0.12 + Math.random() * 0.14, fling(i % 4 ? 2 + Math.random() * 6 : -1 - Math.random() * 2.5, 3.6), { life: 0.55 + Math.random() * 0.5, grow: 3.2, fall: 0.6, alpha: 0.55 });
  }

  ride(dt) {
    const t = this.t, far = this.dist - 2.2;
    // Out of the barrel, then faster and faster until it lands.
    const u = clamp((t - LAUNCH) / FLIGHT, 0, 1), s = t < LAUNCH ? Math.min(5 + t * 60, far) * Math.min(1, t * 22) : t < LAUNCH + FLIGHT ? 3 + (far - 3) * (0.45 * u + 0.55 * u ** 2.4) : far + 2.2 * clamp((t - LAUNCH - FLIGHT) / ARRIVE, 0, 1);
    const b = this.bullet, live = t < IMPACT, chase = t >= LAUNCH && t < LAUNCH + FLIGHT; b.visible = this.trail.visible = live;
    b.position.copy(this.from).addScaledVector(this.dir, s); b.quaternion.copy(this.aim); b.rotateZ(t * 60);
    this.at = b.position;
    this.trail.position.copy(b.position); this.trail.quaternion.copy(this.aim); this.trail.scale.set(1, 1, Math.min(s, chase ? 1.6 : 4)); this.trail.material.opacity = chase ? 0.16 : t < LAUNCH ? 0.2 : 0.55;
    for (const m of this.air) { m.visible = chase; if (!chase) continue; const { x, y, z } = m.userData, k = ((z - s * 0.055) % 1 + 1) % 1; m.position.copy(b.position).addScaledVector(this.dir, 14 * k - 2).addScaledVector(this.side, x).addScaledVector(UP, y); m.quaternion.copy(this.aim); m.material.opacity = 0.22 * u; }
    if (!live && !this.hit) this.strike();
    if (t > IMPACT + 1.05 && this.onFall) { this.onFall(); this.onFall = null; }
    for (const p of this.bits) {
      p.v.multiplyScalar(Math.exp(-p.drag * dt)); p.v.y -= p.fall * dt; p.o.position.addScaledVector(p.v, dt); p.age += dt;
      p.o.material.opacity = p.alpha * Math.max(0, 1 - p.age / p.life) ** 1.4; p.o.scale.multiplyScalar(1 + dt * p.grow * Math.exp(-p.age * 3)); p.o.visible = p.age < p.life;
    }
  }
  strike() {
    this.hit = true;
    this.blast(this.to, this.dir, 0);
    this.onImpact?.();
  }
  film(cam) {
    const t = this.t, jolt = (amp) => { cam.position.x += (Math.random() - 0.5) * amp; cam.position.y += (Math.random() - 0.5) * amp; cam.rotateZ((Math.random() - 0.5) * amp * 1.2); cam.rotateX((Math.random() - 0.5) * amp * 0.5); };
    if (t < LAUNCH) { // the shot
      cam.position.copy(this.muzzleCam).addScaledVector(this.dir, t * 0.9);
      cam.lookAt(this.from.clone().addScaledVector(this.dir, -0.45)); this.fov = 58 + 10 * Math.exp(-t * 9); jolt(calm ? 0 : 0.09 * Math.exp(-t * 11));
    } else if (t < LAUNCH + FLIGHT) { // tearing along behind it
      const k = (t - LAUNCH) / FLIGHT;
      cam.position.copy(this.at).addScaledVector(this.dir, -0.42 - 0.3 * k).addScaledVector(UP, 0.07).addScaledVector(this.side, 0.05);
      cam.lookAt(this.at.clone().addScaledVector(this.dir, 5)); cam.rotateZ(0.16 * Math.sin(k * Math.PI)); this.fov = 62 + 44 * k * k; jolt(calm ? 0 : 0.012 + 0.03 * k * k);
    } else { // it lands
      const k = Math.max(0, t - IMPACT), r = this.hitCam.clone().sub(this.to), settle = ease(k / 1.5), kick = this.hit ? Math.exp(-k * 8) : 0;
      const body = this.game.rag;
      // Keep the body in the middle of the picture, a beat behind it.
      this.eyeOn ??= this.to.clone(); if (body && this.hit) this.eyeOn.lerp(new THREE.Vector3().addVectors(body.p.neck.x, body.p.hips.x).multiplyScalar(0.5), 0.12);
      const follow = this.eyeOn.clone().sub(this.to).multiplyScalar(0.8); follow.y *= 0.7;
      cam.position.copy(this.to).add(follow).add(r.applyAxisAngle(UP, k * 0.05).multiplyScalar(1 - 0.1 * (this.hit ? 1 - kick : 0) + 0.16 * settle));
      cam.position.y = Math.max(cam.position.y, this.game.world.getHeight(cam.position.x, cam.position.z) + 0.6);
      cam.lookAt(this.eyeOn);
      this.fov = 50 - 9 * kick + 4 * settle; jolt(calm ? 0 : 0.17 * kick);
    }
  }

  update(dt) { this.t += dt; if (this.kind === 'bullet') this.ride(dt); }
  frame(cam) {
    if (this.kind === 'bullet') { if (this.at) this.film(cam); } else this.reveal(cam);
    cam.updateMatrixWorld();
    const el = $('spot'); el.classList.toggle('hidden', !this.label);
    if (this.label) {
      cam.fov = this.fov; cam.updateProjectionMatrix();
      const p = this.shooter.feet.clone().addScaledVector(UP, POSE_HEIGHTS[this.shooter.pose].head + 0.35).project(cam);
      el.style.transform = `translate(${((p.x + 1) / 2 * innerWidth).toFixed(1)}px, ${Math.max(90, (1 - p.y) / 2 * innerHeight).toFixed(1)}px)`;
    }
  }
  // Grass lies down where the camera and the body are.
  flatten([a, b]) {
    const w = this.game.world, body = this.kind === 'bullet' ? this.eyeOn || this.victim.feet : this.shooter.feet;
    a.copy(this.game.camera.position); a.y = w.getHeight(a.x, a.z); b.copy(body); b.y = w.getHeight(b.x, b.z);
  }
  dispose() {
    for (const o of this.own) { this.game.scene.remove(o); if (!o.isSprite) o.geometry.dispose(); o.material.dispose(); }
    $('spot').classList.add('hidden'); document.body.classList.remove('cine');
  }
}
