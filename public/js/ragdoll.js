// A body with nobody holding it up: thirteen solid pieces with real weight,
// pinned at the joints, each joint only as free as a real one. The bullet throws
// them and the ground grips them; the skeleton is then posed to match. Runs in
// real time, and only while someone is watching.
import * as THREE from 'three';
import { Solids, meet } from './solids.js';

const V = THREE.Vector3, Q = THREE.Quaternion, clamp = THREE.MathUtils.clamp;
const STEP = 1 / 480, GRAVITY = 9.8;
// Clothes on dirt: hard to budge once stopped, easier to keep sliding while they
// are still going fast. On a hill they skid and tumble a little way first
// (LOOSE seconds), then dig in: the ground takes SETTLE more to get its full hold.
const GRIP = 1.05, SKID = 0.6, FAST = 2.6, BED = 7, LOOSE = 0.35, SETTLE = 1;
const TRAIL = 0.8, OVER = 1.75; // the legs' share of the throw, and how far they turn over in the air

const POINTS = {
  hips: 'Hips', belly: 'Spine', waist: 'Spine1', neck: 'Neck', skull: 'Head', head: 'HeadTop_End',
  lArm: 'LeftArm', lElbow: 'LeftForeArm', lHand: 'LeftHand', rArm: 'RightArm', rElbow: 'RightForeArm', rHand: 'RightHand',
  lHip: 'LeftUpLeg', lKnee: 'LeftLeg', lFoot: 'LeftFoot', lToe: 'LeftToeBase', rHip: 'RightUpLeg', rKnee: 'RightLeg', rFoot: 'RightFoot', rToe: 'RightToeBase',
};
const both = (rows) => rows.flatMap((r) => [r, r.map((s) => (typeof s === 'string' ? s.replace(/\bl(?=[A-Z])/, 'r').replace('Left', 'Right') : s))]);
// piece: weight in kg, how far out from its middle that weight sits, the points it holds
const PIECES = [
  ['pelvis', 12, 0.13, 'hips', 'lHip', 'rHip'], ['chest', 28, 0.17, 'waist', 'waist', 'neck', 'lArm', 'rArm'], ['skull', 6, 0.1, 'neck', 'head'],
  ...both([['lUpper', 3, 0.1, 'lArm', 'lElbow'], ['lFore', 2.4, 0.13, 'lElbow', 'lHand', 'lHand'], ['lThigh', 10, 0.15, 'lHip', 'lKnee'], ['lShin', 4.5, 0.14, 'lKnee', 'lFoot'], ['lSole', 1.6, 0.09, 'lFoot', 'lToe']]),
];
// Where each piece touches things: from one point toward another, how far along, radius, then a nudge left/up/ahead.
const BALLS = [
  ['skull', 'skull', 'head', 0.5, 0.115], ...both([
    ['pelvis', 'lHip', 'lHip', 0, 0.12], ['chest', 'neck', 'lArm', 0.75, 0.115, 0, -0.06, 0], ['chest', 'waist', 'lArm', 0.12, 0.12],
    ['lUpper', 'lArm', 'lElbow', 1, 0.055], ['lFore', 'lElbow', 'lHand', 0.55, 0.045], ['lFore', 'lElbow', 'lHand', 1.25, 0.045],
    ['lThigh', 'lHip', 'lKnee', 0.5, 0.088], ['lThigh', 'lHip', 'lKnee', 1, 0.07], ['lShin', 'lKnee', 'lFoot', 0.5, 0.06], ['lSole', 'lFoot', 'lFoot', 0, 0.05, 0, -0.045, -0.03], ['lSole', 'lFoot', 'lToe', 1.25, 0.04],
  ])];
// Limbs don't pass through each other or the trunk: a rod in each piece, and the pairs that matter.
const RODS = { chest: ['waist', 'neck', 0, 1, 0.145], pelvis: ['lHip', 'rHip', 0, 1, 0.12], skull: ['skull', 'head', 0, 0.9, 0.1], ...Object.fromEntries(both([['lUpper', 'lArm', 'lElbow', 0.6, 1, 0.045], ['lFore', 'lElbow', 'lHand', 0, 1.3, 0.045], ['lThigh', 'lHip', 'lKnee', 0.35, 1, 0.075], ['lShin', 'lKnee', 'lFoot', 0, 1, 0.055]]).map(([n, ...r]) => [n, r])) };
const PAIRS = [['lFore', 'rFore'], ['lThigh', 'rThigh'], ['lShin', 'rShin'], ...both([['lUpper', 'chest'], ['lFore', 'chest'], ['lFore', 'pelvis'], ['lFore', 'skull'], ['lFore', 'lThigh'], ['lThigh', 'chest']]), ['lShin', 'rThigh'], ['rShin', 'lThigh'], ['lFore', 'rThigh'], ['rFore', 'lThigh']];
const V0 = () => ({ x: 0, y: 0, z: 0 }), R = V0(), S = V0(), T = V0(), hit = { x: 0, y: 0, z: 0, deep: 0, behind: false }, pick = { ...hit };

