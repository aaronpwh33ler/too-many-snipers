// Core game: phase state machine (hide → countdown → snipe → round end),
// first-person controls, scoped shooting, glints, HUD, and bot/network glue.

import * as THREE from 'three';
import { buildWorld } from './world.js';
import { buildSoldier, buildGun, POSE_HEIGHTS, GUNS, CHAR_COLORS, charById } from './soldier.js';
import { riggedReady, buildRigged, gunsReady, buildRealGun, loadCharacter, loadGun } from './rigged.js';
import { Hud, isTouch, bindTouch, touchPhase, touchState } from './hud.js';
import { settings } from './settings.js';
import { Bot } from './bot.js';
import { LOW } from './quality.js';
import { Post } from './post.js';
import { addRim } from './prop-kit.js';
import * as sfx from './audio.js';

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
const GLINT_CONE = 0.07; // rad: a scope only glints at someone it is pointed within ~4 degrees of
const GLINT_EVERY = 2.4; // seconds between flashes while it stays on them
const REPLY_TIME = 20; // seconds the second player gets once the first has locked in

const POSE_LIST = ['stand', 'crouch', 'prone'];
const POSE_LABEL = { stand: 'Standing', crouch: 'Crouching', prone: 'Prone' };
const POSE_SPEED = { stand: 1, crouch: 0.6, prone: 0.35 }; // live movement multipliers

