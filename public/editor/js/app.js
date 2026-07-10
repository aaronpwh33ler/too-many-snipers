// Too Many Snipers — map editor.
//
// Authors tms-level-v1 files against the real game engine: terrain comes from
// buildWorld(seed, biome) exactly as it will in a match, props are the game's
// own catalog builders, and the legality checker runs the game's real
// exposure rule (a hiding spot must be visible to ≥ 2 enemy sample eyes).

import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { buildWorld, MAP_LIST, LEVEL_FORMAT } from '../../js/world.js';
import { CATALOG, preloadPropModels } from '../../js/props-catalog.js';
import { preloadTerrainTextures } from '../../js/terrain-textures.js';

// Real prop models + ground textures must be in before any CATALOG.make() or
// buildWorld() call so the editor previews exactly what the game will build.
await Promise.all([preloadPropModels(), preloadTerrainTextures()]);
import { mulberry32 } from '../../js/rng.js';
import * as store from './storage.js';
import { loadGithubConfig, saveGithubConfig, pushLevelToGithub } from './github.js';
import { uid, newVariantSeed, clamp, toast } from './util.js';

const MIN_EXPOSURE = 2;        // mirrors game.js — spots below this refuse lock-in
const STAND_HEAD = 1.62;       // standing head height: the most-visible pose

// ---------------------------------------------------------------- scene ----

const viewport = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 2600);
camera.position.set(190, 240, 300);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.maxPolarAngle = 1.45;
controls.minDistance = 15;
controls.maxDistance = 900;

scene.add(new THREE.HemisphereLight(0xdff0ff, 0x46543e, 0.95));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.7);
sun.position.set(160, 260, 120);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.6;
Object.assign(sun.shadow.camera, { left: -180, right: 180, top: 230, bottom: -230, near: 10, far: 900 });
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun);
scene.add(sun.target);

const propsGroup = new THREE.Group();     // authored props (parallel to level.props)
const spawnsGroup = new THREE.Group();    // spawn flag markers
const zonesGroup = new THREE.Group();     // hide-zone + divider overlay
const markersGroup = new THREE.Group();   // exposure-check warnings
scene.add(propsGroup, spawnsGroup, zonesGroup, markersGroup);

let world = null;        // the game's world object (terrain, getHeight, losClear…)
let selectionBox = null;

// Brush cursor ring for the terrain tool.
const brushRing = new THREE.Mesh(
  new THREE.RingGeometry(0.92, 1, 48),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthTest: false })
);
brushRing.rotation.x = -Math.PI / 2;
brushRing.renderOrder = 10;
brushRing.visible = false;
scene.add(brushRing);

// ------------------------------------------------------------- level state --

let level = null;
let dirtyTimer = null;

// New-map templates: valley = the stock ravine; the rest are flat sculpting
// canvases (smaller by default — easier to fill from scratch).
const TEMPLATES = {
  valley:    { name: 'Valley Duel',   arena: { shape: 'rectangle', scale: 1,   base: 'valley' } },
  rectangle: { name: 'Blank Range',   arena: { shape: 'rectangle', scale: 0.7, base: 'flat' } },
  square:    { name: 'Blank Square',  arena: { shape: 'square',    scale: 0.7, base: 'flat' } },
  circle:    { name: 'Blank Crater',  arena: { shape: 'circle',    scale: 0.7, base: 'flat' } },
};

function defaultLevel(tplKey = 'valley') {
  const tpl = TEMPLATES[tplKey] || TEMPLATES.valley;
  const now = new Date().toISOString();
  return {
    format: LEVEL_FORMAT,
    version: 1,
    id: uid(),
    name: tpl.name,
    mapId: 'canyon',
    seed: (Math.random() * 1e9) | 0,
    arena: { ...tpl.arena },
    createdAt: now,
    updatedAt: now,
    props: [],
    spawns: { A: [], B: [] },
  };
}

// Fold live editor state (arena geometry + sculpted offsets) back into the
// level object. Called before every save/export/rebuild.
function syncDerived() {
  if (!world) return;
  level.arena = { shape: world.map.shape, scale: world.map.scale, base: world.map.base };
  let sculpted = false;
  for (let i = 0; i < world.offsets.length; i++) {
    if (Math.abs(world.offsets[i]) > 0.01) { sculpted = true; break; }
  }
  if (sculpted) {
    level.heightOffsets = {
      cols: world.offGrid.cols,
      rows: world.offGrid.rows,
      data: Array.from(world.offsets, v => Math.round(v * 100) / 100),
    };
  } else {
    delete level.heightOffsets;
  }
}

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

// ------------------------------------------------------- world & overlays --

function disposeGroupDeep(g) {
  g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
}

