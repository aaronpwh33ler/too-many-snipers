// Menu wiring. Bot matches start immediately; host/join pair up through the
// WebSocket relay, then the host's seed + settings are shared so both players
// generate the identical map.

import * as THREE from 'three';
import { Game } from './game.js';
import { Net } from './net.js';
import { buildSoldier, GUNS, CHAR_COLORS, charById } from './soldier.js';
import { MAPS, mapById, isMap, homeOf } from './maps/index.js';
import { riggedReady, buildRigged, riggedHasClip, loadCharacter, loadGun, gunsReady } from './rigged.js';
import { quality, setQuality } from './quality.js';
import { settings, saveSetting } from './settings.js';
import { isTouch } from './hud.js';
import * as sfx from './audio.js';
import { startPad } from './pad.js';
import { addRim } from './prop-kit.js';
import { preloadPropModels } from './props-catalog.js';
import { preloadTerrainTextures } from './terrain-textures.js';


const $ = (id) => document.getElementById(id);
let game = null;

// ---------------- Loadout: gun + character selection with live 3D preview ----------------
const store = {
  get(k, max) { try { return Math.min(parseInt(localStorage.getItem(k), 10) || 0, max - 1) || 0; } catch (e) { return 0; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
};
let gunIdx = store.get('tms_gun', GUNS.length);
let charIdx = store.get('tms_char', CHAR_COLORS.length);
const myLoadout = () => ({ gun: GUNS[gunIdx].id, charColor: CHAR_COLORS[charIdx].id });

// ---------------- Match settings ----------------
const pref = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const me = () => CHAR_COLORS[charIdx].id;
// Until a player picks a battlefield, they fight where their operative comes from.
let curMap = pref('tms_map', ''), curScore = pref('tms_score', '3'), curDiff = pref('tms_diff', 'normal');
if (!isMap(curMap)) curMap = homeOf(me()).id;

function segmented(id, opts, get, set) {
  const el = $(id);
  const draw = () => { for (const b of el.children) { b.classList.toggle('on', b.value === get()); b.setAttribute('aria-pressed', b.value === get()); } };
  for (const [v, t] of opts) { const b = document.createElement('button'); b.type = 'button'; b.value = v; b.textContent = t; b.onclick = () => { set(v); draw(); }; el.append(b); }
  draw();
}
segmented('segScore', [['3', '3'], ['5', '5'], ['10', '10'], ['33', '33']], () => curScore, (v) => store.set('tms_score', curScore = v));
segmented('segDiff', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], () => curDiff, (v) => store.set('tms_diff', curDiff = v));
segmented('segGfx', [['fast', 'Fast'], ['high', 'High']], quality, setQuality);
const gfxNote = () => { $('gfxNote').textContent = quality() === 'high' ? 'Best looks. Needs a strong phone or computer.' : 'Smoothest. Best for most phones.'; };
gfxNote(); $('segGfx').addEventListener('click', gfxNote);
segmented('segInvert', [['0', 'Normal'], ['1', 'Inverted']], () => String(settings.invert), (v) => saveSetting('invert', +v));
segmented('segRumble', [['1', 'On'], ['0', 'Off']], () => String(settings.rumble), (v) => saveSetting('rumble', +v));
const sliders = document.querySelectorAll('[data-set]');
for (const el of sliders) {
  const k = el.dataset.set; el.value = settings[k];
  el.oninput = () => { saveSetting(k, +el.value); if (k === 'volume') sfx.setVolume(+el.value); if (k === 'music') sfx.setMusic(); for (const o of sliders) if (o !== el && o.dataset.set === k) o.value = el.value; };
  if (k === 'volume') el.onchange = () => sfx.lockIn(); // hear the new level
}
$('btnSettings').onclick = () => $('settings').classList.remove('hidden');
$('btnSettingsDone').onclick = () => $('settings').classList.add('hidden');
$('settings').onclick = (e) => { if (e.target === $('settings')) $('settings').classList.add('hidden'); };
document.addEventListener('click', (e) => { if (e.target.closest('button, a')) sfx.click(); });

// Phones: use the whole screen, and don't let it dim while waiting or aiming.
let wake = null;
async function goImmersive() {
  if (!isTouch) return;
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {}); // not offered on iPhone; Add to Home Screen does the same
  try { wake = await navigator.wakeLock?.request('screen'); } catch (e) { /* low battery */ }
}
document.addEventListener('visibilitychange', async () => { if (wake && document.visibilityState === 'visible') try { wake = await navigator.wakeLock.request('screen'); } catch (e) { /* ignore */ } });

