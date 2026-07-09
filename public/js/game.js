// Core game: phase state machine (hide → countdown → snipe → round end),
// first-person controls, scoped shooting, glints, HUD, and bot/network glue.

import * as THREE from 'three';
import { buildWorld } from './world.js';
import { buildSoldier, buildGun, POSE_HEIGHTS, GUNS, CHAR_COLORS, charById } from './soldier.js';
import { riggedReady, buildRigged, gunsReady, buildRealGun } from './rigged.js';
import { Bot } from './bot.js';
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
const MIN_EXPOSURE = 2; // sample-eyes that must be able to see you before you can lock in

const POSE_LIST = ['stand', 'crouch', 'prone'];
const POSE_LABEL = { stand: 'STANDING', crouch: 'CROUCHING', prone: 'PRONE' };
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
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.1, 1600);
    this.camera.rotation.order = 'YXZ';

    // Golden-hour lighting: warm low sun with real shadows, warm ground bounce.
    this.scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x8a6f4e, 0.95));
    const sun = new THREE.DirectionalLight(0xffdfae, 2.4);
    sun.position.set(240, 190, 150);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -280;
    sun.shadow.camera.right = 280;
    sun.shadow.camera.top = 280;
    sun.shadow.camera.bottom = -280;
    sun.shadow.camera.near = 50;
    sun.shadow.camera.far = 900;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    this.scene.add(sun);

    this.world = buildWorld(opts.seed, opts.map, opts.level || null);
    this.scene.background = new THREE.Color(this.world.sky);
    this.scene.fog = new THREE.Fog(this.world.sky, 260, this.world.fogFar);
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
    this.viewGun.traverse((o) => { o.castShadow = false; }); // no giant first-person shadows
    this.camera.add(this.viewGun);
    this.scene.add(this.camera);

    // --- Player state ---
    this.me = {
      feet: new THREE.Vector3(), yaw: 0, pitch: 0,
      eyeH: 1.65, locked: false, forcedExposed: false,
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
    $('foeName').textContent = opts.mode === 'bot' ? 'BOT' : 'FRIEND';
    $('hud').classList.remove('hidden');

    this.clock = new THREE.Clock();
    this.animate = this.animate.bind(this);
    requestAnimationFrame(this.animate);

    this.startRound();
    this.requestLock();
  }

  // ---------------- Storm boundary (hide phase only) ----------------
  // A Fortnite-storm-style translucent glowing wall enclosing your hide zone —
  // the elevated back plateau. It pulses gently and drops when the round begins.
  buildTeamMarkers() {
    this.teamGroup = new THREE.Group();
    this.stormMats = [];

    const m = this.world.map;
    const lo = this.sideSign * m.hideMinX;
    const hi = this.sideSign * m.hideMaxX;
    const cx = (lo + hi) / 2;
    const spanX = Math.abs(hi - lo);
    const spanZ = m.hideDepth * 2;
    const H = 130, CY = 38; // tall enough to crest the canyon wall

    // Energy-field texture: translucent purple with brighter vertical streaks.
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const ctx = c.getContext('2d');
    const vgrad = ctx.createLinearGradient(0, 0, 0, 64);
    vgrad.addColorStop(0, 'rgba(150,110,255,0.55)');
    vgrad.addColorStop(0.5, 'rgba(120,85,235,0.30)');
    vgrad.addColorStop(1, 'rgba(150,110,255,0.55)');
    ctx.fillStyle = vgrad; ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = 'rgba(215,195,255,0.85)';
    ctx.fillRect(0, 0, 3, 64);
    ctx.fillStyle = 'rgba(190,165,255,0.4)';
    ctx.fillRect(30, 0, 2, 64);

    const stormMat = (repeatX) => {
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, 1);
      const m = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0.75,
        side: THREE.DoubleSide, depthWrite: false,
      });
      this.stormMats.push(m);
      return m;
    };

    // Walls facing the enemy (front) and the map edge (back).
    for (const x of [lo, hi]) {
      const geo = new THREE.PlaneGeometry(spanZ, H);
      geo.rotateY(Math.PI / 2);
      const wall = new THREE.Mesh(geo, stormMat(Math.round(spanZ / 14)));
      wall.position.set(x, CY, 0);
      this.teamGroup.add(wall);
    }
    // Side walls.
    for (const z of [-m.hideDepth, m.hideDepth]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(spanX, H), stormMat(Math.round(spanX / 14)));
      wall.position.set(cx, CY, z);
      this.teamGroup.add(wall);
    }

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
    const mat = new THREE.LineBasicMaterial({ color: 0xffe8a0, transparent: true, opacity: 0.95 });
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
      if (e.code === 'KeyV') this.thirdPerson = !this.thirdPerson;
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
      const sens = 0.0022 * (this.fovCurrent / BASE_FOV);
      this.me.yaw -= e.movementX * sens;
      this.me.pitch = THREE.MathUtils.clamp(this.me.pitch - e.movementY * sens, -1.45, 1.45);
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
      const next = THREE.MathUtils.clamp(this.zoomIdx + (e.deltaY < 0 ? 1 : -1), 0, ZOOM_FOVS.length - 1);
      if (next !== this.zoomIdx) {
        this.zoomIdx = next;
        $('zoomLabel').textContent = ZOOM_LABELS[next];
      }
    };
    this.onResize = () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    };
    this.onLockChange = () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      if (!locked && this.phase !== 'matchEnd' && !this.destroyed) {
        $('resume').classList.remove('hidden');
        if (this.opts.mode === 'bot') this.paused = true;
      } else {
        $('resume').classList.add('hidden');
        this.paused = false;
      }
    };
    document.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('mousedown', this.onMouseDown);
    document.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('contextmenu', this.onContext);
    document.addEventListener('wheel', this.onWheel, { passive: false });
    document.addEventListener('pointerlockchange', this.onLockChange);
    window.addEventListener('resize', this.onResize);
    $('btnResume').onclick = () => this.requestLock();
  }

  requestLock() {
    this.renderer.domElement.requestPointerLock();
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
    this.me.forcedExposed = false;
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

    const spawn = this.world.randomPointOnSide(this.sideSign);
    this.me.feet.copy(spawn);
    this.me.yaw = Math.atan2(this.sideSign, 0); // face the enemy half
    this.me.pitch = 0;

    if (this.bot) {
      this.bot.reset();
      const spot = this.bot.pickSpot();
      this.enemy.pos.copy(spot);
      this.botLockT = this.bot.hideDelay;
    }

    this.teamGroup.visible = true;
    $('enemyDir').classList.remove('hidden');

    $('roundLabel').textContent = `Round ${this.round}`;
    this.banner(`ROUND ${this.round}`, 'Hide anywhere inside the storm wall — high ground is yours', 2.6);
    this.updateScoreHUD();
  }

  tryLock(forced) {
    if (this.me.locked) return;
    if (this.poseMenuOpen) this.closePoseMenu(true);
    this.playerExposure = this.world.exposureCount(this.me.feet, -this.sideSign, POSE_HEIGHTS[this.myPose].head);
    if (!forced && this.playerExposure < MIN_EXPOSURE) {
      this.banner('TOO HIDDEN', 'The enemy could never find you here — find a spot with a sliver of exposure', 2.2);
      return;
    }
    this.me.locked = true;
    this.me.forcedExposed = forced && this.playerExposure < MIN_EXPOSURE;
    sfx.lockIn();
    if (this.net) this.net.send({ t: 'lock', x: this.me.feet.x, z: this.me.feet.z, pose: this.myPose });
    if (this.bot) this.botLockT = Math.min(this.botLockT, 1.5);
    this.banner('LOCKED IN', this.me.forcedExposed ? 'Bad cover — you will glint twice as often' : 'Waiting for the enemy…', 2.2);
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
    const myEye = new THREE.Vector3(this.me.feet.x, this.me.feet.y + POSE_HEIGHTS[this.myPose].eye, this.me.feet.z);
    const botHead = POSE_HEIGHTS[this.bot.pose].head;
    const seesSpot = (p) => {
      const head = new THREE.Vector3(p.x, p.y + botHead, p.z);
      const chest = new THREE.Vector3(p.x, p.y + botHead * 0.55, p.z);
      return this.world.losClear(myEye, head) || this.world.losClear(myEye, chest);
    };
    if (seesSpot(this.enemy.pos)) return;

    let best = null, bestScore = Infinity, considered = 0;
    for (let i = 0; i < 800; i++) {
      const p = this.world.randomPointOnSide(-this.sideSign);
      if (!seesSpot(p)) continue;
      considered++;
      const dist = myEye.distanceTo(p);
      const exp = this.world.exposureCount(p, this.sideSign, botHead);
      const score = exp + Math.random() * 1.5 - dist * 0.004; // low exposure + far = sneaky
      if (score < bestScore) { bestScore = score; best = p; }
      if (considered >= 25) break; // enough visible candidates surveyed
    }
    if (best) {
      this.enemy.pos.copy(best);
      this.bot.spot = best;
      this.bot.yaw = this.bot.targetYaw = Math.atan2(this.bot.sideSign, 0) + (Math.random() - 0.5) * 0.6;
    }
  }

  startSnipe() {
    this.phase = 'snipe';
    this.phaseT = SNIPE_TIME;
    this.teamGroup.visible = false; // the storm drops — the game begins
    $('enemyDir').classList.add('hidden');
    if (this.bot) this.setEnemyPose(this.bot.pose);
    this.enemy.group.visible = true;
    this.enemy.group.position.copy(this.enemy.pos);
    this.enemy.group.updateMatrixWorld(true);
    this.glintTimer = 4 + Math.random() * 6;
    sfx.beep(true);
    this.banner('FIGHT', 'Find them before they find you', 2.2);
  }

  endRound(iWon) {
    if (this.phase === 'roundEnd' || this.phase === 'matchEnd') return;
    this.phase = 'roundEnd';
    this.phaseT = ROUND_END_TIME;
    if (iWon === 'draw') {
      this.banner('STALEMATE', 'Nobody took the shot — no score', 3);
      this.updateScoreHUD();
      return;
    }
    if (iWon) {
      this.score.me++;
      sfx.hitDing();
      if (this.enemy.rig) this.enemy.rig.die();
      this.banner('TARGET ELIMINATED', 'Nice shot', 3);
    } else {
      this.score.foe++;
      if (this.myRig) this.myRig.die();
      $('damageFlash').style.transition = 'none';
      $('damageFlash').style.opacity = 0.75;
      requestAnimationFrame(() => {
        $('damageFlash').style.transition = 'opacity 1.2s';
        $('damageFlash').style.opacity = 0;
      });
      this.banner('YOU GOT SNIPED', 'They saw you first', 3);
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
    $('matchResult').style.color = won ? 'var(--ok)' : 'var(--danger)';
    $('matchScore').textContent = `${this.score.me} — ${this.score.foe}`;
    $('rematchStatus').textContent = '';
    $('matchEnd').classList.remove('hidden');
    document.exitPointerLock();
    $('btnRematch').onclick = () => {
      this.rematchMe = true;
      if (this.net) {
        this.net.send({ t: 'rematch' });
        $('rematchStatus').textContent = this.rematchFoe ? '' : 'Waiting for your friend…';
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
    setTimeout(() => { if (!this.destroyed) sfx.bolt(); }, 1200);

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
    const targets = this.enemy.group.visible
      ? [this.enemy.group, ...this.world.colliders]
      : this.world.colliders;
    const hits = this.raycaster.intersectObjects(targets, true);
    // Bullets punch straight through trees — concealment, not cover.
    const first = hits.find((h) => !h.object.userData.penetrable);
    const hitEnemy = !!(first && first.object.userData.soldierRoot === this.enemy.group);

    const end = first ? first.point : this.camera.position.clone().addScaledVector(dir, 900);
    const muzzlePos = this.camera.position.clone()
      .addScaledVector(dir, 1.2)
      .add(new THREE.Vector3(0, -0.18, 0));
    this.spawnTracer(muzzlePos, end);
    this.spawnSprite(this.glintTexture, muzzlePos, 0.8, 0.07);

    if (this.net) {
      this.net.send({ t: 'fire', hit: hitEnemy, dx: dir.x, dy: dir.y, dz: dir.z });
    }
    if (this.bot) this.bot.onPlayerShot(!hitEnemy);
    if (hitEnemy) this.endRound(true);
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
    sfx.distantShot();
    if (!hit) setTimeout(() => { if (!this.destroyed) sfx.crack(); }, 120);
    if (hit) this.endRound(false);
  }

  // ---------------- Glints ----------------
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
        this.enemy.pos.set(d.x, this.world.getHeight(d.x, d.z), d.z);
        this.setEnemyPose(d.pose || 'crouch');
        this.enemy.locked = true;
        break;
      }
      case 'aim':
        this.enemy.netYaw = d.yaw;
        this.enemy.netPitch = d.pitch;
        break;
      case 'fire': {
        const dir = new THREE.Vector3(d.dx, d.dy, d.dz);
        this.enemyFired(d.hit, d.hit ? null : dir);
        break;
      }
      case 'glint':
        this.showEnemyGlint();
        break;
      case 'loadout':
        this.enemy.gun = d.gun || this.enemy.gun;
        this.enemy.color = d.color || this.enemy.color;
        this.rebuildEnemy();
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
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (!this.paused) this.update(dt);
    this.render(dt);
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
      const t = performance.now() / 1000;
      const o = 0.68 + Math.sin(t * 2.2) * 0.14;
      for (const m of this.stormMats) {
        m.opacity = o;
        m.map.offset.x = t * 0.02; // slow drift, like the storm is alive
      }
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
      const fwd = (this.keys.KeyW || this.keys.ArrowUp ? 1 : 0) - (this.keys.KeyS || this.keys.ArrowDown ? 1 : 0);
      const strafe = (this.keys.KeyD || this.keys.ArrowRight ? 1 : 0) - (this.keys.KeyA || this.keys.ArrowLeft ? 1 : 0);
      if (fwd || strafe) {
        const speed = ((this.keys.ShiftLeft || this.keys.ShiftRight) ? 14 : 8) * POSE_SPEED[this.myPose];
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

      // Exposure meter, throttled — this is the "never truly hidden" rule.
      // Uses your chosen pose height: going prone genuinely lowers your profile.
      this.exposureCheckTimer -= dt;
      if (this.exposureCheckTimer <= 0) {
        this.exposureCheckTimer = 0.45;
        this.playerExposure = this.world.exposureCount(this.me.feet, -this.sideSign, POSE_HEIGHTS[this.myPose].head);
      }
      if (this.phaseT <= 0) this.tryLock(true);
    }

    if (this.bot && !this.enemy.locked) {
      this.botLockT -= dt;
      if (this.botLockT <= 0) this.enemy.locked = true;
    }
    if (this.me.locked && this.enemy.locked) this.startCountdown();
    if (this.me.locked && this.phaseT < -20) {
      // Failsafe: peer never locked (disconnect edge) — don't wait forever.
      this.enemy.locked = true;
    }
  }

  updateCountdown(dt) {
    this.phaseT -= dt;
    const whole = Math.ceil(this.phaseT);
    if (whole < this.lastBeep && whole > 0) { this.lastBeep = whole; sfx.beep(false); }
    if (this.phaseT <= 0) this.startSnipe();
  }

  updateSnipe(dt) {
    // Settle into the chosen locked stance.
    this.me.eyeH += (POSE_HEIGHTS[this.myPose].eye - this.me.eyeH) * Math.min(1, dt * 5);

    this.phaseT -= dt;
    if (this.phaseT <= 0) { this.endRound('draw'); return; }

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

    // Self glint schedule — you are findable, always.
    this.glintTimer -= dt;
    if (this.glintTimer <= 0) {
      const base = this.me.forcedExposed ? 4 : 7;
      this.glintTimer = base + Math.random() * base;
      this.playerGlinting = true;
      setTimeout(() => { this.playerGlinting = false; }, 1000);
      if (this.net) this.net.send({ t: 'glint' });
    }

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
    $('scope').classList.toggle('hidden', !(this.playerScoped && this.fovCurrent < 20));
    $('crosshair').classList.toggle('hidden', this.playerScoped || this.phase !== 'snipe');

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

    this.renderer.render(this.scene, this.camera);
  }

  // ---------------- HUD ----------------
  banner(main, sub, seconds) {
    $('banner').textContent = main;
    $('subBanner').textContent = sub || '';
    $('banner').style.opacity = 1;
    $('subBanner').style.opacity = 1;
    clearTimeout(this.bannerTO);
    this.bannerTO = setTimeout(() => {
      $('banner').style.opacity = 0;
      $('subBanner').style.opacity = 0;
    }, seconds * 1000);
  }

  updateScoreHUD() {
    $('scoreMe').textContent = this.score.me;
    $('scoreFoe').textContent = this.score.foe;
  }

  updateHUD() {
    const timer = $('timer'), phaseName = $('phaseName'), hint = $('hint');
    const exposure = $('exposure'), boltBar = $('boltBar');

    // HUD compass arrow toward the enemy zone (hide/countdown only).
    if (this.phase === 'hide' || this.phase === 'countdown') {
      const ex = -this.sideSign * (this.world.map.hideMinX + this.world.map.hideMaxX) / 2;
      const bearing = Math.atan2(-(ex - this.me.feet.x), -(0 - this.me.feet.z));
      const deg = -(bearing - this.me.yaw) * 180 / Math.PI;
      $('enemyDirArrow').style.transform = `rotate(${deg.toFixed(1)}deg)`;
    }

    if (this.phase === 'hide') {
      phaseName.textContent = 'HIDE';
      timer.textContent = Math.max(0, Math.ceil(this.phaseT));
      boltBar.classList.add('hidden');
      if (this.me.locked) {
        exposure.classList.add('hidden');
        hint.innerHTML = 'Locked in. Waiting for the enemy…';
      } else {
        exposure.classList.remove('hidden');
        const ok = this.playerExposure >= MIN_EXPOSURE;
        exposure.textContent = ok
          ? `FINDABLE ✓ (exposure ${this.playerExposure}) — ${POSE_LABEL[this.myPose]}`
          : `TOO HIDDEN (${POSE_LABEL[this.myPose]}) — find a spot with a sliver of exposure`;
        exposure.style.color = ok ? 'var(--ok)' : 'var(--danger)';
        hint.innerHTML = '<b>WASD</b> move &nbsp;·&nbsp; <b>SPACE</b> jump &nbsp;·&nbsp; hold <b>Q</b> pose &nbsp;·&nbsp; <b>E</b> lock in';
      }
    } else if (this.phase === 'countdown') {
      phaseName.textContent = 'GET READY';
      timer.textContent = Math.max(1, Math.ceil(this.phaseT));
      exposure.classList.add('hidden');
      hint.innerHTML = 'You are frozen in place once the round starts';
    } else if (this.phase === 'snipe') {
      phaseName.textContent = 'SNIPE';
      const t = Math.max(0, Math.ceil(this.phaseT));
      timer.textContent = t <= 30 ? t : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
      exposure.classList.add('hidden');
      boltBar.classList.toggle('hidden', this.boltTimer <= 0);
      $('boltFill').style.width = `${(1 - this.boltTimer / BOLT_TIME) * 100}%`;
      $('breathBar').classList.toggle('hidden', !this.playerScoped);
      $('breathFill').style.width = `${this.breath * 100}%`;
      hint.innerHTML = '<b>RIGHT-CLICK</b> scope &nbsp;·&nbsp; <b>SCROLL</b> zoom &nbsp;·&nbsp; <b>SHIFT</b> hold breath &nbsp;·&nbsp; <b>LEFT-CLICK</b> fire';
    } else if (this.phase === 'roundEnd') {
      phaseName.textContent = '';
      timer.textContent = '';
      boltBar.classList.add('hidden');
      $('breathBar').classList.add('hidden');
      hint.innerHTML = 'Next round soon…';
    }
  }

  peerLeft() {
    this.banner('OPPONENT LEFT', 'Returning to menu…', 3);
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
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
