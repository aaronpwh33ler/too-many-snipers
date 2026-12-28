// Core game: phase state machine (hide → countdown → snipe → round end),
// first-person controls, scoped shooting, glints, HUD, and bot/network glue.

import * as THREE from 'three';
import { buildWorld } from './world.js';
import { buildSoldier, buildGun, POSE_HEIGHTS, GUNS, CHAR_COLORS, charById } from './soldier.js';
import { riggedReady, buildRigged, gunsReady, buildRealGun, loadCharacter, loadGun } from './rigged.js';
import { Hud, isTouch, bindTouch, touchPhase, touchState, showEnd } from './hud.js';
import { settings } from './settings.js';
import { pad, rumble } from './pad.js';
import { Bot } from './bot.js';
import { LOW } from './quality.js';
import { Post } from './post.js';
import { addRim } from './prop-kit.js';
import * as sfx from './audio.js';
import { madeOf } from './props-catalog.js';
import { Ragdoll } from './ragdoll.js';
import { KillCam, ROUND_BULLET_TIME, BULLET_TIME } from './killcam.js';
import { EndScene, findStage } from './endscene.js';

const HIDE_TIME = 30;
const SNIPE_TIME = 150; // stalemate cap — if nobody scores, the round is a draw
const COUNTDOWN = 3;
const ROUND_END_TIME = 5;
const BOLT_TIME = 2.6;
const BASE_FOV = 70;
const ZOOM_FOVS = [14, 9, 4.5];          // scoped zoom tiers, wheel to switch
const ZOOM_LABELS = ['5×', '9×', '18×'];
const BREATH_HOLD = 1.7;                 // seconds of steady aim before the jerk
const BREATH_RECOVER = 5;                // seconds to refill
const MIN_FAIR = 3; // far-side lookouts that must have a clear, mutual view of a spot before it is legal
// A scope catches the light more the nearer it points to you: nothing past
// ~13 degrees, a faint twinkle as it sweeps by, a hard steady star dead on.
const GLINT_WIDE = 0.23, GLINT_TIGHT = 0.03;
// Degrees of the far side a spot must look out on. Below this only a handful of places
// could answer it, and whoever has to find them would be handed a losing round.
const MIN_OPEN = 30;
const REPLY_TIME = 20; // seconds the second player gets once the first has locked in

const POSE_LIST = ['stand', 'crouch', 'prone'];
const POSE_LABEL = { stand: 'Standing', crouch: 'Crouching', prone: 'Prone' };
const POSE_SPEED = { stand: 1, crouch: 0.68, prone: 0.42 }; // live movement multipliers

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; // no head bob for those who ask for less motion
const toward = (rate, dt) => 1 - Math.exp(-rate * dt); // same glide at any frame rate
let tuned = null; // what this machine settled on last match

const $ = (id) => document.getElementById(id);

const LENS = new THREE.Vector3(0, 0.09, 0.62), _toEye = new THREE.Vector3(); // the front lens, seen from the muzzle
// A hard white point, a thin cross and a faint sideways streak.
let starTex = null;
function glintStar() {
  if (starTex) return starTex;
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), im = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1, r = Math.hypot(u, v), edge = Math.max(0, 1 - r) ** 1.5;
    const ray = (a, b, w) => Math.exp(-Math.abs(b) * w) * Math.exp(-Math.abs(a) * 3);
    const core = Math.exp(-r * r * 160) * 1.5, halo = Math.exp(-r * 8) * 0.22, i = core + (halo + ray(u, v, 40) + ray(v, u, 46) * 0.7) * edge, o = (y * n + x) * 4;
    im.data[o] = Math.min(255, i * 255); im.data[o + 1] = Math.min(255, i * 247); im.data[o + 2] = Math.min(255, i * 226); im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0); starTex = new THREE.CanvasTexture(c); starTex.colorSpace = THREE.SRGBColorSpace; return starTex;
}