const getRounds = () => parseInt(curScore, 10);
const artFile = (id) => `./assets/maps/${mapById(id).id}.jpg`, art = (id) => `url("${artFile(id)}")`;
const shots = new Map(); // backdrops fetched so far
const fetchShot = (id) => shots.get(id) || shots.set(id, (() => { const i = new Image(); i.src = artFile(id); return i.decode().catch(() => {}); })()).get(id);
const title = (s) => s[0] + s.slice(1).toLowerCase();

for (const m of MAPS) {
  const b = document.createElement('button');
  b.className = 'mapcard'; b.dataset.map = m.id; b.style.backgroundImage = `url("./assets/maps/${m.id}_small.jpg")`;
  b.setAttribute('aria-label', `${m.name}, home of ${title(charById(m.home).name)}`);
  b.onclick = () => pickMap(m.id);
  $('mapCards').append(b);
}
function pickMap(id) { curMap = id; store.set('tms_map', id); drawMaps(); }
async function drawMaps() {
  for (const b of $('mapCards').children) {
    const on = b.dataset.map === curMap;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.classList.toggle('home', mapById(b.dataset.map).home === me());
  }
  const m = mapById(curMap);
  $('mapName').textContent = m.name; $('mapDesc').textContent = m.note;
  $('mapHome').textContent = m.home === me() ? 'Your home ground' : `Home of ${title(charById(m.home).name)}`;
  // Cross-fade to the new valley once its picture is here, then fetch the
  // homes of the operatives either side.
  await fetchShot(curMap); if (m.id !== curMap) return;
  const [a, b] = document.querySelectorAll('.shot'), next = a.classList.contains('on') ? b : a, now = next === a ? b : a;
  if (now.dataset.map !== curMap) { next.dataset.map = curMap; next.style.backgroundImage = art(curMap); next.classList.add('on'); now.classList.remove('on'); }
  for (const d of [1, -1]) fetchShot(homeOf(CHAR_COLORS[(charIdx + d + CHAR_COLORS.length) % CHAR_COLORS.length].id).id);
}
drawMaps();

// A fresh seed per match. (Matches can also carry an authored `level`; the map
// editor that makes them is parked at /editor/ and not linked from here.)
const resolveMapChoice = () => ({ map: curMap, seed: (Math.random() * 1e9) | 0, level: null });

const previewCanvas = $('previewCanvas');
const pvRenderer = new THREE.WebGLRenderer({ canvas: previewCanvas, antialias: true, alpha: true });
pvRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const pvScene = new THREE.Scene();
const pvCamera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
pvScene.add(new THREE.HemisphereLight(0xdfe4ea, 0x6a604e, 1.25));
const pvSun = new THREE.DirectionalLight(0xf6ecdc, 1.5); // broad and soft: the faces don't like hard light
pvSun.position.set(-2.4, 2.6, 5);
const pvRim = new THREE.DirectionalLight(0xffb568, 4.2); // low sun behind them
pvRim.position.set(3.4, 3.4, -4.4);
pvScene.add(pvRim);
pvScene.add(pvSun);
const pvHolder = new THREE.Group();
pvHolder.rotation.y = Math.PI; // start facing the camera
pvScene.add(pvHolder);
{ // the ground under their boots
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = 128; const k = x.createRadialGradient(64, 64, 4, 64, 64, 62); k.addColorStop(0, 'rgba(4,5,3,.85)'); k.addColorStop(0.45, 'rgba(4,5,3,.5)'); k.addColorStop(1, 'rgba(4,5,3,0)'); x.fillStyle = k; x.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })); m.position.set(0.05, 0.005, 0); pvScene.add(m);
}
const ticks = (id, n, k) => { $(id).innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i === k ? 'on' : ''}"></i>`).join(''); };
let pvRig = null, pvTicket = 0;
async function refreshPreview() {
  const ticket = ++pvTicket;
  $('gunName').textContent = GUNS[gunIdx].name.toLowerCase();
  $('charName').textContent = CHAR_COLORS[charIdx].name.toLowerCase();
  ticks('charTicks', CHAR_COLORS.length, charIdx); ticks('gunTicks', GUNS.length, gunIdx);
  store.set('tms_gun', gunIdx);
  store.set('tms_char', charIdx);
  await Promise.all([loadCharacter(CHAR_COLORS[charIdx].id), loadGun(GUNS[gunIdx].id)]);
  if (ticket !== pvTicket) return; // a newer pick is already loading
  pvHolder.clear(); // models share geometry with the match, so nothing to free
  pvRig = null;
  if (riggedReady()) {
    // Use the relaxed idle pose for the menu when the character has it.
    const charId = CHAR_COLORS[charIdx].id;
    const displayClip = riggedHasClip(charId, 'menu_idle') ? 'menu_idle' : null;
    pvRig = buildRigged('stand', GUNS[gunIdx].id, charId, { displayClip });
    pvRig.nod = 0.13; addRim(pvRig.group, 0xffc987, 0.9);
    pvHolder.add(pvRig.group);
  } else {
    const { group } = buildSoldier(CHAR_COLORS[charIdx].color, 'stand', GUNS[gunIdx].id);
    pvHolder.add(group);
  }
}

