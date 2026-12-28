// The end of a match, played out on the map itself: the winner stands on open
// ground with the valley behind them. Win and it cuts through three quick shots on
// the beat, then lands on them; lose and you get a cold look at the one who beat you.
import * as THREE from 'three';
import { buildRigged } from './rigged.js';
import { addRim, cutaway } from './prop-kit.js';

const UP = new THREE.Vector3(0, 1, 0), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = THREE.MathUtils.clamp, mix = THREE.MathUtils.lerp, ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, out = (t) => 1 - (1 - clamp(t, 0, 1)) ** 4;
const FAR = 4.7, CHEST = 1.12;
const CUTS = [0.692, 1.385], HERO = 2.308; // beats in victory.mp3; the lettering in ui.css waits for the last

// Somewhere near the winner that is flat, open, and has a view behind it. Slow, so
// it runs a slice at a time while the last bullet is flying. { feet, facing }.
export function* findStage(world, at, side) {
  const spots = [];
  for (const r of [0, 3, 6, 9, 13, 18]) for (let i = 0; i < (r ? 9 : 1); i++) {
    const a = i * 0.7 + r, x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r, y = world.supportHeight(x, z, at.y + 1.5), g = world.getHeight(x, z);
    if (Math.abs(y - g) > 0.3 || Math.abs(y - at.y) > 9) continue; // on the ground, not on or inside something
    const flat = Math.max(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([u, v]) => Math.abs(world.getHeight(x + u, z + v) - g)));
    // `facing` points from the winner to the camera; the camera looks out over the river.
    for (const t of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
      const facing = Math.atan2(side, 0) + t, h = (d) => world.getHeight(x + Math.sin(facing) * d, z + Math.cos(facing) * d) - g;
      const rise = Math.max(h(1.5), h(3), h(FAR)), drop = -h(FAR);
      spots.push({ feet: V(x, y, z), facing, cost: flat * 3 + Math.max(0, rise - 0.3) * 4 + Math.max(0, drop - 1.2) * 0.8 + Math.abs(t) * 0.35 + r * 0.03 });
    }
    yield;
  }
  spots.sort((a, b) => a.cost - b.cost);
  let best = spots[0] || { feet: at.clone(), facing: Math.atan2(side, 0) }, most = -1;
  for (const s of spots.slice(0, 40)) {
    const chest = s.feet.clone().setY(s.feet.y + CHEST), feet = s.feet.clone().setY(s.feet.y + 0.3); let n = 0;
    for (const [turn, d] of [[0, FAR], [0.35, FAR * 0.8], [-0.35, FAR], [0.7, 2.4]]) {
      const p = V(s.feet.x + Math.sin(s.facing + turn) * d, 0, s.feet.z + Math.cos(s.facing + turn) * d); p.y = Math.max(s.feet.y + 1, world.getHeight(p.x, p.z) + 0.5);
      if (world.clearView(p, chest) && world.clearView(chest, p)) n += 2; if (turn === 0 && world.clearView(p, feet)) n++;
      if (turn < 0.5 && world.clearView(p, chest.clone().add(V(0, 1.7, 0))) && world.clearView(p, p.clone().add(V(0, 2.5, 0)))) n++; // no branches across the top of the picture
      yield;
    }
    // and not nose to a cliff
    const back = chest.clone().add(V(-Math.sin(s.facing) * 45, 6, -Math.cos(s.facing) * 45)); if (back.y > world.getHeight(back.x, back.z) && world.clearView(chest, back)) n += 2;
    if (n > most) { most = n; best = s; if (n >= 14) return best; }
    yield;
  }
  return best;
}

export class EndScene {
  constructor(game, { won, gun, color, stage }) {
    Object.assign(this, { game, won, stage, t: 0, fov: 34, gone: [], undo: [], stagedAlone: true });
    this.rig = buildRigged('stand', gun, color, { displayClip: 'menu_idle' });
    this.rig.group.position.copy(stage.feet); this.rig.group.rotation.y = stage.facing + Math.PI + (won ? 0.12 : -0.35); // rigs look down -Z
    game.world.finish.dress(this.rig.group, true); // stands in the map's own light
    addRim(this.rig.group, won ? 0xffc987 : 0x9fb6cc, won ? 1.1 : 0.8);
    game.scene.add(this.rig.group);
    this.face = V(Math.sin(stage.facing), 0, Math.cos(stage.facing)); this.side = V().crossVectors(UP, this.face);
    document.body.classList.add('finale', won ? 'won' : 'lost');
    if (won) this.planCuts();
    this.clearShot();
    this.update(0);
  }

  update(dt) {
    this.t += dt;
    this.rig.nod = this.won ? 0.06 : 0.16;
    this.rig.update(dt);
  }

  // Nothing may come between the camera and them: buildings, trees, containers,
  // whatever they ended up next to. Fly the route once, unseen, and take away what
  // would; frame() then checks each picture as well, before it is drawn.
  clearShot() {
    const cam = new THREE.PerspectiveCamera(), t = this.t; cam.aspect = this.game.camera?.aspect || 1.8;
    for (const at of this.won ? [0, 0.2, 0.68, 0.7, 1, 1.38, 1.4, 1.7, 2.3, 2.31, 2.6, 3.2, 6, 15, 30, 42] : [0, 3, 6, 9]) { this.t = at; this.frame(cam); }
    this.t = t;
  }
  keepClear(cam) {
    const w = this.game.world, block = w.inTheWay(cam.position, this.stage.feet).filter((b) => !this.gone.includes(b));
    if (block.length) { this.gone.push(...block); this.undo.push(w.hide(block)); }
  }
  unhide() { while (this.undo.length) this.undo.pop()(); }

