// Plays many hide phases through the real lock-in code and checks, by rendering
// each player's view, that both can see part of the other.
//
//   npm start            (in another terminal)
//   node tools/visibility-test.mjs <map> <rounds> [firstSeed] [outDir]
//
// Needs Playwright. A round fails if either player has under MIN of the other's
// body on screen while aiming, facing them or up to 25 degrees off.
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [map = 'canyon', rounds = '100', seed0 = '1', out = '.'] = process.argv.slice(2);
const PER_WORLD = 50, MIN = 0.03;

const page = async (b) => {
  const p = await b.newPage({ viewport: { width: 160, height: 100 } });
  p.on('pageerror', (e) => console.log(map, 'PAGE ERROR', e.message));
  await p.addInitScript(() => localStorage.setItem('tms_gfx', 'high')); // densest grass
  await p.goto(process.env.URL || 'http://localhost:8140/');
  return p;
};

async function setup([map, seed]) {
  const [{ Game }, T, P, R, X, { CATALOG }] = await Promise.all([import('./js/game.js'), import('three'), import('./js/props-catalog.js'), import('./js/rigged.js'), import('./js/terrain-textures.js'), import('./js/props-catalog.js')]);
  const ids = ['ghillie', 'arctic', 'cowboy', 'woodland', 'urban', 'overcast', 'desert', 'nighthawk', 'ironworks'], who = ids[seed % 9];
  await Promise.all([P.preloadPropModels(), X.preloadTerrainTextures(), R.loadCharacter(who), R.loadGun('ghillie')]);
  let s = seed * 7919 + 17; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  Math.random = rnd;
  const wire = {}, make = (role) => new Game({ mode: 'net', role, net: { send: (d) => wire[role]?.(d) }, seed, scoreToWin: 3, map, level: null, gun: 'ghillie', charColor: who, enemyLoadout: { gun: 'ghillie', color: who } });
  const A = make('A'), B = Object.create(A); // B shares A's world and only differs in side and state
  A.animate = () => {};
  Object.assign(B, { sideSign: 1, opts: { ...A.opts, role: 'B' }, me: { feet: new T.Vector3(), yaw: 0, pitch: 0, eyeH: 1.5, locked: false }, enemy: { ...A.enemy, pos: new T.Vector3(), rig: null }, fairEyes: [] });
  B.net = { send: (d) => wire.B(d) };
  B.setEnemyPose = function (p) { this.enemy.pose = p; }; B.updateScoreHUD = B.banner = A.banner = () => {};
  wire.A = (d) => B.onNetMessage({ ...d }); wire.B = (d) => A.onNetMessage({ ...d });
  const w = A.world, H = { stand: 1.55, crouch: 1.05, prone: 0.45 }, poses = ['stand', 'crouch', 'prone'];

  // --- Players who actually try to hide ---
  const solid = w.blockers.filter((b) => Math.abs(b.x) > w.map.hideMinX - 4 && Math.abs(b.x) < w.map.hideMaxX + 4 && Math.abs(b.z) < w.map.hideDepth);
  function pick(g) {
    const f = g.me.feet, sg = g.sideSign, k = rnd(), mine = solid.filter((b) => Math.sign(b.x) === sg);
    g.myPose = poses[(rnd() * 3) | 0];
    let style = 'open ground';
    if (k < 0.55) { // pressed up behind something, on the side away from the enemy
      style = 'behind cover';
      const b = mine[(rnd() * mine.length) | 0], a = (rnd() - 0.5) * 1.6, R0 = b.obb ? Math.hypot(b.obb.hx, b.obb.hz) : Math.max(b.r, b.rad * 0.6);
      f.set(b.cx + sg * Math.cos(a) * (R0 + 0.4), 0, b.cz + Math.sin(a) * (R0 + 0.4));
    } else if (k < 0.68) { // standing on it
      const tops = mine.filter((b) => b.obb && b.top > -Infinity && b.top - w.getHeight(b.x, b.z) < 7); // nobody stands on a hedge
      const b = tops[(rnd() * tops.length) | 0]; style = 'on top of ' + b.type;
      f.set(b.obb.x, b.top, b.obb.z);
      if (Math.abs(f.x) > w.map.hideMinX && Math.abs(f.x) < w.map.hideMaxX) return style;
      style = 'open ground'; f.copy(w.randomPointOnSide(sg));
    } else f.copy(w.randomPointOnSide(sg));
    f.x = sg * Math.min(w.map.hideMaxX, Math.max(w.map.hideMinX, Math.abs(f.x))); f.z = Math.max(-w.map.hideDepth, Math.min(w.map.hideDepth, f.z));
    f.y = w.getHeight(f.x, f.z);
    for (let i = 0; i < 5; i++) w.resolveCollisions(f, 0.6, f.y);
    f.y = w.supportHeight(f.x, f.z, w.getHeight(f.x, f.z));
    return style;
  }

  // --- What a player sees: the other's body in flat magenta, everything else as drawn ---
  const N = 96, rt = new T.WebGLRenderTarget(N, N), px = new Uint8Array(N * N * 4), cam = new T.PerspectiveCamera(10, 1, 0.1, 1600), rig = A.enemy.rig, paint = new T.MeshBasicMaterial({ color: 0xff00ff, fog: false, toneMapped: false });
  rig.group.traverse((o) => { if (o.isSkinnedMesh) o.material = paint; });
  A.teamGroup.visible = A.viewGun.visible = false; if (A.myRig) A.myRig.group.visible = false;
  rig.group.visible = true; A.renderer.shadowMap.autoUpdate = false; A.renderer.toneMapping = T.NoToneMapping;
  const count = () => { A.renderer.setRenderTarget(rt); A.renderer.render(A.scene, cam); A.renderer.readRenderTargetPixels(rt, 0, 0, N, N, px); A.renderer.setRenderTarget(null); let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 235 && px[i + 1] < 20 && px[i + 2] > 235) n++; return n; };
  function view(from, to, turn, keep) {
    rig.setPose(to.pose); rig.mixer.update(0.7);
    rig.group.position.copy(to.pos); rig.group.rotation.set(0, Math.atan2(to.pos.x - from.pos.x, to.pos.z - from.pos.z) + turn, 0); rig.group.updateMatrixWorld(true);
    cam.position.copy(from.pos); cam.position.y += H[from.pose];
    const mid = to.pos.clone(); mid.y += { stand: 0.95, crouch: 0.7, prone: 0.3 }[to.pose];
    const d = cam.position.distanceTo(mid); cam.fov = Math.min(14, Math.atan(1.35 / d) * 114.6); cam.updateProjectionMatrix(); cam.lookAt(mid); cam.updateMatrixWorld();
    w.trample[0].copy(from.pos); w.trample[1].copy(to.pos);
    w.update(0.3, cam);
    const seen = count(); let shot = null;
    if (keep) { const c = document.createElement('canvas'); c.width = c.height = N; const im = new ImageData(new Uint8ClampedArray(px), N, N); c.getContext('2d').putImageData(im, 0, 0); shot = c.toDataURL(); }
    const hidden = A.scene.children.filter((o) => o !== rig.group && o.visible); hidden.forEach((o) => { o.visible = false; });
    const whole = count(); hidden.forEach((o) => { o.visible = true; });
    return { f: whole ? seen / whole : 0, shot };
  }
  // The plain straight line, eye to eye, against the raw models.
  const rc = new T.Raycaster();
  function line(a, b) {
    const p = a.pos.clone(), q = b.pos.clone(); p.y += H[a.pose]; q.y += H[b.pose]; const d = q.sub(p), L = d.length(); rc.set(p, d.normalize()); rc.far = L - 0.05;
    if (rc.intersectObject(w.terrain, false).length) return false;
    return !w.blockers.some((k) => k.look.some((m) => rc.intersectObject(m, false).length));
  }

  window.playRound = (i) => {
    const swap = i % 2, first = swap ? B : A, second = swap ? A : B, r = { i, seed };
    for (const g of [A, B]) { g.phase = 'hide'; g.round = 1; g.me.locked = g.enemy.locked = g.paired = false; g.phaseT = 10; g.poseMenuOpen = false; g.earlyLock = null; }
    // First player hunts for a legal spot like a person would, then runs out of time.
    for (let k = 0; k < 4 && !first.me.locked; k++) { r.s1 = pick(first); first.tryLock(false); r.tries1 = k + 1; }
    if (!first.me.locked) first.tryLock(true);
    r.s2 = pick(second);
    r.raw = w.fairPair(second.mySpot, second.foeSpot); // would this pairing have been fine without the rule?
    second.tryLock(false); r.moved = !second.me.locked;
    if (r.moved) second.tryLock(true);
    if (!(A.me.locked && B.me.locked && A.paired && B.paired)) { // a yield: the first player answers instead
      r.yield = true; for (const g of [A, B]) if (!g.me.locked) g.tryLock(true);
    }
    r.ready = A.me.locked && B.me.locked && A.paired && B.paired;
    const a = { pos: A.me.feet.clone(), pose: A.myPose }, b = { pos: B.me.feet.clone(), pose: B.myPose };
    r.synced = A.enemy.pos.distanceTo(b.pos) < 0.01 && B.enemy.pos.distanceTo(a.pos) < 0.01 && A.enemy.pose === b.pose && B.enemy.pose === a.pose;
    r.a = [...a.pos.toArray().map((v) => +v.toFixed(2)), a.pose]; r.b = [...b.pos.toArray().map((v) => +v.toFixed(2)), b.pose]; r.dist = Math.round(a.pos.distanceTo(b.pos));
    r.line = line(a, b);
    r.vis = []; for (const [f, t] of [[a, b], [b, a]]) for (const turn of [0, 0.44, -0.44]) r.vis.push(+view(f, t, turn).f.toFixed(3));
    r.min = Math.min(...r.vis);
    const wild = [1.3, -1.3, 2.4, Math.PI]; if (i % 4 === 0) r.any = +Math.min(...[[a, b], [b, a]].flatMap(([f, t]) => wild.map((q) => view(f, t, q).f))).toFixed(3); // body turned right away
    if (r.min < 0.03) { const j = r.vis.indexOf(r.min), t = [0, 0.44, -0.44][j % 3]; r.shot = view(...(j < 3 ? [a, b] : [b, a]), t, true).shot; }
    return r;
  };
}

const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const all = [], file = `${out}/vis-${map}-${seed0}.jsonl`; fs.writeFileSync(file, '');
for (let done = 0, seed = +seed0; done < +rounds; seed++) {
  const p = await page(b); await p.evaluate(setup, [map, seed]);
  for (let i = 0; i < PER_WORLD && done < +rounds; i++, done++) { const r = await p.evaluate((i) => window.playRound(i), i); all.push(r); fs.appendFileSync(file, JSON.stringify(r) + '\n'); }
  await p.close();
}
await b.close();
const n = all.length, c = (f) => all.filter(f).length;
console.log(`${map}: ${n} rounds | blind without the rule ${c((r) => !r.raw)} | eye-to-eye line clear ${c((r) => r.line)} | FAILED ${c((r) => r.min < MIN || !r.ready || !r.synced)} | least visible ${(Math.min(...all.map((r) => r.min)) * 100).toFixed(1)}% | hidden when turned right away ${c((r) => r.any < MIN)} of ${c((r) => r.any !== undefined)} sampled`);
