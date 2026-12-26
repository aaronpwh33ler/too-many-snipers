// Landform synthesis. Pure functions of (seed, biome): no meshes, no props.
//
// Coordinates here are "stock units" (full-size arena). x is across the valley,
// z runs along it, and `a` is the distance from the meandering river, so every
// biome is described as a profile that climbs away from the water.
//
// Two generations live side by side:
//   gen 1: the original smooth half-pipe. Kept because saved editor maps were
//          sculpted on top of it and would shift under their props otherwise.
//   gen 2: per-biome landforms (gullied canyon, graded industrial yards,
//          terraced town, cut quarry benches).

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (v, lo, hi) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

export const BIOMES = {
  canyon: {
    mist: 0.0013, puddles: 0.9, mud: 1,
    air: { shafts: 46, mist: 26, leaves: 90, ferns: 2 }, // light shafts by trees, river mist, falling leaves, ferns per tree
    stone: [1, 0.98, 0.94],
    waterY: -13, water: { deep: 0x174a5c, shallow: 0x4fa3a0, foam: 0.9 },
    sun: { az: 0.62, el: 0.62, color: 0xffe2b8, power: 3.3 },
    hemi: { sky: 0xbcd6f5, ground: 0x6b6a45, power: 1.7 },
    sky: { top: 0x2f6fb8, mid: 0x8fbfe6, horizon: 0xdfe6e4, cloud: 0.5 },
    fog: { near: 170, far: 1500 }, exposure: 1.32,
    far: { amp: 250, trees: 1400 }, snowY: 74,
    grass: { density: 1, base: 0x35521f, tip: 0x8fa84a, height: 0.34 },
  },
  quarry: {
    mist: 0.0011, puddles: 0.0,
    stone: [1.75, 1.45, 1.08],
    waterY: -10, water: { deep: 0x0f6a70, shallow: 0x58cfc0, foam: 0.35 },
    sun: { az: 0.5, el: 0.55, color: 0xffd8a0, power: 3.5 },
    hemi: { sky: 0xd8d6cf, ground: 0x8a6a42, power: 1.5 },
    sky: { top: 0x4f86b4, mid: 0xb9cdd2, horizon: 0xf0dcbc, cloud: 0.28 },
    fog: { near: 150, far: 1300 }, exposure: 1.29,
    far: { amp: 130, trees: 700 }, snowY: 999,
    grass: { density: 0.34, base: 0x6b5f30, tip: 0xc2ab62, height: 0.32 },
  },
  foundry: {
    mist: 0.0019, puddles: 0.55,
    stone: [1.1, 1.02, 0.92],
    waterY: -10.5, water: { deep: 0x23352f, shallow: 0x58705a, foam: 0.2 },
    sun: { az: 0.75, el: 0.42, color: 0xffc58e, power: 3.2 },
    hemi: { sky: 0xb4c0cc, ground: 0x5f574c, power: 1.8 },
    sky: { top: 0x55748f, mid: 0xb3bcc0, horizon: 0xecd2b0, cloud: 0.72 },
    fog: { near: 110, far: 1050 }, exposure: 1.35,
    far: { amp: 75, trees: 650 }, snowY: 999,
    grass: { density: 0.4, base: 0x47502a, tip: 0x9a9550, height: 0.36 },
  },
  rooftops: {
    mist: 0.0010, puddles: 0.3,
    stone: [1.15, 1.08, 0.98],
    waterY: -9, water: { deep: 0x2c4a55, shallow: 0x7f9d9c, foam: 0.3 },
    sun: { az: 0.55, el: 0.58, color: 0xffe0b4, power: 3.2 },
    hemi: { sky: 0xc4d6ea, ground: 0x7d7360, power: 1.7 },
    sky: { top: 0x3a78b8, mid: 0xa4c8e2, horizon: 0xf3e2c8, cloud: 0.42 },
    fog: { near: 150, far: 1300 }, exposure: 1.32,
    far: { amp: 105, trees: 900 }, snowY: 999,
    grass: { density: 0.6, base: 0x3c5522, tip: 0x93a64c, height: 0.28 },
  },
};

