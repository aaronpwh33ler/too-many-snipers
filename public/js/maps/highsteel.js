import { clamp, lerp, line, shelves, sstep } from '../terrain-gen.js';

const BENCHES = [[0, -5], [33, 0], [57, 6.6], [84, 14], [107, 21]];

export default {
  id: 'highsteel', name: 'High Steel', home: 'ironworks',
  note: 'Cranes and bare frames over a river', desc: 'Two building sites waiting for their bridge.',
  sound: { space: [1.9, [0.14, 0.27, 0.5, 0.85]], beds: { wind: 0.3, river: 0.24, city: 0.26, hum: 0.12 } },
  bio: {
    mist: 0.0013, puddles: 0.9, mud: 1,
    air: { mist: 10, dust: 40, shafts: 0 }, ferns: { per: 0, near: [], field: 0 },
    clutter: [['stone', 700, [0x9c8f7c, 0x857763, 0xb3a893]], ['scrap', 260, [0xc9a56a, 0x8f5a3a, 0x9aa0a4, 0xd9762b]]],
    stone: [1.06, 1.0, 0.92], finish: { cover: { color: 0xb59c78, amount: 0.16, from: 0.6, to: 0.95 } },
    waterY: -10, water: { deep: 0x1f4a52, shallow: 0x5f8a80, foam: 0.3 },
    sun: { az: 0.62, el: 0.72, color: 0xfff3dd, power: 3.1 },
    hemi: { sky: 0xb4d2ee, ground: 0x8a7a60, power: 1.75 },
    sky: { top: 0x2f74bd, mid: 0x86b8e0, horizon: 0xdbe7ea, cloud: 0.46 },
    fog: { near: 150, far: 1300 }, exposure: 1.18,
    far: { amp: 80, trees: 460, kind: 'towers' }, snowY: 999,
    grass: { density: 0.42, base: 0x4d5528, tip: 0xa3a058, height: 0.36 },
  },
  ground: { tex: ['dirt', 'gravel', 'cliff', 'dirt', 'concrete'], size: [5.5, 2.7, 4.6, 7], tint: [[0.86, 0.95, 1.06], [1.0, 0.94, 0.86], [1.14, 1.0, 0.84], [0.6, 0.66, 0.74], [1.08, 1.06, 1.02]], vary: [[0.84, 0.82, 0.8], [1.16, 1.1, 1.0]], litter: [0.86, 0.78, 0.68], patch: 0.42, rocks: [0.4, 0.1] },
  wild: 0,
  land: ({ n, rampMask }) => ({
    height(a, x, z, side) {
      const j = n(side * 60, z, 80, 2);
      let h = lerp(-15, -5, sstep(a, 15 + n(side * 9, z, 40, 2) * 2.5, 21));
      const stepped = shelves(a + j * 4, BENCHES, 7) + 5 + a * 0.05, graded = 30 * Math.pow(clamp((a - 20) / 86, 0, 1.2), 1.02);
      const body = sstep(a, 22, 31);
      h += lerp(stepped, graded, rampMask(side, z) * sstep(a, 24, 31)) * body;
      // Spoil heaps, wheel ruts and a pit or two between the benches.
      h += Math.max(0, n(x + side * 40, z, 19, 2) - 0.14) * 6 * body * (1 - rampMask(side, z)) + n(x, z, 7, 2) * 0.24 * body;
      h -= sstep(n(x - side * 80, z, 34, 2), 0.3, 0.42) * 2.4 * sstep(a, 40, 46) * (1 - sstep(a, 100, 108));
      return h + sstep(a, 112, 178) * (13 + 12 * n(x, z, 55, 2));
    },
    road(a, x, z, side) {
      const j = n(side * 60, z, 80, 2) * 4;
      return Math.max(line(a, 45 - j, 3), 0.9 * line(a, 71 - j, 2.4), rampMask(side, z) * sstep(a, 24, 31) * (1 - sstep(a, 98, 106)));
    },
    paved: () => 0,
  }),
  middle({ put, riverX }) { put('halfbridge', riverX(104), 104, { any: true }); },
  dress({ put, at, rz, ra, rand, pick, satellite, tries, woodland, scatter, wallRun, row, infill, shore, toRiver, zMax }) {
    const o = () => ({ rot: toRiver + (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 0.12, gap: 0.95 });
    // Two buildings on the way up per half, each in the shade of its crane.
    for (const [f, a, type] of [[-0.56, 59, 'steelframe'], [0.16, 58, 'concframe'], [0.66, 87, 'steelframe'], [-0.16, 90, 'concframe'], [0.62, 36, 'steelframe'], [-0.84, 88, 'steelframe'], [-0.2, 36, 'concframe']]) {
      const z = f * zMax + rz(0.07), x = at(a + ra(-2, 2), z); if (!put(type, x, z, o())) continue;
      if (a > 50 && (a < 80 || rand() < 0.5)) for (let i = 0; i < 8; i++) if (put('crane', at(a + ra(-4, 8), z + 14.5), z + 14.5 + rz(0.02), { rot: 0, gap: 0.9 })) break;
      satellite(x, z, 9.5, 14, ['scaffold', 'girders', 'girders', 'rebar', 'rebar', 'bricks', 'bricks', 'bricks', 'forms', 'pallet', 'barrel', 'loo', 'cones', 'crates'], { gap: 0.8 });
    }
    row(26, 40, (z) => { const a = pick([33, 60, 88, 108]), x = at(a + ra(-3, 3), z), k = rand(); // yards: offices, plant, stores
      if (k < 0.34) { if (put('cabin', x, z, { rot: toRiver })) satellite(x, z, 4.5, 8, ['loo', 'lighttower', 'pallet', 'cones', 'car', 'bricks', 'barrel', 'spool'], { gap: 0.8 }); }
      else if (k < 0.68) { if (put(pick(['dozer', 'dumper', 'mixer']), x, z)) satellite(x, z, 5, 9, ['cones', 'drains', 'bricks', 'barrier', 'barrel', 'pallet', 'rebar'], { gap: 0.8 }); }
      else { put('drains', x, z); satellite(x, z, 3.5, 7.5, ['drains', 'drains', 'girders', 'pipes', 'spool', 'sandbags', 'cones'], { gap: 0.8 }); } });
    for (const a of [45, 71]) row(24, 38, (z) => { const what = pick(['dumper', 'mixer', 'dumper', 'dozer', 'car']); for (let i = 0; i < 9; i++) { const zz = z + ra(-i, i) * 1.3; if (put(what, at(a + ra(-1.6, 1.6), zz), zz, { rot: (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 0.16, onRoad: true, gap: 0.8 })) break; } });
    for (const a of [27.5, 53, 79, 101]) for (let z = -zMax + rand() * 26; z < zMax; z += ra(26, 50)) wallRun(rand() < 0.6 ? 'mesh' : 'hoarding', a + ra(-2.5, 2.5), z, 3 + (rand() * 5 | 0), 3.35, 0.16);
    scatter('scaffold', 9, 34, 104, { rot: toRiver }); scatter('forms', 11, 34, 106, { rot: toRiver }); scatter('girders', 14, 32, 108); scatter('rebar', 15, 32, 108); scatter('bricks', 36, 30, 110); scatter('lighttower', 6, 34, 106); scatter('drains', 10, 30, 108); scatter('timberStack', 8, 34, 106); scatter('crates', 14, 30, 106); scatter('spool', 8, 32, 106); scatter('pipes', 8, 32, 106); scatter('barrier', 12, 30, 104, { rot: Math.PI / 2 }); scatter('cones', 26, 28, 108); scatter('loo', 4, 34, 106); scatter('container', 6, 34, 108); scatter('sandbags', 6, 34, 100, { rot: toRiver }); scatter('rubble', 14, 32, 108); scatter('rock', 22, 26, 114, { size: [0.5, 1.2], gap: 0.75 });
    woodland({ trees: ['cityTree', 'pine'], n: 26, lo: 34, hi: 112, thresh: 0.14, size: [0.8, 1.25], under: 0.5, patch: 22 }); woodland({ trees: ['pine'], n: 24, lo: 112, hi: 136, thresh: -0.2, size: [0.9, 1.4], under: 0.2 });
    infill(4.6, 26, 112, 1.5, [['bricks', 0.7, 0.95], ['stones', 0.8, 1.4], ['cones', 0.9, 1.1], ['pallet', 0.8, 1.1], ['stones', 0.6, 1.1], ['barrel', 0.9, 1], ['bush', 0.45, 0.8], ['stones', 0.8, 1.3], ['tires', 0.8, 1], ['rubble', 0.6, 0.9]]);
    shore('rock', 22, 14, 23); shore('drains', 4, 19, 25, [0.9, 1.1]);
  },
};
