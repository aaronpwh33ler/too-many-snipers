// Menu wiring: VS Bot starts immediately; Host/Join pair up through the
// WebSocket relay, then the host's seed + settings are shared so both players
// generate the identical map.

import * as THREE from 'three';
import { Game } from './game.js';
import { Net } from './net.js';
import { buildSoldier, GUNS, CHAR_COLORS } from './soldier.js';
import { preloadRigged, riggedReady, buildRigged, preloadGuns, riggedHasClip } from './rigged.js';
import { preloadPropModels } from './props-catalog.js';
import { preloadTerrainTextures } from './terrain-textures.js';

preloadRigged();     // start fetching the ghillie character immediately
preloadGuns();       // and all nine rifles
preloadPropModels(); // and the environment prop models
preloadTerrainTextures(); // and the hand-painted ground tiles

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

// ---------------- Fixed 1600x900 stage, scaled to fit the viewport ----------------
const stage = $('stage');
function fitStage() {
  const s = Math.min(window.innerWidth / 1600, window.innerHeight / 900);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
}
window.addEventListener('resize', fitStage);
fitStage();

// ---------------- Map / rounds settings (duplicated across the bot + friend
// panels; kept in sync and persisted) ----------------
const MAP_OPTS = [
  { v: 'canyon', t: 'Canyon' }, { v: 'foundry', t: 'Foundry' },
  { v: 'rooftops', t: 'Rooftops' }, { v: 'quarry', t: 'Quarry' },
];
const SCORE_OPTS = [
  { v: '3', t: '3 rounds' }, { v: '5', t: '5 rounds' },
  { v: '10', t: '10 rounds' }, { v: '33', t: '33 rounds' },
];
let curMap = (() => { try { return localStorage.getItem('tms_map') || 'canyon'; } catch (e) { return 'canyon'; } })();
let curScore = (() => { try { return localStorage.getItem('tms_score') || '3'; } catch (e) { return '3'; } })();
const mapSelects = Array.from(document.querySelectorAll('.selMap'));
const scoreSelects = Array.from(document.querySelectorAll('.selScore'));
function fillSelect(sel, opts, val) {
  sel.innerHTML = opts.map((o) => `<option value="${o.v}">${o.t}</option>`).join('');
  sel.value = val;
}
scoreSelects.forEach((sel) => {
  fillSelect(sel, SCORE_OPTS, curScore);
  sel.onchange = () => { curScore = sel.value; scoreSelects.forEach((s) => { s.value = curScore; }); store.set('tms_score', curScore); };
});
const getRounds = () => parseInt(curScore, 10);

// ---------------- Custom maps (authored in the map editor, /editor/) ----------------
// Two sources: the editor's library in localStorage (same origin), and
// level files committed to public/maps/ (listed by server.js at /api/maps;
// on static hosting that endpoint is absent and localStorage maps still work).
const customMaps = new Map(); // select value -> { source: 'ls'|'url', key }

function rebuildMapSelects() {
  for (const sel of mapSelects) {
    fillSelect(sel, MAP_OPTS, null);
    if (customMaps.size) {
      const og = document.createElement('optgroup');
      og.label = 'CUSTOM MAPS';
      for (const [val, info] of customMaps) og.appendChild(new Option(info.name, val));
      sel.appendChild(og);
    }
    sel.value = curMap;
    if (!sel.value) { curMap = 'canyon'; sel.value = curMap; }
    sel.onchange = () => { curMap = sel.value; mapSelects.forEach((s) => { s.value = curMap; }); store.set('tms_map', curMap); };
  }
}

async function refreshCustomMaps() {
  customMaps.clear();
  try {
    const idx = JSON.parse(localStorage.getItem('tms.levels.index') || '[]');
    for (const m of idx) {
      customMaps.set('custom-ls:' + m.id, { source: 'ls', key: 'tms.level.' + m.id, name: '✎ ' + m.name });
    }
  } catch (e) { /* private mode */ }
  try {
    const res = await fetch('api/maps');
    if (res.ok) {
      for (const f of await res.json()) {
        const val = 'custom-file:' + f;
        if (!customMaps.has(val)) {
          customMaps.set(val, { source: 'url', key: 'maps/' + f, name: '📁 ' + f.replace(/\.json$/, '') });
        }
      }
    }
  } catch (e) { /* static hosting */ }
  rebuildMapSelects();
}
rebuildMapSelects();
refreshCustomMaps();

// Resolve the dropdown choice into { map, seed, level }. Stock maps roll a
// fresh seed per match; authored levels use their pinned seed so the
// terrain is exactly what the author saw in the editor.
async function resolveMapChoice() {
  const info = customMaps.get(curMap);
  if (!info) return { map: curMap, seed: (Math.random() * 1e9) | 0, level: null };
  let level = null;
  try {
    level = info.source === 'ls'
      ? JSON.parse(localStorage.getItem(info.key))
      : await (await fetch(info.key)).json();
  } catch (e) { /* fall through */ }
  if (!level || level.format !== 'tms-level-v1') {
    setStatus('Could not load that custom map.', true);
    return null;
  }
  return { map: level.mapId || 'canyon', seed: (level.seed ?? 1) | 0, level };
}

