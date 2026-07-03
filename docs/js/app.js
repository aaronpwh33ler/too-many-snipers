// Too Many Snipers — map editor entry point.
// Wires the Three.js scene (terrain, zones, props) to the touch UI.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Terrain, DEFAULT_HEIGHT } from './terrain.js';
import { Zones } from './zones.js';
import { createProp, createSpawnFlag, VARIANT_COUNT } from './props.js';
import * as store from './storage.js';
import { loadGithubConfig, saveGithubConfig, pushMapToGithub } from './github.js';
import { uid, clamp, toast } from './util.js';

// ---------------------------------------------------------------- scene ----

const viewport = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b5e8);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 2000);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.maxPolarAngle = 1.45;

scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x46543e, 1.0));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.9);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0006;
scene.add(sun);
scene.add(sun.target);

const terrain = new Terrain(scene);
const zones = new Zones(scene);
const propsGroup = new THREE.Group();
scene.add(propsGroup);

const spawnFlags = { red: createSpawnFlag('red'), blue: createSpawnFlag('blue') };
scene.add(spawnFlags.red, spawnFlags.blue);

// Brush cursor ring.
const brushRing = new THREE.Mesh(
  new THREE.RingGeometry(0.9, 1, 48),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthTest: false })
);
brushRing.rotation.x = -Math.PI / 2;
brushRing.renderOrder = 10;
brushRing.visible = false;
scene.add(brushRing);

let selectionBox = null; // THREE.BoxHelper around the selected prop

// ------------------------------------------------------------- map state ---

let map = null;          // the source-of-truth map object (heights live in terrain)
let dirtyTimer = null;

function defaultMap() {
  const now = new Date().toISOString();
  return {
    format: 'tms-map',
    version: 1,
    id: uid(),
    name: 'Untitled Map',
    createdAt: now,
    updatedAt: now,
    terrain: { shape: 'square', size: 140 },
    water: { level: 0 },
    divider: { axis: 'x', offset: 0 },
    spawns: null, // filled by applyMap
    props: [],
  };
}

function defaultSpawns() {
  if (zones.axis === 'x') {
    return { red: { x: -terrain.width * 0.3, z: 0 }, blue: { x: terrain.width * 0.3, z: 0 } };
  }
  return { red: { x: 0, z: -terrain.depth * 0.3 }, blue: { x: 0, z: terrain.depth * 0.3 } };
}

function fitCameraAndLight() {
  const s = Math.max(terrain.width, terrain.depth);
  // Angled so the divider wall (which runs through the middle) isn't edge-on.
  camera.position.set(s * 0.5, s * 0.55, s * 0.72);
  controls.target.set(0, 0, 0);
  controls.minDistance = 12;
  controls.maxDistance = s * 2.2;
  controls.update();

  sun.position.set(s * 0.5, s * 0.75, s * 0.3);
  sun.target.position.set(0, 0, 0);
  const b = s * 0.8;
  Object.assign(sun.shadow.camera, { left: -b, right: b, top: b, bottom: -b, near: 1, far: s * 3 });
  sun.shadow.camera.updateProjectionMatrix();

  scene.fog = new THREE.Fog(0x87b5e8, s * 1.4, s * 4);
}

function clampToMap(x, z, margin = 1.5) {
  if (terrain.shape === 'circle') {
    const r = terrain.width / 2 - margin;
    const d = Math.hypot(x, z);
    if (d > r) { x = x / d * r; z = z / d * r; }
  } else {
    x = clamp(x, -terrain.width / 2 + margin, terrain.width / 2 - margin);
    z = clamp(z, -terrain.depth / 2 + margin, terrain.depth / 2 - margin);
  }
  return { x, z };
}

function snapPropToGround(g) {
  g.position.y = terrain.heightAt(g.position.x, g.position.z);
}

function placeSpawnFlag(side, x, z) {
  let p = clampToMap(x, z, 3);
  p = zones.clampToSide(p.x, p.z, side);
  p = clampToMap(p.x, p.z, 3);
  const flag = spawnFlags[side];
  flag.position.set(p.x, terrain.heightAt(p.x, p.z), p.z);
}

