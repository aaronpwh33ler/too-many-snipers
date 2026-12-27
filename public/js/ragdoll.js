// A body with nobody holding it up. Points at the joints, kept at arm's length
// from each other, thrown by the bullet and stopped by the ground; the skeleton
// is then posed to match. Runs in real time and only while someone is watching.
import * as THREE from 'three';

const V = THREE.Vector3, Q = THREE.Quaternion;
// point: [bone, radius of the body there, share of the weight]
const POINTS = {
  hips: ['Hips', 0.13, 3], waist: ['Spine1', 0.14, 3], neck: ['Neck', 0.09, 2], head: ['HeadTop_End', 0.1, 1.2],
  lArm: ['LeftArm', 0.1, 1.5], lElbow: ['LeftForeArm', 0.06, 0.7], lHand: ['LeftHand', 0.05, 0.5], rArm: ['RightArm', 0.1, 1.5], rElbow: ['RightForeArm', 0.06, 0.7], rHand: ['RightHand', 0.05, 0.5],
  lHip: ['LeftUpLeg', 0.11, 2], lKnee: ['LeftLeg', 0.08, 1.2], lFoot: ['LeftFoot', 0.07, 0.8], lToe: ['LeftToeBase', 0.04, 0.4], rHip: ['RightUpLeg', 0.11, 2], rKnee: ['RightLeg', 0.08, 1.2], rFoot: ['RightFoot', 0.07, 0.8], rToe: ['RightToeBase', 0.04, 0.4],
};
// Rigid lengths, then pairs that may close up only so far (a share of full stretch), so nothing folds through itself.
const STICKS = [['hips', 'lHip'], ['hips', 'rHip'], ['lHip', 'rHip'], ['waist', 'hips'], ['waist', 'lHip'], ['waist', 'rHip'], ['waist', 'neck'], ['waist', 'lArm'], ['waist', 'rArm'], ['neck', 'lArm'], ['neck', 'rArm'], ['lArm', 'rArm'], ['neck', 'head'],
  ['lArm', 'lElbow'], ['lElbow', 'lHand'], ['rArm', 'rElbow'], ['rElbow', 'rHand'], ['lHip', 'lKnee'], ['lKnee', 'lFoot'], ['lFoot', 'lToe'], ['rHip', 'rKnee'], ['rKnee', 'rFoot'], ['rFoot', 'rToe']];
const APART = [['lArm', 'lElbow', 'lHand', 0.42], ['rArm', 'rElbow', 'rHand', 0.42], ['hips', 'waist', 'neck', 0.84], ['waist', 'neck', 'head', 0.84], ['lHip', 'waist', 'lArm', 0.78], ['rHip', 'waist', 'rArm', 0.78], ['lKnee', 'lFoot', 'lToe', 0.9], ['rKnee', 'rFoot', 'rToe', 0.9]];
const GAPS = [['lKnee', 'rKnee', 0.19], ['lFoot', 'rFoot', 0.17], ['lKnee', 'rFoot', 0.15], ['rKnee', 'lFoot', 0.15], ['lHand', 'waist', 0.27], ['rHand', 'waist', 0.27], ['lElbow', 'waist', 0.27], ['rElbow', 'waist', 0.27], ['lHand', 'neck', 0.26], ['rHand', 'neck', 0.26], ['lElbow', 'neck', 0.25], ['rElbow', 'neck', 0.25], ['lHand', 'rArm', 0.22], ['rHand', 'lArm', 0.22], ['lHand', 'hips', 0.22], ['rHand', 'hips', 0.22], ['lHand', 'rHand', 0.1], ['head', 'lArm', 0.2], ['head', 'rArm', 0.2], ['lHand', 'head', 0.16], ['rHand', 'head', 0.16]];
// Bones that simply point from one joint at the next, parents first.
const LIMBS = [['Neck', 'neck', 'head', 'chest'], ['LeftArm', 'lArm', 'lElbow', 'chest'], ['LeftForeArm', 'lElbow', 'lHand', 'LeftArm'], ['RightArm', 'rArm', 'rElbow', 'chest'], ['RightForeArm', 'rElbow', 'rHand', 'RightArm'],
  ['LeftUpLeg', 'lHip', 'lKnee', 'pelvis'], ['LeftLeg', 'lKnee', 'lFoot', 'LeftUpLeg'], ['LeftFoot', 'lFoot', 'lToe', 'LeftLeg'], ['RightUpLeg', 'rHip', 'rKnee', 'pelvis'], ['RightLeg', 'rKnee', 'rFoot', 'RightUpLeg'], ['RightFoot', 'rFoot', 'rToe', 'RightLeg']];
