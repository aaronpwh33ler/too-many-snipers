import { clamp, lerp, line, sstep, terrace } from '../terrain-gen.js';

export default {
  id: 'canyon', name: 'Canyon', home: 'woodland',
  note: 'Pine ridges above a cold river', desc: 'Forested river gorge.',
  sound: { space: [2.8, [0.31, 0.62, 1.05, 1.5]], beds: { forest: 0.32, birds: 0.22, wind: 0.2, river: 0.6 } },
  bio: {
    mist: 0.0013, puddles: 0.9, mud: 1,
    air: { shafts: 46, mist: 26, leaves: 90 }, // light shafts by trees, river mist, falling leaves
    ferns: { per: 3, near: ['pine', 'cityTree', 'birch', 'log'], field: 11 }, // how many, at the foot of what, and in open drifts
    stone: [1, 0.98, 0.94],
    waterY: -13, water: { deep: 0x174a5c, shallow: 0x4fa3a0, foam: 0.9 },
    sun: { az: 0.62, el: 0.62, color: 0xffe2b8, power: 3.3 },
    hemi: { sky: 0xbcd6f5, ground: 0x6b6a45, power: 1.7 },
    sky: { top: 0x2f6fb8, mid: 0x8fbfe6, horizon: 0xdfe6e4, cloud: 0.5 },
    fog: { near: 170, far: 1500 }, exposure: 1.32,
    far: { amp: 250, trees: 1400 }, snowY: 74,
    grass: { density: 1, base: 0x35521f, tip: 0x8fa84a, height: 0.34 },
  },
  ground: { tex: ['grass', 'dirt', 'cliff', 'dirt', 'concrete'], tint: [[1.12, 0.98, 0.68], [0.56, 0.68, 0.78], [1.2, 1.16, 1.1], [0.82, 0.96, 1.08], [1, 1, 1]], patch: 0.3 },
  wild: 1, gen1: { base: -15, amp: 85, pw: 1.5, carve: 4, rough: 1.1, wallNoise: 0.08 },
  land: ({ n, ridge }) => ({
    height(a, x, z, side) {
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
    road: (a, x, z, side) => Math.max(line(a, 66 + n(side * 30, z, 38, 2) * 15, 1.4), 0.8 * line(a, 22 + n(side * 9, z, 30, 2) * 3, 0.9)),
  }),
  middle({ put, riverX }) { put('footbridge', riverX(-64), -64, { rot: 0, any: true }); },
  dress({ put, at, rz, ra, rand, pick, satellite, clearing, tries, woodland, outcrops, scatter, fenceRun, wallUp, ring, infill, shore, toRiver, zMax, riverX, s }) {
    for (const f of [-0.62, 0.05, 0.66]) { // homesteads
      const z = f * zMax + rz(0.1), x = at(ra(44, 90), z);
      if (!put(rand() < 0.7 ? 'house' : 'bothy', x, z, { rot: toRiver + (rand() - 0.5) * 0.5, gap: 1.1, onRoad: true })) continue;
      satellite(x, z, 7, 13, ['shed', 'timberStack', 'timberStack', 'crates', 'barrel', 'barrel', 'hay', 'hay', 'log', 'log', 'stump', 'stump', 'platform', 'canoe'], { gap: 0.75 });
      const a = Math.abs(x - riverX(z)) / s; fenceRun(a - 11, z - 12, 8); wallUp('fence', z + 13, a - 10, a + 6, 3.05, 0.25);
    }
    tries(2, () => { // fire lookouts, up where they can see both rims
      const z = rz(0.85), x = at(ra(68, 100), z); if (!put('lookout', x, z, { rot: toRiver, gap: 1.2 })) return false;
      satellite(x, z, 4.5, 10, ['log', 'timberStack', 'crates', 'barrel', 'tent', 'campfire', 'stump', 'stump'], { gap: 0.75 }); return true;
    });
    tries(4, () => { // camps: tents pitched round a fire
      const [x, z] = clearing(32, 100, 5) || []; if (!x || !put('campfire', x, z, { gap: 3.2, onRoad: true })) return false;
      ring('tent', x, z, 4.6, 3 + (rand() * 2 | 0), { gap: 0.7 }); satellite(x, z, 2.4, 7.5, ['log', 'log', 'log', 'crates', 'barrel', 'stump', pick(['canoe', 'timberStack'])], { gap: 0.7 }); return true;
    });
    outcrops(15, 30, 116, ['rock', 'rock', 'bush', 'bush', 'stones', 'stones']);
    scatter('ruin', 6, 34, 104, { gap: 0.9 }); scatter('cairn', 5, 40, 110);
    woodland({ trees: ['pine'], n: 176, lo: 28, hi: 118, thresh: -0.06, size: [0.9, 1.75], under: 0.42 });
    woodland({ trees: ['pine', 'birch', 'cityTree'], n: 60, lo: 15, hi: 74, thresh: -0.25, size: [0.7, 1.2], under: 0.5 });
    woodland({ trees: ['pine'], n: 66, lo: 110, hi: 138, thresh: -0.4, size: [1.1, 1.9], under: 0.1 });
    scatter('rock', 54, 14, 118, { size: [0.55, 1.5], gap: 0.8 }); scatter('bush', 60, 14, 112, { size: [0.7, 1.4], gap: 0.7 });
    scatter('deadTree', 14, 20, 110, { size: [0.9, 1.5], gap: 0.8 }); scatter('log', 24, 16, 108); scatter('stump', 24, 26, 106); scatter('timberStack', 7, 32, 100);
    scatter('sandbags', 6, 40, 100, { rot: toRiver });
    infill(5, 24, 113, 1.6, [['bush', 0.55, 0.95], ['stones', 0.7, 1.2], ['bush', 0.5, 0.85], ['stones', 0.8, 1.4], ['stump', 0.7, 1.1]]);
    for (const f of [-0.12, 0.44]) { const z = f * zMax + rz(0.08); put('jetty', at(12, z), z, { rot: toRiver, wet: true, any: true }); for (let k = 0; k < 3; k++) put('canoe', at(ra(16, 21), z + 6 + k * 3), z + 6 + k * 3, { rot: ra(-0.4, 0.4), gap: 0.7 }); }
    shore('rock', 30, 8, 15); shore('stones', 26, 9, 18, [0.8, 1.5]); shore('reeds', 22, 9, 14, [0.8, 1.3]);
  },
};