function rebuildTerrain() {
  if (world) {
    scene.remove(world.group);
    disposeGroupDeep(world.group);
    world.terrain.material.dispose();
  }
  // Props list stays empty — the editor manages prop meshes itself — but
  // arena geometry and sculpted offsets come from the level so the terrain
  // is exactly what the game will build.
  world = buildWorld((level.seed | 0), level.mapId, {
    props: [],
    arena: level.arena,
    heightOffsets: level.heightOffsets,
  });
  scene.add(world.group);
  scene.background = new THREE.Color(world.sky);
  scene.fog = new THREE.Fog(world.sky, 380, world.fogFar + 400);

  for (const mesh of propsGroup.children) {
    const p = mesh.userData.prop;
    const c = clampToPlayArea(p.x, p.z);
    p.x = r2(c.x); p.z = r2(c.z);
    mesh.position.set(p.x, world.getHeight(p.x, p.z), p.z);
  }
  for (const flag of spawnsGroup.children) {
    const sp = flag.userData.spawn;
    const c = clampSpawn(flag.userData.spawnSide, sp.x, sp.z);
    sp.x = r2(c.x); sp.z = r2(c.z);
    flag.position.set(sp.x, world.getHeight(sp.x, sp.z), sp.z);
  }
  buildZonesOverlay();
  clearExposureMarkers();
  syncColliders();
}

function fitCamera() {
  const m = world.map;
  camera.position.set(m.halfWidth * 1.3, m.halfWidth * 2.1, m.halfDepth * 1.6);
  controls.target.set(0, 0, 0);
  controls.maxDistance = m.halfWidth * 6;
  controls.update();
}

function buildZonesOverlay() {
  zonesGroup.clear();
  const wallMat = (color, opacity) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false,
  });
  const H = 110 * world.map.scale, Y = 30 * world.map.scale; // span scales with the arena
  const addWall = (w, mat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), mat);
    m.renderOrder = 5;
    zonesGroup.add(m);
    return m;
  };
  const m = world.map;
  for (const side of [-1, 1]) {
    const mat = wallMat(side < 0 ? 0xe23b4e : 0x2f6cff, 0.09);
    const zSpan = m.hideDepth * 2;
    const xSpan = m.hideMaxX - m.hideMinX;
    const inner = addWall(zSpan, mat);
    inner.rotation.y = Math.PI / 2;
    inner.position.set(side * m.hideMinX, Y, 0);
    const outer = addWall(zSpan, mat);
    outer.rotation.y = Math.PI / 2;
    outer.position.set(side * m.hideMaxX, Y, 0);
    const north = addWall(xSpan, mat);
    north.position.set(side * (m.hideMinX + xSpan / 2), Y, -m.hideDepth);
    const south = addWall(xSpan, mat);
    south.position.set(side * (m.hideMinX + xSpan / 2), Y, m.hideDepth);
  }
  const divider = addWall(m.halfDepth * 2, wallMat(0xa04ae0, 0.13));
  divider.rotation.y = Math.PI / 2;
  divider.position.set(0, Y, 0);
}

// ------------------------------------------------------------------ props --

function buildPropMesh(p) {
  const entry = CATALOG[p.type];
  if (!entry) return null;
  const made = entry.make(mulberry32((p.v ?? 0) >>> 0));
  const g = made.g;
  g.userData.prop = p;
  g.userData.blockRaw = made.r || 0;
  const scale = p.scale > 0 ? p.scale : 1;
  if (scale !== 1) g.scale.setScalar(scale);
  g.rotation.y = p.rot || 0;
  g.position.set(p.x, world.getHeight(p.x, p.z), p.z);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

function rebuildAllProps() {
  deselect();
  disposeGroupDeep(propsGroup); // geometries are per-instance; materials shared
  propsGroup.clear();
  for (const p of level.props) {
    const mesh = buildPropMesh(p);
    if (mesh) propsGroup.add(mesh);
  }
  syncColliders();
}

// Rebuild just one prop's mesh (after reroll/scale) keeping list order.
function refreshPropMesh(mesh) {
  const p = mesh.userData.prop;
  disposeGroupDeep(mesh);
  propsGroup.remove(mesh);
  const fresh = buildPropMesh(p);
  propsGroup.add(fresh);
  return fresh;
}

// Re-register every prop with the game world's collision/sightline arrays so
// world.losClear / exposureCount see exactly what a match would.
const _box = new THREE.Box3();
function syncColliders() {
  world.colliders.length = 0;
  world.colliders.push(world.terrain);
  world.propColliders.length = 0;
  world.circles.length = 0;
  propsGroup.updateMatrixWorld(true);
  for (const mesh of propsGroup.children) {
    const p = mesh.userData.prop;
    const entry = CATALOG[p.type];
    if (!entry || entry.decor) continue;
    mesh.traverse((o) => {
      if (o.isMesh) {
        o.userData.penetrable = !!entry.penetrable;
        world.colliders.push(o);
        world.propColliders.push(o);
      }
    });
    const radius = entry.block(mesh.userData.blockRaw) * (p.scale > 0 ? p.scale : 1);
    if (radius > 0) {
      let top = -Infinity;
      if (!entry.penetrable) {
        _box.setFromObject(mesh);
        top = _box.max.y;
      }
      world.circles.push({ x: p.x, z: p.z, r: radius, top });
    }
  }
  clearExposureMarkers(); // stale after any change
}

// ------------------------------------------------------------------ spawns --

function buildSpawnFlag(sideKey) {
  const color = sideKey === 'A' ? 0xe23b4e : 0x2f6cff;
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.3, 12, 6),
    new THREE.MeshLambertMaterial({ color: 0xe8ecf4 })
  );
  pole.position.y = 6;
  g.add(pole);
  const banner = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.6, 0.18), new THREE.MeshBasicMaterial({ color }));
  banner.position.set(2.4, 10.4, 0);
  g.add(banner);
  const ring = new THREE.Mesh(
    new THREE.CylinderGeometry(4.5, 4.5, 0.7, 28, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, side: THREE.DoubleSide })
  );
  ring.position.y = 0.4;
  g.add(ring);
  g.userData.spawnSide = sideKey;
  return g;
}

