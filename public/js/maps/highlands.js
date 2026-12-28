import { clamp, lerp, line, sstep, terrace } from '../terrain-gen.js';

export default {
  id: 'highlands', name: 'Highlands', home: 'ghillie',
  note: 'Heather, drystone and a cold loch', desc: 'Moorland crofts either side of a loch.',
  sound: { space: [3, [0.36, 0.7, 1.15, 1.6]], beds: { wind: 0.42, river: 0.3, birds: 0.14, forest: 0.12 } },
  bio: {
    mist: 0.0020, puddles: 0.7, mud: 1,
    air: { mist: 34, leaves: 26, shafts: 0 }, ferns: { per: 1, near: ['birch', 'rowan', 'pine'], field: 2600, tint: [1.35, 0.8, 0.45] },
    clutter: [['stone', 620, [0x8b8a83, 0x74736c, 0xa19d92]], ['twig', 240, [0x6d5a48, 0x857462]], ['leaf', 420, [0xd9a441, 0xc7742f, 0xb8a24a]]],
    stone: [1.0, 1.02, 1.03],
    waterY: -10.2, water: { deep: 0x16303f, shallow: 0x476f78, foam: 0.35 },
    sun: { az: 0.7, el: 0.44, color: 0xfff0d0, power: 2.9 },
    hemi: { sky: 0xc2d2dc, ground: 0x6b6750, power: 2 },
    sky: { top: 0x5d7f9c, mid: 0xa9bcc6, horizon: 0xdcdfd6, cloud: 0.66 },
    fog: { near: 120, far: 1150 }, exposure: 1.32,
    far: { amp: 190, trees: 420 }, snowY: 128,
    grass: { density: 1, base: 0x3f4a22, tip: 0xa39a50, height: 0.4, alt: { color: 0x7d6076, share: 0.34 }, bud: { color: 0xc3a0c4, share: 0.14 } },
  },
  ground: { tex: ['grass', 'heath', 'cliff', 'gravel', 'gravel'], tint: [[1.16, 0.82, 0.62], [1.12, 1.06, 1.06], [1.1, 1.12, 1.12], [1.0, 0.92, 0.82], [1, 1, 1]], vary: [[0.86, 0.86, 0.8], [1.26, 1.1, 0.8]], patch: 0.62, shore: 1, litterOn: 'ground', litter: [0.7, 0.66, 0.6], grey: 0.5 },
  wild: 0.8,
  land: ({ n, ridge }) => ({
    height(a, x, z, side) {
      const shore = 23 + n(x * 0.2, z, 50, 2) * 5;
      let h = lerp(-18, -8.9, sstep(a, shore - 15, shore + 2));
      const s = clamp((a - 27) / 88, 0, 1.6), body = sstep(s, 0.02, 0.2) * (1 - sstep(s, 1, 1.3));
      h += 41 * Math.pow(s, 1.22);
      // Knolls and hollows, with crags standing out of the heather.
      h += Math.max(-0.35, n(x + side * 70, z, 27, 2)) * 9.5 * body + n(x, z, 10, 2) * 0.8 * sstep(a, 24, 34);
      const crag = sstep(n(x - 40, z, 42, 2), -0.02, 0.28);
      h = lerp(h, terrace(h + 40, 6.6, 0.6, 0.3) - 40, 0.78 * crag * sstep(s, 0.1, 0.28));
      // Burns run down to the water.
      h -= Math.pow(ridge(side * 25 + a * 0.1, z + n(x, z, 50, 2) * 14, 46, 2), 7) * 4 * body;
      // A castle's islet at one end of the loch.
      h = Math.max(h, -7.6 - Math.max(0, Math.hypot(a, (z + 108) * 0.8) - 7) * 0.85 + n(x, z, 7, 2) * 0.7);
      return h + sstep(a, 106, 196) * (30 + 34 * ridge(x, z, 70, 3));
    },
    road: (a, x, z, side) => Math.max(line(a, 48 + n(side * 30, z, 44, 2) * 13, 1.5), 0.7 * line(a, 84 + n(side * 12, z, 36, 2) * 10, 0.8)),
  }),
  middle({ put, riverX }) {
    put('keep', riverX(-108), -108, { rot: 0.6, scale: 1.25, any: true }); for (const [x, z] of [[-6, -101], [6.5, -103], [-4, -116]]) put('pine', riverX(z) + x, z, { scale: 1, any: true });
    put('stonebridge', riverX(112), 112, { rot: 0, scale: 1.32, any: true });
  },
  dress({ put, at, rz, ra, rand, around, satellite, tries, woodland, outcrops, scatter, wallRun, wallUp, ring, infill, shore, toRiver, zMax, ground }) {
    for (const f of [-0.52, 0.3]) { // crofts still lived in, with their walls and peat
      const z = f * zMax + rz(0.12), a = ra(42, 66), x = at(a, z);
      if (!put('bothy', x, z, { rot: toRiver + (rand() - 0.5) * 0.4, gap: 1.1, onRoad: true })) continue;
      satellite(x, z, 6.5, 10, ['peat', 'peat', 'shed', 'hay', 'hay', 'rowan', 'log', 'barrel'], { gap: 0.8 });
      wallRun('drystone', a - 9.5, z - 13, 9); for (const e of [-14.5, 14.5]) wallUp('drystone', z + e, a - 8, a + 12); satellite(x, z, 10, 18, ['sheep', 'sheep', 'sheep', 'sheep'], { gap: 1 });
    }
    { let best = null; for (let i = 0; i < 14; i++) { const z = rz(0.7), x = at(ra(66, 98), z), y = ground(x, z); if (!best || y > best[2]) best = [x, z, y]; } if (put('keep', best[0], best[1], { rot: toRiver, gap: 1 })) satellite(best[0], best[1], 6, 11, ['ruin', 'rock', 'rock', 'gorse', 'cairn'], { gap: 0.7 }); }
    tries(1, () => { const z = rz(0.55), x = at(ra(50, 88), z); if (!put('cairn', x, z, { gap: 6 })) return false; ring('standing', x, z, 7.2, 10, { size: [0.85, 1.25], gap: 0.6 }); return true; });
    tries(4, () => { const z = rz(), x = at(ra(38, 104), z); if (!put('croft', x, z, { rot: toRiver + (rand() - 0.5), gap: 1.05 })) return false; satellite(x, z, 6, 10, ['drystone', 'gorse', 'rock', 'rowan', 'peat'], { gap: 0.7 }); return true; });
    for (const a of [38, 61, 79, 97]) for (let z = -zMax + rand() * 30; z < zMax; z += ra(34, 60)) { const n = 5 + (rand() * 6 | 0); wallRun('drystone', a + ra(-4, 4), z, n, 3.05, 0.16); if (rand() < 0.6) wallUp('drystone', z, a, a + ra(10, 20), 3.05, 0.2); }
    outcrops(20, 32, 118, ['rock', 'rock', 'gorse', 'rock', 'gorse']);
    woodland({ trees: ['birch', 'birch', 'rowan'], n: 74, lo: 30, hi: 112, thresh: 0.05, size: [0.75, 1.15], under: 0.4, brush: 'gorse', patch: 24 });
    woodland({ trees: ['pine'], n: 36, lo: 40, hi: 116, thresh: 0.18, size: [0.8, 1.35], under: 0.3, patch: 26 });
    woodland({ trees: ['pine', 'birch'], n: 46, lo: 110, hi: 138, thresh: -0.2, size: [0.9, 1.5], under: 0.1 });
    scatter('rock', 60, 26, 118, { size: [0.5, 1.35], gap: 0.75 }); scatter('gorse', 70, 28, 112, { size: [0.7, 1.15], gap: 0.7 });
    scatter('cairn', 7, 40, 112); scatter('standing', 8, 36, 104, { size: [0.7, 1.2] }); scatter('peat', 9, 36, 100); scatter('log', 9, 30, 104); scatter('stump', 10, 34, 108); scatter('deadTree', 8, 32, 110, { size: [0.8, 1.2] }); scatter('sheep', 16, 34, 100);
    infill(5.2, 27, 112, 1.7, [['stones', 0.7, 1.1], ['stones', 0.8, 1.3], ['gorse', 0.45, 0.8], ['stones', 1, 1.5], ['stump', 0.7, 1.1]]);
    shore('rock', 26, 18, 27); shore('reeds', 34, 19, 26, [0.8, 1.5]); shore('rowboat', 4, 24, 29, [1, 1]);
    for (const f of [-0.35, 0.5]) { const z = f * zMax + rz(0.1); put('jetty', at(20.5, z), z, { rot: toRiver, wet: true, any: true }); }
  },
};