const STEP = 1 / 120, a = new V(), b = new V(), c = new V(), qa = new Q(), qb = new Q(), m4 = new THREE.Matrix4();

const frame = (from, to, side, out) => { // an orientation from two directions
  const y = a.copy(to).sub(from).normalize(), x = b.copy(side); x.addScaledVector(y, -x.dot(y)).normalize();
  return out.setFromRotationMatrix(m4.makeBasis(x, y, c.crossVectors(x, y)));
};

export class Ragdoll {
  /** `at` is where the bullet struck, `dir` where it was going. Null if the rig has no such skeleton. */
  static of(rig, world, at, dir) {
    const bones = {}; rig?.group.traverse((o) => { if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] ??= o; });
    return Object.values(POINTS).every(([n]) => bones[n]) && bones.Spine && bones.Spine2 ? new Ragdoll(rig, world, at, dir, bones) : null;
  }
  constructor(rig, world, at, dir, bones) {
    Object.assign(this, { rig, world, bones, t: 0, left: 0, landed: false });
    rig.limp = true; rig.group.updateMatrixWorld(true);
    this.saved = Object.values(bones).map((o) => [o, o.quaternion.clone(), o.position.clone()]);
    const flat = dir.clone().setY(0).normalize();
    // With a hill at their back they go up and over it, not into it.
    const o = rig.group.position, high = world.supportHeight(o.x + flat.x * 1.5, o.z + flat.z * 1.5, o.y) - world.supportHeight(o.x, o.z, o.y), loft = THREE.MathUtils.clamp(high * 4, 0, 4);
    this.p = {}; this.down = new V(); this.touch = 0;
    for (const [k, [n, r, w]] of Object.entries(POINTS)) {
      const x = bones[n].getWorldPosition(new V()), d = x.distanceTo(at), hit = Math.exp(-((d / 0.42) ** 2));
      // Movie physics: the bullet picks them up and throws them. What it struck
      // leads and the legs trail, so they turn over in the air.
      const v = dir.clone().multiplyScalar(2.2 + 5.5 * hit).addScaledVector(flat, 2); v.y += 2.3 + 1.3 * hit + loft;
      if (/Knee|Foot|Toe/.test(k)) v.multiplyScalar(0.55);
      this.p[k] = { x, v, r, w: 1 / w, was: x.clone() };
    }
    const P = this.p, len = (i, j) => P[i].x.distanceTo(P[j].x);
    this.sticks = STICKS.map(([i, j]) => [P[i], P[j], len(i, j)]);
    this.apart = [...APART.map(([i, k, j, s]) => [P[i], P[j], Math.min(len(i, j), (len(i, k) + len(k, j)) * s)]), ...GAPS.map(([i, j, d]) => [P[i], P[j], Math.min(d, len(i, j))])];
    this.hinges = [['lHip', 'lKnee', 'lFoot', 1, 'pelvis', 0], ['rHip', 'rKnee', 'rFoot', 1, 'pelvis', 0], ['lArm', 'lElbow', 'lHand', -1, 'chest', 0.02], ['rArm', 'rElbow', 'rHand', -1, 'chest', 0.02], ['hips', 'waist', 'neck', -1, 'chest', 0.05], ['waist', 'neck', 'head', -1, 'chest', 0.05]]
      .map(([i, k, j, sign, part, give]) => { const h = { i, k, j, sign, part, give, past: 0 }; h.past = Math.max(0, -this.bent(h) - give); return h; });
    // Legs go limp almost at once, one just before the other.
    const lead = dir.x * (P.lHip.x.x - P.rHip.x.x) + dir.z * (P.lHip.x.z - P.rHip.x.z) > 0;
    this.legs = [['lHip', 'lKnee', 'lFoot', lead ? 0.16 : 0.1], ['rHip', 'rKnee', 'rFoot', lead ? 0.1 : 0.16]].map(([i, k, j, hold]) => { const e = [P[i], P[j], 0]; this.apart.push(e); return { e, hold, stood: len(i, j), least: (len(i, k) + len(k, j)) * 0.42 }; });
    this.floorY = Math.min(P.lFoot.x.y, P.rFoot.x.y, P.hips.x.y);
    for (const q of Object.values(P)) q.sunk = Math.max(0, world.supportHeight(q.x.x, q.x.z, Math.min(q.x.y, this.floorY + 0.35)) + q.r - q.x.y); // a boot already in the hillside eases out of it
    this.base = { pelvis: this.pelvis(new Q()), chest: this.chest(new Q()) };
    this.world0 = {}; for (const [n, o] of Object.entries(bones)) this.world0[n] = o.getWorldQuaternion(new Q());
    this.limb = LIMBS.map(([n, i, j, up]) => ({ n, i: P[i], j: P[j], up, dir: P[j].x.clone().sub(P[i].x).normalize(), q: this.world0[n].clone() }));
    this.turned = { pelvis: new Q(), chest: new Q() }; this.last = { pelvis: new Q(), chest: new Q() };
    for (const l of this.limb) { this.turned[l.n] = new Q(); }
    this.dropGun(dir);
  }
  pelvis(out) { const P = this.p; return frame(P.hips.x, P.waist.x, new V().subVectors(P.lHip.x, P.rHip.x), out); }
  chest(out) { const P = this.p; return frame(P.waist.x, P.neck.x, new V().subVectors(P.lArm.x, P.rArm.x), out); }

  // The rifle is a stick with two ends, spinning out of their hands.
  dropGun(dir) {
    const g = this.rig.gun; if (!g) return;
    this.gunHome = [g.parent, g.position.clone(), g.quaternion.clone(), g.scale.clone()];
    let top = this.rig.group; while (top.parent) top = top.parent;
    top.attach(g); g.updateMatrixWorld(true);
    const at = g.getWorldPosition(new V()), fore = new V(0, 0, -1).applyQuaternion(g.getWorldQuaternion(new Q())), half = 0.62, up = new V(0, 1, 0);
    const side = new V().crossVectors(dir, up).normalize(), end = (s) => ({ x: at.clone().addScaledVector(fore, half * s), was: new V(), r: 0.05, w: 1, v: dir.clone().multiplyScalar(s > 0 ? 0.8 : 3).addScaledVector(up, s > 0 ? 3.8 : 2.2).addScaledVector(side, s > 0 ? 1.7 : 0.5) });
    this.g = { o: g, tip: end(1), butt: end(-1), half, dir: fore, q: g.quaternion.clone(), roll: 5 };
  }

  update(dt) {
    this.left = Math.min(this.left + dt, 0.1);
    while (this.left >= STEP) { this.left -= STEP; this.t += STEP; if (this.t < 9) this.step(); }
    this.poseBones();
  }
  fall(p, drag) { p.was.copy(p.x); p.v.y -= 9.8 * STEP; p.v.multiplyScalar(1 - drag * STEP); p.x.addScaledVector(p.v, STEP); }
  ground(p) {
    const w = this.world, x = p.x, y = w.supportHeight(x.x, x.z, Math.min(x.y, this.floorY + 0.35)) + p.r - (p.sunk || 0) * Math.max(0, 1 - this.t);
    if (x.y >= y) return;
    // Pushed out square to the slope, so a hillside carries them down it.
    const e = 0.25, ground = w.getHeight ? w.getHeight(x.x, x.z) : y, onProp = y - p.r > ground + 0.06;
    let nx, nz;
    if (onProp) { // a rock's slope costs more to find, so remember it until they've moved
      const c = p.lie; if (!c || Math.hypot(c.x - x.x, c.z - x.z) > 0.12) {
        const g = 0.3, q = (dx, dz) => w.supportHeight(x.x + dx, x.z + dz, x.y + 0.6);
        p.lie = { x: x.x, z: x.z, nx: THREE.MathUtils.clamp((q(-g, 0) - q(g, 0)) / (2 * g), -1.2, 1.2), nz: THREE.MathUtils.clamp((q(0, -g) - q(0, g)) / (2 * g), -1.2, 1.2) };
      }
      ({ nx, nz } = p.lie);
    } else {
      const h = (dx, dz) => (w.getHeight || w.supportHeight)(x.x + dx, x.z + dz, x.y);
      nx = THREE.MathUtils.clamp((h(-e, 0) - h(e, 0)) / (2 * e), -1.2, 1.2); nz = THREE.MathUtils.clamp((h(0, -e) - h(0, e)) / (2 * e), -1.2, 1.2);
    }
    const n2 = 1 + nx * nx + nz * nz;
    const deep = Math.min(y - x.y, 0.06) / n2; x.x += nx * deep; x.y += deep; x.z += nz * deep;
    // Ground grips by how hard it is pressed: flat ground stops them, a steep bank doesn't.
    const sx = x.x - p.was.x, sz = x.z - p.was.z, slide = Math.hypot(sx, sz), grip = Math.min(1, (0.00003 + deep * THREE.MathUtils.clamp(0.36 - Math.sqrt(n2 - 1) * 0.6, 0.17, 0.32)) / (slide || 1)); x.x -= sx * grip; x.z -= sz * grip; p.down = true; p.bank = Math.sqrt(n2 - 1); this.down.x += nx; this.down.z += nz; this.touch++;
  }
  step() {
    const all = Object.values(this.p), pull = (i, j, d, push) => {
      const dx = j.x.x - i.x.x, dy = j.x.y - i.x.y, dz = j.x.z - i.x.z, L = Math.hypot(dx, dy, dz) || 1e-6; if (push && L >= d) return;
      const k = (L - d) / L / (i.w + j.w), wi = k * i.w, wj = k * j.w; i.x.x += dx * wi; i.x.y += dy * wi; i.x.z += dz * wi; j.x.x -= dx * wj; j.x.y -= dy * wj; j.x.z -= dz * wj;
    };
    for (const l of this.legs) { const k = THREE.MathUtils.clamp(this.t / l.hold, 0, 1); l.e[2] = Math.max(Math.min(l.least, l.stood), l.stood * (0.99 - 0.65 * k * k)); }
    // Joints have friction: a limb is dragged along by its neighbour, it doesn't flail.
    for (const [i, j] of this.sticks) { const k = 2.5 * STEP, m = i.w + j.w; a.subVectors(j.v, i.v); i.v.addScaledVector(a, k * i.w / m); j.v.addScaledVector(a, -k * j.w / m); }
    // On a bank the upper side keeps going over the lower: head over heels, or like a log.
    if (this.touch) {
      const nx = this.down.x / this.touch, nz = this.down.z / this.touch, bank = Math.hypot(nx, nz);
      if (bank > 0.16) { let mid = 0; for (const p of all) mid += p.x.y + p.x.x * nx + p.x.z * nz; mid /= all.length; for (const p of all) { const k = 9.8 * STEP * (1 + 1.2 * Math.max(0, 1.5 - this.p.hips.v.length())) * (0.25 + 6 * (p.x.y + p.x.x * nx + p.x.z * nz - mid)); p.v.x += nx * k; p.v.z += nz * k; } }
    }
    this.down.set(0, 0, 0); this.touch = 0;
    if (this.world.getHeight) this.floorY = Math.max(this.floor0 ??= this.floorY, this.world.getHeight(this.p.hips.x.x, this.p.hips.x.z)); // thrown uphill, they land on what's up there
    for (const p of all) { p.down = false; this.fall(p, 0.3); }
    for (let n = 0; n < 7; n++) {
      for (const [i, j, d] of this.sticks) pull(i, j, d, false);
      for (const [i, j, d] of this.apart) pull(i, j, d, true);
      for (const h of this.hinges) this.hinge(h);
      for (const p of all) this.ground(p);
    }
    for (const k of ['hips', 'neck']) { const p = this.p[k], x = p.x.x, z = p.x.z; this.world.resolveCollisions(p.x, 0.16, Math.max(p.x.y - 0.3, this.floorY)); if (x !== p.x.x || z !== p.x.z) { p.v.x *= 0.5; p.v.z *= 0.5; } }
    // Settle only once they have really stopped; a steep bank keeps them going.
    const pace = this.p.hips.v.length() + this.p.neck.v.length(), bank = Math.max(this.p.hips.bank || 0, this.p.neck.bank || 0);
    this.calm = this.landed && pace < (bank > 0.18 ? 0.3 : 1) && this.t > (bank > 0.18 ? 2.6 : 0.8) ? Math.min(1.2, (this.calm || 0) + STEP) : 0; const still = this.calm * 32 + Math.max(0, this.t - 5.5) ** 2 * 5; // and come to rest before the simulation ends // come to rest rather than twitch
    for (const p of all) { p.v.subVectors(p.x, p.was).divideScalar(STEP); p.v.multiplyScalar(1 - ((p.down ? THREE.MathUtils.clamp(1.6 - bank * 3.6, 0.45, 1.1) + Math.max(0, pace - 9) * 0.35 : 0) + still) * STEP); p.v.clampLength(0, 12); }
    if (!this.landed && (this.p.hips.down || this.p.neck.down || this.p.waist.down)) { this.landed = true; this.onLand?.(); }
    const g = this.g; if (!g) return;
    for (const e of [g.tip, g.butt]) { e.down = false; this.fall(e, 0.2); }
    for (let n = 0; n < 4; n++) { pull(g.tip, g.butt, g.half * 2, false); this.ground(g.tip); this.ground(g.butt); }
    for (const e of [g.tip, g.butt]) { e.v.subVectors(e.x, e.was).divideScalar(STEP); if (e.down) { g.roll *= 0.9; e.v.multiplyScalar(1 - 6 * STEP); if (e.v.y > 0) e.v.y *= 0.4; } }
  }
  // How far the middle joint is bent the right way (knees ahead, elbows back, spine curled forward).
  bent({ i, k, j, sign, part }) {
    const P = this.p, low = part === 'pelvis', f = c.crossVectors(a.subVectors(P[low ? 'lHip' : 'lArm'].x, P[low ? 'rHip' : 'rArm'].x), b.subVectors(P[low ? 'waist' : 'neck'].x, P[low ? 'hips' : 'waist'].x)).normalize();
    return b.subVectors(P[k].x, a.addVectors(P[i].x, P[j].x).multiplyScalar(0.5)).dot(f) * sign;
  }
  hinge(h) {
    // A pose may start past the limit (an arched back when prone): let it ease out, not snap.
    const ease = Math.min(1, this.t / 0.6), off = this.bent(h) + h.give + h.past * (1 - ease);
    if (off < 0) { const w = 0.3 * h.sign * -off; this.p[h.k].x.addScaledVector(c, w * 0.67); this.p[h.i].x.addScaledVector(c, -w * 0.33); this.p[h.j].x.addScaledVector(c, -w * 0.33); }
  }

  poseBones() {
    const B = this.bones, P = this.p, T = this.turned, now = {};
    for (const part of ['pelvis', 'chest']) { this[part](qa); const d = new Q().copy(qa).multiply(qb.copy(this.base[part]).invert()); now[part] = d; }
    const set = (n, q) => { const o = B[n]; o.parent.getWorldQuaternion(qb); o.quaternion.copy(qb.invert().multiply(q)); o.updateMatrixWorld(true); };
    B.Hips.position.copy(B.Hips.parent.worldToLocal(a.copy(P.hips.x)));
    set('Hips', new Q().multiplyQuaternions(now.pelvis, this.world0.Hips));
    set('Spine', new Q().slerpQuaternions(now.pelvis, now.chest, 0.4).multiply(this.world0.Spine));
    for (const n of ['Spine1', 'Spine2']) set(n, new Q().multiplyQuaternions(now.chest, this.world0[n]));
    const step = {}; // how far each part turned since last time; limbs carry their parent's turn, then aim
    for (const part of ['pelvis', 'chest']) { step[part] = new Q().multiplyQuaternions(now[part], qb.copy(this.last[part]).invert()); this.last[part].copy(now[part]); }
    for (const l of this.limb) {
      const up = step[l.up], d = b.subVectors(l.j.x, l.i.x).normalize(); l.dir.applyQuaternion(up);
      const s = step[l.n] = new Q().setFromUnitVectors(l.dir, d).multiply(up); l.dir.copy(d); l.q.premultiply(s).normalize(); set(l.n, l.q);
    }
    const g = this.g; if (!g) return;
    const d = new V().subVectors(g.tip.x, g.butt.x).normalize(); g.q.premultiply(qa.setFromUnitVectors(g.dir, d)).premultiply(qb.setFromAxisAngle(d, g.roll * 0.016)); g.dir.copy(d);
    g.o.quaternion.copy(g.q); g.o.position.addVectors(g.tip.x, g.butt.x).multiplyScalar(0.5);
  }
  /** On their feet again, rifle in hand. */
  dispose() {
    this.rig.limp = false;
    for (const [o, q, p] of this.saved) { o.quaternion.copy(q); o.position.copy(p); }
    if (this.gunHome) { const [parent, p, q, s] = this.gunHome, g = this.rig.gun; parent.add(g); g.position.copy(p); g.quaternion.copy(q); g.scale.copy(s); }
  }
}