const pvBase = new THREE.Vector3(), pvLook = new THREE.Vector3(), pvTurn = { x: 0, y: 0, tx: 0, ty: 0 };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!still) window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { pvTurn.tx = e.clientX / innerWidth * 2 - 1; pvTurn.ty = e.clientY / innerHeight * 2 - 1; } });

// Dust hanging in low sun.
const motes = $('motes'), mx = motes.getContext('2d'), dust = Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), z: 0.3 + Math.random() * 0.7, p: Math.random() * 6.3 }));
let moteT = 0;
function drawMotes(dt) {
  if (still) return;
  const w = motes.clientWidth, h = motes.clientHeight; if (motes.width !== w || motes.height !== h) { motes.width = w; motes.height = h; }
  moteT += dt; mx.clearRect(0, 0, w, h);
  for (const d of dust) {
    d.x += dt * 0.012 * d.z; d.y -= dt * 0.006 * d.z * (1 + Math.sin(moteT * 0.5 + d.p)); if (d.x > 1.02) d.x = -0.02; if (d.y < -0.02) d.y = 1.02;
    mx.globalAlpha = 0.34 * d.z * (0.55 + 0.45 * Math.sin(moteT * 0.9 + d.p * 3)); mx.fillStyle = '#ffdca6'; mx.beginPath(); mx.arc(d.x * w, d.y * h, 0.7 + d.z * d.z * 1.9, 0, 6.3); mx.fill();
  }
}

const pvClock = new THREE.Clock();
let pvW = 0, pvH = 0;
function previewLoop() {
  requestAnimationFrame(previewLoop);
  const dt = pvClock.getDelta();
  if ($('menu').classList.contains('hidden')) return;
  const w = previewCanvas.clientWidth || 300, h = previewCanvas.clientHeight || 280;
  if (pvW !== w || pvH !== h) {
    pvW = w; pvH = h;
    pvRenderer.setSize(w, h, false);
    pvCamera.aspect = w / h;
    // The whole figure, standing in the valley rather than in your face.
    const tall = w / h < 0.95; pvCamera.fov = 26;
    pvBase.set(0, tall ? 1.1 : 1, tall ? 6.6 : 5.9); pvLook.set(0, tall ? 0.72 : 0.78, 0);
    pvCamera.updateProjectionMatrix();
  }
  pvTurn.x += (pvTurn.tx - pvTurn.x) * Math.min(1, dt * 3); pvTurn.y += (pvTurn.ty - pvTurn.y) * Math.min(1, dt * 3);
  pvHolder.rotation.y = Math.PI + 0.16 + pvTurn.x * 0.16;
  pvCamera.position.set(pvBase.x + pvTurn.x * 0.12, pvBase.y - pvTurn.y * 0.06, pvBase.z); pvCamera.lookAt(pvLook);
  drawMotes(dt);
  if (pvRig) pvRig.update(dt);
  pvRenderer.render(pvScene, pvCamera);
}

