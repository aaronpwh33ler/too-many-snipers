// Map dressing: turns a landform into a place. Output is a plain list of
// level-file props ({ type, x, z, rot, scale, v }), so stock maps, authored
// maps and the editor's "auto-dress" button all share one build path.
//
// Each map's recipe is the `dress` function in its own file (maps/). Both
// halves run the same recipe with different dice: equal amounts of cover,
// never a mirror image. `middle`, if a map has one, dresses the valley floor
// between the players once.

import { CATALOG } from './props-catalog.js';
import { mulberry32 } from './rng.js';

const R = (v) => Math.round(v * 100) / 100;

// Nobody stacks bricks on a bank: made things want near-level ground under all of
// them, unless the ground gets levelled for them (see levelGround in world.js).
export const levelled = (e) => !!(e.box || e.open || e.pad) && !e.align && !e.afloat && e.foot >= 2.5;
export const steepest = (e) => e.slope ?? (e.afloat ? 99 : e.penetrable ? 1.5 : e.mesh ? 0.95 : levelled(e) ? 0.7 : 0.27);
/** How far the ground runs downhill under a prop's own footprint, as rise over run. */
export function lean(ground, e, x, z, rot, k) {
  const [hx, hz] = (e.pad || [e.foot * 0.7, e.foot * 0.7]).map((v) => Math.max(0.6, v * k)), c = Math.cos(rot), n = Math.sin(rot);
  return Math.hypot((ground(x + c * hx, z - n * hx) - ground(x - c * hx, z + n * hx)) / (2 * hx), (ground(x + n * hz, z + c * hz) - ground(x - n * hz, z - c * hz)) / (2 * hz));
}

/** How far something reaches from its middle. */
export const reach = (e) => Math.max(e.foot, ...(e.pad || [0]));
/** How far a corner or the middle of something would hang in the air, in metres, lying on the slope as well as it can (or upright). */
export function uneven(ground, e, x, z, rot, k) {
  const [hx, hz] = (e.pad || [e.foot * 0.7, e.foot * 0.7]).map((v) => Math.max(0.6, v * k)), c = Math.cos(rot), n = Math.sin(rot), h = (a, b) => ground(x + c * a + n * b, z - n * a + c * b);
  const F = h(0, hz), B = h(0, -hz), R = h(hx, 0), L = h(-hx, 0), up = !e.align, mid = up ? h(0, 0) : (F + B + R + L) / 4; let gap = mid - h(0, 0);
  for (const i of [-1, 1]) for (const j of [-1, 1]) gap = Math.max(gap, mid + (up ? 0 : i * (R - L) / 2 + j * (F - B) / 2) - h(i * hx, j * hz));
  return gap;
}