/** Rebuild the whole scene from `map`. */
function applyMap(m) {
  map = m;
  terrain.build({ shape: m.terrain.shape, size: m.terrain.size, heights: m.terrain.heights || null });

  zones.axis = m.divider?.axis || 'x';
  zones.offset = m.divider?.offset || 0;
  zones.rebuild(terrain);
  terrain.zoneTint = zones.tintFn();
  terrain.refreshColors();

  propsGroup.clear();
  for (const p of m.props || []) {
    const g = createProp(p.type, p.variant || 0);
    if (!g) continue;
    g.position.set(p.x, 0, p.z);
    g.rotation.y = p.rotY || 0;
    g.scale.setScalar(p.scale || 1);
    snapPropToGround(g);
    propsGroup.add(g);
  }

  const spawns = m.spawns || defaultSpawns();
  placeSpawnFlag('red', spawns.red.x, spawns.red.z);
  placeSpawnFlag('blue', spawns.blue.x, spawns.blue.z);

  deselectProp();
  fitCameraAndLight();
  syncUiFromMap();
  undoStack.length = 0;
  redoStack.length = 0;
  updateUndoButtons();
}

/** Fold live scene state back into `map` (called before save/export). */
function collectMap() {
  const r2 = v => Math.round(v * 100) / 100;
  map.terrain = {
    shape: terrain.shape,
    size: map.terrain.size,
    width: terrain.width,
    depth: terrain.depth,
    cols: terrain.cols,
    rows: terrain.rows,
    heights: terrain.serializeHeights(),
  };
  map.water = { level: 0 };
  map.divider = { axis: zones.axis, offset: zones.offset };
  map.spawns = {
    red: { x: r2(spawnFlags.red.position.x), z: r2(spawnFlags.red.position.z) },
    blue: { x: r2(spawnFlags.blue.position.x), z: r2(spawnFlags.blue.position.z) },
  };
  map.props = propsGroup.children.map(g => ({
    type: g.userData.propType,
    variant: g.userData.variant || 0,
    x: r2(g.position.x),
    z: r2(g.position.z),
    rotY: Math.round(g.rotation.y * 1000) / 1000,
    scale: Math.round(g.scale.x * 100) / 100,
  }));
  return map;
}

function makeThumb() {
  renderer.render(scene, camera);
  const src = renderer.domElement;
  const c = document.createElement('canvas');
  c.width = 168; c.height = 112;
  const ctx = c.getContext('2d');
  const scale = Math.max(c.width / src.width, c.height / src.height);
  const w = src.width * scale, h = src.height * scale;
  ctx.drawImage(src, (c.width - w) / 2, (c.height - h) / 2, w, h);
  return c.toDataURL('image/jpeg', 0.55);
}

function saveCurrent(withToast = false) {
  collectMap();
  if (store.saveMap(map, makeThumb())) {
    store.setCurrentId(map.id);
    if (withToast) toast('Saved “' + map.name + '”');
  }
}

function markDirty() {
  clearTimeout(dirtyTimer);
  dirtyTimer = setTimeout(() => saveCurrent(false), 1500);
}

// ------------------------------------------------------------- undo/redo ---

const undoStack = [];
const redoStack = [];

function snapshot() {
  undoStack.push({
    heights: Float32Array.from(terrain.heights),
    props: collectMap().props,
    spawns: JSON.parse(JSON.stringify(map.spawns)),
  });
  if (undoStack.length > 25) undoStack.shift();
  redoStack.length = 0;
  updateUndoButtons();
}

function currentSnapshot() {
  return {
    heights: Float32Array.from(terrain.heights),
    props: collectMap().props,
    spawns: JSON.parse(JSON.stringify(map.spawns)),
  };
}