// One solid piece. Its weight resists turning equally about every axis, near
// enough true of a trunk or a thigh, and it keeps the sums short.
class Piece {
  constructor(at, kg, spread) {
    Object.assign(this, { x: at.x, y: at.y, z: at.z, a: 0, b: 0, c: 0, w: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, x0: 0, y0: 0, z0: 0, a0: 0, b0: 0, c0: 0, w0: 1, im: 1 / kg, ii: 1 / (kg * spread * spread), kg, spread, balls: [], down: false, steep: 0, bounce: 0 });
  }
  turn(x, y, z) { // by a small angle about each axis
    const { a, b, c, w } = this; x *= 0.5; y *= 0.5; z *= 0.5;
    const na = a + x * w + y * c - z * b, nb = b + y * w + z * a - x * c, nc = c + z * w + x * b - y * a, nw = w - x * a - y * b - z * c, s = 1 / Math.sqrt(na * na + nb * nb + nc * nc + nw * nw);
    this.a = na * s; this.b = nb * s; this.c = nc * s; this.w = nw * s;
  }
  push(r, x, y, z) { // an impulse, felt this far from its middle
    this.x += x * this.im; this.y += y * this.im; this.z += z * this.im;
    this.turn((r.y * z - r.z * y) * this.ii, (r.z * x - r.x * z) * this.ii, (r.x * y - r.y * x) * this.ii);
  }
  out(l, o) { // a point fixed in the piece, as an offset in the world
    const { a, b, c, w } = this, x = 2 * (b * l.z - c * l.y), y = 2 * (c * l.x - a * l.z), z = 2 * (a * l.y - b * l.x);
    o.x = l.x + w * x + b * z - c * y; o.y = l.y + w * y + c * x - a * z; o.z = l.z + w * z + a * y - b * x; return o;
  }
  fall(h) {
    this.x0 = this.x; this.y0 = this.y; this.z0 = this.z; this.a0 = this.a; this.b0 = this.b; this.c0 = this.c; this.w0 = this.w; this.down = false;
    this.vy -= GRAVITY * h; this.x += this.vx * h; this.y += this.vy * h; this.z += this.vz * h; this.turn(this.wx * h, this.wy * h, this.wz * h);
  }
  turned(o) { // how far it has turned this step
    const { a, b, c, w, a0, b0, c0, w0 } = this, s = w * w0 + a * a0 + b * b0 + c * c0 < 0 ? -2 : 2;
    o.x = (a * w0 - w * a0 - b * c0 + c * b0) * s; o.y = (b * w0 - w * b0 - c * a0 + a * c0) * s; o.z = (c * w0 - w * c0 - a * b0 + b * a0) * s; return o;
  }
  went(h) { // speeds are whatever got it from there to here
    this.vx = (this.x - this.x0) / h; this.vy = (this.y - this.y0) / h; this.vz = (this.z - this.z0) / h; const t = this.turned(T); this.wx = t.x / h; this.wy = t.y / h; this.wz = t.z / h;
  }
}

