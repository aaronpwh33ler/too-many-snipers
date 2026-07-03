// Menu wiring: VS Bot starts immediately; Host/Join pair up through the
// WebSocket relay, then the host's seed + settings are shared so both players
// generate the identical map.

import * as THREE from 'three';
import { Game } from './game.js';
import { Net } from './net.js';
import { buildSoldier, GUNS, CHAR_COLORS } from './soldier.js';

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

// Map choice persists too.
try { $('selMap').value = localStorage.getItem('tms_map') || 'canyon'; } catch (e) { /* private mode */ }
$('selMap').onchange = () => { try { localStorage.setItem('tms_map', $('selMap').value); } catch (e) { /* private mode */ } };

// ---------------- Custom maps (authored in the map editor, /editor/) ----------------
// Two sources: the editor's library in localStorage (same origin), and
// level files committed to public/maps/ (listed by server.js at /api/maps).
const customMaps = new Map(); // select value -> { source: 'ls'|'url', key }

async function refreshCustomMaps() {
  const sel = $('selMap');
  document.getElementById('ogCustom')?.remove();
  const og = document.createElement('optgroup');
  og.id = 'ogCustom';
  og.label = 'CUSTOM MAPS';
  customMaps.clear();
  try {
    const idx = JSON.parse(localStorage.getItem('tms.levels.index') || '[]');
    for (const m of idx) {
      const val = 'custom-ls:' + m.id;
      customMaps.set(val, { source: 'ls', key: 'tms.level.' + m.id });
      og.appendChild(new Option('✎ ' + m.name, val));
    }
  } catch (e) { /* private mode */ }
  try {
    const res = await fetch('/api/maps');
    if (res.ok) {
      for (const f of await res.json()) {
        const val = 'custom-file:' + f;
        if (customMaps.has(val)) continue;
        customMaps.set(val, { source: 'url', key: 'maps/' + f });
        og.appendChild(new Option('📁 ' + f.replace(/\.json$/, ''), val));
      }
    }
  } catch (e) { /* static hosting: no /api/maps, localStorage maps still work */ }
  if (og.children.length) sel.appendChild(og);
  try {
    const saved = localStorage.getItem('tms_map');
    if (saved) sel.value = saved;
    if (!sel.value) sel.value = 'canyon';
  } catch (e) { /* private mode */ }
}
refreshCustomMaps();

// Resolve the dropdown choice into { map, seed, level }. Stock maps roll a
// fresh seed per match; authored levels use their pinned seed so the
// terrain is exactly what the author saw in the editor.
async function resolveMapChoice() {
  const val = $('selMap').value;
  const info = customMaps.get(val);
  if (!info) return { map: val, seed: (Math.random() * 1e9) | 0, level: null };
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
pvCamera.position.set(0, 1.35, 3.4);
pvCamera.lookAt(0, 0.95, 0);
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

function refreshPreview() {
  while (pvHolder.children.length) {
    const c = pvHolder.children[0];
    pvHolder.remove(c);
    c.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  }
  const { group } = buildSoldier(CHAR_COLORS[charIdx].color, 'stand', GUNS[gunIdx].id);
  pvHolder.add(group);
  $('gunName').textContent = GUNS[gunIdx].name;
  $('gunDesc').textContent = GUNS[gunIdx].desc;
  $('charName').textContent = CHAR_COLORS[charIdx].name;
  $('charDesc').textContent = CHAR_COLORS[charIdx].desc;
  store.set('tms_gun', gunIdx);
  store.set('tms_char', charIdx);
}

function previewLoop() {
  requestAnimationFrame(previewLoop);
  if ($('menu').classList.contains('hidden')) return;
  const w = previewCanvas.clientWidth || 300, h = previewCanvas.clientHeight || 280;
  if (previewCanvas.width !== w * pvRenderer.getPixelRatio()) {
    pvRenderer.setSize(w, h, false);
    pvCamera.aspect = w / h;
    pvCamera.updateProjectionMatrix();
  }
  pvHolder.rotation.y += 0.008;
  pvRenderer.render(pvScene, pvCamera);
}

$('gunPrev').onclick = () => { gunIdx = (gunIdx + GUNS.length - 1) % GUNS.length; refreshPreview(); };
$('gunNext').onclick = () => { gunIdx = (gunIdx + 1) % GUNS.length; refreshPreview(); };
$('charPrev').onclick = () => { charIdx = (charIdx + CHAR_COLORS.length - 1) % CHAR_COLORS.length; refreshPreview(); };
$('charNext').onclick = () => { charIdx = (charIdx + 1) % CHAR_COLORS.length; refreshPreview(); };
refreshPreview();
previewLoop();

function startGame(opts) {
  $('menu').classList.add('hidden');
  game = new Game(opts);
  window.__game = game; // debug/testing handle
}

function setStatus(text, isError = false) {
  const el = $('netStatus');
  el.textContent = text;
  el.classList.toggle('err', isError);
}

$('btnBot').onclick = async () => {
  const choice = await resolveMapChoice();
  if (!choice) return;
  startGame({
    mode: 'bot',
    role: 'A',
    seed: choice.seed,
    scoreToWin: parseInt($('selScore').value, 10),
    difficulty: $('selDiff').value,
    map: choice.map,
    level: choice.level,
    ...myLoadout(),
  });
};

$('btnHost').onclick = async () => {
  const net = new Net();
  setStatus('Connecting…');
  try { await net.connect(); } catch (e) { setStatus(e.message + ' Is the server running with `ws` installed?', true); return; }

  const scoreToWin = parseInt($('selScore').value, 10);

  net.onControl = async (msg) => {
    if (msg.t === 'created') {
      $('menuMain').classList.add('hidden');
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
    $('menuMain').classList.remove('hidden');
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

$('btnMenu').onclick = () => location.reload();
$('btnQuit').onclick = () => location.reload();