function restoreSnapshot(s) {
  deselectProp();
  terrain.setHeights(s.heights);
  propsGroup.clear();
  for (const p of s.props) {
    const g = createProp(p.type, p.variant || 0);
    if (!g) continue;
    g.position.set(p.x, 0, p.z);
    g.rotation.y = p.rotY || 0;
    g.scale.setScalar(p.scale || 1);
    snapPropToGround(g);
    propsGroup.add(g);
  }
  placeSpawnFlag('red', s.spawns.red.x, s.spawns.red.z);
  placeSpawnFlag('blue', s.spawns.blue.x, s.spawns.blue.z);
  markDirty();
}

function undo() {
  if (!undoStack.length) return;
  redoStack.push(currentSnapshot());
  restoreSnapshot(undoStack.pop());
  updateUndoButtons();
}

function redo() {
  if (!redoStack.length) return;
  undoStack.push(currentSnapshot());
  restoreSnapshot(redoStack.pop());
  updateUndoButtons();
}

function updateUndoButtons() {
  document.getElementById('btn-undo').disabled = !undoStack.length;
  document.getElementById('btn-redo').disabled = !redoStack.length;
}

// ----------------------------------------------------------------- tools ---

let tool = 'orbit';
let propType = null;        // selected palette type
let selectedProp = null;    // THREE.Group (prop or spawn flag)

const SCULPT_TOOLS = ['raise', 'lower', 'smooth', 'flatten'];

function setTool(next) {
  tool = next;
  document.querySelectorAll('#toolbar .tool').forEach(b =>
    b.classList.toggle('active', b.dataset.tool === next));

  const sculpting = SCULPT_TOOLS.includes(next);
  document.getElementById('brush-controls').classList.toggle('hidden', !sculpting);
  document.getElementById('prop-palette').classList.toggle('hidden', next !== 'props');
  if (next !== 'props') deselectProp();
  brushRing.visible = false;

  // Camera tool: one finger/left-drag orbits. Edit tools: one finger edits,
  // two fingers still pan+zoom, right-drag still orbits with a mouse.
  if (next === 'orbit') {
    controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
  } else {
    controls.mouseButtons.LEFT = -1;
    controls.touches.ONE = -1;
  }
}

// ---------------------------------------------------------- pointer input --

const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
const activePointers = new Set();

let strokeActive = false;
let flattenTarget = DEFAULT_HEIGHT;
let dragProp = null;
let downInfo = null; // { x, y, t, hitProp }

function ndcFromEvent(e) {
  const r = renderer.domElement.getBoundingClientRect();
  pointerNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}

function raycastTerrain(e) {
  ndcFromEvent(e);
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObject(terrain.mesh, false);
  return hits.length ? hits[0].point : null;
}

function raycastProps(e) {
  ndcFromEvent(e);
  raycaster.setFromCamera(pointerNdc, camera);
  const targets = [...propsGroup.children, spawnFlags.red, spawnFlags.blue];
  const hits = raycaster.intersectObjects(targets, true);
  if (!hits.length) return null;
  let obj = hits[0].object;
  while (obj.parent && !targets.includes(obj)) obj = obj.parent;
  return targets.includes(obj) ? obj : null;
}

function brushRadius() { return +document.getElementById('brush-size').value; }
function brushStrength() { return +document.getElementById('brush-strength').value / 100 * 0.4; }

function applyBrush(e) {
  const p = raycastTerrain(e);
  if (!p) return;
  brushRing.visible = true;
  brushRing.scale.setScalar(brushRadius());
  brushRing.position.set(p.x, p.y + 0.35, p.z);
  const changed = terrain.sculpt(p, {
    mode: tool,
    radius: brushRadius(),
    strength: brushStrength(),
    flattenTo: flattenTarget,
  });
  if (changed) {
    // Keep props glued to the ground while it moves under them.
    for (const g of propsGroup.children) snapPropToGround(g);
    for (const f of [spawnFlags.red, spawnFlags.blue]) f.position.y = terrain.heightAt(f.position.x, f.position.z);
  }
}