function rebuildSpawnFlags() {
  disposeGroupDeep(spawnsGroup);
  spawnsGroup.clear();
  for (const sideKey of ['A', 'B']) {
    for (const s of level.spawns[sideKey]) {
      const flag = buildSpawnFlag(sideKey);
      flag.userData.spawn = s;
      flag.position.set(s.x, world.getHeight(s.x, s.z), s.z);
      spawnsGroup.add(flag);
    }
  }
}

function clampSpawn(sideKey, x, z) {
  const m = world.map;
  const sign = sideKey === 'A' ? -1 : 1;
  return {
    x: sign * clamp(Math.abs(x), m.hideMinX + 2, m.hideMaxX - 2),
    z: clamp(z, -m.hideDepth + 2, m.hideDepth - 2),
  };
}

// ------------------------------------------------------- exposure checker --

function clearExposureMarkers() {
  markersGroup.clear(); // markers share one geometry/material — never dispose
}

const markerMat = new THREE.MeshBasicMaterial({ color: 0xff3048, transparent: true, opacity: 0.8 });
const markerGeo = new THREE.CylinderGeometry(1.1, 1.1, 7, 8);

function runExposureCheck() {
  clearExposureMarkers();
  world.group.updateMatrixWorld(true);
  propsGroup.updateMatrixWorld(true);
  const btn = document.getElementById('btn-check');
  btn.disabled = true;
  toast('Checking hiding spots…', false, 60000);

  const jobs = [];
  const m = world.map;
  const stepX = Math.max(4, (m.hideMaxX - m.hideMinX - 8) / 8);
  const stepZ = Math.max(6, (m.hideDepth * 2 - 12) / 19);
  for (const side of [-1, 1]) {
    for (let x = m.hideMinX + 4; x <= m.hideMaxX - 4; x += stepX) {
      for (let z = -m.hideDepth + 6; z <= m.hideDepth - 6; z += stepZ) {
        jobs.push({ side, x: side * x, z });
      }
    }
  }
  const bad = { '-1': 0, '1': 0 };
  let i = 0;

  const head = new THREE.Vector3(), chest = new THREE.Vector3();
  function checkPoint(j) {
    const y = world.getHeight(j.x, j.z);
    const eyes = world.samples[String(-j.side)];
    head.set(j.x, y + STAND_HEAD, j.z);
    chest.set(j.x, y + STAND_HEAD * 0.55, j.z);
    let count = 0;
    for (const eye of eyes) {
      if (world.losClear(eye, head) || world.losClear(eye, chest)) {
        if (++count >= MIN_EXPOSURE) return true; // legal — stop early
      }
    }
    return false;
  }

  function chunk() {
    const end = Math.min(i + 40, jobs.length);
    for (; i < end; i++) {
      const j = jobs[i];
      if (!checkPoint(j)) {
        bad[String(j.side)]++;
        const m = new THREE.Mesh(markerGeo, markerMat);
        m.position.set(j.x, world.getHeight(j.x, j.z) + 3.5, j.z);
        markersGroup.add(m);
      }
    }
    if (i < jobs.length) { setTimeout(chunk, 0); return; }
    btn.disabled = false;
    const nBad = bad['-1'] + bad['1'];
    if (nBad === 0) {
      toast('✅ Every spot in both hide zones is findable. Ship it.');
    } else {
      toast(`⚠️ Un-findable pockets — RED: ${bad['-1']}, BLUE: ${bad['1']}. ` +
        'Red columns mark spots the enemy can never see (the game blocks lock-ins there).', true, 6500);
    }
  }
  setTimeout(chunk, 0);
}

// ------------------------------------------------------------- undo/redo ---

const undoStack = [];
const redoStack = [];

function snapContent() {
  return JSON.stringify({
    props: level.props,
    spawns: level.spawns,
    offsets: Array.from(world.offsets, v => Math.round(v * 100) / 100),
  });
}

function snapshot() {
  undoStack.push(snapContent());
  if (undoStack.length > 30) undoStack.shift();
  redoStack.length = 0;
  updateUndoButtons();
}

function restore(json) {
  const s = JSON.parse(json);
  level.props = s.props;
  level.spawns = s.spawns;
  if (s.offsets && s.offsets.length === world.offsets.length) {
    world.offsets.set(s.offsets);
    const m = world.map;
    world.updateTerrainRegion(-m.halfWidth, -m.halfDepth, m.halfWidth, m.halfDepth);
  }
  rebuildAllProps();
  rebuildSpawnFlags();
  markDirty();
}