// At home, the scenery follows the operative; anywhere else it stays put.
const stepChar = (d) => {
  const atHome = homeOf(me()).id === curMap;
  charIdx = (charIdx + d + CHAR_COLORS.length) % CHAR_COLORS.length;
  if (atHome) pickMap(homeOf(me()).id); else drawMaps();
  refreshPreview();
};
$('gunPrev').onclick = () => { gunIdx = (gunIdx + GUNS.length - 1) % GUNS.length; refreshPreview(); };
$('gunNext').onclick = () => { gunIdx = (gunIdx + 1) % GUNS.length; refreshPreview(); };
$('charPrev').onclick = () => stepChar(-1);
$('charNext').onclick = () => stepChar(1);
// Arrow keys change operative while the menu is up (advertised in the footer).
window.addEventListener('keydown', (e) => {
  if ($('menu').classList.contains('hidden')) return;
  if (e.key === 'ArrowLeft') stepChar(-1);
  else if (e.key === 'ArrowRight') stepChar(1);
});
previewLoop();
sfx.music('menu');
refreshPreview().then(() => { sfx.preload(); preloadPropModels(); preloadTerrainTextures(); }); // warm the match assets behind the menu

const TIPS = [
  'Lower on the cover meter is better, until it turns red.',
  'Bullets go straight through trees and bushes. Rock and steel stop them.',
  'A steady breath lasts under two seconds. Line up first, then hold it.',
  'Missing gives you away. The muzzle flash is visible across the valley.',
  'A faint wink means their scope is sweeping past. A steady star means it is on you.',
  'Your scope glints too, brighter the closer you aim to them. Lower it to go dark.',
  'Playing with a controller? Left trigger to scope, press the right stick in to hold your breath, right trigger to fire.',
  'No mouse? Hold Shift to scope, press Space to fire, W and S to zoom.',
];
async function startGame(opts) {
  // Bots defend their own ground. On yours, you get a visitor.
  const map = mapById(opts.map), others = CHAR_COLORS.filter((c) => c.id !== opts.charColor);
  const rival = map.home !== opts.charColor ? map.home : others[(Math.random() * others.length) | 0].id;
  const foe = opts.enemyLoadout ||= { gun: rival, color: rival };
  // Hold the other player's messages until the match exists to receive them.
  const early = [];
  if (opts.net) opts.net.onMessage = (d) => early.push(d);
  $('menu').classList.add('hidden'); sfx.music('match');
  $('loadArt').style.backgroundImage = art(map.id);
  $('loadName').textContent = opts.level?.name || map.name;
  $('loadTip').textContent = TIPS[(Math.random() * TIPS.length) | 0];
  $('loadFill').style.width = '6%';
  $('loading').classList.remove('hidden');
  const jobs = [sfx.preload(), preloadPropModels(), preloadTerrainTextures(), loadCharacter(opts.charColor), loadGun(opts.gun), loadCharacter(foe.color), loadGun(foe.gun)];
  let done = 0;
  await Promise.all(jobs.map((j) => j.then(() => { $('loadFill').style.width = `${6 + (++done / jobs.length) * 84}%`; })));
  await new Promise((r) => setTimeout(r, 60)); // let the full bar paint before the build blocks
  try { game = new Game(opts); } catch (e) {
    console.error(e);
    $('loadTip').textContent = 'The match could not start. Your browser may not support WebGL 2.';
    return;
  }
  for (const d of early) game.onNetMessage(d);
  window.__game = game; // debug/testing handle
  $('loading').classList.add('hidden');
}

const OFFLINE = 'Could not connect. Check your internet and try again.';

function setStatus(text, isError = false) {
  const el = $('netStatus');
  el.textContent = text;
  el.classList.toggle('err', isError);
}

// ---------------- Bot / friend tabs ----------------
function setMode(friend) {
  $('tabFriend').classList.toggle('on', friend); $('tabBot').classList.toggle('on', !friend); $('menu').classList.toggle('friend', friend);
  $('panelFriend').classList.toggle('hidden', !friend); $('panelBot').classList.toggle('hidden', friend);
  $('diffField').classList.toggle('hidden', friend);
  setStatus('');
}
$('tabBot').onclick = () => setMode(false);
$('tabFriend').onclick = () => setMode(true);