  // The quick shots before the last one: [start, eye from, eye to, look from, look to,
  // lens]. Points are in the winner's own space: x to their right, y up, z ahead.
  planCuts() {
    const w = this.game.world, m = this.rig.group; m.updateMatrixWorld(true);
    const put = ([x, y, z]) => m.localToWorld(V(x, y, -z)), open = (a, b) => { const p = put(a), q = put(b); return p.y > w.getHeight(p.x, p.z) + 0.12 && w.clearView(p, q) && w.clearView(q, p); };
    const shots = [
      [0, [0.75, 0.22, 1.5], [0.5, 0.42, 1.25], [0, 0.35, 0], [0, 1.25, 0], 44], // boots, tilting up
      [CUTS[0], [-0.95, 1.3, 1.05], [-0.5, 1.22, 0.95], [-0.3, 0.95, 0.3], [0.05, 1.1, 0.25], 32], // along the rifle
      [CUTS[1], [2.6, 3.9, 4.4], [1.7, 1.7, 3.1], [0, 1, 0], [0, 1.15, 0], 40], // swooping down from above
    ];
    const flip = (p) => [-p[0], p[1], p[2]];
    this.cuts = shots.map(([at, a, b, c, d, lens]) => {
      const v = [[a, b, c, d], [a, b, c, d].map(flip)].find(([e, f]) => open(e, [0, 1.3, 0]) && open(f, [0, 1.3, 0]));
      return { at, lens, path: v && v.map(put) };
    });
    // One that can't be seen borrows its neighbour's angle from further along.
    const good = this.cuts.filter((c) => c.path); if (!good.length) this.cuts = []; else for (const c of this.cuts) if (!c.path) { const g = good[0]; c.path = [g.path[1], g.path[0], g.path[3], g.path[3]]; c.lens = g.lens * 0.75; }
  }

  frame(cam) {
    const w = this.game.world, f = this.stage.feet;
    if (this.won && !calm && this.t < HERO && this.cuts.length) {
      const n = this.cuts.findLastIndex((c) => this.t >= c.at), c = this.cuts[n], end = this.cuts[n + 1]?.at ?? HERO, k = (this.t - c.at) / (end - c.at), u = 0.75 * out(k) + 0.25 * k; // snaps in, then drifts
      cam.position.lerpVectors(c.path[0], c.path[1], u); cam.lookAt(V().lerpVectors(c.path[2], c.path[3], u)); cam.rotateZ([0.07, -0.06, 0.05][n] * (1 - u)); this.fov = c.lens * (1.16 - 0.16 * out(k * 1.6)) * (cam.aspect < 0.95 ? 1.35 : 1);
      cutaway.value = cam.position.distanceTo(f) - 0.6; cam.updateMatrixWorld(); this.keepClear(cam); return;
    }
    const t = calm ? 99 : this.won ? this.t - HERO : this.t, tall = cam.aspect < 0.95, wide = clamp((cam.aspect - 1) / 0.8, 0, 1);
    // Won: a punch in that settles, then a slow drift round. Lost: a slow walk toward them.
    const k = this.won ? out(t / 1.5) : ease(t / 9), turn = this.won ? mix(0.4, -0.04, k) + (calm ? 0 : Math.sin(Math.max(0, t - 1) * 0.12) * 0.16) : mix(0.3, 0.12, k);
    const far = (this.won ? mix(2.9, FAR, k) : mix(FAR * 1.25, FAR * 0.92, k)) * (tall ? 1.5 : 1), up = this.won ? mix(0.5, 0.8, k) : mix(1.5, 1.25, k);
    const dir = this.face.clone().applyAxisAngle(UP, turn), eye = f.clone().addScaledVector(dir, far); eye.y = Math.max(f.y + up, w.getHeight(eye.x, eye.z) + 0.45);
    const right = V().crossVectors(UP, dir).normalize(), look = f.clone(); // the camera's right, as it looks back along -dir
    look.y += 1.1; look.addScaledVector(right, -1.02 * wide); if (tall) look.y -= 0.72; // leave room for the words
    cam.position.copy(eye); cam.lookAt(look); this.fov = this.won ? mix(42, 32, k) : 34;
    const hit = this.won && !calm ? Math.exp(-t * 9) * 0.05 : 0; cam.position.x += (Math.random() - 0.5) * hit; cam.position.y += (Math.random() - 0.5) * hit;
    cutaway.value = eye.distanceTo(f) - 0.6; // leaves in front of them fade
    cam.updateMatrixWorld(); this.keepClear(cam);
  }
  flatten([a, b]) { const w = this.game.world, c = this.game.camera.position; a.copy(c); a.y = w.getHeight(c.x, c.z); b.copy(this.stage.feet); }
  dispose() {
    cutaway.value = 0; this.unhide();
    this.game.scene.remove(this.rig.group); this.rig.group.traverse((o) => { if (o.isMesh) o.material.dispose(); }); // cloned by addRim
    document.body.classList.remove('finale', 'won', 'lost');
  }
}