export class Game {
  // opts: { mode: 'bot'|'net', role: 'A'|'B', seed, scoreToWin, difficulty, net }
  constructor(opts) {
    this.opts = opts;
    this.sideSign = opts.role === 'A' ? -1 : 1;
    this.scoreToWin = opts.scoreToWin;
    this.net = opts.net || null;

    // --- Renderer / scene ---
    this.renderer = new THREE.WebGLRenderer({ antialias: LOW, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.sharpest = Math.min(window.devicePixelRatio, 2, Math.max(1, Math.sqrt(4.4e6 / (window.innerWidth * window.innerHeight)))); // a big Retina window is more pixels than the eye needs
    this.renderer.setPixelRatio(Math.min(this.sharpest, tuned?.pr || 9));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.2, 1600);
    this.camera.rotation.order = 'YXZ';

    this.world = buildWorld(opts.seed, opts.map, opts.level || null);
    this.scene.fog = this.world.fog;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.world.bio.exposure;
    if (!LOW) {
      this.scene.environment = this.world.environment(this.renderer);
      this.post = new Post(this.renderer, this.world);
    }
    this.scene.add(this.world.group);
    this.buildTeamMarkers();
    this.scene.updateMatrixWorld(true);

    // --- Loadout ---
    this.myGun = opts.gun || 'shadow';
    this.myColor = opts.charColor || 'ghost';

    // --- Enemy ---
    let enemyLoadout = opts.enemyLoadout;
    if (!enemyLoadout && opts.mode === 'bot') {
      enemyLoadout = {
        gun: GUNS[(Math.random() * GUNS.length) | 0].id,
        color: CHAR_COLORS[(Math.random() * CHAR_COLORS.length) | 0].id,
      };
    }
    this.enemy = {
      group: null, riflePivot: null, muzzle: null, pose: 'crouch',
      gun: (enemyLoadout && enemyLoadout.gun) || 'shadow',
      color: (enemyLoadout && enemyLoadout.color) || 'ghost',
      pos: new THREE.Vector3(), yaw: 0, pitch: 0,
      netYaw: 0, netPitch: 0, locked: false,
    };
    this.rebuildEnemy(false);

    // --- Third-person debug view: press V to toggle. RMB ADS is always
    // first person. ---
    this.thirdPerson = false;
    this.myRig = null;
    if (riggedReady()) {
      this.myRig = buildRigged(this.myPose, this.myGun, this.myColor);
      this.myRig.group.visible = false; this.world.finish.dress(this.myRig.group, true);
      this.scene.add(this.myRig.group);
    }

    // --- First-person viewmodel: your chosen rifle, lower right. It slides
    // toward center as you aim down the sight, then back to the hip. ---
    this.viewGunFlip = 0; // gun templates are muzzle-toward--Z now
    this.viewGun = (gunsReady() ? buildRealGun(this.myGun) : buildGun(this.myGun)).group;
    this.gunHipPos = new THREE.Vector3(0.34, -0.3, -0.55);
    this.gunAdsPos = new THREE.Vector3(0.02, -0.15, -0.48);
    this.viewGun.position.copy(this.gunHipPos);
    this.viewGun.rotation.y = this.viewGunFlip + 0.06;
    this.world.finish.dress(this.viewGun, true); addRim(this.viewGun, this.world.bio.sky.mid, 0.55);
    this.viewGun.traverse((o) => { o.castShadow = false; }); // no giant first-person shadows
    this.camera.add(this.viewGun);
    this.scene.add(this.camera);

    // --- Player state ---
    this.me = {
      feet: new THREE.Vector3(), yaw: 0, pitch: 0,
      eyeH: 1.65, locked: false,
    };
    this.myPose = 'stand';
    this.vel = new THREE.Vector2(); // ground speed, x and z
    this.stride = 0; this.bob = 0; this.stepOff = 0; this.dip = 0; this.lean = 0; this.turnLag = new THREE.Vector2();
    this.vy = 0;
    this.airborne = false;
    this.playerExposure = 0;
    this.playerGlint = 0;       // 0..1: how much your scope flashes at them
    this.playerScoped = false;

    this.score = { me: 0, foe: 0 };
    this.round = 0;
    this.phase = 'idle';
    this.paused = false;
    this.destroyed = false;

    this.keys = {};
    this.lowerScope();
    this.boltTimer = 0;
    this.fovCurrent = BASE_FOV;
    this.zoomIdx = 1;
    this.breath = 1;          // 0..1 steady-aim reserve
    this.steadying = false;
    this.breathLatched = false; // spent — must release Shift before steadying again
    this.postJerkT = 0;         // panic-breathing window after a jerk
    this.aimSendTimer = 0;
    this.rematchMe = false;
    this.rematchFoe = false;

    this.raycaster = new THREE.Raycaster();
    this.tracers = []; // { line, ttl }
    this.effects = []; // { obj, ttl, onDone }
    this.makeSprites();

    if (opts.mode === 'bot') this.bot = new Bot(this, opts.difficulty);
    if (this.net) {
      this.net.onMessage = (d) => this.onNetMessage(d);
      // Tell the other player what we look like (host already told us via start).
      this.net.send({ t: 'loadout', gun: this.myGun, color: this.myColor });
    }

    this.bindInput();
    this.hud = new Hud({ scoreToWin: this.scoreToWin, foe: opts.mode === 'bot' ? 'Bot' : 'Friend', rifle: GUNS.find((g) => g.id === this.myGun)?.name || 'Rifle' });
    this.clearStats();
    this.stick = null; // analog movement from the touch stick
    if (isTouch) bindTouch(this, this.renderer.domElement);

    this.clock = new THREE.Clock();
    this.animate = this.animate.bind(this);
    requestAnimationFrame(this.animate);

    sfx.ambience(this.world.def.sound);
    this.startRound();
    this.requestLock();
  }

  // ---------------- Storm boundary (hide phase only) ----------------
  // A thin energy fence around your hide zone. It hugs the ground, stays faint
  // from afar so it never spoils the view, and flares up where you get close.
  buildTeamMarkers() {
    const m = this.world.map, P = [], T = [], I = [];
    const lo = this.sideSign * m.hideMinX, hi = this.sideSign * m.hideMaxX, d = m.hideDepth;
    const ring = [[lo, -d], [lo, d], [hi, d], [hi, -d], [lo, -d]];
    for (let k = 0; k < 4; k++) {
      const [x0, z0] = ring[k], [x1, z1] = ring[k + 1], len = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(len / 2);
      for (let i = 0; i <= n; i++) {
        const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n, y = this.world.getHeight(x, z) - 0.6, o = P.length / 3;
        P.push(x, y, z, x, y + 9, z); T.push(i / n * len, 0, i / n * len, 9);
        if (i < n) I.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2));
    geo.setIndex(I);
    this.stormMat = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uMe: { value: new THREE.Vector3() } },
      vertexShader: 'varying vec2 vU; varying vec3 vW; void main(){ vU = uv; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vU; varying vec3 vW; uniform float uT; uniform vec3 uMe;
        void main(){
          float h = vU.y / 9.0, near = 1.0 - smoothstep(2.0, 15.0, distance(vW, uMe));
          vec2 g = abs(fract(vec2(vU.x + floor(vU.y / 1.2) * 0.6, vU.y) / 1.2) - 0.5);
          float cell = smoothstep(0.44, 0.5, max(g.x, g.y));
          float base = exp(-h * 16.0) * 0.8 + exp(-h * 3.2) * 0.13;
          float sweep = smoothstep(0.93, 1.0, sin(vU.y * 0.9 - uT * 2.2)) * 0.22;
          float a = base + near * (1.0 - h) * (0.12 + cell * 0.32 + sweep);
          gl_FragColor = vec4(mix(vec3(0.95, 0.6, 0.2), vec3(1.0, 0.82, 0.5), cell), a);
        }`,
    });
    this.teamGroup = new THREE.Mesh(geo, this.stormMat);
    this.teamGroup.renderOrder = 6;
    this.scene.add(this.teamGroup);
  }

  // ---------------- Sprites / effects ----------------
  makeSprites() {
    const glintCanvas = document.createElement('canvas');
    glintCanvas.width = glintCanvas.height = 64;
    let g = glintCanvas.getContext('2d');
    let grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,240,1)');
    grad.addColorStop(0.3, 'rgba(255,230,150,0.9)');
    grad.addColorStop(1, 'rgba(255,220,120,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    this.glintTexture = new THREE.CanvasTexture(glintCanvas);
  }

  spawnSprite(texture, pos, scale, ttl, additive = true) {
    const mat = new THREE.SpriteMaterial({
      color: new THREE.Color().setScalar(additive && this.post ? 5 : 1), // bright enough to bloom
      map: texture, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const s = new THREE.Sprite(mat);
    s.position.copy(pos);
    s.scale.setScalar(scale);
    this.scene.add(s);
    this.effects.push({ obj: s, ttl, total: ttl });
    return s;
  }

  spawnTracer(from, to) {
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const mat = new THREE.LineBasicMaterial({ color: new THREE.Color(0xffe8a0).multiplyScalar(this.post ? 5 : 1), transparent: true, opacity: 0.95 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, ttl: 0.4 });
  }

  // ---------------- Input ----------------
  bindInput() {
    this.onKeyDown = (e) => {
      this.keys[e.code] = true;
      if (e.code === 'Space') e.preventDefault();
      if (!e.repeat && document.pointerLockElement === this.renderer.domElement) this.rifleKey(e.code);
      if (e.code === 'KeyE' && this.phase === 'hide' && !this.me.locked) this.tryLock(false);
      if (e.code === 'KeyQ' && !e.repeat && this.phase === 'hide' && !this.me.locked) this.myPose = this.nextPose;
      if (e.code === 'KeyV' && this.phase === 'hide') this.thirdPerson = !this.thirdPerson; // no peeking around cover mid-hunt
    };
    this.onKeyUp = (e) => { this.keys[e.code] = false; if (/^Shift/.test(e.code)) this.shiftFor = null; };
    this.onMouseMove = (e) => {
      if (document.pointerLockElement !== this.renderer.domElement) return;
      this.look(e.movementX, e.movementY);
    };
    this.onMouseDown = (e) => {
      if (document.pointerLockElement !== this.renderer.domElement) return;
      if (e.button === 2) { this.scopeMouse = this.byMouse = true; if (this.shiftFor === 'scope') this.shiftFor = 'breath'; }
      if (e.button === 0 && this.phase === 'snipe') this.fire(); else if (e.button === 0) this.skipCine();
    };
    this.onMouseUp = (e) => { if (e.button === 2) this.scopeMouse = false; };
    this.onContext = (e) => e.preventDefault();
    this.onWheel = (e) => {
      if (!this.playerScoped || (this.phase !== 'snipe' && this.phase !== 'roundEnd')) return;
      e.preventDefault();
      // A mouse sends one big step a notch; a trackpad sends a stream of tiny ones.
      const big = Math.abs(e.deltaY) >= 50 || e.deltaMode !== 0, now = performance.now(), w = this.scroll ||= { sum: 0, last: 0, step: 0 };
      if (now - w.last > 200) w.sum = 0;
      w.last = now; w.sum += e.deltaY;
      if (big ? now - w.step < 60 : Math.abs(w.sum) < 40 || now - w.step < 350) return;
      this.zoomBy(w.sum < 0 ? 1 : -1); w.sum = 0; w.step = now;
    };
    this.onResize = () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.post?.resize();
    };
    this.onLockChange = () => {
      if (isTouch || this.destroyed || (pad.active && !this.wasLocked)) return;
      const locked = document.pointerLockElement === this.renderer.domElement;
      this.wasLocked = locked;
      if (!locked) { this.keys = {}; this.lowerScope(); } // key-ups are lost while unfocused
      this.setPaused(!locked && this.phase !== 'matchEnd');
    };
    document.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('mousedown', this.onMouseDown);
    document.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('contextmenu', this.onContext);
    document.addEventListener('wheel', this.onWheel, { passive: false });
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onLockChange);
    window.addEventListener('resize', this.onResize);
    $('btnResume').onclick = () => this.requestLock();
  }

  requestLock(retry = true) {
    if (isTouch || pad.active) { this.setPaused(false); return; } // a controller needs no captured mouse
    // Rejects if the browser wants a fresh click first; the pause card asks for one.
    // It also refuses for about a second after Esc, so try once more by itself.
    this.renderer.domElement.requestPointerLock()?.catch?.(() => {
      if (retry && !this.destroyed) setTimeout(() => this.requestLock(false), 1300);
      else this.onLockChange();
    });
  }

  setPaused(on) {
    $('resume').classList.toggle('hidden', !on);
    $('pauseNote').textContent = this.net ? 'The match keeps running while you are here.' : 'The bot is waiting.';
    this.paused = on && !this.net;
  }

  look(dx, dy) {
    const sens = 0.0022 * settings.look * (this.fovCurrent / BASE_FOV);
    this.me.yaw -= dx * sens;
    this.me.pitch = THREE.MathUtils.clamp(this.me.pitch - dy * sens, -1.45, 1.45);
    this.turnLag.x = THREE.MathUtils.clamp(this.turnLag.x + dx * sens * 0.22, -0.07, 0.07); this.turnLag.y = THREE.MathUtils.clamp(this.turnLag.y + dy * sens * 0.22, -0.05, 0.05);
  }

  // ---- The rifle. Everything works without a mouse: Shift or C to scope,
  // Space to fire, F to steady, W/S to zoom. If the scope is already up,
  // Shift holds your breath instead, as mouse players expect.
  get scopeHeld() { return !!(this.scopeMouse || this.scopeOn || this.padScope || this.shiftFor === 'scope'); }
  get steadyHeld() { return !!(this.keys.KeyF || this.padSteady || this.shiftFor === 'breath'); }
  lowerScope() { this.scopeMouse = this.scopeOn = false; this.shiftFor = null; }
  zoomBy(n) { this.zoomIdx = THREE.MathUtils.clamp(this.zoomIdx + n, 0, ZOOM_FOVS.length - 1); }
  rifleKey(code) {
    if (this.phase === 'hide') return; // Shift runs and Space jumps while hiding
    if (code === 'ShiftLeft' || code === 'ShiftRight') { this.shiftFor = this.scopeHeld ? 'breath' : 'scope'; if (this.shiftFor === 'scope') this.byMouse = false; }
    else if (code === 'KeyC') { if (this.scopeOn) this.lowerScope(); else this.scopeOn = true; }
    else if (code === 'Space') { if (this.phase === 'snipe') { this.byMouse = false; this.fire(); } else this.skipCine(); }
    else if (this.playerScoped && (code === 'KeyW' || code === 'ArrowUp')) this.zoomBy(1);
    else if (this.playerScoped && (code === 'KeyS' || code === 'ArrowDown')) this.zoomBy(-1);
  }

  get nextPose() { return POSE_LIST[(POSE_LIST.indexOf(this.myPose) + 1) % 3]; }

  touchAct(act, down) {
    if (act === 'jump') this.keys.Space = down;
    else if (act === 'breath') this.keys.KeyF = down;
    else if (!down) return;
    else if (act === 'lock') this.tryLock(false);
    else if (act === 'pose' && !this.me.locked) this.myPose = this.nextPose;
    else if (act === 'fire' && this.phase === 'snipe') this.fire();
    else if (act === 'zoom') this.zoomIdx = (this.zoomIdx + 1) % ZOOM_FOVS.length;
    else if (act === 'scope') this.scopeOn = !this.scopeOn;
  }

  // ---------------- Round flow ----------------
  startRound() {
    this.round++;
    this.phase = 'hide';
    this.lowerScope();
    this.phaseT = HIDE_TIME;
    this.me.locked = false;
    this.paired = false; // both spots are locked AND in view of each other
    this.pairOK = false;
    this.fairEyes = new Array(20).fill(true); this.openDeg = MIN_OPEN;
    this.fairIdx = 0;
    this.me.eyeH = POSE_HEIGHTS[this.myPose].eye;
    this.boltTimer = 0;
    this.vy = 0;
    this.airborne = false;
    this.breath = 1;
    this.steadying = false;
    this.breathLatched = false;
    this.postJerkT = 0;
    this.myPose = 'stand'; // every hide phase starts on your feet
    if (this.myRig) this.myRig.setPose('stand'); // clears a held death pose too
    this.endCine();
    this.vel.set(0, 0); this.stepOff = this.dip = this.lean = 0; this.check = null;
    this.enemy.locked = false;
    this.enemy.group.visible = false;

    // Start somewhere with a view, not nose-first against a wall.
    let spawn = this.world.spawnPointOnSide(this.sideSign);
    for (let i = 0; i < 8 && this.world.exposureCount(spawn, -this.sideSign, 1.6) < 9; i++) spawn = this.world.spawnPointOnSide(this.sideSign);
    this.me.feet.copy(spawn);
    this.me.yaw = Math.atan2(this.sideSign, 0); // face the enemy half
    this.me.pitch = 0;

    if (this.earlyLock) { const d = this.earlyLock; this.earlyLock = null; this.onNetMessage(d); }

    if (this.bot) {
      this.bot.reset();
      const spot = this.bot.pickSpot();
      this.enemy.pos.copy(spot);
      this.botLockT = this.bot.hideDelay;
    }

    this.teamGroup.visible = true; this.stageJob = this.stage = null;
    sfx.mood(0.6);
    this.banner(`Round ${this.round}`, 'Find a spot with a view of the far side', 2.6);
    this.updateScoreHUD();
  }

  get mySpot() { return { pos: this.me.feet, pose: this.myPose }; }
  get foeSpot() { return { pos: this.enemy.pos, pose: this.enemy.pose }; }

  // Friend already locked in: the two of you must each see a whole head, arm or
  // leg of the other. Otherwise: somewhere a fair answer is sure to exist.
  legalSpot(spot) {
    return this.seenSpot(spot) && this.openSpot(spot, -this.sideSign);
  }
  seenSpot(spot) {
    if (this.net && this.enemy.locked) return this.world.fairPair(spot, this.foeSpot);
    return this.world.fairCount(spot, -this.sideSign, MIN_FAIR) >= MIN_FAIR;
  }
  openSpot(spot, far) { return this.world.openAngle(spot, far, MIN_OPEN) >= MIN_OPEN; }

  tryLock(forced) {
    if (this.me.locked) return;
    const w = this.world, f = this.me.feet, answering = this.net && this.enemy.locked;
    f.y = w.supportHeight(f.x, f.z, f.y); // no locking in mid-jump
    this.airborne = false; this.vy = 0;
    let moved = false;
    if (!this.legalSpot(this.mySpot)) {
      if (!forced) {
        if (this.seenSpot(this.mySpot)) this.banner('View too narrow', 'You can only see a thin slice of the other side. Move somewhere more open.', 2.4, 'bad');
        else if (answering) this.banner('No clear view', 'You and your friend can\'t see each other from here. Keep moving.', 2.2, 'bad');
        else this.banner('Too hidden', 'Show at least your whole head, an arm or a leg.', 2.2, 'bad');
        return;
      }
      let spot = w.nearestFair(this.mySpot, this.sideSign, (c) => this.legalSpot(c)) || (answering && w.nearestFair(this.mySpot, this.sideSign, (c) => this.seenSpot(c)));
      if (!spot && answering) {
        // Nothing answers their spot, so they give it up and answer ours.
        this.enemy.locked = false;
        this.net.send({ t: 'yield', round: this.round });
        spot = w.nearestFair(this.mySpot, this.sideSign, (c) => this.legalSpot(c));
      }
      if (spot) { f.copy(spot.pos); this.myPose = spot.pose; moved = true; }
    }
    this.playerExposure = w.exposureCount(f, -this.sideSign, POSE_HEIGHTS[this.myPose].head);
    this.me.locked = true;
    this.paired = !!(this.net && this.enemy.locked);
    sfx.lockIn();
    if (this.net) {
      this.net.send({ t: 'lock', round: this.round, x: f.x, y: f.y, z: f.z, yaw: this.me.yaw, pose: this.myPose, saw: this.paired });
      if (!this.paired) this.phaseT = Math.max(this.phaseT, REPLY_TIME);
    }
    if (this.bot) this.botLockT = Math.min(this.botLockT, 1.5);
    if (moved) this.banner('Time\'s up', 'Moved to the nearest spot in view', 2.6);
    else this.banner('Locked in', this.paired ? 'You can see each other' : 'Waiting for the enemy', 2.2);
  }

  // Their lock-in arrived. Whoever locks second has already checked the view
  // (`saw`). If both locked at the same moment, the guest checks and yields.
  onFriendLock(d) {
    this.enemy.pos.set(d.x, d.y ?? this.world.getHeight(d.x, d.z), d.z);
    this.enemy.yaw = this.enemy.netYaw = d.yaw || 0;
    this.setEnemyPose(d.pose || 'crouch');
    this.enemy.locked = true; this.check = null;
    if (!this.me.locked) {
      this.phaseT = Math.max(this.phaseT, REPLY_TIME);
      this.pairOK = false;
      this.banner('They\'re locked in', 'Find a spot where you can see each other', 2.6);
    } else if (d.saw) this.paired = true;
    else if (this.opts.role === 'B') {
      this.paired = this.world.fairPair(this.mySpot, this.foeSpot);
      this.net.send({ t: this.paired ? 'pair' : 'unlock', round: this.round });
      if (!this.paired) this.reopen('You both locked in, but can\'t see each other');
    }
  }

  reopen(why) {
    this.me.locked = false;
    this.paired = false;
    this.phaseT = Math.max(this.phaseT, REPLY_TIME);
    this.check = null;
    this.banner('Move', why, 3, 'bad');
  }

  // Rebuild the enemy model from its current pose/color/gun.
  // Uses the rigged, animated ghillie when its GLB has loaded; falls back to
  // the procedural mannequin otherwise.
  rebuildEnemy(keepVisibility = true) {
    const wasVisible = keepVisibility && this.enemy.group ? this.enemy.group.visible : false;
    if (this.enemy.group) this.scene.remove(this.enemy.group);
    if (riggedReady()) {
      const rig = buildRigged(this.enemy.pose, this.enemy.gun, this.enemy.color);
      this.enemy.rig = rig;
      this.enemy.group = rig.group;
      this.enemy.riflePivot = null;
      this.enemy.muzzle = rig.muzzle;
    } else {
      const { group, riflePivot, muzzle } = buildSoldier(charById(this.enemy.color).color, this.enemy.pose, this.enemy.gun);
      this.enemy.rig = null;
      this.enemy.group = group;
      this.enemy.riflePivot = riflePivot;
      this.enemy.muzzle = muzzle;
    }
    this.world.finish.dress(this.enemy.group, true); // people stand in the same lamp light as everything else
    this.enemy.group.visible = wasVisible;
    this.enemy.group.position.copy(this.enemy.pos);
    this.scene.add(this.enemy.group);
    this.enemy.group.updateMatrixWorld(true); // raycasts must not wait for the next render
  }

  setEnemyPose(pose) {
    if (!POSE_HEIGHTS[pose]) return;
    const changed = this.enemy.pose !== pose;
    this.enemy.pose = pose;
    // Rigged: always re-assert the aim clip — this also clears a held death
    // pose from the previous round even when the stance didn't change.
    if (this.enemy.rig) this.enemy.rig.setPose(pose);
    else if (changed) this.rebuildEnemy();
  }

  startCountdown() {
    this.ensureBotVisible();
    this.phase = 'countdown';
    this.phaseT = COUNTDOWN;
    this.lastBeep = Math.ceil(COUNTDOWN);
  }

  // Guarantee the bot can ALWAYS be seen from where the player actually locked
  // in. If its chosen spot has no line-of-sight from the player's eye, silently
  // relocate it (the enemy is still invisible at this point) to a spot the
  // player can see — preferring sneaky, distant ones so the hunt stays a hunt.
  ensureBotVisible() {
    if (!this.bot) return;
    const myEye = this.me.feet.clone(), botHead = POSE_HEIGHTS[this.bot.pose].head, t0 = performance.now();
    myEye.y += POSE_HEIGHTS[this.myPose].eye;
    const seesSpot = (p) => this.world.fairPair(this.mySpot, { pos: p, pose: this.bot.pose });
    const roomy = (p) => this.openSpot({ pos: p, pose: this.bot.pose }, this.sideSign);
    if (seesSpot(this.enemy.pos) && roomy(this.enemy.pos)) return;

    let best = null, bestScore = Infinity, considered = 0;
    for (let i = 0; i < 800 && performance.now() - t0 < 1200; i++) {
      const p = this.world.randomPointOnSide(-this.sideSign);
      if (!seesSpot(p) || !roomy(p)) continue;
      considered++;
      const dist = myEye.distanceTo(p);
      const exp = this.world.exposureCount(p, this.sideSign, botHead);
      const score = exp + Math.random() * 1.5 - dist * 0.004; // low exposure + far = sneaky
      if (score < bestScore) { bestScore = score; best = p; }
      if (considered >= 25) break; // enough visible candidates surveyed
    }
    // Peering out through a narrow gap, random spots may all miss it. Use one of
    // the lookouts your own lock-in was checked against.
    if (!best) {
      const c = this.world.nearestFair({ pos: this.enemy.pos, pose: 'stand' }, -this.sideSign, (q) => this.world.fairPair(this.mySpot, q), 800);
      if (c) { this.bot.pose = c.pose; best = c.pos.clone(); }
    }
    if (best) {
      this.enemy.pos.copy(best);
      this.bot.spot = best;
      this.bot.yaw = this.bot.targetYaw = Math.atan2(this.bot.sideSign, 0) + (Math.random() - 0.5) * 0.6;
    }
  }

  startSnipe() {
    this.phase = 'snipe';
    this.thirdPerson = false;
    this.phaseT = SNIPE_TIME;
    this.teamGroup.visible = false; // the storm drops — the game begins
    this.world.sun.shadow.needsUpdate = true;
    if (this.bot) this.setEnemyPose(this.bot.pose);
    this.enemy.group.visible = true;
    this.enemy.group.position.copy(this.enemy.pos);
    this.enemy.group.updateMatrixWorld(true);
    this.foeGlint = 0;
    sfx.tick(true); sfx.mood(1);
    this.banner('Hunt', 'Find them before they find you', 2.2);
  }

  endRound(iWon, hitPoint = null) {
    if (this.phase === 'roundEnd' || this.phase === 'matchEnd') return;
    this.phase = 'roundEnd';
    const took = SNIPE_TIME - this.phaseT; this.stats.rounds.push(iWon === 'draw' ? 'draw' : iWon ? 'won' : 'lost');
    if (iWon === true) this.stats.fastest = Math.min(this.stats.fastest, took);
    if (this.glint) this.glint.visible = false;
    this.phaseT = ROUND_END_TIME;
    this.roundResult = iWon;
    if (iWon === 'draw' && this.net && this.opts.role === 'A') this.net.send({ t: 'draw', round: this.round });
    if (iWon === 'draw') {
      this.banner('Stalemate', 'Nobody landed a shot', 3);
      this.updateScoreHUD();
      return;
    }
    if (iWon) this.score.me++; else this.score.foe++;
    this.showKill(iWon, hitPoint);
  }

  // Both players watch every hit the same way: out of the barrel, across the
  // valley with the bullet, and into whoever it found.
  showKill(iWon, hitPoint = null) {
    const last = Math.max(this.score.me, this.score.foe) >= this.scoreToWin, foe = this.enemy, metres = Math.round(this.me.feet.distanceTo(foe.pos));
    if (iWon) this.stats.longest = Math.max(this.stats.longest, metres);
    sfx.mood(0.25);
    this.endCine();
    if (last) sfx.cue(iWon ? 'victory' : 'menu');
    if (last && riggedReady()) this.stageJob = findStage(this.world, (iWon ? this.me.feet : foe.pos).clone(), iWon ? this.sideSign : -this.sideSign);
    const me = { feet: this.me.feet.clone(), pose: this.myPose, rig: this.myRig }, them = { feet: foe.pos.clone(), pose: foe.pose, rig: foe.rig };
    if (!iWon) { // turn them to face the shot they just took
      foe.yaw = Math.atan2(foe.pos.x - this.me.feet.x, foe.pos.z - this.me.feet.z);
      this.orientRig(foe.group, foe.pos, foe.yaw, foe.pose); foe.group.updateMatrixWorld(true);
    }
    this.phaseT = last ? BULLET_TIME : ROUND_BULLET_TIME;
    $('bannerBox').classList.remove('on');
    if (this.myRig) { // step out of your own eyes
      this.myRig.setPose(this.myPose); this.myRig.update(0.6);
      this.myRig.group.position.copy(this.me.feet); this.orientRig(this.myRig.group, this.me.feet, this.me.yaw, this.myPose);
      this.myRig.group.visible = true; this.myRig.group.updateMatrixWorld(true);
      if (iWon) this.myRig.fire();
    }
    this.world.sun.shadow.needsUpdate = true;
    const mine = this.myRig ? this.myRig.muzzle.getWorldPosition(new THREE.Vector3()) : this.camera.position.clone();
    const chest = this.me.feet.clone(); chest.y += POSE_HEIGHTS[this.myPose].head * 0.8;
    const title = last ? (iWon ? 'Match won' : 'Match lost') : iWon ? 'Target down' : 'You got sniped';
    this.cine = new KillCam(this, {
      from: iWon ? mine : foe.muzzle.getWorldPosition(new THREE.Vector3()), to: iWon ? hitPoint || foe.pos.clone().add(new THREE.Vector3(0, POSE_HEIGHTS[foe.pose].head * 0.8, 0)) : hitPoint || chest,
      shooter: iWon ? me : them, victim: iWon ? them : me,
      onImpact: () => {
        sfx.finalHit(); if (iWon) sfx.roundWon(); else sfx.roundLost();
        this.drop(iWon ? foe.rig : this.myRig, this.cine.to, this.cine.from);
        this.updateScoreHUD();
      },
      onFall: () => this.banner(title, `${metres} metre shot`, 3, iWon ? 'good' : 'bad'),
    });
  }
  // The bullet takes them off their feet.
  drop(rig, at, from) {
    this.rag?.dispose();
    this.rag = Ragdoll.of(rig, this.world, at, at.clone().sub(from).normalize());
    if (!this.rag) rig?.die(); else this.rag.onLand = () => sfx.bodyFall(this.cine ? 1 : 0.35);
  }
  endCine() { this.rag?.dispose(); this.rag = null; if (!this.cine) return; this.cine.dispose(); this.cine = null; this.fovCurrent = BASE_FOV; }
  skipCine() { if (this.cine && !this.net && this.phase === 'roundEnd' && this.cine.t > 0.8) this.phaseT = 0; } // a friend is watching theirs too

  clearStats() { this.stats = { shots: 0, hits: 0, longest: 0, fastest: Infinity, rounds: [] }; }

  // Look for somewhere to stand the winner, a few milliseconds a frame.
  setStage(budget) {
    if (!this.stageJob) return;
    const end = performance.now() + budget;
    do { const r = this.stageJob.next(); if (r.done) { this.stage = r.value; this.stageJob = null; } } while (this.stageJob && performance.now() < end);
  }

  endMatch() {
    this.phase = 'matchEnd';
    const won = this.score.me > this.score.foe;
    this.setStage(250);
    if (this.stageJob) { this.stageJob = null; this.stage = { feet: (won ? this.me.feet : this.enemy.pos).clone(), facing: Math.atan2(won ? this.sideSign : -this.sideSign, 0) }; }
    if (this.stage) {
      this.endCine(); this.enemy.group.visible = false; $('bannerBox').classList.remove('on');
      this.cine = new EndScene(this, { won, stage: this.stage, gun: won ? this.myGun : this.enemy.gun, color: won ? this.myColor : this.enemy.color });
      this.world.sun.shadow.needsUpdate = true;
    }
    sfx.mood(1); sfx.music(won ? 'victory' : 'menu');
    showEnd({ won, me: this.score.me, foe: this.score.foe, name: this.hud.foe, stats: this.stats });
    $('rematchStatus').textContent = '';
    document.exitPointerLock?.();
    $('btnRematch').onclick = () => {
      this.rematchMe = true;
      if (this.net) {
        this.net.send({ t: 'rematch' });
        $('rematchStatus').textContent = this.rematchFoe ? '' : 'Waiting for your friend';
        if (this.rematchFoe) this.doRematch();
      } else {
        this.doRematch();
      }
    };
  }

  doRematch() {
    this.rematchMe = false;
    this.rematchFoe = false;
    this.score.me = 0; this.score.foe = 0;
    this.clearStats();
    this.round = 0;
    $('matchEnd').classList.add('hidden');
    sfx.music('match');
    this.startRound();
    this.requestLock();
  }

  // ---------------- Shooting ----------------
  fire() {
    if (this.boltTimer > 0 || this.paused) return;
    this.boltTimer = BOLT_TIME;
    if (this.myRig) this.myRig.fire();
    sfx.shot();
    if (isTouch) navigator.vibrate?.(45); rumble(170, 1, 0.6);

    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    // Hip fire is wildly inaccurate; scoped is nearly true (sway is already in the camera).
    const spread = this.playerScoped ? 0.002 : 0.06;
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    this.raycaster.set(this.camera.position, dir);
    this.raycaster.far = 1500;
    // Bullets punch straight through trees: concealment, not cover.
    let first = this.world.trace(this.camera.position, dir, 1500);
    const body = this.enemy.group.visible ? this.traceEnemy() : null;
    const hitEnemy = !!body && (!first || body.distance < first.distance);
    if (hitEnemy) first = body;

    if (first && !hitEnemy) sfx.impact(madeOf(this.world.typeOf(first.object)), first.point, first.distance);

    const end = first ? first.point : this.camera.position.clone().addScaledVector(dir, 900);
    const muzzlePos = this.camera.position.clone()
      .addScaledVector(dir, 1.2)
      .add(new THREE.Vector3(0, -0.18, 0));
    this.spawnTracer(muzzlePos, end);
    this.spawnSprite(this.glintTexture, muzzlePos, 0.8, 0.07);

    if (this.net) {
      // Where it struck, measured from their feet, so both screens show the same hit.
      const at = hitEnemy ? first.point.clone().sub(this.enemy.pos).toArray().map((v) => +v.toFixed(3)) : undefined;
      this.net.send({ t: 'fire', round: this.round, hit: hitEnemy, dx: dir.x, dy: dir.y, dz: dir.z, at });
    }
    if (this.bot) this.bot.onPlayerShot(!hitEnemy);
    this.stats.shots++;
    if (hitEnemy) { this.stats.hits++; this.endRound(true, first.point.clone()); }
  }

  // Skinned meshes cache their bounds from whatever pose they were first
  // tested in; refresh them or shots at a player who went prone can miss.
  traceEnemy() {
    this.enemy.group.updateMatrixWorld(true);
    this.enemy.group.traverse((o) => { if (o.isSkinnedMesh) { o.computeBoundingBox(); o.computeBoundingSphere(); } });
    return this.raycaster.intersectObject(this.enemy.group, true)[0] || null;
  }

  // The enemy (bot or friend) fired. Render their tracer/flash; die if it hit.
  enemyFired(hit, netDir = null, at = null) {
    if (this.enemy.rig) this.enemy.rig.fire();
    const muzzlePos = new THREE.Vector3();
    this.enemy.muzzle.getWorldPosition(muzzlePos);

    let end;
    if (hit) {
      end = this.camera.position.clone();
    } else if (netDir) {
      end = muzzlePos.clone().addScaledVector(netDir, 1200);
    } else {
      // Near miss: aim at the player, offset by a couple of meters.
      const off = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6 - 0.1, Math.random() - 0.5)
        .normalize().multiplyScalar(1.2 + Math.random() * 2);
      end = this.camera.position.clone().add(off);
      const dir = end.clone().sub(muzzlePos).normalize();
      end.addScaledVector(dir, 80);
    }
    this.spawnTracer(muzzlePos, end);
    this.spawnSprite(this.glintTexture, muzzlePos, 3.2, 0.12); // muzzle flash gives them away
    if (hit && this.score.foe + 1 >= this.scoreToWin) sfx.shot(false); // the camera is about to be right beside it
    else sfx.enemyShot(muzzlePos, muzzlePos.distanceTo(this.camera.position), hit);
    if (hit && isTouch) navigator.vibrate?.([80, 40, 120]); if (hit) rumble(420, 0.9, 0.9);
    if (hit) this.endRound(false, at);
  }

  // ---------------- Sounds that follow what your body is doing ----------------
  updateSound(dt) {
    sfx.listen(this.camera);
    const f = this.me.feet, w = this.world, s = this.snd ||= { x: f.x, z: f.z, gone: 0, air: false, pose: this.myPose, scoped: false, zoom: this.zoomIdx, beat: 0, slow: 0, on: null };
    if (this.phase === 'hide' && !this.me.locked) {
      const d = Math.hypot(f.x - s.x, f.z - s.z);
      if (d < 3 && !this.airborne) s.gone += d; // a bigger jump is a respawn, not a step
      if ((s.slow -= dt) <= 0) { s.slow = 0.3; s.on = w.standingOn(f); sfx.riverDistance(w.riverDistance(f)); }
      const under = () => (/stone|metal/.test(madeOf(s.on)) ? 'stone' : (!s.on && w.def.sound.step) || 'dirt');
      if (this.airborne && !s.air) sfx.jump();
      else if (!this.airborne && s.air) { s.on = w.standingOn(f); sfx.land(under()); }
      else if (s.gone > { stand: 2.3, crouch: 1.6, prone: 1.1 }[this.myPose] * (d / Math.max(dt, 0.001) > 10 ? 1.35 : 1)) { s.gone = 0; sfx.step(under(), { stand: 1, crouch: 0.6, prone: 0.4 }[this.myPose]); }
      s.air = this.airborne;
      if (s.pose !== this.myPose) sfx.stance();
    }
    s.x = f.x; s.z = f.z; s.pose = this.myPose;
    // Only what your own hands do mid-hunt: no scope noises as a round ends or resets.
    const hunting = this.phase === 'snipe';
    if (s.scoped !== this.playerScoped) { if (hunting) sfx.scope(this.playerScoped); s.scoped = this.playerScoped; }
    if (s.zoom !== this.zoomIdx) { if (hunting) sfx.zoom(); s.zoom = this.zoomIdx; }
    // Your pulse comes up as your air runs out.
    if (this.phase === 'snipe' && this.playerScoped && (this.steadying || this.postJerkT > 0)) {
      if ((s.beat -= dt) <= 0) { s.beat = 0.95 - 0.35 * (1 - this.breath); sfx.heartbeat(1 - this.breath); }
    } else s.beat = 0;
  }

  // ---------------- Glints ----------------
  // Both sides work this out for themselves from where the other is aiming.
  updateGlints(dt) {
    this.playerGlint = this.playerScoped ? this.glintToward(this.camera.position, this.me.yaw, this.me.pitch, this.enemy.pos, this.enemy.pose) : 0;
    const e = this.enemy, up = this.bot ? this.bot.scoped : e.netScoped;
    const eye = this.tmpEye ||= new THREE.Vector3(); eye.copy(e.pos); eye.y += POSE_HEIGHTS[e.pose].eye;
    const to = up ? this.glintToward(eye, e.yaw, e.pitch, this.me.feet, this.myPose) : 0;
    this.foeGlint += (to - this.foeGlint) * toward(to > this.foeGlint ? 7 : 12, dt);
    this.drawGlint();
  }

  glintToward(eye, yaw, pitch, feet, pose) {
    const dx = feet.x - eye.x, dy = feet.y + POSE_HEIGHTS[pose].head - eye.y, dz = feet.z - eye.z, c = Math.cos(pitch);
    const off = Math.acos(THREE.MathUtils.clamp((-Math.sin(yaw) * c * dx + Math.sin(pitch) * dy - Math.cos(yaw) * c * dz) / Math.hypot(dx, dy, dz), -1, 1));
    const k = THREE.MathUtils.clamp((GLINT_WIDE - off) / (GLINT_WIDE - GLINT_TIGHT), 0, 1); return k * k * (0.35 + 0.65 * k);
  }

  // A small star on the front lens, never bigger than their head. Real depth,
  // so whatever hides the scope hides the glint.
  drawGlint() {
    if (!this.glint) {
      this.glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintStar(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      this.scene.add(this.glint);
    }
    const g = this.glint, k = this.foeGlint; g.visible = this.phase === 'snipe' && k > 0.015 && this.enemy.group.visible;
    if (!g.visible) return;
    // Hands are never quite still: far off it only winks, dead on it holds.
    const t = this.world.time ?? performance.now() / 1000, wink = 0.5 + 0.5 * Math.sin(t * 5.3 + 2 * Math.sin(t * 1.7)), live = k * (wink ** (5 * (1 - k)) * (1 - 0.55 * k) + 0.55 * k);
    const p = g.position.copy(LENS).applyMatrix4(this.enemy.muzzle.matrixWorld);
    const d = this.camera.position.distanceTo(p); p.addScaledVector(_toEye.subVectors(this.camera.position, p).divideScalar(d), 0.12);
    // At least a few pixels wide, or a distant scope would never show at all.
    const pixel = 2 * d * Math.tan(this.camera.fov * Math.PI / 360) / this.renderer.domElement.clientHeight;
    g.scale.setScalar(Math.max(0.34 + 0.62 * k, pixel * (8 + 14 * k))); g.material.rotation = 0.12 * Math.sin(t * 0.9);
    g.material.color.setScalar((this.post ? 2 : 1.35) * (0.25 + 0.75 * live) * Math.min(1, k * 4)); g.material.opacity = 1;
  }

  // ---------------- Networking ----------------
  onNetMessage(d) {
    switch (d.t) {
      case 'lock': {
        // Clocks drift: a quick friend can lock in before our round starts.
        if (d.round > this.round) { this.earlyLock = d; break; }
        if (d.round === this.round && this.phase === 'hide') this.onFriendLock(d);
        break;
      }
      case 'pair': if (d.round === this.round) this.paired = true; break;
      case 'unlock': if (d.round === this.round) { this.enemy.locked = false; this.phaseT = Math.max(this.phaseT, REPLY_TIME); } break;
      case 'yield': if (d.round === this.round) { this.enemy.locked = false; this.reopen('Your friend has no spot that can see you'); } break;
      case 'aim':
        this.enemy.netYaw = d.yaw;
        this.enemy.netPitch = d.pitch; this.enemy.netScoped = !!d.up;
        break;
      case 'fire': {
        if (d.round !== undefined && d.round !== this.round) break;
        const ok = d.hit && Array.isArray(d.at) && d.at.length === 3 && d.at.every((v) => Number.isFinite(v) && Math.abs(v) < 2.6);
        const struck = ok ? new THREE.Vector3(...d.at).add(this.me.feet) : null;
        if (d.hit && this.phase === 'roundEnd') {
          // Both shots landed within the network delay. The host keeps the round.
          if (this.roundResult !== false && this.opts.role === 'B') {
            if (this.roundResult === true) this.score.me--;
            this.score.foe++; this.roundResult = false; this.showKill(false, struck);
            this.banner('Traded shots', 'Theirs landed first', 3, 'bad');
          } else if (this.roundResult === 'draw') { this.score.foe++; this.roundResult = false; this.showKill(false, struck); }
          break;
        }
        const dir = new THREE.Vector3(d.dx, d.dy, d.dz);
        this.enemyFired(d.hit, d.hit ? null : dir, struck);
        break;
      }
      case 'draw':
        if (d.round === this.round) this.endRound('draw');
        break;
      case 'loadout':
        this.enemy.gun = d.gun || this.enemy.gun;
        this.enemy.color = d.color || this.enemy.color;
        Promise.all([loadCharacter(this.enemy.color), loadGun(this.enemy.gun)]).then(() => { if (!this.destroyed) this.rebuildEnemy(); });
        break;
      case 'rematch':
        this.rematchFoe = true;
        if (this.rematchMe) this.doRematch();
        else $('rematchStatus').textContent = 'Your friend wants a rematch!';
        break;
    }
  }

  // Bodies stay level to the horizon in every stance (slope-tilting prone
  // fought the platforms and the aim feel — reverted by request).
  orientRig(group, feet, yaw, pose) {
    if (group.rotation.order !== 'YXZ') group.rotation.order = 'YXZ';
    group.rotation.set(0, yaw, 0);
  }

  // ---------------- Helpers the bot uses ----------------
  // Body-based, not camera-based — in third person the camera floats behind you.
  playerHeadPos() {
    return new THREE.Vector3(this.me.feet.x, this.me.feet.y + this.me.eyeH, this.me.feet.z);
  }

  // ---------------- Per-frame update ----------------
  animate() {
    if (this.destroyed) return;
    requestAnimationFrame(this.animate);
    const raw = this.clock.getDelta(), dt = Math.min(raw, 0.25); // real time, always: a slow device must not play in slow motion
    this.tuneResolution(raw);
    if (!this.paused) { // long frames move in short steps, so nobody skips through a wall
      for (let n = Math.ceil(dt / 0.034), i = 0; i < n; i++) this.update(dt / n);
      if (this.phase === 'hide' && !this.me.locked) this.checkCover(THREE.MathUtils.clamp(raw * 120, 1.5, 14)); // an eighth of a frame, however long those are
    }
    this.updateHUD();
    this.render(dt);
    this.updateSound(dt);
  }

  // Trade sharpness and extras for smoothness when the GPU can't keep up, and
  // win sharpness back when it can. Each cut is measured: one that doesn't help
  // is undone and the next is tried. If none help, the limit is elsewhere (a
  // phone in low power mode, say), so everything is left looking its best.
  tuneResolution(raw) {
    if (raw > 0.5) return; // tab switch or a one-off stall
    const t = this.tune ??= { sum: 0, n: 0, skip: 20, k: 0, tried: 0, hold: 0, upAt: 0, rose: -1e9, before: 0, undo: null };
    if (t.skip > 0) { t.skip--; return; } // let a change settle before timing it
    t.sum += raw; t.n++;
    if (t.sum < 0.8 || t.n < 8) return;
    const avg = t.sum / t.n, now = performance.now(), pr = this.renderer.getPixelRatio(), p = this.post, w = this.world;
    t.sum = t.n = 0;
    const sharp = (v) => { this.renderer.setPixelRatio(v); p?.resize(); t.skip = 6; tuned = { pr: v }; };
    if (t.before) {
      const helped = avg < t.before * 0.95; t.before = 0;
      if (helped) t.tried = 0; else { t.undo(); t.k++; t.tried++; }
      t.skip = 6;
      if (t.tried >= (p ? 4 : 2)) { t.tried = 0; t.wait = Math.min((t.wait || 15000) * 2, 240000); t.hold = now + t.wait; }
      if (!helped) return;
    }
    if (avg > 1 / 50) {
      if (now < t.hold) return;
      if (now - t.rose < 6000) t.upAt = now + 60000; else t.upAt = Math.max(t.upAt, now + 8000);
      const floor = p ? 0.8 : 1, down = Math.max(floor, pr * THREE.MathUtils.clamp(Math.sqrt(1 / 58 / avg), 0.7, 0.9)); // far behind: a bigger step
      const cuts = [
        [p && !this.noMirror, () => { this.noMirror = true; w.stopReflecting(); }, () => { this.noMirror = false; }],
        [pr > floor + 0.01, () => sharp(down), () => sharp(pr)],
        [p?.ao, () => { p.ao = p.shafts = false; }, () => { p.ao = p.shafts = true; }],
        [!w.view.thin, () => { w.view.thin = true; }, () => { w.view.thin = false; }],
      ];
      for (let i = 0; i < 4; i++) {
        const [can, go, undo] = cuts[(t.k + i) % 4];
        if (!can) { continue; }
        t.k = (t.k + i) % 4; t.before = avg; t.undo = undo; go(); t.skip = 6; return;
      }
    } else if (avg < 1 / 57 && pr < this.sharpest - 0.01 && now > t.upAt) { t.rose = now; sharp(Math.min(this.sharpest, pr + 0.2)); }
  }

  // The cover meter, a little each frame: walk through the far side's lookouts.
  checkCover(budget) {
    const end = performance.now() + budget;
    do { this.check ??= this.coverJob(); if (this.check.next().done) this.check = null; } while (performance.now() < end);
  }
  *coverJob() {
    const w = this.world, me = { pos: this.me.feet.clone(), pose: this.myPose };
    const i = this.fairIdx = (this.fairIdx + 1) % 20;
    if (i % 4 === 2) this.openDeg = yield* w.openJob(me, -this.sideSign, MIN_OPEN);
    if (this.net && this.enemy.locked) { this.pairOK = yield* w.fairPairJob(me, this.foeSpot); return; }
    if (i % 4 === 0) this.playerExposure = yield* w.exposureJob(me.pos, -this.sideSign, POSE_HEIGHTS[me.pose].head);
    this.fairEyes[i] = yield* w.fairFromJob(me, -this.sideSign, i);
  }

  update(dt) {
    switch (this.phase) {
      case 'hide': this.updateHide(dt); break;
      case 'countdown': this.updateCountdown(dt); break;
      case 'snipe': this.updateSnipe(dt); break;
      case 'roundEnd':
        this.phaseT -= dt;
        if (this.phaseT <= 0) {
          if (this.score.me >= this.scoreToWin || this.score.foe >= this.scoreToWin) this.endMatch();
          else this.startRound();
        }
        break;
    }
    this.setStage(3);
    this.cine?.update(dt);
    if (this.teamGroup.visible) {
      this.stormMat.uniforms.uT.value += dt;
      this.stormMat.uniforms.uMe.value.copy(this.me.feet);
    }
    this.rag?.update(dt);
    if (this.enemy.rig && !this.enemy.rig.limp && this.phase !== 'hide' && this.phase !== 'matchEnd') this.enemy.rig.update(dt);
    if (this.myRig && !this.myRig.limp && (this.thirdPerson || (this.cine && !this.cine.stagedAlone))) { // nobody sees it otherwise
      if (this.myRig.pose !== this.myPose) this.myRig.setPose(this.myPose);
      this.myRig.group.position.copy(this.me.feet);
      this.orientRig(this.myRig.group, this.me.feet, this.me.yaw, this.myPose);
      this.myRig.update(dt);
    }
    this.settleEye(dt);
    this.updateEffects(dt);
  }

  updateHide(dt) {
    this.phaseT -= dt;

    if (!this.me.locked) {
      // Live stance: camera height follows the chosen pose immediately.
      this.me.eyeH += (POSE_HEIGHTS[this.myPose].eye - this.me.eyeH) * toward(9, dt);

      // WASD movement, clamped to this player's half. Crouching is slower;
      // prone is a crawl.
      const st = this.stick;
      const fwd = st ? st.y : (this.keys.KeyW || this.keys.ArrowUp ? 1 : 0) - (this.keys.KeyS || this.keys.ArrowDown ? 1 : 0);
      const strafe = st ? st.x : (this.keys.KeyD || this.keys.ArrowRight ? 1 : 0) - (this.keys.KeyA || this.keys.ArrowLeft ? 1 : 0);
      const run = this.keys.ShiftLeft || this.keys.ShiftRight || (st && st.run), v = this.vel, f = this.me.feet;
      const speed = (run ? 14 : 8) * POSE_SPEED[this.myPose] / Math.max(1, Math.hypot(fwd, strafe)); // no faster on diagonals
      const sin = Math.sin(this.me.yaw), cos = Math.cos(this.me.yaw), vx = (-sin * fwd + cos * strafe) * speed, vz = (-cos * fwd - sin * strafe) * speed;
      // Weight: push off, glide to a stop, and keep your momentum in the air.
      const grip = toward(this.airborne ? 2.5 : fwd || strafe ? 11 : 13, dt), x0 = f.x, z0 = f.z;
      v.x += (vx - v.x) * grip; v.y += (vz - v.y) * grip;
      if (!fwd && !strafe && v.length() < 0.05) v.set(0, 0);
      f.x += v.x * dt; f.z += v.y * dt;
      const m = this.world.map;
      const lo = this.sideSign > 0 ? m.hideMinX : -m.hideMaxX;
      const hi = this.sideSign > 0 ? m.hideMaxX : -m.hideMinX;
      this.me.feet.x = THREE.MathUtils.clamp(this.me.feet.x, lo, hi);
      this.me.feet.z = THREE.MathUtils.clamp(this.me.feet.z, -m.hideDepth, m.hideDepth);
      this.world.resolveCollisions(this.me.feet, 0.6, this.me.feet.y);
      const went = Math.hypot(f.x - x0, f.z - z0);
      if (went < v.length() * dt * 0.98 && dt > 0) { const k = toward(20, dt); v.x += ((f.x - x0) / dt - v.x) * k; v.y += ((f.z - z0) / dt - v.y) * k; } // walls take your speed
      const pace = this.airborne ? 0 : Math.min(1, went / Math.max(dt, 1e-4) / 14), side = v.x * cos - v.y * sin;
      this.stride += went; this.bob += (pace - this.bob) * toward(8, dt); this.lean += (side / 14 - this.lean) * toward(7, dt);

      // Gravity + jump. Props are standable: land on crates, rocks, cars,
      // containers, platforms — anything solid.
      const support = this.world.supportHeight(this.me.feet.x, this.me.feet.z, this.me.feet.y);
      if (this.airborne) {
        this.vy -= 22 * dt;
        this.me.feet.y += this.vy * dt;
        const roof = this.world.ceiling(this.me.feet.x, this.me.feet.z, this.me.feet.y) - 1.8;
        if (this.vy > 0 && this.me.feet.y > roof) { this.me.feet.y = roof; this.vy = 0; }
        if (this.vy <= 0 && this.me.feet.y <= support) {
          this.me.feet.y = support;
          this.airborne = false;
          this.dip = Math.min(0.22, -this.vy * 0.016); // knees take the landing
          this.vy = 0;
        }
      } else if (this.me.feet.y > support + 0.35) {
        this.airborne = true; // walked off an edge
        this.vy = 0;
      } else {
        const rise = support - f.y, step = Math.sign(rise) * Math.max(0, Math.abs(rise) - went * 1.2); // a ledge, not a slope: ease the eye up it
        this.stepOff = THREE.MathUtils.clamp(this.stepOff - step, -1.2, 1.2);
        this.me.feet.y = support;
        if (this.keys.Space || this.padJump) { this.airborne = true; this.vy = 8.4; }
      }

      if (this.phaseT <= 0) this.tryLock(true);
    }

    if (this.bot && !this.enemy.locked) {
      this.botLockT -= dt;
      if (this.botLockT <= 0) this.enemy.locked = true;
    }
    if (this.me.locked && this.enemy.locked && (this.paired || !this.net)) this.startCountdown();
  }

  updateCountdown(dt) {
    this.phaseT -= dt;
    const whole = Math.ceil(this.phaseT);
    if (whole < this.lastBeep && whole > 0) { this.lastBeep = whole; sfx.tick(false); }
    if (this.phaseT <= 0) this.startSnipe();
  }

  updateSnipe(dt) {
    // Settle into the chosen locked stance.
    this.me.eyeH += (POSE_HEIGHTS[this.myPose].eye - this.me.eyeH) * toward(6, dt);

    this.phaseT -= dt;
    // The host calls time, so both screens agree a round was a draw.
    if (this.phaseT <= (this.net && this.opts.role === 'B' ? -8 : 0)) { this.endRound('draw'); return; }

    this.boltTimer = Math.max(0, this.boltTimer - dt);

    // Breath hold: steadying while scoped freezes the sway, burning the blue bar.
    // Run it dry and your lungs give out — a wild jerk throws the reticle.
    const steady = this.steadyHeld;
    if (this.playerScoped && steady && !this.breathLatched && this.breath > 0) {
      this.steadying = true;
      this.breath = Math.max(0, this.breath - dt / BREATH_HOLD);
      if (this.breath === 0) {
        this.steadying = false;
        this.breathLatched = true;
        this.postJerkT = 2;
        this.me.yaw += (Math.random() - 0.5) * 0.05;
        this.me.pitch = THREE.MathUtils.clamp(this.me.pitch + 0.015 + Math.random() * 0.02, -1.45, 1.45);
      }
    } else {
      this.steadying = false;
      this.breath = Math.min(1, this.breath + dt / BREATH_RECOVER);
    }
    if (!steady) this.breathLatched = false;
    this.postJerkT = Math.max(0, this.postJerkT - dt);


    if (this.bot) {
      this.bot.update(dt);
      this.enemy.yaw = this.bot.yaw;
      this.enemy.pitch = this.bot.pitch;
    } else {
      // Smooth the friend's streamed aim.
      const k = Math.min(1, dt * 10);
      let dyaw = this.enemy.netYaw - this.enemy.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      this.enemy.yaw += dyaw * k;
      this.enemy.pitch += (this.enemy.netPitch - this.enemy.pitch) * k;

      this.aimSendTimer -= dt;
      if (this.aimSendTimer <= 0) {
        this.aimSendTimer = 0.125;
        this.net.send({ t: 'aim', yaw: this.me.yaw, pitch: this.me.pitch, up: this.playerScoped });
      }
    }
    this.updateGlints(dt);
    if (this.enemy.rig) {
      this.orientRig(this.enemy.group, this.enemy.pos, this.enemy.yaw, this.enemy.pose);
    } else {
      this.enemy.group.rotation.y = this.enemy.yaw;
    }
    if (this.enemy.riflePivot) this.enemy.riflePivot.rotation.x = this.enemy.pitch;
  }

  // Everything the eye does on top of where the body is.
  settleEye(dt) {
    if (this.phase !== 'hide' || this.me.locked) { this.bob += (0 - this.bob) * toward(8, dt); this.lean += (0 - this.lean) * toward(7, dt); }
    this.stepOff *= Math.exp(-12 * dt); this.dip *= Math.exp(-7 * dt); this.turnLag.multiplyScalar(Math.exp(-9 * dt));
  }

  updateEffects(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.ttl -= dt;
      t.line.material.opacity = Math.max(0, t.ttl / 0.4);
      if (t.ttl <= 0) {
        this.scene.remove(t.line);
        t.line.geometry.dispose(); t.line.material.dispose();
        this.tracers.splice(i, 1);
      }
    }
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.ttl -= dt;
      e.obj.material.opacity = Math.max(0, Math.min(1, (e.ttl / e.total) * 2));
      if (e.ttl <= 0) {
        this.scene.remove(e.obj);
        e.obj.material.dispose();
        this.effects.splice(i, 1);
      }
    }
  }

  render(dt) {
    // Scope zoom.
    this.playerScoped = this.scopeHeld && (this.phase === 'snipe' || this.phase === 'roundEnd') && !this.cine;
    const third = this.thirdPerson && this.myRig && !this.playerScoped;
    const rush = calm || this.phase !== 'hide' ? 0 : Math.max(0, this.bob - 0.6) * 14; // the view opens up a touch at a sprint
    const targetFov = this.playerScoped ? ZOOM_FOVS[this.zoomIdx] : BASE_FOV + rush;
    this.fovCurrent += (targetFov - this.fovCurrent) * toward(12, dt);
    // Depth precision comes from the near plane: as far out as the rifle allows, so
    // window frames across the valley never flicker against their walls.
    const near = this.cine ? 0.1 : this.playerScoped && this.fovCurrent < 20 ? 1.2 : 0.2;
    if (Math.abs(this.camera.fov - this.fovCurrent) > 0.01 || this.camera.near !== near) {
      this.camera.fov = this.fovCurrent; this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    const onGlass = this.playerScoped && this.fovCurrent < 20;
    if (onGlass && (this.rangeT = (this.rangeT || 0) - dt) <= 0) { // rangefinder, 6 Hz
      this.rangeT = 0.16;
      this.range = this.world.trace(this.camera.position, this.camera.getWorldDirection(new THREE.Vector3()), 900)?.distance || 0;
    }
    this.hud.scope(onGlass, { zoom: ZOOM_LABELS[this.zoomIdx], range: this.range, breath: this.breath });
    this.hud.set('crosshair', 'show', !this.playerScoped && this.phase === 'snipe');

    // Viewmodel slides from hip to aim-down-sight as the zoom comes in, then
    // ducks out of frame once the eye is on the glass.
    const ads = THREE.MathUtils.clamp((BASE_FOV - this.fovCurrent) / (BASE_FOV - ZOOM_FOVS[0]), 0, 1);
    const eased = ads * ads * (3 - 2 * ads);
    this.viewGun.position.lerpVectors(this.gunHipPos, this.gunAdsPos, eased);
    this.viewGun.rotation.y = this.viewGunFlip + 0.06 * (1 - eased);
    this.viewGun.rotation.x = -0.04 * eased; // tips up slightly toward the eye
    const beat = this.stride * Math.PI / 2.3, bob = calm ? 0 : this.bob, hip = 1 - eased; // one bob per footstep
    this.viewGun.position.x += (Math.sin(beat) * 0.022 * bob - this.turnLag.x * 0.5) * hip;
    this.viewGun.position.y += (-Math.abs(Math.cos(beat)) * 0.024 * bob + this.turnLag.y * 0.4 - this.dip * 0.25) * hip;
    this.viewGun.rotation.y += this.turnLag.x * hip; this.viewGun.rotation.x -= this.turnLag.y * 0.8 * hip;
    this.viewGun.rotation.z = (-this.lean * 0.09 + Math.sin(beat) * 0.012 * bob) * hip;
    this.viewGun.visible = !third && ads < 0.75 &&
      (this.phase === 'hide' || this.phase === 'countdown' || this.phase === 'snipe');

    // Camera from player state (+ breathing sway while scoped).
    let swayYaw = 0, swayPitch = 0;
    if (this.playerScoped) {
      // Steadying kills the sway entirely; after a jerk you breathe hard.
      const swayScale = this.steadying ? 0 : (this.postJerkT > 0 ? 2.2 : 1);
      const t = performance.now() / 1000;
      swayYaw = (Math.sin(t * 1.1) * 0.0016 + Math.sin(t * 2.3) * 0.0008) * swayScale;
      swayPitch = (Math.cos(t * 0.9) * 0.0013 + Math.sin(t * 1.9) * 0.0007) * swayScale;
    }
    if (this.myRig) this.myRig.group.visible = third || (!!this.cine && !this.cine.stagedAlone);
    if (this.cine) {
      this.cine.frame(this.camera);
      this.fovCurrent = this.camera.fov = this.cine.fov; this.camera.updateProjectionMatrix();
    } else if (third) {
      // Debug chase cam: orbit behind the character (yaw only) and look AT the
      // body, so every stance stays framed regardless of aim pitch.
      this.tpBack = this.tpBack ?? 3.6;
      this.tpUp = this.tpUp ?? 1.7;
      const sy = Math.sin(this.me.yaw), cy = Math.cos(this.me.yaw);
      this.camera.position.set(
        this.me.feet.x + sy * this.tpBack,
        this.me.feet.y + this.tpUp,
        this.me.feet.z + cy * this.tpBack
      );
      const minY = this.world.getHeight(this.camera.position.x, this.camera.position.z) + 0.4;
      if (this.camera.position.y < minY) this.camera.position.y = minY;
      this.camera.lookAt(this.me.feet.x, this.me.feet.y + 0.9, this.me.feet.z);
    } else {
      this.camera.position.set(this.me.feet.x, this.me.feet.y + this.me.eyeH + this.stepOff - this.dip - Math.abs(Math.cos(beat)) * 0.05 * bob, this.me.feet.z);
      this.camera.rotation.set(this.me.pitch + swayPitch, this.me.yaw + swayYaw, calm ? 0 : -this.lean * 0.018);
    }

    this.world.trample[0].copy(this.me.feet);
    if (this.enemy.group.visible) this.world.trample[1].copy(this.enemy.pos); else this.world.trample[1].y = -999;
    this.cine?.flatten(this.world.trample);
    this.world.update(dt, this.camera);
    if (!this.post) { this.renderer.render(this.scene, this.camera); return; }
    if (!this.noMirror) this.world.reflect(this.renderer, this.scene, this.camera, [this.viewGun, this.teamGroup]);
    this.post.render(this.scene, this.camera);
  }

  // ---------------- HUD ----------------
  banner(main, sub, seconds, tone) { this.hud.banner(main, sub, seconds, tone); }
  updateScoreHUD() { this.hud.score(this.score.me, this.score.foe); }

  updateHUD() {
    const p = this.phase, hiding = p === 'hide' && !this.me.locked;
    const m = this.world.map, ex = -this.sideSign * (m.hideMinX + m.hideMaxX) / 2;
    const bearing = Math.atan2(-(ex - this.me.feet.x), this.me.feet.z);
    // The marker points at the enemy's half, never at the enemy.
    this.hud.compass(this.me.yaw, p === 'hide' || p === 'countdown' ? (this.me.yaw - bearing) * 180 / Math.PI : null);
    this.hud.phase({ hide: this.me.locked ? 'Waiting' : 'Hide', countdown: 'Get ready', snipe: 'Hunt' }[p] || 'Round over', this.phaseT, hiding ? 'hide' : p === 'snipe' ? (this.byMouse ? 'snipeMouse' : 'snipe') : '');
    const fair = this.fairEyes.reduce((n, v) => n + v, 0) >= MIN_FAIR;
    this.hud.cover(hiding, fair ? Math.max(this.playerExposure, 2) : Math.min(this.playerExposure, 1), 2, POSE_LABEL[this.myPose],
      this.net && this.enemy.locked ? this.pairOK : null, this.openDeg < MIN_OPEN);
    this.hud.rifle(p === 'snipe', 1 - this.boltTimer / BOLT_TIME);
    const k = p + this.me.locked;
    touchState({ nextPose: this.nextPose, scoped: this.playerScoped, zoom: ZOOM_LABELS[this.zoomIdx], bolt: 1 - this.boltTimer / BOLT_TIME, breath: this.breath });
    if (this.touchKey !== k) { this.touchKey = k; touchPhase(p, this.me.locked); }
  }

  peerLeft() {
    this.banner('Opponent left', 'Returning to the menu', 3);
    setTimeout(() => location.reload(), 3000);
  }

  destroy() {
    this.destroyed = true;
    this.endCine();
    document.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('mousedown', this.onMouseDown);
    document.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('contextmenu', this.onContext);
    document.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('pointerlockerror', this.onLockChange);
    window.removeEventListener('resize', this.onResize);
    this.post?.dispose();
    this.world.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
