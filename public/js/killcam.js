// The camera after a kill. 'reveal' shows the loser where the shot came from.
// 'bullet' closes the match: ride the round from the muzzle to the target.
import * as THREE from 'three';
import * as sfx from './audio.js';
import { POSE_HEIGHTS } from './soldier.js';

export const REVEAL_TIME = 5.6, BULLET_TIME = 6.4;
const LAUNCH = 0.85, FLIGHT = 1.35, ARRIVE = 0.8, IMPACT = LAUNCH + FLIGHT + ARRIVE;
const $ = (id) => document.getElementById(id), UP = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp, ease = (t) => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };

function bulletMesh() {
  const g = new THREE.LatheGeometry([[0, 0], [0.012, 0], [0.0135, 0.006], [0.0135, 0.045], [0.0115, 0.062], [0.007, 0.078], [0, 0.088]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
  g.rotateX(-Math.PI / 2); // nose toward -Z
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xe39a4e, metalness: 0.55, roughness: 0.28, emissive: 0x6b3510, emissiveIntensity: 0.55 }));
  m.scale.setScalar(1.7);
  return m;
}

export class KillCam {
  // shooter / victim: { feet, pose, rig, yaw }. from, to: the bullet's path.
  constructor(game, kind, { from, to, shooter, victim, onImpact, onFall }) {
    Object.assign(this, { game, kind, from: from.clone(), to: to.clone(), shooter, victim, onImpact, onFall, t: 0, fov: 70, slow: 1, hit: false, bits: [], own: [] });
    this.eye = game.camera.position.clone(); this.q0 = game.camera.quaternion.clone(); this.fov0 = game.camera.fov;
    this.pos = this.eye.clone(); this.look = this.to.clone(); this.roll = 0;
    this.dir = this.to.clone().sub(this.from); this.dist = this.dir.length(); this.dir.normalize();
    this.side = new THREE.Vector3().crossVectors(this.dir, UP).normalize();
    document.body.classList.add('cine');
    if (kind === 'bullet') this.setupBullet(); else this.setupReveal();
  }

