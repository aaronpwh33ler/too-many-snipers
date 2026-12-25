// Map dressing: turns a landform into a place. Output is a plain list of
// level-file props ({ type, x, z, rot, scale, v }), so stock maps, authored
// maps and the editor's "auto-dress" button all share one build path.
//
// Both halves run the same recipe with different dice: equal amounts of cover,
// never a mirror image.

import { CATALOG } from './props-catalog.js';


const R = (v) => Math.round(v * 100) / 100;

export function generateProps({ rand, land, mapId, map, ground, steep, density = 1 }) {
  const s = map.scale, props = [], cells = new Map(), CELL = 12;
  const key = (i, j) => i * 4096 + j;
  const area = s * s * (map.halfDepth / (205 * s)); // smaller arenas get proportionally fewer props
  const zMax = map.halfDepth * 0.8;
  const count = (n) => Math.max(1, Math.round(n * area));
  const riverX = (z) => (map.base === 'flat' ? 0 : land.riverX(z / s) * s);
  const inside = (x, z) => (map.shape === 'circle' ? Math.hypot(x, z) < map.halfWidth * 0.93 : Math.abs(x) < map.halfWidth * 0.93 && Math.abs(z) < map.halfDepth * 0.95);
  const road = (x, z) => (map.base === 'flat' ? 0 : land.road(x / s, z / s));

  function blocked(x, z, r) {
    const i0 = Math.floor((x - r - 9) / CELL), i1 = Math.floor((x + r + 9) / CELL), j0 = Math.floor((z - r - 9) / CELL), j1 = Math.floor((z + r + 9) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const o of cells.get(key(i + 64, j + 64)) || []) {
      const d = r + o.r; if ((o.x - x) ** 2 + (o.z - z) ** 2 < d * d) return true;
    }
    return false;
  }
  // Place one prop unless it would overlap, block a road, or sit in the river.
  function put(type, x, z, { rot = rand() * 6.2832, scale = 1, gap = 1, onRoad = false, wet = false } = {}) {
    const v = (rand() * 4294967296) >>> 0, r = CATALOG[type].foot * scale;
    if (!inside(x, z) || (!onRoad && road(x, z) > 0.35)) return false;
    if (steep(x, z) > (CATALOG[type].penetrable ? 1.5 : CATALOG[type].mesh ? 0.95 : 0.7)) return false;
    if (!wet && ground(x, z) < map.waterY + 1.1 * s) return false;
    if (gap > 0 && blocked(x, z, r * gap)) return false;
    const k = key(Math.floor(x / CELL) + 64, Math.floor(z / CELL) + 64);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push({ x, z, r: r * Math.min(gap || 1, 1) });
    props.push({ type, x: R(x), z: R(z), rot: Math.round(rot * 1000) / 1000, scale: R(scale), v });
    return true;
  }

  function side(sg) {
    const at = (a, z) => riverX(z) + sg * a * s;            // stock-unit distance from the river
    const rz = (f = 1) => (rand() * 2 - 1) * zMax * f;
    const ra = (lo, hi) => lo + rand() * (hi - lo);
    const N = (x, z, sc) => land.noise(x / s + sg * 90, z / s, sc, 2);
    const toRiver = sg > 0 ? -Math.PI / 2 : Math.PI / 2;     // local +z faces the water
    const around = (x, z, lo, hi) => { const an = rand() * 6.2832, d = ra(lo, hi); return [x + Math.cos(an) * d, z + Math.sin(an) * d]; };
    const satellite = (x, z, lo, hi, list, opt) => { for (const t of list) for (let k = 0; k < 4; k++) if (put(t, ...around(x, z, lo, hi), opt)) break; };
    const tries = (n, fn) => { const want = count(n); let got = 0; for (let i = 0; i < want * 7 && got < want; i++) if (fn()) got++; return got; };

    // Noise-driven woodland: trees gather into stands with ragged, bushy edges.
    function woodland({ trees, n, lo, hi, thresh, size = [0.85, 1.5], under = 0.35, patch = 30 }) {
      return tries(n, () => {
        const a = ra(lo, hi), z = rz(), x = at(a, z), f = N(x, z, patch);
        if (f < thresh || steep(x, z) > 1.5) return false;
        const t = trees[(rand() * trees.length) | 0];
        if (!put(t, x, z, { scale: ra(...size), gap: 0.62 })) return false;
        if (rand() < under) put('bush', ...around(x, z, 2, 4.2), { scale: ra(0.7, 1.25), gap: 0.6 });
        return true;
      });
    }
    function outcrops(n, lo, hi, extra = ['rock', 'rock', 'bush', 'bush']) {
      tries(n, () => { const a = ra(lo, hi), z = rz(), x = at(a, z); if (!put('outcrop', x, z, { scale: ra(0.65, 1.05), gap: 0.9 })) return false; satellite(x, z, 4.5, 8.5, extra, { gap: 0.55 }); return true; });
    }
    const scatter = (type, n, lo, hi, opt = {}) => tries(n, () => { const z = rz(), x = at(ra(lo, hi), z); return put(type, x, z, { ...opt, scale: opt.size ? ra(...opt.size) : 1 }); });
    // Fence run following the contour, with the odd gap.
    function fenceRun(a, z0, n) { for (let i = 0; i < n; i++) { const z = z0 + i * 3.05; if (rand() < 0.12) continue; const x = at(a, z), x2 = at(a, z + 1); put('fence', x, z, { rot: Math.PI / 2 + Math.atan2(x2 - x, 1), gap: 0 }); } }

    if (mapId === 'canyon') {
      for (const f of [-0.62, 0.05, 0.66]) { // homesteads and camps
        const z = f * zMax + rz(0.1), x = at(ra(44, 90), z);
        const cabin = rand() < 0.6;
        if (!put(cabin ? 'house' : 'platform', x, z, { rot: toRiver + (rand() - 0.5) * 0.5, gap: 1.1, onRoad: true })) continue;
        satellite(x, z, 7, 13, ['shed', 'timberStack', 'crates', 'barrel', 'barrel', 'hay', 'hay', 'log', 'stump', 'platform'], { gap: 0.8 });
        fenceRun(Math.abs(x - riverX(z)) / s - 11, z - 12, 8);
      }
      outcrops(11, 30, 116);
      scatter('ruin', 6, 34, 104, { gap: 0.9 });
      woodland({ trees: ['pine'], n: 150, lo: 28, hi: 118, thresh: 0.0, size: [0.9, 1.75] });
      woodland({ trees: ['pine', 'pine', 'cityTree'], n: 34, lo: 15, hi: 60, thresh: -0.25, size: [0.7, 1.2], under: 0.5 });
      woodland({ trees: ['pine'], n: 60, lo: 110, hi: 138, thresh: -0.4, size: [1.1, 1.9], under: 0.1 });
      scatter('rock', 40, 12, 118, { size: [0.6, 1.5], gap: 0.8 });
      scatter('bush', 46, 13, 112, { size: [0.7, 1.4], gap: 0.7 });
      scatter('deadTree', 12, 20, 110, { size: [0.9, 1.5], gap: 0.8 });
      scatter('log', 12, 16, 106); scatter('stump', 13, 26, 104);
      scatter('sandbags', 4, 40, 100, { rot: toRiver });
    } else if (mapId === 'quarry') {
      for (const a of [44, 58, 74, 90, 104]) for (let z = -zMax; z < zMax; z += ra(11, 19)) { // working faces
        const x = at(a + ra(-4, 4), z), k = rand(), o = { gap: 0.85 };
        if (k < 0.26) { const rot = rand() * 0.4; for (let i = 0; i < 2 + rand() * 4; i++) put('stoneBlock', x + (i % 2) * 3.6 * sg, z + ((i / 2) | 0) * 4.2, { rot: rot + (rand() - 0.5) * 0.3, gap: 0.8 }); }
        else if (k < 0.42) { if (put('orePile', x, z, { ...o, scale: ra(0.9, 1.5) })) satellite(x, z, 4, 7, ['orePile', 'orePile', 'rock'], { gap: 0.6 }); }
        else if (k < 0.53) { if (put('digger', x, z, o)) satellite(x, z, 6, 9, ['orePile', 'barrel', 'barrel', 'tires'], { gap: 0.8 }); }
        else if (k < 0.66) { if (put('platform', x, z, { ...o, rot: toRiver })) satellite(x, z, 3.5, 5.5, ['crates', 'crates', 'timberStack'], { gap: 0.8 }); }
        else if (k < 0.78) { if (put('shed', x, z, { ...o, rot: toRiver + (rand() - 0.5) })) satellite(x, z, 3.6, 7, ['barrel', 'barrel', 'spool', 'pallet', 'lamp', 'crates'], { gap: 0.8 }); }
        else if (k < 0.9) { const rot = rand() * 3; for (let i = 0; i < 3; i++) put('timberStack', x, z + i * 4.6, { rot, gap: 0.7 }); }
        else satellite(x, z, 0, 6, ['pipes', 'spool', 'spool', 'pallet', 'tires', 'barrier', 'barrier']);
      }
      outcrops(9, 30, 116, ['rock', 'rock', 'rock', 'bush']);
      scatter('rock', 56, 18, 118, { size: [0.6, 1.6], gap: 0.75 });
      woodland({ trees: ['pine'], n: 34, lo: 26, hi: 112, thresh: 0.12, size: [0.75, 1.3], under: 0.5 });
      woodland({ trees: ['pine'], n: 46, lo: 108, hi: 138, thresh: -0.3, size: [0.9, 1.5], under: 0.15 });
      scatter('bush', 40, 22, 112, { size: [0.6, 1.15], gap: 0.7 }); scatter('deadTree', 11, 24, 112, { size: [0.8, 1.3] });
      scatter('pole', 7, 40, 104); scatter('barrier', 9, 34, 100, { rot: toRiver + Math.PI / 2 });
    } else if (mapId === 'foundry') {
      for (const [a, w] of [[45, 15], [77, 13], [100, 16]]) for (let z = -zMax; z < zMax; z += ra(20, 27)) {
        const x = at(a, z), k = rand(), o = { gap: 0.86 };
        if (k < 0.4) { // container block: parallel rows with alleys between
          const along = rand() < 0.5, rows = 2 + ((rand() * 2) | 0);
          for (let i = 0; i < rows; i++) for (let j = 0; j < 2; j++) if (rand() > 0.16) put('container', x + sg * (along ? (i - 1) * 3.9 : (j - 0.5) * 7), z + (along ? (j - 0.5) * 7.2 : (i - 1) * 3.9), { rot: (along ? Math.PI / 2 : 0) + (rand() < 0.15 ? (rand() - 0.5) * 0.35 : 0), gap: 0.5 });
          satellite(x, z, 5, 11, ['crates', 'pallet', 'barrel', 'barrel'], { gap: 0.8 });
        } else if (k < 0.6) { if (put('warehouse', x, z, { ...o, rot: toRiver })) satellite(x, z, 8, 12, ['pallet', 'pallet', 'crates', 'barrel', 'spool', 'car', 'lamp', 'container'], { gap: 0.75 }); }
        else if (k < 0.74) { for (const [dx, dz] of [[-3.6, -3.6], [3.6, -3.6], [0, 3.4]]) put('tank', x + dx, z + dz, { gap: 0.9 }); satellite(x, z, 7, 10, ['pipes', 'pipes', 'barrel', 'barrel', 'barrier'], { gap: 0.8 }); }
        else if (k < 0.84) { if (put('smokestack', x, z, o)) satellite(x, z, 4, 8, ['shed', 'pipes', 'crates', 'pipes'], { gap: 0.85 }); }
        else satellite(x, z, 0, w * 0.6, ['spool', 'spool', 'tires', 'tires', 'crates', 'crates', 'pipes', 'car', 'digger', 'barrel', 'barrel', 'pallet'], { gap: 0.8 });
      }
      for (const a of [31.5, 63, 93]) for (let z = -zMax; z < zMax; z += 23) { put('lamp', at(a, z), z, { rot: toRiver, gap: 0.6 }); if (rand() < 0.4) fenceRun(a + 1.5, z + 4, 4); else if (rand() < 0.5) for (let i = 0; i < 3; i++) put('barrier', at(a - 1.4, z + 4 + i * 3), z + 4 + i * 3, { rot: Math.PI / 2, gap: 0.5 }); }
      for (let z = -zMax; z < zMax; z += ra(13, 22)) satellite(at(19, z), z, 0, 4, rand() < 0.5 ? ['crates', 'barrel', 'spool'] : ['container', 'pallet', 'barrel'], { gap: 0.8 });
      woodland({ trees: ['deadTree', 'cityTree', 'pine'], n: 36, lo: 30, hi: 112, thresh: -0.05, size: [0.8, 1.35], under: 0.8, patch: 22 });
      woodland({ trees: ['pine', 'cityTree'], n: 50, lo: 108, hi: 138, thresh: -0.4, size: [1, 1.6], under: 0.3 });
      scatter('bush', 44, 28, 112, { size: [0.6, 1.2], gap: 0.7 }); scatter('car', 7, 34, 104); scatter('barrel', 14, 16, 108); scatter('barrier', 10, 34, 104, { rot: Math.PI / 2 });
      scatter('rock', 12, 50, 116, { size: [0.6, 1.2] }); scatter('pole', 6, 58, 106);
    } else {
      // Rows of buildings facing terraced streets; low houses in front so the
      // blocks behind still look out over their roofs.
      for (const [a, types, step] of [[41, ['house', 'house', 'shed'], 15], [69.5, ['house', 'house', 'building'], 16], [90.5, ['building', 'building', 'house'], 18], [113, ['building', 'house'], 20]])
        for (let z = -zMax + rand() * 8; z < zMax; z += step + rand() * 7) {
          if (rand() < 0.13) { satellite(at(a, z), z, 0, 6, ['cityTree', 'cityTree', 'bench', 'bench', 'planter', 'bush', 'planter'], { gap: 0.8 }); continue; } // pocket park
          const x = at(a + (rand() - 0.5) * 2.5, z), t = types[(rand() * types.length) | 0];
          if (!put(t, x, z, { rot: toRiver + (rand() - 0.5) * 0.08, gap: 0.92 })) continue;
          satellite(x, z, 6.2, 9.5, ['bush', 'bush', 'cityTree', rand() < 0.5 ? 'crates' : 'barrel', rand() < 0.4 ? 'shed' : 'hay'], { gap: 0.75 });
          if (rand() < 0.55) for (let i = -1; i <= 1; i++) put('fence', x + sg * 6.8, z + i * 3.05, { rot: Math.PI / 2, gap: 0.3 });
        }
      for (const a of [26, 60, 81, 102]) for (let z = -zMax; z < zMax; z += ra(8, 15)) {
        const e = rand() < 0.5 ? -1 : 1, x = at(a + e * 2.3, z);
        if (rand() < 0.42) put('car', x, z, { rot: (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 0.08, onRoad: true, gap: 0.8 });
        const y = at(a - e * 4.6, z), k = rand(); if (k < 0.3) put('lamp', y, z, { rot: e > 0 ? Math.PI / 2 : -Math.PI / 2, gap: 0.6 }); else if (k < 0.55) put('cityTree', y, z, { scale: ra(0.8, 1.2), gap: 0.7 }); else if (k < 0.78) put('planter', y, z, { rot: Math.PI / 2 }); else put('bench', y, z, { rot: toRiver });
      }
      for (let z = -zMax; z < zMax; z += ra(8, 15)) put(rand() < 0.55 ? 'barrier' : 'planter', at(15.5, z), z, { rot: Math.PI / 2 });
      scatter('ruin', 6, 34, 108, { gap: 0.8 }); scatter('bush', 48, 30, 112, { size: [0.6, 1.2], gap: 0.7 }); scatter('sandbags', 5, 34, 104, { rot: toRiver });
      woodland({ trees: ['cityTree'], n: 48, lo: 30, hi: 112, thresh: 0.0, size: [0.8, 1.45], under: 0.4, patch: 20 });
      woodland({ trees: ['cityTree', 'pine'], n: 56, lo: 108, hi: 138, thresh: -0.4, size: [1, 1.7], under: 0.3 });
      scatter('rock', 12, 46, 116, { size: [0.6, 1.2] }); scatter('pole', 7, 52, 108); scatter('barrel', 8, 34, 104);
    }
    // Shoreline stones break up the waterline on natural banks.
    if (mapId === 'canyon' || mapId === 'quarry') tries(20, () => { const z = rz(1.15), x = at(ra(8, mapId === 'quarry' ? 22 : 14), z); return put('rock', x, z, { scale: ra(0.5, 1.2), wet: true, gap: 0.7 }); });
  }
  side(-1);
  side(1);
  // Lighter layouts thin the small stuff and keep every landmark.
  return density < 1 ? props.filter((p) => CATALOG[p.type].foot > 2.5 || rand() < density) : props;
}