function undo() {
  if (!undoStack.length) return;
  redoStack.push(snapContent());
  restore(undoStack.pop());
  updateUndoButtons();
}

function redo() {
  if (!redoStack.length) return;
  undoStack.push(snapContent());
  restore(redoStack.pop());
  updateUndoButtons();
}

function updateUndoButtons() {
  document.getElementById('btn-undo').disabled = !undoStack.length;
  document.getElementById('btn-redo').disabled = !redoStack.length;
}

// -------------------------------------------------------------- persistence --

function makeThumb() {
  renderer.render(scene, camera);
  const src = renderer.domElement;
  const c = document.createElement('canvas');
  c.width = 168; c.height = 112;
  const ctx = c.getContext('2d');
  const s = Math.max(c.width / src.width, c.height / src.height);
  ctx.drawImage(src, (c.width - src.width * s) / 2, (c.height - src.height * s) / 2, src.width * s, src.height * s);
  return c.toDataURL('image/jpeg', 0.55);
}

function saveCurrent(withToast = false) {
  syncDerived();
  if (store.saveLevel(level, makeThumb())) {
    store.setCurrentId(level.id);
    if (withToast) toast('Saved “' + level.name + '” — it\'s now in the game\'s map list');
  }
}

function markDirty() {
  clearTimeout(dirtyTimer);
  dirtyTimer = setTimeout(() => saveCurrent(false), 1500);
}

function applyLevel(l) {
  level = l;
  if (!level.spawns) level.spawns = { A: [], B: [] };
  level.spawns.A = level.spawns.A || [];
  level.spawns.B = level.spawns.B || [];
  if (!level.arena) level.arena = { shape: 'rectangle', scale: 1, base: 'valley' };
  if (!level.arena.base) level.arena.base = 'valley';
  rebuildTerrain();
  rebuildAllProps();
  rebuildSpawnFlags();
  fitCamera();
  undoStack.length = 0;
  redoStack.length = 0;
  updateUndoButtons();
  syncUiFromLevel();
}

// ------------------------------------------------------------- sculpting ---

let brushMode = 'raise';
let strokeActive = false;
let flattenTarget = 0;

function brushRadius() {
  return +document.getElementById('brush-size').value * world.map.scale;
}
function brushStrength() {
  return +document.getElementById('brush-strength').value / 100;
}

// Paint the world's height-offset grid, then re-derive the touched terrain
// faces. losClear/exposure read getHeight, so gameplay math updates live.
function applyBrush(pt) {
  const m = world.map, g = world.offGrid, off = world.offsets;
  const radius = brushRadius();
  const cellW = m.halfWidth * 2 / g.cols;
  const cellD = m.halfDepth * 2 / g.rows;
  const minIx = Math.max(0, Math.floor((pt.x - radius + m.halfWidth) / cellW));
  const maxIx = Math.min(g.cols, Math.ceil((pt.x + radius + m.halfWidth) / cellW));
  const minIz = Math.max(0, Math.floor((pt.z - radius + m.halfDepth) / cellD));
  const maxIz = Math.min(g.rows, Math.ceil((pt.z + radius + m.halfDepth) / cellD));
  const c1 = g.cols + 1;
  const lim = 16 * m.scale; // keep sculpting inside sane bounds
  const k = brushStrength();
  let changed = false;

  for (let iz = minIz; iz <= maxIz; iz++) {
    for (let ix = minIx; ix <= maxIx; ix++) {
      const x = -m.halfWidth + ix * cellW;
      const z = -m.halfDepth + iz * cellD;
      const d = Math.hypot(x - pt.x, z - pt.z);
      if (d > radius) continue;
      const fall = THREE.MathUtils.smoothstep(1 - d / radius, 0, 1);
      const i = iz * c1 + ix;
      let v = off[i];
      if (brushMode === 'raise') {
        v += k * 0.5 * fall;
      } else if (brushMode === 'lower') {
        v -= k * 0.5 * fall;
      } else if (brushMode === 'flatten') {
        const target = flattenTarget - world.baseHeight(x, z);
        v += (target - v) * Math.min(1, k * 1.5) * fall;
      } else if (brushMode === 'smooth') {
        let sum = 0, n = 0;
        if (ix > 0) { sum += world.baseHeight(x - cellW, z) + off[i - 1]; n++; }
        if (ix < g.cols) { sum += world.baseHeight(x + cellW, z) + off[i + 1]; n++; }
        if (iz > 0) { sum += world.baseHeight(x, z - cellD) + off[i - c1]; n++; }
        if (iz < g.rows) { sum += world.baseHeight(x, z + cellD) + off[i + c1]; n++; }
        if (n) {
          const target = sum / n - world.baseHeight(x, z);
          v += (target - v) * Math.min(1, k * 1.5) * fall;
        }
      }
      v = clamp(v, -lim, lim);
      if (v !== off[i]) { off[i] = v; changed = true; }
    }
  }

  if (changed) {
    world.updateTerrainRegion(
      pt.x - radius - cellW, pt.z - radius - cellD,
      pt.x + radius + cellW, pt.z + radius + cellD
    );
  }
  brushRing.visible = true;
  brushRing.scale.setScalar(radius);
  brushRing.position.set(pt.x, world.getHeight(pt.x, pt.z) + 0.4, pt.z);
}

