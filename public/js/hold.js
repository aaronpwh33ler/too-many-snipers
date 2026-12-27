// Two hands on the rifle, in every pose. The clips move the body; after they have
// run, the rifle is seated in the shoulder and both arms are solved so the palms
// land on the grip and the fore-end. All rifles share one shape, so one set of
// contact points (rifle space, metres before scaling, muzzle toward -Z) fits all.
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const WEAPON = 1.15; // rifle scale the arm's reach was measured at
const BUTT = V(0, -0.03, 0.6);
// where each palm touches, which way it faces, and which way the fingers run
const GRIP = { at: V(0.022, -0.05, 0.345), palm: V(-1, 0.05, -0.25), fingers: V(-0.12, -0.38, -1) };
const FORE = { at: V(-0.004, 0.0, -0.1), palm: V(0.28, 1, 0.05), fingers: V(0.75, 0.05, -0.75) };
const CURL = { Right: [0.5, 0.75, 0.6], Left: [0.45, 0.6, 0.5] };
// Shoulder pocket, measured from the shoulder joint, in the body's own frame (x right, -z ahead).
const SEAT = { stand: V(-0.05, -0.02, -0.18), crouch: V(-0.05, -0.02, -0.15), prone: V(-0.05, -0.02, -0.085) };

const rotOf = (m) => { const q = Q(); m.decompose(V(), q, V()); return q; };
const basis = (palm, fingers) => { // hand frame: x = palm normal, y = fingers
  const y = fingers.clone().normalize(), x = palm.clone().addScaledVector(y, -palm.dot(y)).normalize();
  return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, V().crossVectors(x, y)));
};

