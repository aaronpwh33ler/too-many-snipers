import { clamp, lerp, line, shelves, sstep } from '../terrain-gen.js';

const BLOCKS = [[0, -4], [31, 1.2], [54, 7.4], [79, 14.8], [103, 22.5]]; // each block looks over the shops below it

export default {
  id: 'neon', name: 'Neon City', home: 'nighthawk',
  note: 'Rain-wet streets that never go dark', desc: 'Downtown after midnight, split by a canal.',
  sound: { space: [1.7, [0.1, 0.19, 0.36, 0.62]], beds: { city: 0.5, river: 0.18, wind: 0.1 } },
  bio: {
    night: true, mist: 0.0016, puddles: 1.1,
    air: { mist: 16 }, finish: { wet: 0.75 },
    clutter: [['scrap', 200, [0xb8b2a4, 0x8a8f98, 0xc25a48, 0x4a6a8a]], ['stone', 110, [0x5a5f68]]],
    stone: [0.8, 0.86, 1],
    waterY: -9, water: { deep: 0x0a1424, shallow: 0x24405a, foam: 0.12 },
    sun: { az: 0.66, el: 0.62, color: 0x9fb8ff, power: 1.35 },
    hemi: { sky: 0x7088c8, ground: 0x3a3450, power: 1.45 },
    sky: { top: 0x070b1c, mid: 0x18214a, horizon: 0x4a3566, cloud: 0.42, lit: 0x5a4a78 },
    fog: { near: 120, far: 900 }, exposure: 1.35,
    far: { amp: 60, trees: 420, kind: 'towers' }, snowY: 999,
    grass: { density: 0.22, base: 0x24382a, tip: 0x4f7050, height: 0.26 },
  },
  ground: { tex: ['concrete', 'gravel', 'cliff', 'asphalt', 'concrete'], tint: [[0.44, 0.46, 0.52], [0.46, 0.48, 0.56], [0.56, 0.6, 0.72], [1.0, 1.05, 1.25], [0.5, 0.52, 0.58]], vary: [[0.84, 0.88, 0.96], [1.12, 1.08, 1.04]], litter: [0.6, 0.62, 0.68], patch: 0.3, rocks: [0.35, 0], grey: 0.7, wet: 0.9, lane: '.78,.74,.55' },
  wild: 0,
  land: ({ n, rampMask }) => ({
    height(a, x, z, side) {
      const j = n(side * 60, z, 85, 2);
      let h = lerp(-13.5, -4, sstep(a, 9 - 7 * sstep(Math.abs(z), 185, 240), 10.6)); // canal wall
      const stepped = shelves(a + j * 2.5, BLOCKS, 4.6) + 4 + a * 0.05, graded = 32.5 * Math.pow(clamp((a - 20) / 82, 0, 1.2), 1.02);
      h += lerp(stepped, graded, rampMask(side, z) * sstep(a, 20, 26)) * sstep(a, 14, 21);
      h += j * 1.1 * sstep(a, 30, 50);
      return h + sstep(a, 114, 170) * (12 + 8 * n(x, z, 60, 2));
    },
    road(a, x, z, side) {
      const j = n(side * 60, z, 85, 2);
      return Math.max(line(a, 24.5, 2.9), line(a, 60 - j * 2.5, 2.9), line(a, 85 - j * 2.5, 2.9), rampMask(side, z) * sstep(a, 20, 25) * (1 - sstep(a, 100, 106)));
    },
    lane(a, x, z, side) { const j = n(side * 60, z, 85, 2); let best = 99; for (const m of [24.5, 60 - j * 2.5, 85 - j * 2.5]) if (Math.abs(a - m) < Math.abs(best)) best = a - m; return best; },
    paved: (a) => 0.9 * (1 - sstep(a, 118, 128)),
  }),
  middle({ put, riverX }) { put('viaduct', riverX(-112), -112, { any: true }); },
  dress({ put, at, ra, rand, pick, satellite, scatter, woodland, row, infill, toRiver, zMax, sg }) {
    // Low shops along the water, towers behind them, each row looking over the last.
    for (const [a, types, step] of [[42, ['shop', 'shop', 'shop', 'kiosk'], 13], [70.5, ['shop', 'shop', 'highrise', 'shop'], 17], [94, ['shop', 'highrise', 'kiosk', 'shop'], 19], [118, ['highrise'], 16]])
      row(step, step + 6, (z) => {
        const k = rand(), x = at(a + ra(-1.2, 1.2), z);
        if (k < 0.16 && a < 110) { satellite(x, z, 0, 6, ['stall', 'cityTree', 'cityTree', 'bench', 'bench', 'planter', 'vending', 'citylamp', 'planter', 'lanterns'], { gap: 0.8 }); return; } // night market
        if (k < 0.27 && a < 110) { if (put('billboard', x, z, { rot: toRiver })) satellite(x, z, 3.5, 7, ['dumpster', 'crates', 'rubbish', 'acunit', 'pallet', 'car'], { gap: 0.75 }); return; }
        if (!put(pick(types), x, z, { rot: toRiver, gap: 0.9 })) return;
        satellite(x, z, 6, 9, ['dumpster', 'rubbish', 'vending', 'acunit', rand() < 0.5 ? 'crates' : 'barrel', 'rubbish', rand() < 0.5 ? 'planter' : 'pallet'], { gap: 0.72 });
      });
    for (const a of [24.5, 60, 85]) { // kerbside
      row(17, 21, (z) => { for (const e of [-1, 1]) put('citylamp', at(a + e * 4.4, z + e * 5), z + e * 5, { rot: 0, gap: 0.5 }); });
      row(7, 13, (z) => { const e = rand() < 0.5 ? -1 : 1, x = at(a + e * 2.2, z), y = at(a - e * 4.8, z), face = e > 0 ? toRiver + Math.PI : toRiver, k = rand();
        if (rand() < 0.4) put('car', x, z, { rot: (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 0.06, onRoad: true, gap: 0.8 });
        if (k < 0.16) put('vending', y, z, { rot: toRiver }); else if (k < 0.28) put('busstop', y, z, { rot: face }); else if (k < 0.42) put('bench', y, z, { rot: face }); else if (k < 0.6) put('planter', y, z, { rot: Math.PI / 2 }); else if (k < 0.72) put('cityTree', y, z, { scale: ra(0.8, 1.1), gap: 0.7 }); else if (k < 0.84) put('bollard', y, z, { rot: Math.PI / 2 }); else put('rubbish', y, z); });
      row(52, 74, (z) => put('traffic', at(a + 4.4, z), z, { rot: toRiver, gap: 0.6 }));
    }
    row(60, 90, (z) => put('metro', at(33, z), z, { rot: toRiver, gap: 0.9 })); row(38, 60, (z) => put('stall', at(ra(31, 35), z), z, { rot: toRiver })); row(34, 60, (z) => put('kiosk', at(pick([52, 78]), z), z, { rot: toRiver, gap: 0.8 }));
    row(6, 10, (z) => put(pick(['bollard', 'planter', 'bench', 'bollard', 'barrier']), at(15.5, z), z, { rot: Math.PI / 2 }));
    scatter('lanterns', 7, 34, 104, { rot: Math.PI / 2 }); scatter('car', 8, 34, 106); scatter('dumpster', 12, 34, 110); scatter('barrier', 12, 32, 106, { rot: Math.PI / 2 });
    woodland({ trees: ['cityTree'], n: 30, lo: 30, hi: 110, thresh: 0.02, size: [0.75, 1.2], under: 0.3, patch: 18 });
    infill(5, 28, 112, 1.7, [['rubbish', 0.8, 1.15], ['crates', 0.7, 0.9], ['planter', 1, 1], ['pallet', 0.9, 1.1], ['acunit', 0.8, 1], ['barrel', 1, 1], ['bush', 0.45, 0.7], ['tires', 0.9, 1], ['bollard', 1, 1]]);
  },
};