const previewCanvas = $('previewCanvas');
const pvRenderer = new THREE.WebGLRenderer({ canvas: previewCanvas, antialias: true, alpha: true });
pvRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const pvScene = new THREE.Scene();
const pvCamera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
pvCamera.position.set(0, 1.55, 4.3);
pvCamera.lookAt(0, 1.05, 0);
pvScene.add(new THREE.HemisphereLight(0xd8e8ff, 0x44502f, 1.2));
const pvSun = new THREE.DirectionalLight(0xfff0d0, 2.0);
pvSun.position.set(2, 4, 3);
pvScene.add(pvSun);
const pvHolder = new THREE.Group();
pvHolder.rotation.y = Math.PI; // start facing the camera
pvScene.add(pvHolder);
const pvPedestal = new THREE.Mesh(
  new THREE.CylinderGeometry(0.85, 0.95, 0.08, 32),
  new THREE.MeshLambertMaterial({ color: 0x2c352a })
);
pvPedestal.position.y = -0.04;
pvScene.add(pvPedestal);

let pvRig = null;
function refreshPreview() {
  while (pvHolder.children.length) {
    const c = pvHolder.children[0];
    pvHolder.remove(c);
    c.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material.dispose) o.material.dispose(); } });
  }
  pvRig = null;
  if (riggedReady()) {
    // Use the relaxed idle pose for the menu when the character has it.
    const charId = CHAR_COLORS[charIdx].id;
    const displayClip = riggedHasClip(charId, 'menu_idle') ? 'menu_idle' : null;
    pvRig = buildRigged('stand', GUNS[gunIdx].id, charId, { displayClip });
    pvHolder.add(pvRig.group);
    window.__pvRig = pvRig; // debug/tuning handle
  } else {
    const { group } = buildSoldier(CHAR_COLORS[charIdx].color, 'stand', GUNS[gunIdx].id);
    pvHolder.add(group);
  }
  $('gunName').textContent = GUNS[gunIdx].name;
  $('gunDesc').textContent = GUNS[gunIdx].desc;
  $('charName').textContent = CHAR_COLORS[charIdx].name;
  $('charDesc').textContent = CHAR_COLORS[charIdx].desc;
  store.set('tms_gun', gunIdx);
  store.set('tms_char', charIdx);
}

const pvClock = new THREE.Clock();
function previewLoop() {
  requestAnimationFrame(previewLoop);
  const dt = pvClock.getDelta();
  if ($('menu').classList.contains('hidden')) return;
  const w = previewCanvas.clientWidth || 300, h = previewCanvas.clientHeight || 280;
  if (previewCanvas.width !== w * pvRenderer.getPixelRatio()) {
    pvRenderer.setSize(w, h, false);
    pvCamera.aspect = w / h;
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
refreshPreview();
previewLoop();
// swap the preview to the real character + rifles once loaded
Promise.all([preloadRigged(), preloadGuns()]).then(refreshPreview);

async function startGame(opts) {
  $('menu').classList.add('hidden');
  // world build needs prop models + ground textures (usually instant)
  await Promise.all([preloadPropModels(), preloadTerrainTextures()]);
  game = new Game(opts);
  window.__game = game; // debug/testing handle
}

function setStatus(text, isError = false) {
  const el = $('netStatus');
  el.textContent = text;
  el.classList.toggle('err', isError);
}

// ---------------- Mode panels: clicking a mode expands its settings ----------------
function setActiveMode(mode) {
  const isFriend = mode === 'friend', isBot = mode === 'bot';
  $('btnFriend').classList.toggle('active', isFriend);
  $('btnBotToggle').classList.toggle('active', isBot);
  $('panelFriend').classList.toggle('hidden', !isFriend);
  $('panelBot').classList.toggle('hidden', !isBot);
  setStatus('');
}
let openMode = null;
const toggleMode = (mode) => () => { openMode = openMode === mode ? null : mode; setActiveMode(openMode); };
$('btnFriend').onclick = toggleMode('friend');
$('btnBotToggle').onclick = toggleMode('bot');
$('btnMapMaker').onclick = () => { location.href = 'editor/'; };

// ---------------- Start a bot match ----------------
$('btnBotStart').onclick = async () => {
  const choice = await resolveMapChoice();
  if (!choice) return;
  await Promise.all([preloadRigged(), preloadGuns()]); // usually instant
  startGame({
    mode: 'bot',
    role: 'A',
    seed: choice.seed,
    scoreToWin: getRounds(),
    difficulty: $('selDiff').value,
    map: choice.map,
    level: choice.level,
    ...myLoadout(),
  });
};

// ---------------- Host / join a friend match ----------------
$('btnHost').onclick = async () => {
  const net = new Net();
  setStatus('Connecting…');
  try { await net.connect(); } catch (e) { setStatus(e.message + ' Is the server running with `ws` installed?', true); return; }

  const scoreToWin = getRounds();

  net.onControl = async (msg) => {
    if (msg.t === 'created') {
      $('hostInfo').classList.remove('hidden');
      $('roomCode').textContent = msg.code;
      setStatus('Waiting for your friend to join…');
    } else if (msg.t === 'paired') {
      const choice = await resolveMapChoice();
      if (!choice) { net.close(); return; }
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
    $('hostInfo').classList.add('hidden');
    setStatus('');
  };
};

$('btnJoin').onclick = async () => {
  const code = $('joinCode').value.trim().toUpperCase();
  if (code.length !== 4) { setStatus('Enter the 4-letter room code.', true); return; }
  const net = new Net();
  setStatus('Connecting…');
  try { await net.connect(); } catch (e) { setStatus(e.message + ' Is the server running with `ws` installed?', true); return; }

  net.onControl = (msg) => {
    if (msg.t === 'joinfail') setStatus(msg.reason, true);
    else if (msg.t === 'paired') setStatus('Connected! Waiting for host…');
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

// Match-end / pause overlays return to the menu.
$('btnMenu').onclick = () => location.reload();
$('btnQuit').onclick = () => location.reload();
