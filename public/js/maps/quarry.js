import { clamp, lerp, line, sstep, terrace } from '../terrain-gen.js';

export default {
  id: 'quarry', name: 'Quarry', home: 'desert',
  note: 'Stone steps, a buried temple, no shade', desc: 'A desert quarry around a flooded pit.',
  sound: { space: [2.6, [0.24, 0.47, 0.8, 1.2]], beds: { wind: 0.5, river: 0.4, birds: 0.05 } },
  bio: {
    mist: 0.0009, puddles: 0, air: { dust: 60, mist: 0, shafts: 0 }, ferns: { per: 0, near: [], field: 0 },
    clutter: [['stone', 700, [0xd8bd8c, 0xc4a472, 0xe8d3a8]], ['twig', 260, [0xb39a6a, 0xd0b884]]],
    stone: [1.75, 1.45, 1.08],
    waterY: -10, water: { deep: 0x0f6a70, shallow: 0x58cfc0, foam: 0.35 },
    sun: { az: 0.5, el: 0.72, color: 0xffe9c4, power: 3.9 },
    hemi: { sky: 0xcfe0f2, ground: 0xb8976a, power: 1.75 },
    sky: { top: 0x2c76c0, mid: 0x8cc0e4, horizon: 0xf4e2c0, cloud: 0.2 },
    fog: { near: 150, far: 1300 }, exposure: 1.29,
    far: { amp: 130, trees: 700 }, snowY: 999,
    grass: { density: 0.34, base: 0x6b5f30, tip: 0xc2ab62, height: 0.32 },
  },
  ground: { tex: ['sand', 'dirt', 'cliff', 'dirt', 'concrete'], tint: [[1.06, 1.0, 0.86], [1.18, 1.1, 0.96], [2.0, 1.78, 1.42], [1.3, 1.22, 1.08], [1, 1, 1]], vary: [[0.88, 0.86, 0.82], [1.12, 1.1, 1.04]], litter: [0.92, 0.88, 0.78], patch: 0.5, rocks: [0.95, 0] },
  wild: 0.6, gen1: { base: -16, amp: 80, pw: 1.7, carve: 3, rough: 0.9, wallNoise: 0.06 },
  land: ({ n, ridge }) => ({
    height(a, x, z) {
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
    road: (a, x, z, side) => Math.max(line(a, 58 + n(side * 30, z, 60, 2) * 14, 3), line(a, 94 + n(side * 50, z, 60, 2) * 8, 2.6)),
  }),
  middle({ put, riverX }) { put('aqueduct', riverX(-70), -70, { rot: 0, any: true }); },
  dress({ put, at, rz, ra, rand, pick, satellite, tries, woodland, outcrops, scatter, wallRun, wallUp, row, ring, infill, shore, toRiver, zMax, sg }) {
    const e = rand() < 0.5 ? 1 : -1, home = () => ({ rot: toRiver + (rand() - 0.5) * 0.16, gap: 0.9 });
    // The village: mud-brick houses stepping up the old benches, roofs and all.
    const vz = e * ra(44, 58);
    for (const a of [42, 57, 73]) for (let k = -1; k <= 1; k++) {
      const z = vz + k * 15 + ra(-2, 2), x = at(a + ra(-1.6, 1.6), z); if (!put('adobe', x, z, home())) continue;
      satellite(x, z, 6, 9.5, ['jars', 'jars', pick(['canopy', 'cart']), pick(['palm', 'palm', 'agave']), 'scrub', 'crates'], { gap: 0.75 }); if (rand() < 0.7) wallRun('adobewall', a - 7, z - 5, 3, 3.05, 0.15);
    }
    { const z = vz + ra(-3, 3); if (put('well', at(49, z), z)) satellite(at(49, z), z, 3, 8, ['canopy', 'canopy', 'jars', 'jars', 'jars', 'kegs', 'palm', 'palm'], { gap: 0.7 }); }
    // What the quarry was dug for: a temple, half out of the sand.
    for (let i = 0; i < 12; i++) { const z = -e * ra(6, 34), x = at(ra(56, 78), z); if (!put('temple', x, z, { rot: toRiver, gap: 0.95 })) continue;
      satellite(x, z, 8, 15, ['obelisk', 'obelisk', 'pillar', 'pillar', 'pillar', 'pillar', 'fallen', 'fallen', 'fallen', 'stoneBlock', 'palm', 'palm', 'jars'], { gap: 0.75 });
      for (let k = 0; k < 5; k++) for (const d of [-3.4, 3.4]) if (rand() < 0.75) put(rand() < 0.7 ? 'pillar' : 'fallen', x - sg * (11 + k * 4.4), z + d, { rot: 0, gap: 0.6 }); break; }
    // The army found a use for it too.
    for (let i = 0; i < 12; i++) { const z = -e * ra(62, 92), a = ra(44, 84), x = at(a, z); if (!put('armytent', x, z, { rot: toRiver, gap: 0.95 })) continue;
      satellite(x, z, 7, 14, ['armytent', 'armytent', 'jeep', 'jeep', 'crates', 'crates', 'barrel', 'barrel', 'lamp', 'canopy', 'pallet'], { gap: 0.8 });
      for (const [da, n] of [[-12, 7], [12, 5]]) wallRun('hesco', a + da, z - 10, n, 3.3, 0.14); wallUp('hesco', z - 13, a - 9, a + 9, 3.3, 0.2); break; }
    // Working faces between them.
    for (const a of [44, 58, 74, 90, 104]) row(13, 22, (z) => {
      const x = at(a + ra(-4, 4), z), k = rand(), o = { gap: 0.85 };
      if (k < 0.3) { const rot = rand() * 0.4; for (let i = 0; i < 2 + rand() * 4; i++) put('stoneBlock', x + (i % 2) * 3.6 * sg, z + ((i / 2) | 0) * 4.2, { rot: rot + (rand() - 0.5) * 0.3, gap: 0.8 }); satellite(x, z, 4, 8, ['stones', 'agave', 'scrub'], { gap: 0.6 }); }
      else if (k < 0.42) { if (put('orePile', x, z, { ...o, scale: ra(0.9, 1.5) })) satellite(x, z, 4, 7, ['orePile', 'orePile', 'rock', 'stones', 'stones'], { gap: 0.6 }); }
      else if (k < 0.5) { if (put('digger', x, z, o)) satellite(x, z, 6, 9, ['orePile', 'barrel', 'barrel', 'tires', 'crates'], { gap: 0.8 }); }
      else if (k < 0.6) { if (put('platform', x, z, { ...o, rot: toRiver })) satellite(x, z, 3.5, 6, ['crates', 'crates', 'timberStack', 'barrel'], { gap: 0.8 }); }
      else if (k < 0.7) { if (put('adobe', x, z, { ...o, rot: toRiver + (rand() - 0.5) * 0.3 })) satellite(x, z, 6, 9, ['jars', 'canopy', 'palm', 'scrub', 'cart'], { gap: 0.75 }); }
      else if (k < 0.8) satellite(x, z, 0, 7, ['fallen', 'pillar', 'pillar', 'fallen', 'stones', 'agave'], { gap: 0.7 });
      else if (k < 0.9) { if (put('jeep', x, z)) satellite(x, z, 3, 6, ['barrel', 'crates', 'canopy', 'tires'], { gap: 0.75 }); }
      else { const rot = rand() * 3; for (let i = 0; i < 3; i++) put('timberStack', x, z + i * 4.6, { rot, gap: 0.7 }); }
    });
    row(24, 40, (z) => satellite(at(ra(24, 32), z), z, 0, 8, ['palm', 'palm', 'palm', 'palm', 'agave', 'scrub', 'rock', 'jars'], { gap: 0.6 })); // palm groves by the water
    outcrops(13, 30, 116, ['rock', 'rock', 'rock', 'scrub', 'agave', 'stones']);
    scatter('rock', 60, 18, 118, { size: [0.55, 1.6], gap: 0.75 }); scatter('scrub', 56, 24, 114, { size: [0.7, 1.2], gap: 0.7 }); scatter('prickly', 40, 26, 114, { size: [0.8, 1.3], gap: 0.8 }); scatter('agave', 50, 24, 114, { size: [0.8, 1.4], gap: 0.8 });
    scatter('palm', 30, 26, 100, { size: [0.8, 1.25], gap: 0.7 }); scatter('deadTree', 11, 24, 112, { size: [0.8, 1.3] }); scatter('obelisk', 3, 40, 108); scatter('adobewall', 12, 34, 104, { rot: toRiver });
    scatter('pole', 5, 40, 104); scatter('sandbags', 7, 34, 104, { rot: toRiver });
    woodland({ trees: ['palm', 'deadTree', 'palm'], n: 26, lo: 100, hi: 134, thresh: -0.1, size: [0.8, 1.3], under: 0.4, brush: 'scrub' });
    infill(4.7, 24, 113, 1.55, [['scrub', 0.7, 1.15], ['stones', 0.7, 1.2], ['agave', 0.8, 1.3], ['stones', 0.8, 1.5], ['prickly', 0.7, 1], ['scrub', 0.6, 1], ['stones', 0.7, 1.1]]);
    shore('rock', 22, 8, 23); shore('reeds', 30, 12, 22, [0.8, 1.4]); shore('stones', 24, 10, 24, [0.8, 1.5]);
  },
};