export class Ragdoll {
  /** `at` is where the bullet struck, `dir` where it was going. Null if the rig has no such skeleton. */
  static of(rig, world, at, dir) {
    const bones = {}; let skin = null; rig?.group.traverse((o) => { if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] ??= o; if (o.isSkinnedMesh) skin ??= o; });
    return skin && [...Object.values(POINTS), 'Spine2'].every((n) => bones[n]) ? new Ragdoll(rig, world, at, dir, bones, skin) : null;
  }
  constructor(rig, world, at, dir, bones, skin) {
    Object.assign(this, { rig, bones, t: 0, h: STEP, landed: false, since: 0, held: 0, most: Infinity, slow: 0, calm: 0, still: false, hits: [], touching: 0, solids: new Solids(world) });
    rig.limp = true; rig.group.updateMatrixWorld(true);
    this.saved = Object.values(bones).map((o) => [o, o.quaternion.clone(), o.position.clone()]);
    const P = {}, m = new THREE.Matrix4(); for (const [k, n] of Object.entries(POINTS)) P[k] = bones[n].getWorldPosition(new V());
    // How a bone has turned since standing to attention: x to their left, y up, z ahead.
    const stance = (n) => { const q = new Q(); m.copy(skin.skeleton.boneInverses[skin.skeleton.bones.indexOf(bones[n])]).decompose(new V(), q, new V()); return bones[n].getWorldQuaternion(new Q()).multiply(q); };
    const frame = { pelvis: stance('Hips'), chest: stance('Spine2'), skull: stance('Head'), lShin: stance('LeftLeg'), rShin: stance('RightLeg'), lSole: stance('LeftFoot'), rSole: stance('RightFoot') };

    this.parts = {}; this.all = [];
    for (const [name, kg, spread, ...pts] of PIECES) { const c = new V(); for (const k of pts) c.addScaledVector(P[k], 1 / pts.length); this.all.push(this.parts[name] = new Piece(c, kg, spread)); }
    const part = this.parts, local = (p, v) => ({ x: v.x - p.x, y: v.y - p.y, z: v.z - p.z });
    const ball = (p, v, r) => p.balls.push({ at: local(p, v), r, list: [], gx: 1e9, gz: 1e9, gy: 0, sx: 0, sz: 0 });
    for (const [name, i, j, t, r, ...nudge] of BALLS) { const v = P[i].clone().lerp(P[j], t); if (nudge.length) v.add(new V(...nudge).applyQuaternion(frame[name])); ball(part[name], v, r); }
    const rods = {}; for (const [name, [i, j, s, e, r]] of Object.entries(RODS)) rods[name] = { p: part[name], a: local(part[name], P[i].clone().lerp(P[j], s)), b: local(part[name], P[i].clone().lerp(P[j], e)), r };
    this.pairs = PAIRS.map(([i, j]) => { const c = { i: rods[i], j: rods[j], gap: rods[i].r + rods[j].r, past: 0 }; c.past = Math.max(0, c.gap - this.between(c)); return c; });
    this.join(P, frame, stance);
    this.launch(P, at, dir, world);
    this.dropGun(dir);
    this.rigging();
    this.p = { hips: { x: P.hips.clone(), at: local(part.pelvis, P.hips) }, neck: { x: P.neck.clone(), at: local(part.chest, P.neck) } }; // what the camera follows
  }

  // ---------------- Joints ----------------
  join(P, frame, stance) {
    const way = (i, j) => P[j].clone().sub(P[i]).normalize(), m = new THREE.Matrix4(), side = (q) => new V(1, 0, 0).applyQuaternion(q);
    const axes = (x, y) => { y = y.clone().normalize(); x = x.clone().addScaledVector(y, -x.dot(y)).normalize(); return new Q().setFromRotationMatrix(m.makeBasis(x, y, new V().crossVectors(x, y))); };
    this.joints = [];
    // Degrees: how far it bends (x), leans (z) and twists. Then what it takes to
    // move it: a steady grip in newton metres, and a drag that grows with speed.
    // Last, where flesh starts to push back, and how hard.
    const pin = (a, b, pivot, fa, fb, x, z, twist, grip, drag, cone = 0, soft = [-180, 180, 0]) => {
      const D = Math.PI / 180, A = this.parts[a], B = this.parts[b], j = { a: A, b: B, la: { x: pivot.x - A.x, y: pivot.y - A.y, z: pivot.z - A.z }, lb: { x: pivot.x - B.x, y: pivot.y - B.y, z: pivot.z - B.z }, fa, fb, x0: x[0] * D, x1: x[1] * D, z0: z[0] * D, z1: z[1] * D, tw: twist * D, cone: cone * D, grip, drag, s0: soft[0] * D, s1: soft[1] * D, give: soft[2] * (A.ii + B.ii), past: [0, 0, 0, 0, 0] };
      const { bend, lean, spin } = this.read(j); // a pose may start past a limit: that eases away, it doesn't snap
      if (!cone) j.past = [Math.min(0, bend - j.x0), Math.max(0, bend - j.x1), Math.min(0, lean - j.z0), Math.max(0, lean - j.z1), Math.max(0, Math.abs(spin) - j.tw)];
      this.joints.push(j);
    };
    // The axis a knee or elbow really bends about, read from how it is bent now.
    const hinge = (i, k, j, sign, spare) => { const t = way(i, k), s = way(k, j), x = new V().crossVectors(t, s).multiplyScalar(sign).addScaledVector(spare, 0.12); if (x.dot(spare) < 0) x.copy(spare); return [axes(x, t.clone().negate()), axes(x, s.clone().negate())]; };
    pin('pelvis', 'chest', P.belly.clone().lerp(P.waist, 0.5), frame.pelvis, frame.chest, [-25, 45], [-28, 28], 32, 8, 7, 0, [-8, 15, 45]);
    pin('chest', 'skull', P.neck.clone().lerp(P.skull, 0.4), frame.chest, frame.skull, [-45, 42], [-32, 32], 55, 2, 0.9, 0, [-20, 20, 4]);
    for (const s of ['l', 'r']) {
      const l = s === 'l' ? 1 : -1, name = l > 0 ? 'Left' : 'Right', out = (a, b) => (l > 0 ? [a, b] : [-b, -a]);
      const [thigh, shin] = hinge(s + 'Hip', s + 'Knee', s + 'Foot', 1, side(stance(name + 'UpLeg')));
      pin('pelvis', s + 'Thigh', P[s + 'Hip'], frame.pelvis, thigh, [-102, 16], out(-22, 42), 45, 4, 4, 0, [-50, 8, 30]);
      pin(s + 'Thigh', s + 'Shin', P[s + 'Knee'], thigh, shin, [2, 138], [-3, 3], 6, 3, 2.4);
      pin(s + 'Shin', s + 'Sole', P[s + 'Foot'], frame[s + 'Shin'], frame[s + 'Sole'], [-38, 48], [-18, 18], 18, 2.5, 0.5);
      const t = way(s + 'Arm', s + 'Elbow'), up = new V().crossVectors(new V(0, 1, 0), t), chest = side(frame.chest);
      const [upper, fore] = hinge(s + 'Arm', s + 'Elbow', s + 'Hand', -1, up.length() > 0.3 ? up.normalize() : chest);
      const aim = new V(0.35 * l, -0.1, 0.93).normalize().applyQuaternion(frame.chest), socket = axes(chest, aim.clone().negate()); // arms reach forward and out, never far behind
      pin('chest', s + 'Upper', P[s + 'Arm'], socket, new Q().setFromUnitVectors(aim, t).multiply(socket), [0, 0], [0, 0], 65, 2.5, 1.6, 108);
      pin(s + 'Upper', s + 'Fore', P[s + 'Elbow'], upper, fore, [-142, -4], [-3, 3], 60, 1.5, 0.8);
    }
  }
  // How the child sits against its parent: a lean in two directions, and a twist along its length.
  read(j) {
    const { a: A, b: B, fa: f, fb: g } = j;
    const pa = A.w * f._x + A.a * f._w + A.b * f._z - A.c * f._y, pb = A.w * f._y - A.a * f._z + A.b * f._w + A.c * f._x, pc = A.w * f._z + A.a * f._y - A.b * f._x + A.c * f._w, pw = A.w * f._w - A.a * f._x - A.b * f._y - A.c * f._z;
    const ca = B.w * g._x + B.a * g._w + B.b * g._z - B.c * g._y, cb = B.w * g._y - B.a * g._z + B.b * g._w + B.c * g._x, cc = B.w * g._z + B.a * g._y - B.b * g._x + B.c * g._w, cw = B.w * g._w - B.a * g._x - B.b * g._y - B.c * g._z;
    let x = pw * ca - pa * cw - pb * cc + pc * cb, y = pw * cb + pa * cc - pb * cw - pc * ca, z = pw * cc - pa * cb + pb * ca - pc * cw, w = pw * cw + pa * ca + pb * cb + pc * cc; if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
    const l = Math.sqrt(y * y + w * w) || 1e-9, ty = y / l, tw = w / l, sx = x * tw + z * ty, sz = z * tw - x * ty, n = Math.sqrt(sx * sx + sz * sz), k = n > 1e-6 ? 2 * Math.atan2(n, l) / n : 2, o = this.angle ??= { bend: 0, lean: 0, spin: 0, pa: 0, pb: 0, pc: 0, pw: 1, yx: 0, yy: 1, yz: 0 };
    o.bend = sx * k; o.lean = sz * k; o.spin = 2 * Math.atan2(ty, tw); o.pa = pa; o.pb = pb; o.pc = pc; o.pw = pw;
    o.yx = 2 * (ca * cb - cw * cc); o.yy = 1 - 2 * (ca * ca + cc * cc); o.yz = 2 * (cb * cc + cw * ca); return o; // and which way the child's length points
  }
  // Turn both back inside the joint's range: the limb toward the nearest way it
  // may point, then about its own length.
  bend(j) {
    const o = this.read(j), k = Math.max(0, 1 - this.t / 0.6), past = j.past; let x = o.bend, z = o.lean, ex = 0, ey = 0, ez = 0;
    if (j.cone) { const n = Math.sqrt(x * x + z * z); if (n > j.cone) { x *= j.cone / n; z *= j.cone / n; } }
    else {
      x = clamp(x, j.x0 + past[0] * k, j.x1 + past[1] * k); z = clamp(z, j.z0 + past[2] * k, j.z1 + past[3] * k);
      if (j.give) x += (x < j.s0 ? j.s0 - x : x > j.s1 ? j.s1 - x : 0) * j.give * this.h * this.h;
    }
    if (x !== o.bend || z !== o.lean) {
      const n = Math.sqrt(x * x + z * z), q = n > 1e-6 ? Math.sin(n) / n : 1, vx = -z * q, vy = Math.cos(n), vz = x * q, { pa, pb, pc, pw } = o, tx = 2 * (pb * vz - pc * vy), ty = 2 * (pc * vx - pa * vz), tz = 2 * (pa * vy - pb * vx);
      const wx = vx + pw * tx + pb * tz - pc * ty, wy = vy + pw * ty + pc * tx - pa * tz, wz = vz + pw * tz + pa * ty - pb * tx; // the way it should point, in the world
      ex = o.yy * wz - o.yz * wy; ey = o.yz * wx - o.yx * wz; ez = o.yx * wy - o.yy * wx;
      const l = Math.sqrt(ex * ex + ey * ey + ez * ez); if (l > 1e-9) { const g = Math.atan2(l, o.yx * wx + o.yy * wy + o.yz * wz) / l; ex *= g; ey *= g; ez *= g; }
    }
    const t = j.tw + past[4] * k, y = o.spin > t ? t - o.spin : o.spin < -t ? -t - o.spin : 0; if (y) { ex += o.yx * y; ey += o.yy * y; ez += o.yz * y; }
    if (!ex && !ey && !ez) return;
    const s = 1 / (j.a.ii + j.b.ii), u = -j.a.ii * s, v = j.b.ii * s; j.a.turn(ex * u, ey * u, ez * u); j.b.turn(ex * v, ey * v, ez * v);
  }
  // Bring the two ends of a joint back together.
  pin(j) {
    const A = j.a, B = j.b, r = A.out(j.la, R), s = B.out(j.lb, S), i = A.ii, k = B.ii, m = A.im + B.im, X = B.x + s.x - A.x - r.x, Y = B.y + s.y - A.y - r.y, Z = B.z + s.z - A.z - r.z;
    const a = m + i * (r.y * r.y + r.z * r.z) + k * (s.y * s.y + s.z * s.z), b = -i * r.x * r.y - k * s.x * s.y, c = -i * r.x * r.z - k * s.x * s.z, d = m + i * (r.x * r.x + r.z * r.z) + k * (s.x * s.x + s.z * s.z), e = -i * r.y * r.z - k * s.y * s.z, f = m + i * (r.x * r.x + r.y * r.y) + k * (s.x * s.x + s.y * s.y);
    const p = d * f - e * e, q = c * e - b * f, t = b * e - c * d, D = 1 / (a * p + b * q + c * t), u = b * c - a * e, x = (p * X + q * Y + t * Z) * D, y = (q * X + (a * f - c * c) * Y + u * Z) * D, z = (t * X + u * Y + (a * d - b * b) * Z) * D;
    A.push(r, x, y, z); B.push(s, -x, -y, -z);
  }
  // Muscle, tendon and clothing: a limb is dragged along by its neighbour, it doesn't flail.
  drag(j, h) {
    const A = j.a, B = j.b, x = B.wx - A.wx, y = B.wy - A.wy, z = B.wz - A.wz, n = Math.sqrt(x * x + y * y + z * z); if (n < 1e-6) return;
    const s = A.ii + B.ii, k = Math.min(1, (j.grip / n + j.drag) * s * h) / s, u = k * A.ii, v = -k * B.ii;
    A.wx += x * u; A.wy += y * u; A.wz += z * u; B.wx += x * v; B.wy += y * v; B.wz += z * v;
  }
  // Nearest approach of two limbs. Leaves the offsets in R and S and the way from one to the other in T.
  between({ i, j }) {
    const p = i.p, q = j.p, a = p.out(i.a, R), ax = a.x, ay = a.y, az = a.z, b = p.out(i.b, R), ux = b.x - ax, uy = b.y - ay, uz = b.z - az, c = q.out(j.a, S), cx = c.x, cy = c.y, cz = c.z, d = q.out(j.b, S), vx = d.x - cx, vy = d.y - cy, vz = d.z - cz;
    const wx = p.x + ax - q.x - cx, wy = p.y + ay - q.y - cy, wz = p.z + az - q.z - cz, A = ux * ux + uy * uy + uz * uz, B = ux * vx + uy * vy + uz * vz, C = vx * vx + vy * vy + vz * vz, D = ux * wx + uy * wy + uz * wz, E = vx * wx + vy * wy + vz * wz, F = A * C - B * B;
    let s = F > 1e-9 ? clamp((B * E - C * D) / F, 0, 1) : 0.5, t = clamp((B * s + E) / C, 0, 1); s = clamp((B * t - D) / A, 0, 1);
    R.x = ax + ux * s; R.y = ay + uy * s; R.z = az + uz * s; S.x = cx + vx * t; S.y = cy + vy * t; S.z = cz + vz * t;
    T.x = q.x + S.x - p.x - R.x; T.y = q.y + S.y - p.y - R.y; T.z = q.z + S.z - p.z - R.z; return Math.sqrt(T.x * T.x + T.y * T.y + T.z * T.z);
  }
  spread(c) {
    const d = this.between(c), gap = c.gap - c.past * Math.max(0, 1 - this.t / 0.5); if (d >= gap || d < 1e-5) return;
    const x = T.x / d, y = T.y / d, z = T.z / d, p = c.i.p, q = c.j.p, k = (gap - d) * 0.5 / (lean(p, R, x, y, z) + lean(q, S, x, y, z)); p.push(R, -x * k, -y * k, -z * k); q.push(S, x * k, y * k, z * k);
  }

  // ---------------- What they hit ----------------
  // The bullet picks them up and throws them, as in the films. What it struck
  // leads and the legs trail, so they turn over in the air.
  launch(P, at, dir, world) {
    const flat = dir.clone().setY(0).normalize(), o = this.rig.group.position, H = (x, z) => world.supportHeight(x, z, o.y);
    const loft = clamp((H(o.x + flat.x * 1.5, o.z + flat.z * 1.5) - H(o.x, o.z)) * 4, 0, 4); // with a hill at their back they go up and over it, not into it
    // The side that was struck goes first, so they twist as they fall. Someone lying down is flipped right over.
    const spine = P.neck.clone().sub(P.hips).normalize(), lying = 1 - Math.abs(spine.y), off = at.clone().sub(P.hips).cross(dir).dot(spine), twist = spine.clone().multiplyScalar((off < 0 ? -1 : 1) * (1.2 + 2.6 * Math.min(1, Math.abs(off) / 0.14) + 3 * lying * lying));
    for (const [name, , , ...pts] of PIECES) {
      const p = this.parts[name], turn = new V(), mean = new V(), all = pts.map((k) => { const near = Math.exp(-((P[k].distanceTo(at) / 0.42) ** 2)), v = dir.clone().multiplyScalar(2.2 + 5.5 * near).addScaledVector(flat, 2); v.y += 2.3 + 1.3 * near + loft + 1.3 * lying * lying; if (/Knee|Foot|Toe/.test(k)) v.multiplyScalar(TRAIL); mean.addScaledVector(v, 1 / pts.length); return v; });
      let r2 = 0; pts.forEach((k, i) => { const r = P[k].clone().sub(p); r2 += r.lengthSq(); turn.add(r.cross(all[i].sub(mean))); }); turn.multiplyScalar(1 / r2);
      mean.add(new V(p.x, p.y, p.z).sub(P.hips).cross(twist).negate()); turn.add(twist);
      p.vx = mean.x; p.vy = mean.y; p.vz = mean.z; p.wx = turn.x; p.wy = turn.y; p.wz = turn.z;
    }
    // Thrown onto their backs, not over onto their heads: they only turn over as far as the time in the air allows.
    const over = new V(-flat.z, 0, flat.x).negate(), c = new V(), go = new V(), r = new V(), v = new V(); let kg = 0, L = 0, I = 0;
    for (const p of this.all) { kg += p.kg; c.addScaledVector(p, p.kg); go.x += p.vx * p.kg; go.y += p.vy * p.kg; go.z += p.vz * p.kg; } c.divideScalar(kg); go.divideScalar(kg);
    for (const p of this.all) { r.copy(p).sub(c); v.set(p.vx, p.vy, p.vz).sub(go); const i = p.kg * p.spread * p.spread; L += p.kg * r.clone().cross(v).dot(over) + i * (p.wx * over.x + p.wz * over.z); I += p.kg * r.clone().cross(over).lengthSq() + i; }
    const high = Math.max(0.1, c.y - H(c.x + go.x * 0.6, c.z + go.z * 0.6)), air = (go.y + Math.sqrt(go.y * go.y + 2 * GRAVITY * high)) / GRAVITY, cut = Math.max(0, L / I - (OVER + 1.3 * lying) / air);
    if (cut) for (const p of this.all) { v.copy(over).cross(r.copy(p).sub(c)).multiplyScalar(cut); p.vx -= v.x; p.vy -= v.y; p.vz -= v.z; p.wx -= over.x * cut; p.wz -= over.z * cut; }
  }
  // The rifle spins out of their hands.
  dropGun(dir) {
    const g = this.rig.gun; if (!g) return;
    this.gunHome = [g.parent, g.position.clone(), g.quaternion.clone(), g.scale.clone()];
    let top = this.rig.group; while (top.parent) top = top.parent;
    top.attach(g); g.updateMatrixWorld(true);
    const at = g.getWorldPosition(new V()), q = g.getWorldQuaternion(new Q()), k = g.getWorldScale(new V()).x, spot = (x, y, z) => new V(x, y, z).multiplyScalar(k).applyQuaternion(q), p = this.gun = new Piece(at, 5, 0.32), up = new V(0, 1, 0), side = new V().crossVectors(dir, up).normalize();
    for (const [x, y, z, r] of [[0, 0.02, -0.6, 0.025], [0, 0.02, -0.2, 0.04], [0, -0.1, 0.27, 0.04], [0, -0.05, 0.58, 0.045], [0, 0.11, 0.1, 0.035]]) p.balls.push({ at: spot(x, y, z), r, list: [], gx: 1e9, gz: 1e9, gy: 0, sx: 0, sz: 0 });
    const fore = spot(0, 0, -0.55), v = dir.clone().multiplyScalar(1.9).addScaledVector(up, 3).addScaledVector(side, 1.1), tip = dir.clone().multiplyScalar(-1.1).addScaledVector(up, 0.8).addScaledVector(side, 0.6), w = fore.clone().cross(tip).multiplyScalar(1 / fore.lengthSq()).addScaledVector(fore, 5);
    Object.assign(p, { bounce: 0.25, vx: v.x, vy: v.y, vz: v.z, wx: w.x, wy: w.y, wz: w.z, o: g, q0: q }); this.all.push(p);
  }

  touch(p, b, h) {
    const W = this.solids, r = b.r; let o = p.out(b.at, R), x = p.x + o.x, y = p.y + o.y, z = p.z + o.z;
    const s0 = W.ground(b, x, z), s = 1 / Math.sqrt(1 + b.sx * b.sx + b.sz * b.sz), deep = r - (y - s0) * s;
    let nx = 0, ny = 0, nz = 0; if (deep > 0) { p.steep = Math.hypot(b.sx, b.sz); nx = -b.sx * s; ny = s; nz = -b.sz * s; this.press(p, r, nx, ny, nz, deep, h); }
    for (let n = 0; n < 2 && b.list.length; n++) { // the deepest of what it is up against, then whatever is left
      o = p.out(b.at, R); x = p.x + o.x; y = p.y + o.y; z = p.z + o.z; pick.deep = 0; pick.behind = true;
      for (let k = 0; k < b.list.length; k += 2) if (meet(b.list[k], b.list[k + 1], x, y, z, r, hit) && (hit.behind === pick.behind ? hit.behind && pick.deep ? hit.deep < pick.deep : hit.deep > pick.deep : !hit.behind)) Object.assign(pick, hit);
      if (pick.deep < 1e-6 || pick.x * nx + pick.y * ny + pick.z * nz < -0.4) break; // nothing there, or wedged: two sides must not shove it back and forth
      nx = pick.x; ny = pick.y; nz = pick.z; this.press(p, r, nx, ny, nz, pick.deep, h);
    }
    for (const t of W.trunks) { o = p.out(b.at, R); const dx = p.x + o.x - t.x, dz = p.z + o.z - t.z, d = Math.sqrt(dx * dx + dz * dz); if (d < t.r + r && d > 1e-4 && p.y + o.y < t.top) this.press(p, r, dx / d, 0, dz / d, t.r + r - d, h); }
  }
  // Out of the surface, and held by it: the harder it is pressed, the more it grips.
  press(p, r, nx, ny, nz, deep, h) {
    const c = S; c.x = R.x - nx * r; c.y = R.y - ny * r; c.z = R.z - nz * r;
    let t = p.turned(T), dx = p.x - p.x0 + t.y * c.z - t.z * c.y, dy = p.y - p.y0 + t.z * c.x - t.x * c.z, dz = p.z - p.z0 + t.x * c.y - t.y * c.x;
    const into = Math.max(0, -(dx * nx + dy * ny + dz * nz)), load = Math.min(deep, into + 1.2 * h) / lean(p, c, nx, ny, nz); // anything that starts out buried is eased up, not fired out
    p.push(c, nx * load, ny * load, nz * load);
    t = p.turned(T); dx = p.x - p.x0 + t.y * c.z - t.z * c.y; dy = p.y - p.y0 + t.z * c.x - t.x * c.z; dz = p.z - p.z0 + t.x * c.y - t.y * c.x;
    const n = dx * nx + dy * ny + dz * nz; dx -= nx * n; dy -= ny * n; dz -= nz * n; const slip = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (slip > 1e-9) { dx /= slip; dy /= slip; dz /= slip; const v = slip / h, f = Math.min(slip / lean(p, c, dx, dy, dz), load * (SKID - 0.3 * this.loose(p) + (GRIP - SKID) * this.held * Math.exp(-v * v / (FAST * FAST)))); p.push(c, -dx * f, -dy * f, -dz * f); }
    p.down = true; this.hard = Math.max(this.hard, into / h);
    const q = this.hits[this.touching] ??= { p: null, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, v: 0 }; this.touching++; q.p = p; q.x = c.x; q.y = c.y; q.z = c.z; q.nx = nx; q.ny = ny; q.nz = nz; q.v = into / h;
  }

  // ---------------- Time ----------------
  update(dt) {
    dt = Math.min(dt, 0.1);
    if (!this.still && dt > 0) { const n = Math.max(1, Math.round(dt / STEP)); this.look(dt); for (let i = 0; i < n; i++) this.step(dt / n); }
    this.poseBones();
  }
  look(dt) { // what could be touched before the next frame
    const W = this.solids, c = this.parts.pelvis, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; let m = 0; W.gather(c.x, c.z);
    for (const p of this.all) { if (p === this.gun) W.gather(p.x, p.z, 1); for (const b of p.balls) { const o = p.out(b.at, R); b.x = p.x + o.x; b.y = p.y + o.y; b.z = p.z + o.z; b.go = b.r + 0.03 + dt * Math.hypot(p.vx + p.wy * o.z - p.wz * o.y, p.vy + p.wz * o.x - p.wx * o.z, p.vz + p.wx * o.y - p.wy * o.x) * 1.3; m = Math.max(m, b.go); lo[0] = Math.min(lo[0], b.x); lo[1] = Math.min(lo[1], b.y); lo[2] = Math.min(lo[2], b.z); hi[0] = Math.max(hi[0], b.x); hi[1] = Math.max(hi[1], b.y); hi[2] = Math.max(hi[2], b.z); } }
    W.focus(lo[0] - m, lo[1] - m, lo[2] - m, hi[0] + m, hi[1] + m, hi[2] + m); for (const p of this.all) for (const b of p.balls) W.shortlist(b, b.x, b.y, b.z, b.go);
  }
  step(h) {
    this.t += h; this.h = h; this.touching = 0; this.hard = 0; const { all, joints, pairs, parts } = this;
    for (const p of all) p.fall(h);
    for (let n = 0; n < 2; n++) for (const j of joints) { this.bend(j); this.pin(j); }
    for (const c of pairs) this.spread(c);
    for (const p of all) for (const b of p.balls) this.touch(p, b, h);
    for (const p of all) p.went(h);
    for (const j of joints) this.drag(j, h);
    for (let i = 0; i < this.touching; i++) { // flesh doesn't bounce
      const { p, x, y, z, nx, ny, nz, v } = this.hits[i], up = (p.vx + p.wy * z - p.wz * y) * nx + (p.vy + p.wz * x - p.wx * z) * ny + (p.vz + p.wx * y - p.wy * x) * nz - (v > 1 ? v * p.bounce : 0);
      if (up > 0) { const k = -up / lean(p, S, nx, ny, nz, x, y, z), i2 = k * p.ii; p.vx += nx * k * p.im; p.vy += ny * k * p.im; p.vz += nz * k * p.im; p.wx += (y * nz - z * ny) * i2; p.wy += (z * nx - x * nz) * i2; p.wz += (x * ny - y * nx) * i2; }
    }
    if (this.landed) { this.since += h; this.held = clamp((this.since - LOOSE) / SETTLE, 0, 1); this.topple(h); this.spend(); }
    const trunk = Math.max(speed(parts.pelvis), speed(parts.chest)); this.slow = this.landed && trunk < 0.5 ? this.slow + h : 0;
    const rest = 1 - clamp((this.slow - 0.5) * 12, 0, 30) * h; // the trunk has stopped: whatever still stirs soon does too
    let quick = 0;
    for (const p of all) {
      if (rest < 1 && p !== this.gun) { p.vx *= rest; p.vy *= rest; p.vz *= rest; p.wx *= rest; p.wy *= rest; p.wz *= rest; }
      let v = speed(p), w = Math.hypot(p.wx, p.wy, p.wz);
      if (p.down) { // dirt gives under them: it drags, more on a loose steep bank, and once they are slow they bed in rather than roll on like a log
        const free = 1 - 0.65 * this.loose(p), k = Math.max(0, 1 - ((0.5 + clamp((p.steep - 0.6) * 1.5, 0, 1.7)) * free + BED * this.held * Math.max(0, 1 - v / 2) / (v + 0.01)) * h), l = Math.max(0, 1 - (2.5 + 3 * p.steep * this.held + (4 + (5 + 9 * p.steep) * this.held) / (w + 0.5)) * free * h); p.vx *= k; p.vy *= k; p.vz *= k; p.wx *= l; p.wy *= l; p.wz *= l; v *= k; w *= l;
      }
      if (v > 14) { const k = 14 / v; p.vx *= k; p.vy *= k; p.vz *= k; } if (w > 22) { const k = 22 / w; p.wx *= k; p.wy *= k; p.wz *= k; }
      quick = Math.max(quick, v + w * 0.15);
    }
    const down = parts.pelvis.down || parts.chest.down ? this.t > (this.hard > 1.5 ? 0.15 : 0.5) : this.t > 0.6 && (parts.skull.down || parts.lThigh.down || parts.rThigh.down);
    if (!this.landed && down) { this.landed = true; this.onLand?.(); }
    this.calm = this.landed && quick < 0.1 ? this.calm + h : 0; if (this.calm > 0.5) this.still = true; // at rest is at rest: no twitching
  }

  loose(p) { return (1 - this.held) * clamp(p.steep * 1.8 - 0.2, 0, 1); }
  // Once they are down, energy only ever drains away: whatever they get caught on, nothing flings them about.
  spend() {
    let k = 0, e = 0, kg = 0; for (const p of this.all) if (p !== this.gun) { const u = 0.5 * p.kg * (p.vx * p.vx + p.vy * p.vy + p.vz * p.vz + p.spread * p.spread * (p.wx * p.wx + p.wy * p.wy + p.wz * p.wz)); k += u; e += u + p.kg * GRAVITY * p.y; kg += p.kg; }
    const over = e - this.most; this.most = Math.min(this.most, e + 0.4 * kg); if (over <= 0) return;
    const s = Math.sqrt(Math.max(0, 1 - over / k)); for (const p of this.all) if (p !== this.gun) { p.vx *= s; p.vy *= s; p.vz *= s; p.wx *= s; p.wy *= s; p.wz *= s; }
  }
  // Nobody comes to rest balanced on their shoulders with their hips in the air: they go over sideways.
  topple(h) {
    const { pelvis: p, chest: c, lThigh: l, rThigh: r } = this.parts; if (p.down || p.y < c.y + 0.12) return;
    let x = l.x - r.x, z = l.z - r.z; const n = Math.hypot(x, z); if (n < 0.05) return;
    const k = ((p.x - c.x) * x + (p.z - c.z) * z < 0 ? -6 : 6) * h / n; x *= k; z *= k; for (const q of [p, l, r]) { q.vx += x; q.vz += z; }
  }

  // ---------------- The skeleton ----------------
  // Bones follow the pieces. Between two driven bones the rest keep their angles.
  rigging() {
    const B = this.bones, home = (o) => o.getWorldQuaternion(new Q()), rows = [['Hips', 'pelvis'], ['Spine', 'pelvis', 'chest', 0.5], ['Spine1', 'chest'], ['Spine2', 'chest'], ['Neck', 'chest', 'skull', 0.4], ['Head', 'skull']];
    for (const [s, n] of [['l', 'Left'], ['r', 'Right']]) rows.push([n + 'Arm', s + 'Upper'], [n + 'ForeArm', s + 'Fore'], [n + 'UpLeg', s + 'Thigh'], [n + 'Leg', s + 'Shin'], [n + 'Foot', s + 'Sole']);
    this.driven = rows.map(([n, p, q, k]) => ({ o: B[n], p: this.parts[p], q: q && this.parts[q], k, start: home(B[n]), now: new Q() }));
    for (const d of this.driven) { let up = d.o.parent; while (up && !(d.up = this.driven.find((e) => e.o === up))) up = up.parent; if (d.up) d.link = home(d.up.o).invert().multiply(home(d.o.parent)); }
    this.hipsAt = { x: 0, y: 0, z: 0 }; const h = B.Hips.getWorldPosition(new V()), p = this.parts.pelvis; Object.assign(this.hipsAt, { x: h.x - p.x, y: h.y - p.y, z: h.z - p.z });
  }
  poseBones() {
    for (const d of this.driven) {
      qa.set(d.p.a, d.p.b, d.p.c, d.p.w); if (d.q) qa.slerp(qb.set(d.q.a, d.q.b, d.q.c, d.q.w), d.k);
      d.now.multiplyQuaternions(qa, d.start); if (d.up) qb.multiplyQuaternions(d.up.now, d.link); else d.o.parent.getWorldQuaternion(qb);
      d.o.quaternion.multiplyQuaternions(qb.invert(), d.now);
    }
    const p = this.parts.pelvis, o = p.out(this.hipsAt, R), hips = this.bones.Hips; hips.position.copy(hips.parent.worldToLocal(at.set(p.x + o.x, p.y + o.y, p.z + o.z)));
    for (const [k, q] of [['hips', p], ['neck', this.parts.chest]]) { const c = this.p[k], e = q.out(c.at, R); c.x.set(q.x + e.x, q.y + e.y, q.z + e.z); }
    const g = this.gun; if (g) { g.o.position.set(g.x, g.y, g.z); g.o.quaternion.set(g.a, g.b, g.c, g.w).multiply(g.q0); }
  }
  /** On their feet again, rifle in hand. */
  dispose() {
    this.rig.limp = false;
    for (const [o, q, p] of this.saved) { o.quaternion.copy(q); o.position.copy(p); }
    if (this.gunHome) { const [parent, p, q, s] = this.gunHome, g = this.rig.gun; parent.add(g); g.position.copy(p); g.quaternion.copy(q); g.scale.copy(s); }
  }
}
const qa = new Q(), qb = new Q(), at = new V(), speed = (p) => Math.hypot(p.vx, p.vy, p.vz);
// How readily a piece gives way when pushed along a direction, this far from its middle.
function lean(p, r, nx, ny, nz, x = r.x, y = r.y, z = r.z) { const a = y * nz - z * ny, b = z * nx - x * nz, c = x * ny - y * nx; return p.im + p.ii * (a * a + b * b + c * c); }
