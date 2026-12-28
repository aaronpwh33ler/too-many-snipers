import { clamp, lerp, line, sstep } from '../terrain-gen.js';

export default {
  id: 'outpost', name: 'Outpost', home: 'arctic',
  note: 'A research station on a frozen sea', desc: 'Polar station above the pack ice.',
  sound: { space: [2.2, [0.4, 0.82, 1.3]], beds: { wind: 0.62 }, step: 'snow' },
  bio: {
    mist: 0.0014, puddles: 0, ice: true,
    air: { snow: 760, mist: 20 },
    clutter: [['lump', 420, [0xdcebf7, 0xc6def0, 0xeaf3fa], 0.6, 1.5], ['stone', 260, [0x5b626a, 0x6d747b]]],
    stone: [0.86, 0.95, 1.06], finish: { cover: { color: 0xd8e1eb, amount: 0.96, from: 0.42, to: 0.72 } },
    waterY: -10, water: { deep: 0x2d6f94, shallow: 0x9fd2e6, foam: 0 },
    sun: { az: 0.6, el: 0.4, color: 0xffeacb, power: 2.7 },
    hemi: { sky: 0xb4d0ee, ground: 0x9db4cc, power: 1.5 },
    sky: { top: 0x3f6fa8, mid: 0x9cc3e0, horizon: 0xf2dcd2, cloud: 0.5 },
    fog: { near: 120, far: 1100 }, exposure: 1.02,
    far: { amp: 230, trees: 0 }, snowY: 46,
    grass: { density: 0.16, base: 0x8d8468, tip: 0xd9c592, height: 0.34 },
  },
  ground: { tex: ['snow', 'snow', 'cliff', 'snow', 'concrete'], tint: [[0.92, 0.89, 0.88], [0.76, 0.8, 0.86], [1.18, 1.34, 1.5], [0.56, 0.64, 0.74], [1, 1, 1]], vary: [[0.8, 0.87, 0.98], [1.0, 0.985, 0.97]], litter: [0.8, 0.88, 1.0], low: [0.5, 0.78, 0.95, 8], patch: 0.6, rocks: [0.5, 0], grey: 0.75, cliff: [0.24, 0.4] },
  wild: 0.5,
  land: ({ n, ridge }) => ({
    height(a, x, z, side) {
      const shore = 23 + n(x * 0.3, z, 34, 2) * 4.5 + n(x, z, 9, 2) * 0.8;
      let h = lerp(-15, -6.4 + n(side * 20, z, 26, 2) * 1.5, sstep(a, shore - 2.6 - 26 * sstep(Math.abs(z), 185, 240), shore)); // the shelf ends in a wall of ice
      const s = clamp((a - 27) / 90, 0, 1.6), body = sstep(s, 0.02, 0.18);
      h += 39 * Math.pow(s, 1.16) + n(x, z, 36, 2) * 5 * body;
      const shelf = sstep(a, 50, 58) * (1 - sstep(a, 80, 92)) * sstep(n(side * 40, z, 64, 2), -0.55, -0.1); // where the station stands
      h = lerp(h, 9.6 + (a - 66) * 0.07 + n(x, z, 30, 2) * 0.7, 0.86 * shelf);
      h += (Math.pow(ridge(x * 0.45, z, 13, 2), 3) - 0.4) * 1.1 * body; // sastrugi
      h -= Math.pow(ridge(side * 60 + a * 0.35, z * 0.6, 40, 2), 9) * 4.5 * sstep(a, 84, 96); // crevasses
      return h + sstep(a, 108, 176) * (34 + 62 * Math.pow(ridge(x, z, 58, 3), 2));
    },
    road: (a, x, z, side) => Math.max(line(a, 52 + n(side * 30, z, 60, 2) * 5, 2.4), 0.8 * line(a, 88 + n(side * 12, z, 50, 2) * 8, 1.8)),
  }),
  middle({ put, riverX, rz, ra, rand, tries, at }) {
    put('ship', riverX(92) + 2, 92, { rot: 0.22, any: true });
    tries(46, () => { const z = rz(1.1); return put('icechunk', at(ra(-19, 19), z), z, { scale: ra(0.8, 1.7), wet: true, gap: 0.8 }); });
    tries(9, () => { const z = rz(1.1); return Math.abs(z - 92) > 34 && put('serac', at(ra(-16, 16), z), z, { scale: ra(0.4, 0.8), wet: true }); });
  },
  dress({ put, at, rz, ra, rand, satellite, tries, outcrops, scatter, infill, shore, toRiver, zMax }) {
    for (const f of [-0.5, 0.36]) { // the station: living modules, stores, everything that keeps them running
      const z = f * zMax + rz(0.08), x = at(ra(60, 70), z), o = { rot: toRiver + (rand() - 0.5) * 0.25, gap: 1, onRoad: true };
      put('station', x, z, o); put('station', at(ra(66, 76), z + 21), z + 21, o); put('radome', at(ra(74, 82), z - 16), z - 16, { gap: 1 });
      satellite(x, z, 9, 17, ['snowcat', 'container', 'radiomast', 'snowmobile', 'sled', 'sled', 'crates', 'crates', 'barrel', 'barrel', 'barrel', 'pallet', 'lamp', 'lamp', 'turbine', 'snowmobile'], { gap: 0.8 });
    }
    tries(6, () => { const z = rz(), x = at(ra(38, 100), z); if (!put('quonset', x, z, { rot: rand() < 0.6 ? toRiver : 0, gap: 1.05 })) return false; satellite(x, z, 6.5, 11, ['drift', 'sled', 'barrel', 'barrel', 'crates', 'snowwall', 'spool', 'pallet', 'snowmobile'], { gap: 0.75 }); return true; });
    tries(7, () => { // a field camp behind its wind walls
      const z = rz(), a = ra(34, 104), x = at(a, z); if (!put('scott', x, z, { gap: 1.4 })) return false; satellite(x, z, 3.4, 6.5, ['scott', 'scott', 'sled', 'crates', 'snowmobile', 'flags'], { gap: 0.8 });
      for (let i = -1; i <= 1; i++) put('snowwall', at(a - 5.5, z + i * 3.1), z + i * 3.1, { rot: Math.PI / 2 + (rand() - 0.5) * 0.2, gap: 0.4 }); return true;
    });
    scatter('igloo', 3, 36, 96, { gap: 1.2 });
    for (let z = -zMax; z < zMax; z += ra(13, 22)) { const x = at(ra(36, 106), z), k = rand(); // dumps of stores, half buried
      if (k < 0.3) { const r = rand() * 3; for (let i = 0; i < 2; i++) put('container', x, z + i * 3.6, { rot: r, gap: 0.6 }); satellite(x, z, 5, 8, ['drift', 'drift', 'barrel', 'crates'], { gap: 0.7 }); }
      else if (k < 0.65) satellite(x, z, 0, 4.5, ['barrel', 'barrel', 'barrel', 'pallet', 'crates', 'sled', 'spool', 'drift'], { gap: 0.8 });
      else { put('snowwall', x, z, { rot: 1.4, gap: 0.6 }); satellite(x, z, 2.5, 6, ['snowwall', 'icechunk', 'icechunk', 'sandbags', 'crates'], { gap: 0.75 }); } }
    for (const a of [49, 86]) for (let z = -zMax; z < zMax; z += ra(15, 24)) put('flags', at(a, z), z, { rot: Math.PI / 2 + (rand() - 0.5) * 0.4, onRoad: true, gap: 0.4 });
    outcrops(14, 32, 118, ['stones', 'stones', 'drift', 'icechunk']); outcrops(16, 26, 116, ['icechunk', 'icechunk', 'icechunk', 'drift'], 'serac');
    scatter('serac', 34, 24, 118, { size: [0.45, 1.1], gap: 0.8 }); scatter('drift', 90, 28, 114, { size: [0.7, 1.4], gap: 0.8, rot: 0.5 }); scatter('rock', 46, 28, 118, { size: [0.5, 1.3], gap: 0.75 });
    scatter('snowwall', 26, 32, 106); scatter('barrel', 22, 32, 106); scatter(['crates', 'pallet', 'sled', 'spool', 'crates'], 40, 32, 106, { gap: 0.85 }); scatter('snowmobile', 6, 34, 104); scatter('timberStack', 6, 34, 104); scatter('turbine', 3, 60, 104); scatter('sandbags', 5, 38, 98, { rot: toRiver });
    infill(4.3, 26, 112, 1.45, [['icechunk', 0.7, 1.2], ['drift', 0.5, 0.9], ['icechunk', 0.6, 1], ['stones', 0.7, 1.3], ['stones', 0.6, 1.1], ['drift', 0.4, 0.8]]);
    shore('icechunk', 40, 12, 26, [0.8, 1.6]); shore('serac', 10, 17, 27, [0.4, 0.8]);
  },
};