function endStroke() {
  for (const mesh of propsGroup.children) {
    mesh.position.y = world.getHeight(mesh.position.x, mesh.position.z);
  }
  for (const flag of spawnsGroup.children) {
    flag.position.y = world.getHeight(flag.position.x, flag.position.z);
  }
  syncColliders(); // standable prop tops moved with the ground
  markDirty();
}

// ----------------------------------------------------------------- tools ---

let tool = 'orbit';
let propType = null;
let selected = null;       // prop mesh or spawn flag
let dragTarget = null;

function setTool(next) {
  tool = next;
  document.querySelectorAll('#toolbar .tool').forEach(b =>
    b.classList.toggle('active', b.dataset.tool === next));
  document.getElementById('brush-controls').classList.toggle('hidden', next !== 'terrain');
  document.getElementById('prop-palette').classList.toggle('hidden', next !== 'props');
  document.getElementById('spawn-controls').classList.toggle('hidden', next !== 'spawns');
  deselect();
  brushRing.visible = false;
  strokeActive = false;
  if (next === 'orbit') {
    // One finger / left-drag orbits.
    controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
  } else if (next === 'terrain') {
    // One finger paints; two fingers still pan/zoom.
    controls.mouseButtons.LEFT = -1;
    controls.touches.ONE = -1;
  } else {
    // Props/spawns: one-finger drag PANS the map. A quick tap places or
    // selects; starting the gesture on an object drags that object.
    controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    controls.touches.ONE = THREE.TOUCH.PAN;
  }
}

function select(mesh) {
  deselect();
  selected = mesh;
  selectionBox = new THREE.BoxHelper(mesh, 0xffe066);
  scene.add(selectionBox);
  if (mesh.userData.prop) {
    const p = mesh.userData.prop;
    document.getElementById('selection-controls').classList.remove('hidden');
    document.getElementById('sel-rot').value = Math.round((((p.rot || 0) * 180 / Math.PI) % 360 + 360) % 360);
    document.getElementById('sel-scale').value = Math.round((p.scale || 1) * 100);
  } else if (mesh.userData.spawnSide) {
    document.getElementById('spawn-del').classList.remove('hidden');
  }
}

function deselect() {
  if (selectionBox) { scene.remove(selectionBox); selectionBox.dispose?.(); selectionBox = null; }
  selected = null;
  document.getElementById('selection-controls').classList.add('hidden');
  document.getElementById('spawn-del').classList.add('hidden');
}

// ---------------------------------------------------------- pointer input --

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const activePointers = new Set();

function ndcFromEvent(e) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}

function raycastTerrain(e) {
  ndcFromEvent(e);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObject(world.terrain, false);
  return hits.length ? hits[0].point : null;
}

function raycastGroup(e, group) {
  ndcFromEvent(e);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(group.children, true);
  if (!hits.length) return null;
  let obj = hits[0].object;
  while (obj.parent && obj.parent !== group) obj = obj.parent;
  return obj.parent === group ? obj : null;
}

function clampToPlayArea(x, z) {
  const m = world.map;
  if (m.shape === 'circle') {
    const r = Math.hypot(x, z), max = m.halfWidth - 2;
    if (r > max) { x = x / r * max; z = z / r * max; }
    return { x, z };
  }
  return { x: clamp(x, -m.halfWidth + 2, m.halfWidth - 2), z: clamp(z, -m.halfDepth + 2, m.halfDepth - 2) };
}

const canvas = renderer.domElement;

let downInfo = null; // start of the current single-finger gesture

