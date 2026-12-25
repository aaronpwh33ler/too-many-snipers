// Menu wiring. Bot matches start immediately; host/join pair up through the
// WebSocket relay, then the host's seed + settings are shared so both players
// generate the identical map.

import * as THREE from 'three';
import { Game } from './game.js';
import { Net } from './net.js';
import { buildSoldier, GUNS, CHAR_COLORS } from './soldier.js';
import { riggedReady, buildRigged, riggedHasClip, loadCharacter, loadGun, gunsReady } from './rigged.js';
import { quality, setQuality } from './quality.js';
import { settings, saveSetting } from './settings.js';
import { isTouch } from './hud.js';
import * as sfx from './audio.js';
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
const STOCK = { canyon: 'Canyon', foundry: 'Foundry', rooftops: 'Rooftops', quarry: 'Quarry' };
let curMap = pref('tms_map', 'canyon'), curScore = pref('tms_score', '3'), curDiff = pref('tms_diff', 'normal');
const MAP_NOTES = { canyon: 'Pine ridges above a cold river', foundry: 'Rust, steel and long sight lines', rooftops: 'A hill town with windows everywhere', quarry: 'Bare stone steps, nowhere soft to hide' };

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
const sliders = document.querySelectorAll('[data-set]');
for (const el of sliders) {
  const k = el.dataset.set; el.value = settings[k];
  el.oninput = () => { saveSetting(k, +el.value); if (k === 'volume') sfx.setVolume(+el.value); for (const o of sliders) if (o !== el && o.dataset.set === k) o.value = el.value; };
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
const art = (id) => `url("./assets/maps/${STOCK[id] ? id : 'canyon'}.jpg")`;

function drawMaps() {
  if (!STOCK[curMap]) curMap = 'canyon';
  $('mapCards').replaceChildren(...Object.entries(STOCK).map(([id, name]) => {
    const b = document.createElement('button');
    b.className = 'mapcard' + (id === curMap ? ' on' : ''); b.style.backgroundImage = art(id);
    b.setAttribute('aria-pressed', id === curMap); b.setAttribute('aria-label', name);
    b.onclick = () => { curMap = id; store.set('tms_map', id); drawMaps(); };
    return b;
  }));
  $('mapName').textContent = STOCK[curMap]; $('mapDesc').textContent = MAP_NOTES[curMap];
  $('backdrop').style.backgroundImage = art(curMap);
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
pvCamera.position.set(0, 1.55, 4.3);
pvCamera.lookAt(0, 1.05, 0);
pvScene.add(new THREE.HemisphereLight(0xd8e8ff, 0x44502f, 1.2));
const pvSun = new THREE.DirectionalLight(0xfff0d0, 2.6);
pvSun.position.set(-3, 4, 4);
const pvRim = new THREE.DirectionalLight(0xffb35c, 2.4);
pvRim.position.set(4, 3, -4);
pvScene.add(pvRim);
pvScene.add(pvSun);
const pvHolder = new THREE.Group();
pvHolder.rotation.y = Math.PI; // start facing the camera
pvScene.add(pvHolder);
const pvShadow = new THREE.Mesh(new THREE.CircleGeometry(0.9, 40).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, vertexShader: 'varying vec2 v; void main(){ v = uv - .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'varying vec2 v; void main(){ gl_FragColor = vec4(0., 0., 0., .62 * smoothstep(.5, .08, length(v))); }',
}));
pvScene.add(pvShadow);

let pvRig = null, pvTicket = 0;
async function refreshPreview() {
  const ticket = ++pvTicket;
  $('gunName').textContent = GUNS[gunIdx].name.toLowerCase();
  $('gunDesc').textContent = GUNS[gunIdx].desc;
  $('charName').textContent = CHAR_COLORS[charIdx].name.toLowerCase();
  $('charDesc').textContent = CHAR_COLORS[charIdx].desc;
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
    addRim(pvRig.group, 0xffc987, 0.9);
    pvHolder.add(pvRig.group);
  } else {
    const { group } = buildSoldier(CHAR_COLORS[charIdx].color, 'stand', GUNS[gunIdx].id);
    pvHolder.add(group);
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
    pvCamera.fov = w / h < 0.72 ? 32 * 0.72 / (w / h) : 32;
    pvCamera.updateProjectionMatrix();
  }
  pvHolder.rotation.y = Math.PI; // face the camera, no spin
  if (pvRig) pvRig.mixer.update(dt);
  pvRenderer.render(pvScene, pvCamera);
}

const stepChar = (d) => { charIdx = (charIdx + d + CHAR_COLORS.length) % CHAR_COLORS.length; refreshPreview(); };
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
refreshPreview().then(() => { sfx.preload(); preloadPropModels(); preloadTerrainTextures(); }); // warm the match assets behind the menu

const TIPS = [
  'Lower on the cover meter is better, until it turns red.',
  'Bullets go straight through trees and bushes. Rock and steel stop them.',
  'A steady breath lasts under two seconds. Line up first, then hold it.',
  'Missing gives you away. The muzzle flash is visible across the valley.',
  'See a scope glint? They are looking right at you. Move your aim fast.',
];
async function startGame(opts) {
  const id = STOCK[opts.map] ? opts.map : 'canyon', foe = opts.enemyLoadout ||= {
    gun: GUNS[(Math.random() * GUNS.length) | 0].id, color: CHAR_COLORS[(Math.random() * CHAR_COLORS.length) | 0].id,
  };
  // Hold the other player's messages until the match exists to receive them.
  const early = [];
  if (opts.net) opts.net.onMessage = (d) => early.push(d);
  $('menu').classList.add('hidden');
  $('loadArt').style.backgroundImage = art(id);
  $('loadName').textContent = opts.level?.name || STOCK[id];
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