export function generateProps({ rand, land, def, map, ground, steep, density = 1 }) {
  const s = map.scale, props = [], cells = new Map(), CELL = 12;
  const key = (i, j) => i * 4096 + j;
  const area = s * s * (map.halfDepth / (205 * s)); // smaller arenas get proportionally fewer props
  const zMax = map.halfDepth * 0.8;
  const count = (n) => Math.max(1, Math.round(n * area));
  const riverX = (z) => (map.base === 'flat' ? 0 : land.riverX(z / s) * s);
  const inside = (x, z) => (map.shape === 'circle' ? Math.hypot(x, z) < map.halfWidth * 0.93 : Math.abs(x) < map.halfWidth * 0.93 && Math.abs(z) < map.halfDepth * 0.95);
  const road = (x, z) => (map.base === 'flat' ? 0 : land.road(x / s, z / s));
  const ra = (lo, hi) => lo + rand() * (hi - lo);
  const pick = (list) => list[(rand() * list.length) | 0];

  function blocked(x, z, r) {
    const i0 = Math.floor((x - r - 9) / CELL), i1 = Math.floor((x + r + 9) / CELL), j0 = Math.floor((z - r - 9) / CELL), j1 = Math.floor((z + r + 9) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const o of cells.get(key(i + 64, j + 64)) || []) {
      const d = r + o.r; if ((o.x - x) ** 2 + (o.z - z) ** 2 < d * d) return true;
    }
    return false;
  }
  // Place one prop unless it would overlap, block a road, or sit in the river.
  function put(type, x, z, { rot = rand() * 6.2832, scale = 1, gap = 1, onRoad = false, wet = false, any = false, kind = null } = {}) {
    const e = CATALOG[type], r = e.foot * scale; let v = (rand() * 4294967296) >>> 0;
    if (kind) while (((mulberry32(v)() * kind[1]) | 0) !== kind[0]) v = (v + 0x9e3779b9) >>> 0; // [i, n]: the i-th of the prop's n variants
    if (!any) {
      if (!inside(x, z) || (!onRoad && road(x, z) > 0.35)) return false;
      const most = steepest(e); if (steep(x, z) > Math.max(most, 0.3) || (most < 0.6 && lean(ground, e, x, z, rot, scale) > most) || (e.align && reach(e) >= 1.5 && uneven(ground, e, x, z, rot, scale) > 0.3)) return false;
      if (!wet && ground(x, z) < map.waterY + 1.1 * s) return false;
      if (gap > 0 && blocked(x, z, r * gap)) return false;
    }
    const k = key(Math.floor(x / CELL) + 64, Math.floor(z / CELL) + 64);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push({ x, z, r: r * Math.min(gap || 1, 1) });
    props.push({ type, x: R(x), z: R(z), rot: Math.round(rot * 1000) / 1000, scale: R(scale), v });
    return true;
  }

  function kit(sg) {
    const at = (a, z) => riverX(z) + sg * a * s;            // stock-unit distance from the river
    const rz = (f = 1) => (rand() * 2 - 1) * zMax * f;
    const N = (x, z, sc) => land.noise(x / s + sg * 90, z / s, sc, 2);
    const toRiver = sg > 0 ? -Math.PI / 2 : Math.PI / 2;     // local +z faces the water
    const around = (x, z, lo, hi) => { const an = rand() * 6.2832, d = ra(lo, hi); return [x + Math.cos(an) * d, z + Math.sin(an) * d]; };
    // Deals 0..n-1 in a shuffled order, over and over: no two of a kind side by side.
    const deck = (n) => { let left = []; return () => { if (!left.length) left = Array.from({ length: n }, (_, i) => i); return [left.splice((rand() * left.length) | 0, 1)[0], n]; }; };
    const satellite = (x, z, lo, hi, list, opt) => { for (const t of list) for (let k = 0; k < 4; k++) if (put(t, ...around(x, z, lo, hi), opt)) break; };
    const tries = (n, fn) => { const want = count(n); let got = 0; for (let i = 0; i < want * 7 && got < want; i++) if (fn()) got++; return got; };

    // The levellest free spot for something `r` metres across, out of a few dozen looked at.
    function clearing(lo, hi, r) {
      let best = null, least = 0.34;
      for (let k = 0; k < 40; k++) { const z = rz(), x = at(ra(lo, hi), z), worst = Math.max(...[[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].map(([i, j]) => steep(x + i, z + j))); if (worst < least && !blocked(x, z, r)) { least = worst; best = [x, z]; } }
      return best;
    }

    // Noise-driven woodland: trees gather into stands with ragged, bushy edges.
    function woodland({ trees, n, lo, hi, thresh, size = [0.85, 1.5], under = 0.35, brush = 'bush', patch = 30 }) {
      return tries(n, () => {
        const a = ra(lo, hi), z = rz(), x = at(a, z), f = N(x, z, patch);
        if (f < thresh || steep(x, z) > 1.5) return false;
        if (!put(pick(trees), x, z, { scale: ra(...size), gap: 0.62 })) return false;
        if (rand() < under) put(brush, ...around(x, z, 2, 4.2), { scale: ra(0.7, 1.25), gap: 0.6 });
        return true;
      });
    }
    function outcrops(n, lo, hi, extra = ['rock', 'rock', 'bush', 'bush'], type = 'outcrop') {
      tries(n, () => { const a = ra(lo, hi), z = rz(), x = at(a, z); if (!put(type, x, z, { scale: ra(0.65, 1.05), gap: 0.9 })) return false; satellite(x, z, 4.5, 8.5, extra, { gap: 0.55 }); return true; });
    }
    const scatter = (type, n, lo, hi, opt = {}) => tries(n, () => { const z = rz(), x = at(ra(lo, hi), z); return put(Array.isArray(type) ? pick(type) : type, x, z, { ...opt, scale: opt.size ? ra(...opt.size) : 1 }); });
    // A fence or wall following the contour, with the odd gap.
    function wallRun(type, a, z0, n, len = 3.05, holes = 0.12) { for (let i = 0; i < n; i++) { const z = z0 + i * len; if (rand() < holes) continue; const x = at(a, z), x2 = at(a, z + 1); put(type, x, z, { rot: Math.PI / 2 + Math.atan2(x2 - x, 1), gap: 0 }); } }
    const fenceRun = (a, z0, n) => wallRun('fence', a, z0, n);
    // The same, straight up the slope.
    function wallUp(type, z, a0, a1, len = 3.05, holes = 0.12) { for (let a = a0; a < a1; a += len / s) { if (rand() < holes) continue; put(type, at(a, z), z, { rot: 0, gap: 0 }); } }
    // Something every `lo` to `hi` metres along the valley.
    function row(lo, hi, fn) { for (let z = -zMax + rand() * lo; z < zMax; z += ra(lo, hi)) fn(z); }
    function ring(type, x, z, r, n, opt = {}) { const a0 = rand() * 6.2832; for (let i = 0; i < n; i++) { const a = a0 + i / n * 6.2832; put(type, x + Math.cos(a) * r, z + Math.sin(a) * r, { rot: Math.PI / 2 - a, ...opt, scale: opt.size ? ra(...opt.size) : 1 }); } }
    // Walk the hillside on a loose grid and put something low wherever the ground
    // is still bare for `room` metres around. Entries: [type, smallest, largest].
    function infill(step, lo, hi, room, list) {
      for (let a = lo; a < hi; a += step) for (let z = -zMax; z < zMax; z += step) {
        const zz = z + ra(-0.42, 0.42) * step, x = at(a + ra(-0.42, 0.42) * step, zz); if (blocked(x, zz, room)) continue;
        for (let k = 0; k < 4; k++) { const [t, s0, s1] = pick(list); if (put(t, x, zz, { scale: ra(s0, s1), gap: 0.8 })) break; } // on a bank, crates give way to stones and scrub
      }
    }
    // Stones along the waterline.
    const shore = (type, n, lo, hi, size = [0.5, 1.2]) => tries(n, () => { const z = rz(1.15), x = at(ra(lo, hi), z); return put(type, x, z, { scale: ra(...size), wet: true, gap: 0.7 }); });
    return { put, at, rz, ra, rand, pick, N, around, deck, satellite, clearing, tries, count, woodland, outcrops, scatter, wallRun, wallUp, fenceRun, row, ring, infill, shore, toRiver, zMax, riverX, s, sg, ground, steep, blocked };
  }
  if (def.middle && map.base !== 'flat') def.middle(kit(1));
  def.dress(kit(-1));
  def.dress(kit(1));
  // Lighter layouts thin the small stuff and keep every landmark.
  return density < 1 ? props.filter((p) => CATALOG[p.type].foot > 2.5 || rand() < density) : props;
}