canvas.addEventListener('pointerdown', (e) => {
  activePointers.add(e.pointerId);
  if (activePointers.size > 1) { // second finger: hand everything to the camera
    dragTarget = null;
    strokeActive = false;
    brushRing.visible = false;
    controls.enabled = true;
    return;
  }
  downInfo = { x: e.clientX, y: e.clientY, t: performance.now() };

  if (tool === 'terrain') {
    const pt = raycastTerrain(e);
    if (!pt) return;
    snapshot();
    strokeActive = true;
    flattenTarget = world.getHeight(pt.x, pt.z);
    canvas.setPointerCapture(e.pointerId);
    applyBrush(pt);
  } else if (tool === 'props' || tool === 'spawns') {
    const hit = raycastGroup(e, tool === 'props' ? propsGroup : spawnsGroup);
    if (hit) {
      controls.enabled = false; // this gesture drags the object, not the map
      snapshot();
      select(hit);
      dragTarget = hit;
      canvas.setPointerCapture(e.pointerId);
    }
    // No hit: the gesture pans the camera. If it ends as a quick tap,
    // pointerup places (chip active) or deselects instead.
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (activePointers.size > 1) return;
  if (tool === 'terrain' && strokeActive) {
    const pt = raycastTerrain(e);
    if (pt) applyBrush(pt);
    return;
  }
  if (!dragTarget) return;
  const pt = raycastTerrain(e);
  if (!pt) return;
  if (dragTarget.userData.prop) {
    const c = clampToPlayArea(pt.x, pt.z);
    dragTarget.position.set(c.x, world.getHeight(c.x, c.z), c.z);
  } else if (dragTarget.userData.spawnSide) {
    const c = clampSpawn(dragTarget.userData.spawnSide, pt.x, pt.z);
    dragTarget.position.set(c.x, world.getHeight(c.x, c.z), c.z);
  }
  selectionBox?.update();
});

function placePropAt(e) {
  const pt = raycastTerrain(e);
  if (!pt) return;
  snapshot();
  const c = clampToPlayArea(pt.x, pt.z);
  const p = {
    type: propType,
    x: r2(c.x), z: r2(c.z),
    rot: r3(Math.random() * Math.PI * 2),
    scale: 1,
    v: newVariantSeed(),
  };
  level.props.push(p);
  const mesh = buildPropMesh(p);
  propsGroup.add(mesh);
  syncColliders();
  select(mesh);
  markDirty();
}

function placeSpawnAt(e) {
  const pt = raycastTerrain(e);
  if (!pt || Math.abs(pt.x) < 4) { deselect(); return; }
  snapshot();
  const sideKey = pt.x < 0 ? 'A' : 'B';
  const c = clampSpawn(sideKey, pt.x, pt.z);
  const sp = { x: r2(c.x), z: r2(c.z) };
  level.spawns[sideKey].push(sp);
  const flag = buildSpawnFlag(sideKey);
  flag.userData.spawn = sp;
  flag.position.set(sp.x, world.getHeight(sp.x, sp.z), sp.z);
  spawnsGroup.add(flag);
  select(flag);
  markDirty();
}

function endPointer(e) {
  activePointers.delete(e.pointerId);
  const wasTap = downInfo && activePointers.size === 0 &&
    Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) < 8 &&
    performance.now() - downInfo.t < 500;
  downInfo = null;

  if (tool === 'terrain') {
    if (strokeActive) {
      strokeActive = false;
      brushRing.visible = false;
      endStroke();
    }
    return;
  }

  if (dragTarget) {
    controls.enabled = true;
    if (dragTarget.userData.prop) {
      const p = dragTarget.userData.prop;
      p.x = r2(dragTarget.position.x);
      p.z = r2(dragTarget.position.z);
      syncColliders();
    } else if (dragTarget.userData.spawn) {
      dragTarget.userData.spawn.x = r2(dragTarget.position.x);
      dragTarget.userData.spawn.z = r2(dragTarget.position.z);
    }
    dragTarget = null;
    markDirty();
    return;
  }
  controls.enabled = true;
  if (!wasTap) return; // it was a camera pan

  if (tool === 'props') {
    if (propType) placePropAt(e);
    else deselect();
  } else if (tool === 'spawns') {
    placeSpawnAt(e);
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// -------------------------------------------------------------------- UI ---

document.querySelectorAll('#toolbar .tool').forEach(b =>
  b.addEventListener('click', () => setTool(b.dataset.tool)));

document.querySelectorAll('.mode-chip').forEach(chip =>
  chip.addEventListener('click', () => {
    brushMode = chip.dataset.mode;
    document.querySelectorAll('.mode-chip').forEach(c =>
      c.classList.toggle('active', c === chip));
  }));

// Prop palette, grouped by combat role.
{
  const strip = document.getElementById('palette-strip');
  const groups = [
    ['Concealment', Object.keys(CATALOG).filter(t => CATALOG[t].penetrable)],
    ['Cover', Object.keys(CATALOG).filter(t => !CATALOG[t].penetrable && !CATALOG[t].decor)],
    ['Decor', Object.keys(CATALOG).filter(t => CATALOG[t].decor)],
  ];
  for (const [label, types] of groups) {
    const tag = document.createElement('span');
    tag.className = 'pal-group';
    tag.textContent = label;
    strip.appendChild(tag);
    for (const t of types) {
      const chip = document.createElement('button');
      chip.className = 'prop-chip' + (CATALOG[t].penetrable ? ' tree' : CATALOG[t].decor ? ' decor' : '');
      chip.dataset.prop = t;
      chip.textContent = CATALOG[t].label;
      chip.title = CATALOG[t].penetrable
        ? 'Blocks sightlines, NOT bullets — concealment only'
        : CATALOG[t].decor ? 'Visual only — no collision, no cover' : 'Blocks bullets & sightlines, climbable';
      chip.addEventListener('click', () => {
        propType = propType === t ? null : t;
        strip.querySelectorAll('.prop-chip').forEach(c =>
          c.classList.toggle('active', c.dataset.prop === propType));
        deselect();
      });
      strip.appendChild(chip);
    }
  }
}

// Selection sliders: snapshot once per gesture.
for (const id of ['sel-rot', 'sel-scale']) {
  const el = document.getElementById(id);
  el.addEventListener('pointerdown', () => { if (selected?.userData.prop) snapshot(); });
  el.addEventListener('input', () => {
    const p = selected?.userData.prop;
    if (!p) return;
    if (id === 'sel-rot') {
      p.rot = r3(+el.value * Math.PI / 180);
      selected.rotation.y = p.rot;
    } else {
      p.scale = +el.value / 100;
      selected.scale.setScalar(p.scale);
    }
    selectionBox?.update();
    markDirty();
  });
  el.addEventListener('change', () => { if (selected?.userData.prop) syncColliders(); });
}

document.getElementById('sel-reroll').addEventListener('click', () => {
  const p = selected?.userData.prop;
  if (!p) return;
  snapshot();
  p.v = newVariantSeed();
  const fresh = refreshPropMesh(selected);
  syncColliders();
  select(fresh);
  markDirty();
});

document.getElementById('sel-dup').addEventListener('click', () => {
  const p = selected?.userData.prop;
  if (!p) return;
  snapshot();
  const c = clampToPlayArea(p.x + 4, p.z + 4);
  const copy = { ...p, x: r2(c.x), z: r2(c.z), v: newVariantSeed() };
  level.props.push(copy);
  const mesh = buildPropMesh(copy);
  propsGroup.add(mesh);
  syncColliders();
  select(mesh);
  markDirty();
});

document.getElementById('sel-del').addEventListener('click', () => {
  const p = selected?.userData.prop;
  if (!p) return;
  snapshot();
  level.props.splice(level.props.indexOf(p), 1);
  disposeGroupDeep(selected);
  propsGroup.remove(selected);
  deselect();
  syncColliders();
  markDirty();
});

document.getElementById('spawn-del').addEventListener('click', () => {
  const s = selected?.userData.spawn;
  if (!s) return;
  snapshot();
  const sideKey = selected.userData.spawnSide;
  level.spawns[sideKey].splice(level.spawns[sideKey].indexOf(s), 1);
  disposeGroupDeep(selected);
  spawnsGroup.remove(selected);
  deselect();
  markDirty();
});

document.getElementById('btn-undo').addEventListener('click', undo);
document.getElementById('btn-redo').addEventListener('click', redo);
document.getElementById('btn-check').addEventListener('click', runExposureCheck);

document.getElementById('btn-zones').addEventListener('click', (e) => {
  zonesGroup.visible = !zonesGroup.visible;
  e.currentTarget.classList.toggle('active', zonesGroup.visible);
});

document.getElementById('map-name').addEventListener('click', () => {
  const name = prompt('Map name', level.name);
  if (name && name.trim()) {
    level.name = name.trim();
    syncUiFromLevel();
    markDirty();
  }
});

// -------- menu --------

const menu = document.getElementById('menu');
const scrim = document.getElementById('menu-scrim');
function openMenu() { renderMapList(); menu.classList.remove('hidden'); scrim.classList.remove('hidden'); }
function closeMenu() { menu.classList.add('hidden'); scrim.classList.add('hidden'); }
document.getElementById('btn-menu').addEventListener('click', openMenu);
scrim.addEventListener('click', closeMenu);

{
  const sel = document.getElementById('set-biome');
  for (const m of MAP_LIST) sel.appendChild(new Option(`${m.name} — ${m.desc}`, m.id));
}

function syncUiFromLevel() {
  document.getElementById('map-name').textContent = level.name;
  document.getElementById('set-biome').value = level.mapId;
  document.getElementById('set-seed').value = String(level.seed);
  document.getElementById('set-base').value = level.arena.base || 'valley';
  document.getElementById('set-shape').value = level.arena.shape;
  document.getElementById('set-scale').value = Math.round(level.arena.scale * 100);
  document.getElementById('set-scale-val').textContent = Math.round(level.arena.scale * 100);
}

document.getElementById('set-biome').addEventListener('change', (e) => {
  syncDerived(); // keep sculpting across the rebuild
  level.mapId = e.target.value;
  rebuildTerrain();
  markDirty();
});

document.getElementById('set-seed').addEventListener('change', (e) => {
  const v = parseInt(e.target.value, 10);
  if (!Number.isFinite(v)) { e.target.value = String(level.seed); return; }
  syncDerived();
  level.seed = v | 0;
  rebuildTerrain();
  markDirty();
});

document.getElementById('btn-roll').addEventListener('click', () => {
  syncDerived();
  level.seed = (Math.random() * 1e9) | 0;
  document.getElementById('set-seed').value = String(level.seed);
  rebuildTerrain();
  markDirty();
});

// Arena shape/size: the offset grid's dimensions change, so sculpting (and
// the undo history that captured it) resets.
function applyArena() {
  const shape = document.getElementById('set-shape').value;
  const base = document.getElementById('set-base').value;
  const scale = +document.getElementById('set-scale').value / 100;
  document.getElementById('set-scale-val').textContent = Math.round(scale * 100);
  if (shape === world.map.shape && base === world.map.base &&
      Math.abs(scale - world.map.scale) < 1e-6) return;
  const hadSculpt = world.offsets.some(v => Math.abs(v) > 0.01);
  level.arena = { shape, scale, base };
  delete level.heightOffsets;
  rebuildTerrain();
  fitCamera();
  undoStack.length = 0;
  redoStack.length = 0;
  updateUndoButtons();
  markDirty();
  toast(hadSculpt ? 'Arena updated — sculpting reset (props kept)' : 'Arena updated');
}
document.getElementById('set-shape').addEventListener('change', applyArena);
document.getElementById('set-base').addEventListener('change', applyArena);
document.getElementById('set-scale').addEventListener('change', applyArena);
document.getElementById('set-scale').addEventListener('input', (e) => {
  document.getElementById('set-scale-val').textContent = e.target.value;
});

function mirrorSide(fromKey) {
  snapshot();
  const fromSign = fromKey === 'A' ? -1 : 1;
  // Replace the target half with a mirror of the source half; props sitting
  // exactly on the center line stay put.
  const source = level.props.filter(p => Math.sign(p.x) === fromSign);
  const kept = level.props.filter(p => Math.sign(p.x) !== -fromSign);
  level.props = kept.concat(source.map(p => ({
    ...p, x: r2(-p.x), rot: r3(-(p.rot || 0)),
  })));
  const toKey = fromKey === 'A' ? 'B' : 'A';
  level.spawns[toKey] = level.spawns[fromKey].map(s => ({ x: r2(-s.x), z: s.z }));
  rebuildAllProps();
  rebuildSpawnFlags();
  markDirty();
  closeMenu();
  toast(`Mirrored ${fromKey === 'A' ? 'RED' : 'BLUE'} side onto the other half`);
}
document.getElementById('menu-mirror-ab').addEventListener('click', () => mirrorSide('A'));
document.getElementById('menu-mirror-ba').addEventListener('click', () => mirrorSide('B'));

function renderMapList() {
  const list = document.getElementById('map-list');
  list.innerHTML = '';
  for (const entry of store.loadIndex()) {
    const item = document.createElement('div');
    item.className = 'map-item' + (entry.id === level.id ? ' current' : '');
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
    del.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!confirm(`Delete “${entry.name}”? This can't be undone.`)) return;
      store.deleteLevel(entry.id);
      if (entry.id === level.id) {
        applyLevel(defaultLevel());
        saveCurrent();
      }
      renderMapList();
    });
    item.append(img, info, del);
    item.addEventListener('click', () => {
      if (entry.id === level.id) { closeMenu(); return; }
      saveCurrent();
      const loaded = store.loadLevel(entry.id);
      if (!loaded) { toast('Could not load that map', true); return; }
      applyLevel(loaded);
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

// New map: pick a template first.
const tplModal = document.getElementById('tpl-modal');
const tplScrim = document.getElementById('tpl-scrim');
function closeTplModal() {
  tplModal.classList.add('hidden');
  tplScrim.classList.add('hidden');
}
document.getElementById('menu-new').addEventListener('click', () => {
  closeMenu();
  tplModal.classList.remove('hidden');
  tplScrim.classList.remove('hidden');
});
tplScrim.addEventListener('click', closeTplModal);
document.getElementById('tpl-cancel').addEventListener('click', closeTplModal);
document.querySelectorAll('#tpl-modal .tpl').forEach(btn =>
  btn.addEventListener('click', () => {
    closeTplModal();
    saveCurrent();
    applyLevel(defaultLevel(btn.dataset.tpl));
    saveCurrent();
    renderMapList();
    toast('New map: ' + level.name + ' — rename it by tapping the title');
  }));

document.getElementById('menu-save').addEventListener('click', () => {
  saveCurrent(true);
  renderMapList();
});

// -------- files --------

document.getElementById('menu-export').addEventListener('click', () => {
  syncDerived();
  store.exportLevel(level);
  toast('Exported ' + level.name + '.json');
});

document.getElementById('menu-share').addEventListener('click', () => {
  syncDerived();
  store.shareLevel(level);
});

document.getElementById('menu-import').addEventListener('click', () =>
  document.getElementById('import-file').click());

document.getElementById('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const imported = await store.readLevelFile(file);
    saveCurrent();
    if (!imported.id || store.loadIndex().some(m => m.id === imported.id)) imported.id = uid();
    if (!imported.name) imported.name = file.name.replace(/\.json$/, '');
    applyLevel(imported);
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

document.getElementById('menu-push').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const cfg = { repo: ghRepo.value, branch: ghBranch.value, token: ghToken.value };
  saveGithubConfig(cfg);
  syncDerived();
  btn.disabled = true;
  btn.textContent = '☁ Committing…';
  try {
    const path = await pushLevelToGithub(level, cfg);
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
  if (document.visibilityState === 'hidden' && level) saveCurrent();
});

{
  const savedId = store.getCurrentId();
  const saved = savedId ? store.loadLevel(savedId) : null;
  applyLevel(saved || defaultLevel());
  if (!saved) saveCurrent();
}
setTool('orbit');

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});
