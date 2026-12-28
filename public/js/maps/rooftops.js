import { clamp, lerp, line, shelves, sstep } from '../terrain-gen.js';

const STREETS = [[0, -4.4], [33, 1], [54, 8], [75, 15.5], [96, 23.5]];

export default {
  id: 'rooftops', name: 'Rooftops', home: 'urban',
  note: 'Climb to a roof, someone else has too', desc: 'Sunlit hill town either side of a storm channel.',
  sound: { space: [1.5, [0.12, 0.21, 0.38]], beds: { wind: 0.34, birds: 0.2, river: 0.4 } },
  bio: {
    mist: 0.0010, puddles: 0.2, ferns: { per: 3, near: ['cypress', 'gardenwall', 'cityTree', 'laundry'], field: 6 },
    stone: [1.15, 1.08, 0.98],
    waterY: -9, water: { deep: 0x2c4a55, shallow: 0x7f9d9c, foam: 0.3 },
    sun: { az: 0.55, el: 0.58, color: 0xffe0b4, power: 3.2 },
    hemi: { sky: 0xc4d6ea, ground: 0x7d7360, power: 1.7 },
    sky: { top: 0x3a78b8, mid: 0xa4c8e2, horizon: 0xf3e2c8, cloud: 0.42 },
    fog: { near: 150, far: 1300 }, exposure: 1.32,
    far: { amp: 105, trees: 900 }, snowY: 999,
    grass: { density: 0.6, base: 0x3c5522, tip: 0x93a64c, height: 0.28 },
  },
  ground: { tex: ['grass', 'dirt', 'cliff', 'asphalt', 'concrete'], tint: [[1.0, 0.9, 0.62], [0.62, 0.74, 0.8], [1.35, 1.27, 1.14], [2.4, 2.4, 2.5], [0.86, 0.83, 0.77]], patch: 0.44 },
  wild: 0, gen1: { base: -9, amp: 50, pw: 1.25, carve: 3, rough: 0.4, wallNoise: 0.05 },
  land: ({ n, ridge, rampMask }) => ({
    height(a, x, z, side) {
      const j = n(side * 60, z, 85, 2);
      let h = lerp(-13.5, -4.4, sstep(a, 9, 11.5)); // storm channel
      const stepped = shelves(a + j * 3, STREETS, 6) + 4.4 + a * 0.03;
      const graded = 31 * Math.pow(clamp((a - 20) / 80, 0, 1.2), 1.02);
      h += lerp(stepped, graded, rampMask(side, z) * sstep(a, 20, 26)) * sstep(a, 14, 21);
      h += j * 1.4 * sstep(a, 30, 50) + n(x, z, 13, 2) * 0.3 * sstep(a, 16, 24);
      return h + sstep(a, 110, 170) * (34 + 20 * ridge(x, z, 80, 3));
    },
    road(a, x, z, side) {
      const j = n(side * 60, z, 70, 2);
      return Math.max(line(a, 26, 3), line(a, 60 - j * 3, 2.9), line(a, 81 - j * 3, 2.9), line(a, 102 - j * 3, 2.6), rampMask(side, z) * sstep(a, 20, 25) * (1 - sstep(a, 100, 106)));
    },
    paved: (a, x, z) => Math.max(1 - sstep(a, 17, 20), 0.95 * sstep(n(x + 50, z, 20, 2), 0.0, 0.25) * (1 - sstep(a, 108, 114))),
  }),
  middle({ put, riverX }) { put('housebridge', riverX(58), 58, { any: true }); },
  dress({ put, at, rz, ra, rand, pick, satellite, woodland, scatter, wallRun, wallUp, row, ring, infill, toRiver, zMax, sg }) {
    const home = () => ({ rot: toRiver + (rand() - 0.5) * 0.08, gap: 0.92 });
    // The piazza: a fountain, tables round it, and the market along its edge.
    const pz = rz(0.3), px = at(43, pz);
    if (put('fountain', px, pz, { gap: 1 })) { ring('cafe', px, pz, 6, 6); for (let i = -2; i <= 2; i++) put('market', at(36, pz + i * 4.6), pz + i * 4.6, { rot: toRiver + Math.PI, gap: 0.8 }); satellite(px, pz, 4, 11, ['bench', 'bench', 'pots', 'pots', 'pots', 'scooter', 'crates', 'crates', 'barrel', 'planter'], { gap: 0.8 }); }
    // The chapel stands above it, where both sides of the water can see the clock.
    for (let i = 0; i < 9; i++) { const z = pz + ra(18, 40) * (pz > 0 ? -1 : 1), x = at(ra(66, 72), z); if (put('belltower', x, z, { rot: toRiver, gap: 0.95 })) { satellite(x, z, 8, 12, ['cypress', 'cypress', 'cypress', 'cypress', 'bench', 'pots', 'pots'], { gap: 0.8 }); break; } }
    // Rows of houses facing terraced streets; low ones in front, so the blocks
    // behind still look out over their roofs. Yards fill the gaps between them.
    for (const [a, types, step] of [[42, ['rowhouse', 'rowhouse', 'house'], 14], [69.5, ['rowhouse', 'rowhouse', 'house'], 15], [90.5, ['rowhouse', 'house', 'building'], 16], [111, ['building', 'house'], 19]])
      row(step, step + 6, (z) => {
        const x = at(a + (rand() - 0.5) * 2.5, z);
        if (rand() < 0.14) { satellite(x, z, 0, 6.5, ['cypress', 'cityTree', 'cypress', 'bench', 'bench', 'planter', 'cafe', 'cafe', 'pots', 'bougainvillea'], { gap: 0.8 }); return; } // pocket park
        if (!put(pick(types), x, z, home())) return;
        satellite(x, z, 5.8, 9.5, ['pots', 'pots', 'cane', 'bougainvillea', 'bougainvillea', pick(['crates', 'barrel', 'cafe']), pick(['scooter', 'market', 'hay'])], { gap: 0.75 });
        if (rand() < 0.6) wallRun('gardenwall', a - 6.6, z - 4.4, 3, 3.1, 0.2);
        const g = z + step * 0.5; if (rand() < 0.55) put('laundry', at(a + 1, g), g, { rot: toRiver + (rand() - 0.5) * 0.5, gap: 0.8 }); if (rand() < 0.4) wallUp('gardenwall', g, a - 4, a + 5, 3.1, 0.25);
        if (rand() < 0.5) for (const k of [-1, 1]) put('cypress', at(a - 5.4, z + k * 5.4), z + k * 5.4, { scale: ra(0.8, 1.1), gap: 0.7 });
      });
    for (const a of [26, 60, 81, 102]) row(5, 9, (z) => { // the streets
      const e = rand() < 0.5 ? -1 : 1, x = at(a + e * 2.3, z), k = rand(), y = at(a - e * 4.4, z), side = { rot: e > 0 ? Math.PI / 2 : -Math.PI / 2, gap: 0.6 };
      if (rand() < 0.24) put('car', x, z, { rot: (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 0.08, onRoad: true, gap: 0.8 }); else if (rand() < 0.3) put('scooter', x, z, { onRoad: true, gap: 0.7 });
      if (k < 0.2) put('lamp', y, z, side); else if (k < 0.36) put('cypress', y, z, { scale: ra(0.7, 1), gap: 0.7 }); else if (k < 0.52) put('planter', y, z, { rot: Math.PI / 2 }); else if (k < 0.64) put('bench', y, z, { rot: toRiver }); else if (k < 0.8) put('cafe', y, z); else if (k < 0.9) put('market', y, z, side); else satellite(y, z, 0, 2, ['scooter', 'scooter', 'pots'], { gap: 0.7 });
    });
    row(9, 15, (z) => { const k = rand(); if (k < 0.45) wallRun('gardenwall', 15.5, z, 2, 3.1, 0); else put(k < 0.65 ? 'planter' : k < 0.85 ? 'bench' : 'lamp', at(16, z), z, { rot: toRiver }); if (rand() < 0.4) satellite(at(18.5, z), z, 0, 3, ['cafe', 'pots', 'crates'], { gap: 0.8 }); }); // the promenade
    scatter('ruin', 4, 34, 108, { gap: 0.8 }); scatter('sandbags', 5, 34, 104, { rot: toRiver }); scatter('bougainvillea', 26, 28, 112, { size: [0.8, 1.3], gap: 0.7 });
    woodland({ trees: ['cityTree', 'cypress', 'cypress'], n: 60, lo: 30, hi: 112, thresh: 0.0, size: [0.8, 1.35], under: 0.4, brush: 'cane', patch: 20 });
    woodland({ trees: ['cypress', 'pine', 'cityTree'], n: 64, lo: 108, hi: 138, thresh: -0.4, size: [1, 1.6], under: 0.3 });
    scatter('rock', 12, 46, 116, { size: [0.6, 1.2] }); scatter('pole', 6, 52, 108);
    infill(5.2, 28, 112, 1.7, [['pots', 0.8, 1.2], ['cane', 0.8, 1.2], ['cane', 0.8, 1.3], ['bougainvillea', 0.7, 1.1], ['crates', 0.8, 1], ['stones', 0.6, 1], ['barrel', 1, 1], ['planter', 1, 1], ['pallet', 1, 1]]);
  },
};
