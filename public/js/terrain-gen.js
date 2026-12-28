// Landform synthesis. Pure functions of (seed, map): no meshes, no props.
//
// Coordinates here are "stock units" (full-size arena). x is across the valley,
// z runs along it, and `a` is the distance from the meandering river, so every
// map (see maps/) describes its ground as a profile that climbs from the water.
//
// Two generations live side by side:
//   gen 1: the original smooth half-pipe. Kept because saved editor maps were
//          sculpted on top of it and would shift under their props otherwise.
//   gen 2: each map's own landform. Changing one would shift maps saved on it.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (v, lo, hi) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

// Stepped ground: `flat` of each step is level (with a slight fall toward the
// river so benches drain and stay readable from below), the rest is the riser.
export function terrace(h, step, flat, tilt) {
  const k = Math.floor(h / step), f = h / step - k;
  return step * (k + f * tilt + (1 - tilt) * sstep(f, flat, 1));
}

// Graded profile: list of [a, height] shelves joined by embankments.
export function shelves(a, list, bank) {
  let h = list[0][1];
  for (let i = 1; i < list.length; i++) h += (list[i][1] - list[i - 1][1]) * sstep(a, list[i][0] - bank, list[i][0]);
  return h;
}

/** A band `w` metres either side of distance `at`: roads and paths. */
export const line = (a, at, w) => 1 - sstep(Math.abs(a - at), w, w + 1.6);

export function makeLandform(rand, fbm, def, gen) {
  // Fixed number of draws so later consumers of `rand` stay aligned.
  const ph = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
  const ox = 20 + rand() * 60, oz = 20 + rand() * 60;
  const ramps = { '-1': [], 1: [] };
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) ramps[side].push(-92 + i * 92 + (rand() - 0.5) * 34);

  const wild = def.wild || 0;
  function riverX(z) {
    const near = Math.sin(z * 0.017 + ph[0]) * 7 * wild + Math.sin(z * 0.041 + ph[1]) * 2.5 * wild;
    // Past the playable ends the valley bends away so you never see down it.
    return near + Math.sin(z * 0.0075) * (6 * wild + 120 * sstep(Math.abs(z), 150, 310));
  }
  const n = (x, z, scale, oct = 3) => fbm(x / scale + ox, z / scale + oz, oct) * 2 - 1;
  const ridge = (x, z, scale, oct = 3) => 1 - Math.abs(n(x, z, scale, oct));

  const rampMask = (side, z) => {
    let m = 0;
    for (const r of ramps[side]) m = Math.max(m, 1 - sstep(Math.abs(z - r), 4.5, 9));
    return m;
  };

  // --- gen 2: { height, road, paved, lane?, far? }, each a function of (a, x, z, side) ---
  const own = def.land({ n, ridge, rampMask });

  // --- gen 1 (original formula) ---
  const cfg1 = def.gen1 || { base: -10, amp: 54, pw: 1.3, carve: 3.5, rough: 0.6, wallNoise: 0.05 };
  function legacy(x, z) {
    const env = 10 + 110 * sstep(Math.abs(z), 145, 290);
    const axc = Math.abs(x - Math.sin(z * 0.0075) * env);
    const t = clamp((axc - 10) / 95, 0, 1);
    const wall = 1 + ((fbm(z / 130 + 7, x < 0 ? 3.1 : 9.7, 3) - 0.5) * 2) * cfg1.wallNoise;
    let h = cfg1.base + cfg1.amp * Math.pow(t, cfg1.pw) * wall;
    h += -cfg1.carve * (1 - sstep(axc, 0, 14));
    h += (fbm(x / 13 + 40, z / 13 + 40, 2) - 0.5) * cfg1.rough;
    const rimX = sstep(Math.abs(x), 114, 150) * 26;
    const endM = sstep(Math.abs(z), 195, 300) * 42 * sstep(axc, 18, 70);
    return h + Math.max(rimX, endM) * (0.72 + 0.55 * fbm(x / 42 + 3, z / 42 + 3, 3));
  }

  function height(x, z) {
    if (gen < 2) return legacy(x, z);
    const a = Math.abs(x - riverX(z));
    const h = own.height(a, x, z, x < riverX(z) ? -1 : 1);
    const end = sstep(Math.abs(z), 185, 300) * sstep(a, 16, 80);
    return h + end * (30 + 22 * ridge(x, z, 75, 3));
  }

  // Mountain ranges past the arena, so the horizon is land and not a wall.
  // `out` is 0 at the arena edge and grows with distance beyond it.
  const farAmp = def.bio.far.amp;
  function farRange(x, z, out) {
    if (out <= 0) return 0;
    if (own.far) return own.far(x, z, out);
    const m = Math.pow(ridge(x + 300, z, 330, 4), 2.2) * 1.5 + ridge(x, z + 200, 120, 3) * 0.22;
    return farAmp * m * sstep(out, 0, 520) + 10 * sstep(out, 0, 90) * (1 + n(x, z, 45, 2));
  }

  // Roads and hardstanding as 0..1 masks; the terrain shader paints them and
  // the scatterer keeps props off them.
  const mask = (fn, none = 0) => (x, z) => {
    if (gen < 2 || !fn) return none;
    const rx = riverX(z); return fn(Math.abs(x - rx), x, z, x < rx ? -1 : 1);
  };

  return { height, farRange, road: mask(own.road), paved: mask(own.paved), lane: own.lane ? mask(own.lane, 99) : null, riverX, ramps, noise: n };
}