// ---------------- Start a bot match ----------------
$('btnBotStart').onclick = async () => {
  goImmersive();
  const choice = resolveMapChoice();
  startGame({
    mode: 'bot',
    role: 'A',
    seed: choice.seed,
    scoreToWin: getRounds(),
    difficulty: curDiff,
    map: choice.map,
    level: choice.level,
    ...myLoadout(),
  });
};

// ---------------- Host / join a friend match ----------------
$('btnHost').onclick = async () => {
  goImmersive();
  const net = new Net();
  setStatus('Connecting');
  try { await net.connect(); } catch (err) { setStatus(OFFLINE, true); return; }

  const scoreToWin = getRounds();

  net.onControl = async (msg) => {
    if (msg.t === 'created') {
      $('hostInfo').classList.remove('hidden'); $('setup').classList.add('hidden');
      $('friendMain').classList.add('hidden');
      $('roomCode').textContent = msg.code;
      const link = `${location.origin}${location.pathname}?join=${msg.code}`;
      $('btnInvite').textContent = 'Send invite link';
      $('btnInvite').onclick = async () => {
        const invite = { title: 'Too Many Snipers', text: `Sniper duel? Room code ${msg.code}`, url: link };
        try {
          if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share(invite);
          else { await navigator.clipboard.writeText(link); $('btnInvite').textContent = 'Link copied'; }
        } catch (e) { if (e.name !== 'AbortError') setStatus(link); } // no share or clipboard: show it to copy by hand
      };
      setStatus('Waiting for your friend to join');
    } else if (msg.t === 'joinfail') {
      setStatus(msg.reason, true);
    } else if (msg.t === 'paired') {
      const choice = resolveMapChoice();
      const lo = myLoadout();
      // The level JSON travels in the start message so the guest builds
      // the identical authored world (null for stock maps).
      net.send({
        t: 'start', seed: choice.seed, scoreToWin, map: choice.map,
        level: choice.level, gun: lo.gun, color: lo.charColor,
      });
      setStatus('');
      startGame({
        mode: 'net', role: 'A', seed: choice.seed, scoreToWin,
        map: choice.map, level: choice.level, net, ...lo,
      });
      net.onControl = (m) => { if (m.t === 'peerleft' && game) game.peerLeft(); };
    }
  };
  net.create();

  $('btnCancelHost').onclick = () => {
    net.close();
    $('hostInfo').classList.add('hidden'); $('setup').classList.remove('hidden');
    $('friendMain').classList.remove('hidden');
    setStatus('');
  };
};

$('joinForm').onsubmit = async (e) => {
  e.preventDefault();
  const code = $('joinCode').value.trim().toUpperCase();
  if (code.length !== 4) { setStatus('Enter the 4-letter room code.', true); return; }
  goImmersive();
  const net = new Net();
  setStatus('Connecting');
  try { await net.connect(); } catch (err) { setStatus(OFFLINE, true); return; }

  net.onControl = (msg) => {
    if (msg.t === 'joinfail') setStatus(msg.reason, true);
    else if (msg.t === 'paired') setStatus('Connected. Waiting for the host.');
    else if (msg.t === 'peerleft' && game) game.peerLeft();
  };
  // The first in-game message is the host's start config.
  net.onMessage = (d) => {
    if (d.t === 'start') {
      setStatus('');
      startGame({
        mode: 'net', role: 'B', seed: d.seed, scoreToWin: d.scoreToWin, map: d.map,
        level: d.level || null, net,
        enemyLoadout: { gun: d.gun, color: d.color },
        ...myLoadout(),
      });
      net.onControl = (m) => { if (m.t === 'peerleft' && game) game.peerLeft(); };
    }
  };
  net.join(code);
};

// Opened from an invite link: one tap to join.
{
  const code = (new URLSearchParams(location.search).get('join') || '').toUpperCase();
  if (/^[A-Z]{4}$/.test(code)) {
    setMode(true); $('menu').classList.add('invited');
    $('joinCode').value = code;
    $('btnJoin').className = 'go';
    setStatus('Your friend invited you. Pick your look, then join.');
    history.replaceState(null, '', location.pathname); // so quitting to the menu starts fresh
  }
}

// Match-end / pause overlays return to the menu.
$('btnMenu').onclick = () => location.reload();
$('btnQuit').onclick = () => location.reload();
startPad({ getGame: () => game, silent: sfx.isSilent });