// Stepped ground: `flat` of each step is level (with a slight fall toward the
// river so benches drain and stay readable from below), the rest is the riser.
function terrace(h, step, flat, tilt) {
  const k = Math.floor(h / step), f = h / step - k;
  return step * (k + f * tilt + (1 - tilt) * sstep(f, flat, 1));
}

// Graded profile: list of [a, height] shelves joined by embankments.
function shelves(a, list, bank) {
  let h = list[0][1];
  for (let i = 1; i < list.length; i++) h += (list[i][1] - list[i - 1][1]) * sstep(a, list[i][0] - bank, list[i][0]);
  return h;
}

const YARDS = [[0, -5.4], [35, 1.6], [62, 10], [89, 19.5]];
const STREETS = [[0, -4.4], [33, 1], [54, 8], [75, 15.5], [96, 23.5]];

export function makeLandform(rand, fbm, mapId, gen, cfg1) {
  // Fixed number of draws so later consumers of `rand` stay aligned.
  const ph = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
  const ox = 20 + rand() * 60, oz = 20 + rand() * 60;
  const ramps = { '-1': [], 1: [] };
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) ramps[side].push(-92 + i * 92 + (rand() - 0.5) * 34);

  const wild = mapId === 'canyon' ? 1 : mapId === 'quarry' ? 0.6 : 0;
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

  // --- gen 2 profiles ---
  const profile = {
    canyon(a, x, z, side) {
      const w = 9.5 + n(x * 0.2, z, 45, 2) * 2.5;
      let h = lerp(-17.5, -10.6, sstep(a, w - 8, w + 3));
      h += 3.2 * sstep(a, w + 2, 30);
      const s = clamp((a - 25) / 88, 0, 1.6);
      const body = sstep(s, 0.02, 0.22) * (1 - sstep(s, 1.0, 1.3));
      h += 54 * Math.pow(s, 1.22);
      // Spurs and gullies running down the fall line.
      const warp = n(x, z, 60, 2) * 16;
      const gully = Math.pow(ridge(side * 40 + a * 0.16, z + warp, 30, 2), 3);
      h -= gully * 6.5 * body;
      h += n(x, z, 34, 3) * 4.2 * body;
      // Rock strata: harder bands stand proud as broken ledges.
      const band = sstep(n(x + 90, z, 48, 2), -0.35, 0.25);
      h = lerp(h, terrace(h + 40, 9.5, 0.55, 0.42) - 40, 0.72 * band * sstep(s, 0.05, 0.2));
      h += n(x, z, 9, 2) * 0.55 * sstep(a, 12, 24);
      const rim = sstep(a, 112, 158);
      return h + rim * (34 + 26 * ridge(x, z, 70, 3)) * (0.8 + 0.4 * n(x, z, 22, 2));
    },
    quarry(a, x, z) {
      const shore = 17 + n(x * 0.2, z, 60, 2) * 7;
      let h = lerp(-16, -8.6, sstep(a, shore - 15, shore + 3));
      const wander = n(x, z, 52, 3) * 9 + n(x, z, 17, 2) * 2;
      const s = clamp((a - 27 + wander * sstep(a, 26, 45)) / 86, 0, 1.4);
      const raw = 52 * Math.pow(s, 1.08);
      const cut = terrace(raw, 8.6, 0.66, 0.14);
      h += lerp(raw, cut, 0.94) + 1.4 * sstep(a, shore + 2, 30);
      h += n(x, z, 11, 2) * 0.5 * sstep(a, 20, 30);
      return h + sstep(a, 114, 150) * (22 + 14 * ridge(x, z, 60, 3));
    },
    foundry(a, x, z, side) {
      const j = n(side * 60, z, 70, 2);
      let h = lerp(-15, -5.4, sstep(a, 10, 11.6)); // cut canal wall
      const stepped = shelves(a + j * 3.5, YARDS, 7) + 5.4 + a * 0.028;
      const graded = 26.5 * Math.pow(clamp((a - 22) / 78, 0, 1.2), 1.02);
      h += lerp(stepped, graded, rampMask(side, z) * sstep(a, 22, 28)) * sstep(a, 14, 22);
      h += j * 1.2 * sstep(a, 30, 50) + n(x, z, 13, 2) * 0.35 * sstep(a, 16, 24);
      return h + sstep(a, 110, 165) * (24 + 16 * n(x, z, 60, 3));
    },
    rooftops(a, x, z, side) {
      const j = n(side * 60, z, 85, 2);
      let h = lerp(-13.5, -4.4, sstep(a, 9, 11.5)); // storm channel
      const stepped = shelves(a + j * 3, STREETS, 6) + 4.4 + a * 0.03;
      const graded = 31 * Math.pow(clamp((a - 20) / 80, 0, 1.2), 1.02);
      h += lerp(stepped, graded, rampMask(side, z) * sstep(a, 20, 26)) * sstep(a, 14, 21);
      h += j * 1.4 * sstep(a, 30, 50) + n(x, z, 13, 2) * 0.3 * sstep(a, 16, 24);
      return h + sstep(a, 110, 170) * (34 + 20 * ridge(x, z, 80, 3));
    },
  }[mapId];

  // --- gen 1 (original formula) ---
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
    const h = profile(a, x, z, x < riverX(z) ? -1 : 1);
    const end = sstep(Math.abs(z), 185, 300) * sstep(a, 16, 80);
    return h + end * (30 + 22 * ridge(x, z, 75, 3));
  }

  // Mountain ranges past the arena, so the horizon is land and not a wall.
  // `out` is 0 at the arena edge and grows with distance beyond it.
  const farAmp = BIOMES[mapId].far.amp;
  function farRange(x, z, out) {
    if (out <= 0) return 0;
    const m = Math.pow(ridge(x + 300, z, 330, 4), 2.2) * 1.5 + ridge(x, z + 200, 120, 3) * 0.22;
    return farAmp * m * sstep(out, 0, 520) + 10 * sstep(out, 0, 90) * (1 + n(x, z, 45, 2));
  }

  // Roads and hardstanding as 0..1 masks; the terrain shader paints them and
  // the scatterer keeps props off them.
  function road(x, z) {
    if (gen < 2) return 0;
    const rx = riverX(z), side = x < rx ? -1 : 1, a = Math.abs(x - rx);
    const line = (at, w) => 1 - sstep(Math.abs(a - at), w, w + 1.6);
    const j = n(side * 60, z, 70, 2);
    switch (mapId) {
      case 'canyon': return Math.max(line(66 + n(side * 30, z, 38, 2) * 15, 1.4), 0.8 * line(22 + n(side * 9, z, 30, 2) * 3, 0.9));
      case 'quarry': return Math.max(line(58 + n(side * 30, z, 60, 2) * 14, 3), line(94 + n(side * 50, z, 60, 2) * 8, 2.6));
      case 'foundry': return Math.max(line(26, 3.2), line(68 - j * 3.5, 3), rampMask(side, z) * sstep(a, 22, 27) * (1 - sstep(a, 100, 106)));
      default: return Math.max(line(26, 3), line(60 - j * 3, 2.9), line(81 - j * 3, 2.9), line(102 - j * 3, 2.6),
        rampMask(side, z) * sstep(a, 20, 25) * (1 - sstep(a, 100, 106)));
    }
  }
  function paved(x, z) {
    if (gen < 2) return 0;
    const rx = riverX(z), a = Math.abs(x - rx);
    if (mapId === 'foundry') return sstep(a, 9, 10) * (1 - sstep(a, 104, 112)) * sstep(n(x, z, 26, 2), -0.38, -0.05);
    if (mapId === 'rooftops') return Math.max(1 - sstep(a, 17, 20), 0.95 * sstep(n(x + 50, z, 20, 2), 0.0, 0.25) * (1 - sstep(a, 108, 114)));
    return 0;
  }

  return { height, farRange, road, paved, riverX, ramps, noise: n };
}