export class Hold {
  constructor(body, model, gun, scale) {
    this.body = body; this.gun = gun; this.scale = scale; this.w = 1; this.low = 0; this.kick = 0; this.kickV = 0; this.seat = SEAT.stand.clone(); this.err = [0, 0];
    const bones = {}; let skin = null;
    model.traverse((o) => { if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] ??= o; if (o.isSkinnedMesh) skin ??= o; });
    this.bones = bones;
    // Each hand's own axes, read from the bind pose: arms hang at the sides, palms in, thumbs ahead.
    const bind = (b) => skin.skeleton.boneInverses[skin.skeleton.bones.indexOf(b)].clone().invert();
    this.arms = ['Right', 'Left'].map((side) => {
      const hand = bones[side + 'Hand'], m = bind(hand), wrist = V().setFromMatrixPosition(m), rot = rotOf(m), inv = rot.clone().invert();
      const f = V().setFromMatrixPosition(bind(bones[side + 'HandIndex3'])).sub(wrist).normalize();
      const n = V(side === 'Right' ? 1 : -1, 0, 0); n.addScaledVector(f, -n.dot(f)).normalize();
      const own = inv.clone().multiply(basis(n, f)), axis = V().crossVectors(f, n).normalize();
      const fingers = [1, 2, 3].map((k) => {
        const b = bones[`${side}HandIndex${k}`], q = rotOf(bind(b)), up = rotOf(bind(b.parent));
        return { b, q: up.invert().multiply(q).multiply(Q().setFromAxisAngle(axis.clone().applyQuaternion(q.clone().invert()), CURL[side][k - 1])) };
      });
      const c = side === 'Right' ? GRIP : FORE;
      return { side, hand, fore: bones[side + 'ForeArm'], upper: bones[side + 'Arm'], fingers, at: c.at,
        turn: basis(c.palm, c.fingers).multiply(own.clone().invert()), // hand rotation in rifle space
        palm: V(0.026, 0.085, 0).applyQuaternion(own).multiplyScalar(scale) }; // palm centre in hand space, metres
    });
    // The rifle rides rigidly in the right hand; the right arm is what aims it.
    const r = this.arms[0], unit = r.hand.getWorldScale(V()).x || 1;
    gun.scale.setScalar(scale / unit); gun.quaternion.copy(r.turn).invert();
    gun.position.copy(r.palm).divideScalar(unit).sub(r.at.clone().multiplyScalar(scale / unit).applyQuaternion(gun.quaternion));
    r.hand.add(gun);
  }

  fire() { this.kickV = 1.5; }

  // Where the rifle should be, in world space.
  aim(clip) {
    const b = this.bones, s = this.scale, body = this.body.getWorldQuaternion(Q()), q = Q(), p = V();
    if (/menu|idle/.test(clip)) { // carried low across the body, as the hands already do
      const r = b.RightHand.getWorldPosition(V()), l = b.LeftHand.getWorldPosition(V()), z = r.clone().sub(l).normalize(), x = V(0, 1, 0).cross(z).normalize();
      q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z));
      p.copy(r).addScaledVector(z, -0.07).sub(GRIP.at.clone().multiplyScalar(s).applyQuaternion(q));
      return { p, q };
    }
    q.copy(body).multiply(Q().setFromAxisAngle(V(1, 0, 0), this.kick * 0.5));
    b.RightArm.getWorldPosition(p).add(this.seat.clone().setZ(this.seat.z + this.kick * 0.5).applyQuaternion(body)).sub(BUTT.clone().multiplyScalar(s).applyQuaternion(q));
    return { p, q };
  }

  update(dt, clip = '') {
    const dead = /death/.test(clip), t = 1 - Math.exp(-dt * 10);
    this.w += ((dead ? 0 : 1) - this.w) * (dead ? 1 - Math.exp(-dt * 14) : t);
    this.seat.lerp(SEAT[clip.split('_')[0]] || SEAT.stand, this.set ? t : 1);
    this.low += ((clip.startsWith('prone') ? 1 : 0) - this.low) * (this.set ? t : 1); this.set = true; // lying down, elbows rest where the clip put them
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 120) { const h = Math.min(left, 1 / 120); this.kickV += (-this.kick * 420 - this.kickV * 26) * h; this.kick += this.kickV * h; }
    this.body.updateMatrixWorld(true);
    for (const a of this.arms) for (const { b, q } of a.fingers) b.quaternion.copy(q);
    if (this.w < 0.004) return;
    const { p, q } = this.aim(clip);
    this.arms.forEach((a, i) => {
      const turn = q.clone().multiply(a.turn), palm = a.at.clone().multiplyScalar(this.scale).applyQuaternion(q).add(p), ofs = a.palm.clone().applyQuaternion(turn);
      if (i) { // the support hand slides back along the fore-end until the arm has some bend in it
        const S = a.upper.getWorldPosition(V()), back = V(0, 0, 1).applyQuaternion(q), v = palm.clone().sub(ofs).sub(S), full = 0.58 * this.scale / WEAPON;
        const b = v.dot(back), c = v.lengthSq() - full * full, k = c > 0 ? -b - Math.sqrt(Math.max(0, b * b - c)) : 0;
        palm.addScaledVector(back, THREE.MathUtils.clamp(k, 0, 0.2 * this.scale));
      }
      this.reach(a, palm.clone().sub(ofs), turn);
      this.err[i] = a.hand.localToWorld(a.palm.clone().divideScalar(a.hand.getWorldScale(V()).x)).distanceTo(palm);
    });
  }

  // Bend shoulder and elbow so the wrist lands on `to`, elbow staying on the side the clip had it.
  reach({ side, upper, fore, hand }, to, turn) {
    const w = this.w, S = upper.getWorldPosition(V()), E = fore.getWorldPosition(V()), H = hand.getWorldPosition(V()), a = S.distanceTo(E), c = E.distanceTo(H);
    to = H.clone().lerp(to, w);
    const line = to.clone().sub(S), d = THREE.MathUtils.clamp(line.length(), 0.12, (a + c) * 0.998); line.normalize();
    const down = V(0, -1, 0), pole = E.clone().sub(S).normalize().add(down.multiplyScalar(0.7 * (1 - this.low))); pole.addScaledVector(line, -pole.dot(line)).normalize();
    const cos = THREE.MathUtils.clamp((a * a + d * d - c * c) / (2 * a * d), -1, 1);
    const elbow = V(), bend = a * Math.sqrt(1 - cos * cos), out = V(side === 'Right' ? 1 : -1, 0, 0).transformDirection(this.body.matrixWorld);
    for (let k = 0; k < 8; k++) { // an elbow that would sink into the ground slides outward instead
      elbow.copy(S).addScaledVector(line, a * cos).addScaledVector(pole, bend);
      if (this.body.worldToLocal(elbow.clone()).y > 0.05) break;
      pole.addScaledVector(out, 0.25).addScaledVector(line, -pole.dot(line)).normalize();
    }
    this.swing(upper, E.sub(S).normalize(), elbow.clone().sub(S).normalize());
    fore.updateMatrixWorld(true);
    const now = hand.getWorldPosition(V()).sub(fore.getWorldPosition(V())).normalize(), dir = S.clone().addScaledVector(line, d).sub(elbow).normalize();
    this.swing(fore, now, dir); hand.updateMatrixWorld(true);
    // Turn the hand; the forearm shares the twist so the wrist never wrings.
    const has = hand.getWorldQuaternion(Q()), want = has.clone().slerp(turn, w), diff = want.clone().multiply(has.invert());
    const along = dir.x * diff.x + dir.y * diff.y + dir.z * diff.z, twist = 2 * Math.atan2(along, diff.w), half = THREE.MathUtils.euclideanModulo(twist + Math.PI, Math.PI * 2) - Math.PI;
    this.spin(fore, Q().setFromAxisAngle(dir, half * 0.6)); fore.updateMatrixWorld(true);
    hand.quaternion.copy(fore.getWorldQuaternion(Q()).invert().multiply(want)); hand.updateMatrixWorld(true);
  }
  swing(bone, from, to) { this.spin(bone, Q().setFromUnitVectors(from, to)); }
  spin(bone, world) { const up = bone.parent.getWorldQuaternion(Q()); bone.quaternion.premultiply(up.clone().invert().multiply(world).multiply(up)); }
}