function selectProp(g) {
  deselectProp();
  selectedProp = g;
  selectionBox = new THREE.BoxHelper(g, 0xffe066);
  scene.add(selectionBox);
  const isFlag = !!g.userData.spawnSide;
  const panel = document.getElementById('selection-controls');
  panel.classList.toggle('hidden', isFlag);
  if (!isFlag) {
    document.getElementById('prop-palette').classList.add('hidden');
    document.getElementById('sel-rot').value = ((g.rotation.y * 180 / Math.PI) % 360 + 360) % 360;
    document.getElementById('sel-scale').value = Math.round(g.scale.x * 100);
  }
}

function deselectProp() {
  if (selectionBox) { scene.remove(selectionBox); selectionBox.dispose?.(); selectionBox = null; }
  selectedProp = null;
  document.getElementById('selection-controls').classList.add('hidden');
  if (tool === 'props') document.getElementById('prop-palette').classList.remove('hidden');
}

const canvas = renderer.domElement;

canvas.addEventListener('pointerdown', e => {
  activePointers.add(e.pointerId);
  if (activePointers.size > 1) {           // second finger: hand off to camera
    strokeActive = false;
    dragProp = null;
    brushRing.visible = false;
    return;
  }
  downInfo = { x: e.clientX, y: e.clientY, t: performance.now() };

  if (SCULPT_TOOLS.includes(tool)) {
    const p = raycastTerrain(e);
    if (!p) return;
    snapshot();
    strokeActive = true;
    flattenTarget = terrain.heightAt(p.x, p.z);
    canvas.setPointerCapture(e.pointerId);
    applyBrush(e);
  } else if (tool === 'props') {
    const hit = raycastProps(e);
    if (hit) {
      snapshot();
      selectProp(hit);
      dragProp = hit;
      canvas.setPointerCapture(e.pointerId);
    } else if (propType) {
      const p = raycastTerrain(e);
      if (!p) return;
      snapshot();
      const variant = Math.floor(Math.random() * (VARIANT_COUNT[propType] || 1));
      const g = createProp(propType, variant);
      g.rotation.y = Math.random() * Math.PI * 2;
      const scaleJitter = propType === 'pine' || propType === 'tree' || propType === 'rock' ? 0.8 + Math.random() * 0.5 : 1;
      g.scale.setScalar(scaleJitter);
      const c = clampToMap(p.x, p.z);
      g.position.set(c.x, 0, c.z);
      snapPropToGround(g);
      propsGroup.add(g);
      selectProp(g);
      dragProp = g;
      canvas.setPointerCapture(e.pointerId);
      markDirty();
    } else {
      deselectProp();
    }
  }
});

canvas.addEventListener('pointermove', e => {
  if (activePointers.size > 1) return;
  if (strokeActive && SCULPT_TOOLS.includes(tool)) {
    applyBrush(e);
  } else if (dragProp && tool === 'props') {
    const p = raycastTerrain(e);
    if (!p) return;
    let c = clampToMap(p.x, p.z);
    const side = dragProp.userData.spawnSide;
    if (side) {
      placeSpawnFlag(side, c.x, c.z);
    } else {
      dragProp.position.set(c.x, 0, c.z);
      snapPropToGround(dragProp);
    }
    selectionBox?.update();
  }
});