  // Somewhere around `target` with nothing in the way. `front` is the direction to look back from.
  viewOf(target, front, dist, angles) {
    const w = this.game.world, a0 = Math.atan2(front.x, front.z), p = new THREE.Vector3();
    for (const d of [dist, dist * 0.65]) for (const up of [0.35, 0.9, 1.7]) for (const a of angles) {
      p.set(target.x + Math.sin(a0 + a) * d, target.y + up, target.z + Math.cos(a0 + a) * d);
      p.y = Math.max(p.y, w.getHeight(p.x, p.z) + 0.4);
      if (w.clearView(p, target) && w.clearView(target, p)) return p.clone();
    }
    return p.set(target.x, target.y, target.z).addScaledVector(front, dist * 0.65).addScaledVector(UP, 0.8).clone();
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
    const g = this.game, w = g.world;
    for (const x of [...g.tracers, ...g.effects]) x.ttl = 0; // sized to be seen from across the map
    this.bullet = bulletMesh(); this.add(this.bullet);
    const trail = new THREE.ConeGeometry(0.03, 1, 12, 1, true); trail.rotateX(-Math.PI / 2); trail.translate(0, 0, 0.5);
    this.trail = new THREE.Mesh(trail, new THREE.MeshBasicMaterial({ color: 0xfff1d6, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    this.add(this.trail);
    this.rings = Array.from({ length: 5 }, () => { const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })); this.add(m); return m; });
    this.aim = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), this.dir);
    // Out in front of the muzzle, looking back at the shooter.
    const spot = (k) => this.from.clone().addScaledVector(this.dir, 2.7).addScaledVector(this.side, k).addScaledVector(UP, 0.12);
    this.muzzleCam = [0.8, -0.8, 0.35, -0.35].map(spot).find((p) => p.y > w.getHeight(p.x, p.z) + 0.25 && w.clearView(p, this.from)) || spot(0.3).addScaledVector(UP, 0.5);
    // Beside the target. The bullet crosses the frame.
    this.front = this.dir.clone().negate().setY(0).normalize();
    this.hitCam = this.viewOf(this.to, this.front, 3.3, [1.0, -1.0, 0.6, -0.6, 1.5, -1.5, 0.2]);
    this.low = this.chest(this.victim, 0.35); this.low.y = Math.min(this.low.y, this.victim.feet.y + 0.35);
    sfx.bulletCam();
    g.spawnSprite(g.glintTexture, this.from, g.post ? 0.5 : 0.4, 0.16).material.color.setScalar(g.post ? 1.6 : 1); // bloom does the rest
  }
  add(o) { o.frustumCulled = false; this.game.scene.add(o); this.own.push(o); }

  ride(dt) {
    const t = this.t, far = Math.max(this.dist - 2.4, 3.2);
    let s = t < LAUNCH ? 3.1 * (t / LAUNCH) : t < LAUNCH + FLIGHT ? 3.1 + (far - 3.1) * ease((t - LAUNCH) / FLIGHT) : far + (this.dist - far) * (t - LAUNCH - FLIGHT) / ARRIVE;
    s = Math.min(s, this.dist);
    const b = this.bullet, live = t < IMPACT; b.visible = this.trail.visible = live;
    b.position.copy(this.from).addScaledVector(this.dir, s); b.quaternion.copy(this.aim); b.rotateZ(t * 26);
    this.at = b.position;
    this.trail.position.copy(b.position); this.trail.quaternion.copy(this.aim); this.trail.scale.set(1, 1, Math.min(s, t < LAUNCH ? 1.2 : 2.2));
    this.rings.forEach((r, i) => { // shock rings left hanging behind the round
      const k = ((t * 1.7 + i / 5) % 1), back = k * (t > LAUNCH && t < LAUNCH + FLIGHT ? 0.45 : 1.5); r.visible = live && s > back + 0.2;
      r.position.copy(b.position).addScaledVector(this.dir, -back); r.quaternion.copy(this.aim); r.scale.setScalar(0.03 + k * 0.13); r.material.opacity = 0.3 * (1 - k) ** 2;
    });
    this.slow = live ? 0.35 : t < IMPACT + 0.75 ? 0.4 : 1.15;
    if (!live && !this.hit) this.strike();
    if (t > IMPACT + 0.7 && this.onFall) { this.onFall(); this.onFall = null; }
    for (const p of this.bits) { p.v.y -= 5 * dt * this.slow; p.o.position.addScaledVector(p.v, dt * this.slow); p.age += dt * this.slow; p.o.material.opacity = Math.max(0, 0.95 - p.age * 1.3); p.o.scale.multiplyScalar(1 + dt * this.slow * p.grow); }
  }
  strike() {
    const g = this.game; this.hit = true;
    g.spawnSprite(g.glintTexture, this.to, g.post ? 0.4 : 0.45, 0.14).material.color.setScalar(g.post ? 1.4 : 1);
    for (let i = 0; i < 46; i++) { // dust and threads, thrown on past them
      const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: g.glintTexture, color: i % 3 ? 0xb9a27c : 0x6f6650, transparent: true, depthWrite: false }));
      o.position.copy(this.to); o.scale.setScalar(0.02 + Math.random() ** 2 * 0.07);
      const v = this.dir.clone().multiplyScalar(i % 4 ? 2.2 + Math.random() * 3 : -1.4).add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(2.4));
      this.bits.push({ o, v, age: 0, grow: 0.4 + Math.random() }); this.add(o);
    }
    this.onImpact?.();
  }
  film(cam) {
    const t = this.t;
    if (t < LAUNCH) { // the shot
      cam.position.copy(this.muzzleCam).addScaledVector(this.dir, t * 0.35);
      cam.lookAt(this.from.clone().lerp(this.at, 0.35)); this.fov = 52;
    } else if (t < LAUNCH + FLIGHT) { // riding along behind it
      const k = (t - LAUNCH) / FLIGHT, back = 0.62 + 0.35 * Math.sin(k * Math.PI);
      cam.position.copy(this.at).addScaledVector(this.dir, -back).addScaledVector(UP, 0.1).addScaledVector(this.side, 0.1 * Math.cos(k * 3));
      cam.lookAt(this.at.clone().addScaledVector(this.dir, 5)); cam.rotateZ(0.1 * Math.sin(k * Math.PI * 1.5)); this.fov = 50 + 30 * Math.sin(k * Math.PI);
    } else { // the target, slowed right down
      const k = t - LAUNCH - FLIGHT, after = Math.max(0, t - IMPACT), a = k * 0.07, r = this.hitCam.clone().sub(this.to);
      cam.position.copy(this.to).add(r.applyAxisAngle(UP, a).multiplyScalar(1 + after * 0.05));
      cam.position.y = Math.max(cam.position.y, this.game.world.getHeight(cam.position.x, cam.position.z) + 0.35);
      const shake = Math.max(0, 0.05 - after * 0.16) * (after > 0 ? 1 : 0);
      cam.lookAt(this.to.clone().lerp(this.low, ease(after / 2.2) * 0.9).add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0)));
      this.fov = 44 - 6 * ease(k / ARRIVE) + 8 * ease(after / 2.4);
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
  dispose() {
    for (const o of this.own) { this.game.scene.remove(o); if (!o.isSprite) o.geometry.dispose(); o.material.dispose(); }
    $('spot').classList.add('hidden'); document.body.classList.remove('cine');
  }
}