const $ = (id) => document.getElementById(id);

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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.1, 1600);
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
      this.myRig.group.visible = false;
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
    addRim(this.viewGun, this.world.bio.sky.mid, 0.55);
    this.viewGun.traverse((o) => { o.castShadow = false; }); // no giant first-person shadows
    this.camera.add(this.viewGun);
    this.scene.add(this.camera);

    // --- Player state ---
    this.me = {
      feet: new THREE.Vector3(), yaw: 0, pitch: 0,
      eyeH: 1.65, locked: false,
    };
    this.myPose = 'stand';
    this.poseMenuOpen = false;
    this.poseAccum = 0;
    this.poseSel = 1;
    this.vy = 0;
    this.airborne = false;
    this.playerExposure = 0;
    this.playerGlinting = false;
    this.playerScoped = false;

    this.score = { me: 0, foe: 0 };
    this.round = 0;
    this.phase = 'idle';
    this.paused = false;
    this.destroyed = false;

    this.keys = {};
    this.scopeHeld = false;
    this.boltTimer = 0;
    this.fovCurrent = BASE_FOV;
    this.zoomIdx = 1;
    this.breath = 1;          // 0..1 steady-aim reserve
    this.steadying = false;
    this.breathLatched = false; // spent — must release Shift before steadying again
    this.postJerkT = 0;         // panic-breathing window after a jerk
    this.glintTimer = 0;
    this.aimSendTimer = 0;
    this.exposureCheckTimer = 0;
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
    this.stats = { shots: 0, hits: 0 };
    this.stick = null; // analog movement from the touch stick
    if (isTouch) bindTouch(this, this.renderer.domElement);

    this.clock = new THREE.Clock();
    this.animate = this.animate.bind(this);
    requestAnimationFrame(this.animate);

    sfx.ambience(this.world.mapId);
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

    const markCanvas = document.createElement('canvas');
    markCanvas.width = markCanvas.height = 64;
    g = markCanvas.getContext('2d');
    g.fillStyle = '#e04a3a';
    g.beginPath(); g.moveTo(10, 8); g.lineTo(54, 8); g.lineTo(32, 48); g.closePath(); g.fill();
    this.markerTexture = new THREE.CanvasTexture(markCanvas);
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
      if (e.code === 'KeyE' && this.phase === 'hide' && !this.me.locked) this.tryLock(false);
      if (e.code === 'KeyQ' && this.phase === 'hide' && !this.me.locked && !this.poseMenuOpen) this.openPoseMenu();
      if (e.code === 'KeyV' && this.phase === 'hide') this.thirdPerson = !this.thirdPerson; // no peeking around cover mid-hunt
    };
    this.onKeyUp = (e) => {
      this.keys[e.code] = false;
      if (e.code === 'KeyQ' && this.poseMenuOpen) this.closePoseMenu(true);
    };
    this.onMouseMove = (e) => {
      if (document.pointerLockElement !== this.renderer.domElement) return;
      if (this.poseMenuOpen) {
        // While the wheel is held open, flicking the mouse picks a wedge.
        this.updatePoseWheel(e.movementX, e.movementY);
        return;
      }
      this.look(e.movementX, e.movementY);
    };
    this.onMouseDown = (e) => {
      if (document.pointerLockElement !== this.renderer.domElement) return;
      if (e.button === 2) this.scopeHeld = true;
      if (e.button === 0 && this.phase === 'snipe') this.fire();
    };
    this.onMouseUp = (e) => { if (e.button === 2) this.scopeHeld = false; };
    this.onContext = (e) => e.preventDefault();
    this.onWheel = (e) => {
      if (!this.playerScoped || (this.phase !== 'snipe' && this.phase !== 'roundEnd')) return;
      e.preventDefault();
      this.zoomIdx = THREE.MathUtils.clamp(this.zoomIdx + (e.deltaY < 0 ? 1 : -1), 0, ZOOM_FOVS.length - 1);
    };
    this.onResize = () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.post?.resize();
    };
    this.onLockChange = () => {
      if (isTouch || this.destroyed) return;
      const locked = document.pointerLockElement === this.renderer.domElement;
      if (!locked) { this.keys = {}; this.scopeHeld = false; } // key-ups are lost while unfocused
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
    if (isTouch) { this.setPaused(false); return; }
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
  }

  get nextPose() { return POSE_LIST[(POSE_LIST.indexOf(this.myPose) + 1) % 3]; }

  touchAct(act, down) {
    if (act === 'jump') this.keys.Space = down;
    else if (act === 'breath') this.keys.ShiftLeft = down;
    else if (!down) return;
    else if (act === 'lock') this.tryLock(false);
    else if (act === 'pose' && !this.me.locked) this.myPose = this.nextPose;
    else if (act === 'fire' && this.phase === 'snipe') this.fire();
    else if (act === 'zoom') this.zoomIdx = (this.zoomIdx + 1) % ZOOM_FOVS.length;
    else if (act === 'scope') this.scopeHeld = !this.scopeHeld;
  }

  // ---------------- Pose wheel (hold Q) ----------------
  // Radial selector: STAND on top, CROUCH bottom-right, PRONE bottom-left.
  openPoseMenu() {
    this.poseMenuOpen = true;
    this.poseVec = { x: 0, y: 0 };
    this.poseSel = POSE_LIST.indexOf(this.myPose);
    this.renderPoseMenu();
    $('poseMenu').classList.remove('hidden');
  }

  closePoseMenu(commit) {
    this.poseMenuOpen = false;
    $('poseMenu').classList.add('hidden');
    if (commit) this.myPose = POSE_LIST[this.poseSel];
  }

  updatePoseWheel(dx, dy) {
    this.poseVec.x += dx;
    this.poseVec.y += dy;
    const mag = Math.hypot(this.poseVec.x, this.poseVec.y);
    if (mag > 130) { // keep the virtual cursor near the wheel
      this.poseVec.x *= 130 / mag;
      this.poseVec.y *= 130 / mag;
    }
    if (mag > 28) { // dead zone in the hub keeps the current pick
      const deg = Math.atan2(this.poseVec.y, this.poseVec.x) * 180 / Math.PI; // y down
      if (deg > -150 && deg <= -30) this.poseSel = 0;      // top → stand
      else if (deg > -30 && deg <= 90) this.poseSel = 1;   // bottom-right → crouch
      else this.poseSel = 2;                               // bottom-left → prone
    }
    this.renderPoseMenu();
  }

  renderPoseMenu() {
    const parts = [
      [$('wedgeStand'), $('lblStand')],
      [$('wedgeCrouch'), $('lblCrouch')],
      [$('wedgeProne'), $('lblProne')],
    ];
    const icons = document.querySelectorAll('#poseMenu .icon');
    for (let i = 0; i < parts.length; i++) {
      const on = i === this.poseSel;
      parts[i][0].classList.toggle('sel', on);
      parts[i][1].classList.toggle('sel', on);
      if (icons[i]) icons[i].classList.toggle('sel', on);
    }
    $('poseCenter').textContent = POSE_LIST[this.poseSel].toUpperCase();
  }

  // ---------------- Round flow ----------------
  startRound() {
    this.round++;
    this.phase = 'hide';
    this.phaseT = HIDE_TIME;
    this.me.locked = false;
    this.paired = false; // both spots are locked AND in view of each other
    this.pairOK = false;
    this.fairEyes = new Array(20).fill(true);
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
    if (this.poseMenuOpen) this.closePoseMenu(false);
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

    this.teamGroup.visible = true;
    this.banner(`Round ${this.round}`, 'Find a spot with a view of the far side', 2.6);
    this.updateScoreHUD();
  }

  get mySpot() { return { pos: this.me.feet, pose: this.myPose }; }
  get foeSpot() { return { pos: this.enemy.pos, pose: this.enemy.pose }; }

  // Friend already locked in: the two of you must each see a whole head, arm or
  // leg of the other. Otherwise: somewhere a fair answer is sure to exist.
  legalSpot(spot) {
    if (this.net && this.enemy.locked) return this.world.fairPair(spot, this.foeSpot);
    return this.world.fairCount(spot, -this.sideSign, MIN_FAIR) >= MIN_FAIR;
  }

  tryLock(forced) {
    if (this.me.locked) return;
    if (this.poseMenuOpen) this.closePoseMenu(true);
    const w = this.world, f = this.me.feet, answering = this.net && this.enemy.locked;
    f.y = w.supportHeight(f.x, f.z, f.y); // no locking in mid-jump
    this.airborne = false; this.vy = 0;
    let moved = false;
    if (!this.legalSpot(this.mySpot)) {
      if (!forced) {
        if (answering) this.banner('No clear view', 'You and your friend can\'t see each other from here. Keep moving.', 2.2, 'bad');
        else this.banner('Too hidden', 'Show at least your whole head, an arm or a leg.', 2.2, 'bad');
        return;
      }
      let spot = w.nearestFair(this.mySpot, this.sideSign, (c) => this.legalSpot(c));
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
    this.enemy.locked = true;
    if (!this.me.locked) {
      this.phaseT = Math.max(this.phaseT, REPLY_TIME);
      this.pairOK = false; this.exposureCheckTimer = 0;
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
    this.exposureCheckTimer = 0;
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
    if (seesSpot(this.enemy.pos)) return;

    let best = null, bestScore = Infinity, considered = 0;
    for (let i = 0; i < 800 && performance.now() - t0 < 1200; i++) {
      const p = this.world.randomPointOnSide(-this.sideSign);
      if (!seesSpot(p)) continue;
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
    this.scopeHeld = false;
    if (this.bot) this.setEnemyPose(this.bot.pose);
    this.enemy.group.visible = true;
    this.enemy.group.position.copy(this.enemy.pos);
    this.enemy.group.updateMatrixWorld(true);
    this.glintTimer = 0.4;
    sfx.tick(true);
    this.banner('Hunt', 'Find them before they find you', 2.2);
  }

  endRound(iWon) {
    if (this.phase === 'roundEnd' || this.phase === 'matchEnd') return;
    this.phase = 'roundEnd';
    this.phaseT = ROUND_END_TIME;
    this.roundResult = iWon;
    if (iWon === 'draw' && this.net && this.opts.role === 'A') this.net.send({ t: 'draw', round: this.round });
    if (iWon === 'draw') {
      this.banner('Stalemate', 'Nobody landed a shot', 3);
      this.updateScoreHUD();
      return;
    }
    if (iWon) {
      this.score.me++;
      sfx.confirmHit(); sfx.roundWon();
      if (this.enemy.rig) this.enemy.rig.die();
      this.banner('Target down', `${Math.round(this.camera.position.distanceTo(this.enemy.pos))} metres`, 3, 'good');
    } else {
      this.score.foe++;
      sfx.roundLost();
      if (this.myRig) this.myRig.die();
      this.hud.hurt();
      this.banner('You got sniped', 'They saw you first', 3, 'bad');
    }
    // Reveal where the loser was hiding.
    const loserPos = iWon
      ? this.enemy.pos.clone().add(new THREE.Vector3(0, 3.2, 0))
      : this.camera.position.clone().add(new THREE.Vector3(0, 2.2, 0));
    this.spawnSprite(this.markerTexture, loserPos, 2.5, ROUND_END_TIME, false);
    this.updateScoreHUD();
  }

  endMatch() {
    this.phase = 'matchEnd';
    const won = this.score.me > this.score.foe;
    $('matchResult').textContent = won ? 'Victory' : 'Defeat';
    $('matchEnd').firstElementChild.className = 'card ' + (won ? 'win' : 'lose');
    $('matchScore').textContent = `${this.score.me} to ${this.score.foe}`;
    const { shots, hits } = this.stats;
    $('matchStats').textContent = shots ? `${hits} of ${shots} shots on target` : 'You never fired a shot';
    $('rematchStatus').textContent = '';
    $('matchEnd').classList.remove('hidden');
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
    this.stats = { shots: 0, hits: 0 };
    this.round = 0;
    $('matchEnd').classList.add('hidden');
    this.startRound();
    this.requestLock();
  }

  // ---------------- Shooting ----------------
  fire() {
    if (this.boltTimer > 0 || this.paused) return;
    this.boltTimer = BOLT_TIME;
    if (this.myRig) this.myRig.fire();
    sfx.shot();
    if (isTouch) navigator.vibrate?.(45);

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

    if (first && !hitEnemy) sfx.impact(sfx.materialOf(this.world.typeOf(first.object)), first.point, first.distance);

    const end = first ? first.point : this.camera.position.clone().addScaledVector(dir, 900);
    const muzzlePos = this.camera.position.clone()
      .addScaledVector(dir, 1.2)
      .add(new THREE.Vector3(0, -0.18, 0));
    this.spawnTracer(muzzlePos, end);
    this.spawnSprite(this.glintTexture, muzzlePos, 0.8, 0.07);

    if (this.net) {
      this.net.send({ t: 'fire', round: this.round, hit: hitEnemy, dx: dir.x, dy: dir.y, dz: dir.z });
    }
    if (this.bot) this.bot.onPlayerShot(!hitEnemy);
    this.stats.shots++;
    if (hitEnemy) { this.stats.hits++; this.hud.hit(); this.endRound(true); }
  }

  // Skinned meshes cache their bounds from whatever pose they were first
  // tested in; refresh them or shots at a player who went prone can miss.
  traceEnemy() {
    this.enemy.group.updateMatrixWorld(true);
    this.enemy.group.traverse((o) => { if (o.isSkinnedMesh) { o.computeBoundingBox(); o.computeBoundingSphere(); } });
    return this.raycaster.intersectObject(this.enemy.group, true)[0] || null;
  }

  // The enemy (bot or friend) fired. Render their tracer/flash; die if it hit.
  enemyFired(hit, netDir = null) {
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
    sfx.enemyShot(muzzlePos, muzzlePos.distanceTo(this.camera.position), hit);
    if (hit && isTouch) navigator.vibrate?.([80, 40, 120]);
    if (hit) this.endRound(false);
  }

  // ---------------- Sounds that follow what your body is doing ----------------
  updateSound(dt) {
    sfx.listen(this.camera);
    const f = this.me.feet, w = this.world, s = this.snd ||= { x: f.x, z: f.z, gone: 0, air: false, pose: this.myPose, scoped: false, zoom: this.zoomIdx, beat: 0, slow: 0, on: null };
    if (this.phase === 'hide' && !this.me.locked) {
      const d = Math.hypot(f.x - s.x, f.z - s.z);
      if (d < 3 && !this.airborne) s.gone += d; // a bigger jump is a respawn, not a step
      if ((s.slow -= dt) <= 0) { s.slow = 0.3; s.on = w.standingOn(f); sfx.riverDistance(w.riverDistance(f)); }
      const hard = sfx.isHard(s.on);
      if (this.airborne && !s.air) sfx.jump();
      else if (!this.airborne && s.air) { s.on = w.standingOn(f); sfx.land(sfx.isHard(s.on)); }
      else if (s.gone > { stand: 2.3, crouch: 1.6, prone: 1.1 }[this.myPose] * (d / Math.max(dt, 0.001) > 10 ? 1.35 : 1)) { s.gone = 0; sfx.step(hard, { stand: 1, crouch: 0.6, prone: 0.4 }[this.myPose]); }
      s.air = this.airborne;
      if (s.pose !== this.myPose) sfx.stance();
    }
    s.x = f.x; s.z = f.z; s.pose = this.myPose;
    if (s.scoped !== this.playerScoped) { sfx.scope(this.playerScoped); s.scoped = this.playerScoped; }
    if (s.zoom !== this.zoomIdx) { sfx.zoom(); s.zoom = this.zoomIdx; }
    // Your pulse comes up as your air runs out.
    if (this.phase === 'snipe' && this.playerScoped && (this.steadying || this.postJerkT > 0)) {
      if ((s.beat -= dt) <= 0) { s.beat = 0.95 - 0.35 * (1 - this.breath); sfx.heartbeat(1 - this.breath); }
    } else s.beat = 0;
  }

  // ---------------- Glints ----------------
  // Your scope flashes at the enemy only while you look down it close to them.
  updateMyGlint(dt) {
    const onThem = this.playerScoped && this.aimedNear(this.camera.position, this.me.yaw, this.me.pitch, this.enemy.pos, this.enemy.pose);
    this.glintTimer = onThem ? this.glintTimer - dt : Math.max(this.glintTimer - dt, 0.3); // a fast sweep past shows nothing
    this.playerGlinting = onThem;
    if (!onThem || this.glintTimer > 0) return;
    this.glintTimer = GLINT_EVERY;
    if (this.net) this.net.send({ t: 'glint' });
  }

  aimedNear(eye, yaw, pitch, feet, pose) {
    const dx = feet.x - eye.x, dy = feet.y + POSE_HEIGHTS[pose].head - eye.y, dz = feet.z - eye.z, c = Math.cos(pitch);
    const dot = (-Math.sin(yaw) * c * dx + Math.sin(pitch) * dy - Math.cos(yaw) * c * dz) / Math.hypot(dx, dy, dz);
    return dot > Math.cos(GLINT_CONE);
  }

  showEnemyGlint() {
    if (this.phase !== 'snipe') return;
    const p = new THREE.Vector3();
    this.enemy.muzzle.getWorldPosition(p);
    if (!this.world.losClear(this.camera.position, p)) return; // blocked → no glint seen
    const dist = this.camera.position.distanceTo(p);
    this.spawnSprite(this.glintTexture, p, 1.2 + dist * 0.012, 0.9);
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
        this.enemy.netPitch = d.pitch;
        break;
      case 'fire': {
        if (d.round !== undefined && d.round !== this.round) break;
        if (d.hit && this.phase === 'roundEnd') {
          // Both shots landed within the network delay. The host keeps the round.
          if (this.roundResult !== false && this.opts.role === 'B') {
            if (this.roundResult === true) this.score.me--;
            this.score.foe++; this.roundResult = false; this.updateScoreHUD();
            this.hud.hurt(); this.banner('Traded shots', 'Theirs landed first', 3, 'bad');
          } else if (this.roundResult === 'draw') { this.score.foe++; this.roundResult = false; this.updateScoreHUD(); }
          break;
        }
        const dir = new THREE.Vector3(d.dx, d.dy, d.dz);
        this.enemyFired(d.hit, d.hit ? null : dir);
        break;
      }
      case 'draw':
        if (d.round === this.round) this.endRound('draw');
        break;
      case 'glint':
        this.showEnemyGlint();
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
    const raw = this.clock.getDelta(), dt = Math.min(raw, this.net ? 0.25 : 0.05); // a slow device must not fall behind its opponent
    this.tuneResolution(raw);
    if (!this.paused) this.update(dt);
    this.render(dt);
    this.updateSound(dt);
  }

  // Trade sharpness for smoothness when the GPU can't keep up, and win it back
  // when it can. A cut that doesn't speed anything up is undone: then the limit
  // is elsewhere (a phone in low power mode, say), and blur would buy nothing.
  tuneResolution(raw) {
    if (raw > 0.5) return; // tab switch or a one-off stall
    const t = this.tune ??= { avg: 1 / 60, n: 0, hold: 0, upAt: 0, rose: -1e9, max: this.renderer.getPixelRatio(), before: 0, undo: null };
    t.avg = t.avg * 0.96 + Math.min(raw, 0.1) * 0.04;
    if (++t.n < 75) return;
    const now = performance.now(), pr = this.renderer.getPixelRatio(), p = this.post, w = this.world;
    const sharp = (v) => { this.renderer.setPixelRatio(v); p?.resize(); t.n = 0; };
    if (t.before) {
      const helped = t.avg < t.before * 0.93; t.before = 0;
      if (!helped) { t.undo(); t.n = 0; t.wait = Math.min((t.wait || 12500) * 2, 200000); t.hold = now + t.wait; return; }
    }
    if (t.avg > 1 / 38) {
      if (now < t.hold) return;
      const cut = (go, undo) => { t.before = t.avg; t.undo = undo; t.n = 0; go(); };
      if (now - t.rose < 6000) t.upAt = now + 60000; else t.upAt = Math.max(t.upAt, now + 8000);
      if (p && !this.noMirror) cut(() => { this.noMirror = true; w.stopReflecting(); }, () => { this.noMirror = false; });
      else if (p && p.ao) cut(() => { p.ao = p.shafts = false; }, () => { p.ao = p.shafts = true; });
      else if (pr > 1) cut(() => sharp(Math.max(1, pr - 0.25)), () => sharp(pr));
      else if (!w.view.thin) cut(() => { w.view.thin = true; }, () => { w.view.thin = false; });
    } else if (t.avg < 1 / 52 && pr < t.max && now > t.upAt) { t.rose = now; sharp(Math.min(t.max, pr + 0.25)); }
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
    if (this.teamGroup.visible) {
      this.stormMat.uniforms.uT.value += dt;
      this.stormMat.uniforms.uMe.value.copy(this.me.feet);
    }
    if (this.enemy.rig) this.enemy.rig.mixer.update(dt);
    if (this.myRig) {
      if (this.myRig.pose !== this.myPose) this.myRig.setPose(this.myPose);
      this.myRig.group.position.copy(this.me.feet);
      this.orientRig(this.myRig.group, this.me.feet, this.me.yaw, this.myPose);
      this.myRig.mixer.update(dt);
    }
    this.updateEffects(dt);
    this.updateHUD();
  }

  updateHide(dt) {
    this.phaseT -= dt;

    if (!this.me.locked) {
      // Live stance: camera height follows the chosen pose immediately.
      this.me.eyeH += (POSE_HEIGHTS[this.myPose].eye - this.me.eyeH) * Math.min(1, dt * 8);

      // WASD movement, clamped to this player's half. Crouching is slower;
      // prone is a crawl.
      const st = this.stick;
      const fwd = st ? st.y : (this.keys.KeyW || this.keys.ArrowUp ? 1 : 0) - (this.keys.KeyS || this.keys.ArrowDown ? 1 : 0);
      const strafe = st ? st.x : (this.keys.KeyD || this.keys.ArrowRight ? 1 : 0) - (this.keys.KeyA || this.keys.ArrowLeft ? 1 : 0);
      if (fwd || strafe) {
        const run = this.keys.ShiftLeft || this.keys.ShiftRight || (st && st.run);
        const speed = (run ? 14 : 8) * POSE_SPEED[this.myPose] / Math.max(1, Math.hypot(fwd, strafe)); // no faster on diagonals
        const sin = Math.sin(this.me.yaw), cos = Math.cos(this.me.yaw);
        this.me.feet.x += (-sin * fwd + cos * strafe) * speed * dt;
        this.me.feet.z += (-cos * fwd - sin * strafe) * speed * dt;
      }
      const m = this.world.map;
      const lo = this.sideSign > 0 ? m.hideMinX : -m.hideMaxX;
      const hi = this.sideSign > 0 ? m.hideMaxX : -m.hideMinX;
      this.me.feet.x = THREE.MathUtils.clamp(this.me.feet.x, lo, hi);
      this.me.feet.z = THREE.MathUtils.clamp(this.me.feet.z, -m.hideDepth, m.hideDepth);
      this.world.resolveCollisions(this.me.feet, 0.6, this.me.feet.y);

      // Gravity + jump. Props are standable: land on crates, rocks, cars,
      // containers, platforms — anything solid.
      const support = this.world.supportHeight(this.me.feet.x, this.me.feet.z, this.me.feet.y);
      if (this.airborne) {
        this.vy -= 22 * dt;
        this.me.feet.y += this.vy * dt;
        if (this.vy <= 0 && this.me.feet.y <= support) {
          this.me.feet.y = support;
          this.airborne = false;
          this.vy = 0;
        }
      } else if (this.me.feet.y > support + 0.35) {
        this.airborne = true; // walked off an edge
        this.vy = 0;
      } else {
        this.me.feet.y = support;
        if (this.keys.Space && !this.poseMenuOpen) { this.airborne = true; this.vy = 8.4; }
      }

      // Cover meter, throttled. The fairness check is heavier, so it walks
      // through the far-side lookouts a couple at a time.
      this.exposureCheckTimer -= dt;
      if (this.exposureCheckTimer <= 0) {
        this.exposureCheckTimer = 0.45;
        if (this.net && this.enemy.locked) this.pairOK = this.legalSpot(this.mySpot);
        else this.playerExposure = this.world.exposureCount(this.me.feet, -this.sideSign, POSE_HEIGHTS[this.myPose].head);
      } else if (!(this.net && this.enemy.locked)) {
        this.fairIdx = (this.fairIdx + 1) % 20;
        this.fairEyes[this.fairIdx] = this.world.fairFrom(this.mySpot, -this.sideSign, this.fairIdx);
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
    this.me.eyeH += (POSE_HEIGHTS[this.myPose].eye - this.me.eyeH) * Math.min(1, dt * 5);

    this.phaseT -= dt;
    // The host calls time, so both screens agree a round was a draw.
    if (this.phaseT <= (this.net && this.opts.role === 'B' ? -8 : 0)) { this.endRound('draw'); return; }

    this.boltTimer = Math.max(0, this.boltTimer - dt);

    // Breath hold: Shift while scoped freezes the sway, burning the blue bar.
    // Run it dry and your lungs give out — a wild jerk throws the reticle.
    const shiftHeld = this.keys.ShiftLeft || this.keys.ShiftRight;
    if (this.playerScoped && shiftHeld && !this.breathLatched && this.breath > 0) {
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
    if (!shiftHeld) this.breathLatched = false;
    this.postJerkT = Math.max(0, this.postJerkT - dt);

    this.updateMyGlint(dt);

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
        this.net.send({ t: 'aim', yaw: this.me.yaw, pitch: this.me.pitch });
      }
    }
    if (this.enemy.rig) {
      this.orientRig(this.enemy.group, this.enemy.pos, this.enemy.yaw, this.enemy.pose);
    } else {
      this.enemy.group.rotation.y = this.enemy.yaw;
    }
    if (this.enemy.riflePivot) this.enemy.riflePivot.rotation.x = this.enemy.pitch;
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
    this.playerScoped = this.scopeHeld && (this.phase === 'snipe' || this.phase === 'roundEnd');
    const third = this.thirdPerson && this.myRig && !this.playerScoped;
    const targetFov = this.playerScoped ? ZOOM_FOVS[this.zoomIdx] : BASE_FOV;
    this.fovCurrent += (targetFov - this.fovCurrent) * Math.min(1, dt * 12);
    if (Math.abs(this.camera.fov - this.fovCurrent) > 0.01) {
      this.camera.fov = this.fovCurrent;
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
    if (this.myRig) this.myRig.group.visible = third;
    if (third) {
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
      this.camera.position.set(this.me.feet.x, this.me.feet.y + this.me.eyeH, this.me.feet.z);
      this.camera.rotation.set(this.me.pitch + swayPitch, this.me.yaw + swayYaw, 0);
    }

    this.world.trample[0].copy(this.me.feet);
    if (this.enemy.group.visible) this.world.trample[1].copy(this.enemy.pos); else this.world.trample[1].y = -999;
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
    this.hud.phase({ hide: this.me.locked ? 'Waiting' : 'Hide', countdown: 'Get ready', snipe: 'Hunt' }[p] || 'Round over', this.phaseT, hiding ? 'hide' : p === 'snipe' ? 'snipe' : '');
    const fair = this.fairEyes.reduce((n, v) => n + v, 0) >= MIN_FAIR;
    this.hud.cover(hiding, fair ? Math.max(this.playerExposure, 2) : Math.min(this.playerExposure, 1), 2, POSE_LABEL[this.myPose],
      this.net && this.enemy.locked ? this.pairOK : null);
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