function endPointer(e) {
  activePointers.delete(e.pointerId);
  if (strokeActive || dragProp) markDirty();
  strokeActive = false;
  dragProp = null;
  brushRing.visible = false;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// -------------------------------------------------------------------- UI ---

document.querySelectorAll('#toolbar .tool').forEach(b =>
  b.addEventListener('click', () => setTool(b.dataset.tool)));

document.querySelectorAll('.prop-chip').forEach(chip =>
  chip.addEventListener('click', () => {
    propType = chip.dataset.prop === propType ? null : chip.dataset.prop;
    document.querySelectorAll('.prop-chip').forEach(c =>
      c.classList.toggle('active', c.dataset.prop === propType));
    deselectProp();
  }));

// Selection sliders: snapshot once at gesture start.
for (const id of ['sel-rot', 'sel-scale']) {
  const el = document.getElementById(id);
  el.addEventListener('pointerdown', () => { if (selectedProp) snapshot(); });
  el.addEventListener('input', () => {
    if (!selectedProp) return;
    if (id === 'sel-rot') selectedProp.rotation.y = +el.value * Math.PI / 180;
    else selectedProp.scale.setScalar(+el.value / 100);
    snapPropToGround(selectedProp);
    selectionBox?.update();
    markDirty();
  });
}

document.getElementById('sel-dup').addEventListener('click', () => {
  if (!selectedProp || selectedProp.userData.spawnSide) return;
  snapshot();
  const src = selectedProp;
  const g = createProp(src.userData.propType, src.userData.variant || 0);
  g.rotation.y = src.rotation.y;
  g.scale.copy(src.scale);
  const c = clampToMap(src.position.x + 3, src.position.z + 3);
  g.position.set(c.x, 0, c.z);
  snapPropToGround(g);
  propsGroup.add(g);
  selectProp(g);
  markDirty();
});

document.getElementById('sel-del').addEventListener('click', () => {
  if (!selectedProp || selectedProp.userData.spawnSide) return;
  snapshot();
  propsGroup.remove(selectedProp);
  deselectProp();
  markDirty();
});

document.getElementById('btn-undo').addEventListener('click', undo);
document.getElementById('btn-redo').addEventListener('click', redo);

document.getElementById('btn-zones').addEventListener('click', e => {
  zones.setVisible(!zones.visible);
  terrain.zoneTint = zones.tintFn();
  terrain.refreshColors();
  e.currentTarget.classList.toggle('active', zones.visible);
});

document.getElementById('map-name').addEventListener('click', () => {
  const name = prompt('Map name', map.name);
  if (name && name.trim()) {
    map.name = name.trim();
    syncUiFromMap();
    markDirty();
  }
});

// -------- menu --------

const menu = document.getElementById('menu');
const scrim = document.getElementById('menu-scrim');

function openMenu() {
  renderMapList();
  menu.classList.remove('hidden');
  scrim.classList.remove('hidden');
}
function closeMenu() {
  menu.classList.add('hidden');
  scrim.classList.add('hidden');
}
document.getElementById('btn-menu').addEventListener('click', openMenu);
scrim.addEventListener('click', closeMenu);

function syncUiFromMap() {
  document.getElementById('map-name').textContent = map.name;
  document.getElementById('set-shape').value = terrain.shape;
  document.getElementById('set-size').value = map.terrain.size;
  document.getElementById('set-size-val').textContent = map.terrain.size;
  document.getElementById('set-axis').value = zones.axis;
}

function renderMapList() {
  const list = document.getElementById('map-list');
  list.innerHTML = '';
  for (const entry of store.loadIndex()) {
    const item = document.createElement('div');
    item.className = 'map-item' + (entry.id === map.id ? ' current' : '');
    const img = document.createElement('img');
    if (entry.thumb) img.src = entry.thumb;
    const info = document.createElement('div');
    info.className = 'mi-info';
    const nm = document.createElement('div');
    nm.className = 'mi-name';
    nm.textContent = entry.name;
    const dt = document.createElement('div');
    dt.className = 'mi-date';
    dt.textContent = new Date(entry.updatedAt).toLocaleString();
    info.append(nm, dt);
    const del = document.createElement('button');
    del.className = 'mi-del';
    del.textContent = '🗑';
    del.addEventListener('click', ev => {
      ev.stopPropagation();
      if (!confirm(`Delete “${entry.name}”? This can't be undone.`)) return;
      store.deleteMap(entry.id);
      if (entry.id === map.id) {
        applyMap(defaultMap());
        saveCurrent();
      }
      renderMapList();
    });
    item.append(img, info, del);
    item.addEventListener('click', () => {
      if (entry.id === map.id) { closeMenu(); return; }
      saveCurrent();
      const loaded = store.loadMap(entry.id);
      if (!loaded) { toast('Could not load that map', true); return; }
      applyMap(loaded);
      store.setCurrentId(loaded.id);
      closeMenu();
      toast('Opened “' + loaded.name + '”');
    });
    list.appendChild(item);
  }
  if (!list.children.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No saved maps yet.';
    list.appendChild(p);
  }
}

document.getElementById('menu-new').addEventListener('click', () => {
  saveCurrent();
  applyMap(defaultMap());
  saveCurrent();
  renderMapList();
  toast('New map created');
});

document.getElementById('menu-save').addEventListener('click', () => {
  saveCurrent(true);
  renderMapList();
});

document.getElementById('set-size').addEventListener('input', e => {
  document.getElementById('set-size-val').textContent = e.target.value;
});

document.getElementById('set-rebuild').addEventListener('click', () => {
  if (!confirm('Rebuild the terrain with the new shape/size? Sculpted terrain resets (props are kept).')) return;
  map.terrain.shape = document.getElementById('set-shape').value;
  map.terrain.size = +document.getElementById('set-size').value;
  terrain.build({ shape: map.terrain.shape, size: map.terrain.size });
  zones.rebuild(terrain);
  terrain.zoneTint = zones.tintFn();
  terrain.refreshColors();
  for (const g of propsGroup.children) {
    const c = clampToMap(g.position.x, g.position.z);
    g.position.set(c.x, 0, c.z);
    snapPropToGround(g);
  }
  const sp = defaultSpawns();
  placeSpawnFlag('red', sp.red.x, sp.red.z);
  placeSpawnFlag('blue', sp.blue.x, sp.blue.z);
  fitCameraAndLight();
  undoStack.length = 0;
  redoStack.length = 0;
  updateUndoButtons();
  markDirty();
  closeMenu();
});

document.getElementById('set-axis').addEventListener('change', e => {
  zones.axis = e.target.value;
  zones.rebuild(terrain);
  terrain.zoneTint = zones.tintFn();
  terrain.refreshColors();
  const sp = defaultSpawns();
  placeSpawnFlag('red', sp.red.x, sp.red.z);
  placeSpawnFlag('blue', sp.blue.x, sp.blue.z);
  markDirty();
});

// -------- files --------

document.getElementById('menu-export').addEventListener('click', () => {
  collectMap();
  store.exportMap(map);
  toast('Exported ' + map.name + '.json');
});

document.getElementById('menu-share').addEventListener('click', () => {
  collectMap();
  store.shareMap(map);
});

document.getElementById('menu-import').addEventListener('click', () =>
  document.getElementById('import-file').click());

document.getElementById('import-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const imported = await store.readMapFile(file);
    saveCurrent();
    // Avoid clobbering a different local map that happens to share the id.
    if (store.loadIndex().some(m => m.id === imported.id)) imported.id = uid();
    applyMap(imported);
    saveCurrent();
    renderMapList();
    closeMenu();
    toast('Imported “' + imported.name + '”');
  } catch (err) {
    toast('Import failed: ' + err.message, true, 4000);
  }
});

// -------- GitHub sync --------

const ghRepo = document.getElementById('gh-repo');
const ghBranch = document.getElementById('gh-branch');
const ghToken = document.getElementById('gh-token');
{
  const cfg = loadGithubConfig();
  ghRepo.value = cfg.repo;
  ghBranch.value = cfg.branch;
  ghToken.value = cfg.token;
}

document.getElementById('menu-push').addEventListener('click', async e => {
  const btn = e.currentTarget;
  const cfg = { repo: ghRepo.value, branch: ghBranch.value, token: ghToken.value };
  saveGithubConfig(cfg);
  collectMap();
  btn.disabled = true;
  btn.textContent = '☁ Committing…';
  try {
    const path = await pushMapToGithub(map, cfg);
    toast('Committed to ' + path);
  } catch (err) {
    toast(err.message, true, 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = '☁ Commit map to GitHub';
  }
});

// ------------------------------------------------------------------ boot ---

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && map) saveCurrent();
});

{
  const savedId = store.getCurrentId();
  const saved = savedId ? store.loadMap(savedId) : null;
  applyMap(saved || defaultMap());
  if (!saved) saveCurrent();
}
setTool('orbit');
document.getElementById('btn-zones').classList.add('active');

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});
