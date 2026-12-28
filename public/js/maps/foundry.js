import { clamp, lerp, line, shelves, sstep } from '../terrain-gen.js';

const YARDS = [[0, -5.4], [35, 1.6], [62, 10], [89, 19.5]], SIDINGS = [50.5, 77.5];
const bed = (a) => Math.max(line(a, SIDINGS[0], 2.4), line(a, SIDINGS[1], 2.4)); // rails lie level and straight
const wave = (a) => lerp(3.5, 1.3, sstep(a, 38, 46)); // how far the yards' edges wander

export default {
  id: 'foundry', name: 'Foundry', home: 'overcast',
  note: 'Rust, rain and trains going nowhere', desc: 'Storm over the freight yards and the old furnace.',
  sound: { space: [1.8, [0.16, 0.33, 0.6]], beds: { rain: 0.34, wind: 0.3, river: 0.2, hum: 0.07 } },
  bio: {
    mist: 0.0024, puddles: 0.9, air: { rain: 620, mist: 14, shafts: 0, leaves: 0 }, finish: { wet: 0.55 }, ferns: { per: 1, near: ['container', 'warehouse', 'boxcar', 'fence', 'tank'], field: 4 },
    stone: [1.0, 1.0, 0.96],
    waterY: -10.5, water: { deep: 0x1d2d2b, shallow: 0x4c6259, foam: 0.25 },
    sun: { az: 0.75, el: 0.7, color: 0xe6efec, power: 1.5 },
    hemi: { sky: 0xb8c8cc, ground: 0x62645a, power: 2.5 },
    sky: { top: 0x55656f, mid: 0x93a1a6, horizon: 0xb9c4c0, cloud: 0.95 },
    fog: { near: 90, far: 900 }, exposure: 1.35,
    far: { amp: 75, trees: 650 }, snowY: 999,
    grass: { density: 0.55, base: 0x3a4a28, tip: 0x8f9a55, height: 0.38 },
  },
  ground: { tex: ['grass', 'gravel', 'cliff', 'asphalt', 'concrete'], tint: [[0.95, 0.8, 0.62], [0.92, 0.88, 0.8], [1.25, 1.17, 1.06], [2.0, 2.05, 2.1], [0.66, 0.67, 0.66]], patch: 0.7, wet: 0.5 },
  wild: 0, gen1: { base: -10, amp: 54, pw: 1.3, carve: 3.5, rough: 0.45, wallNoise: 0.04 },
  land: ({ n, rampMask }) => ({
    height(a, x, z, side) {
      const j = n(side * 60, z, 70, 2);
      let h = lerp(-15, -5.4, sstep(a, 10, 11.6)); // cut canal wall
      const stepped = shelves(a + j * wave(a), YARDS, 7) + 5.4 + a * 0.06;
      const graded = 29 * Math.pow(clamp((a - 22) / 78, 0, 1.2), 1.02);
      h += lerp(stepped, graded, rampMask(side, z) * sstep(a, 22, 28)) * sstep(a, 14, 22);
      h += j * lerp(1.2, 0.5, bed(a)) * sstep(a, 30, 42) + n(x, z, 13, 2) * 0.35 * sstep(a, 16, 24) * (1 - bed(a));
      return h + sstep(a, 110, 165) * (24 + 16 * n(x, z, 60, 3));
    },
    road(a, x, z, side) {
      const j = n(side * 60, z, 70, 2);
      return Math.max(line(a, 26, 3.2), line(a, 68 - j * 1.3, 3), rampMask(side, z) * sstep(a, 22, 27) * (1 - sstep(a, 100, 106)));
    },
    paved: (a, x, z) => sstep(a, 9, 10) * (1 - sstep(a, 104, 112)) * sstep(n(x, z, 26, 2), -0.38, -0.05),
  }),
  middle({ put, riverX }) { put('pipebridge', riverX(-88), -88, { rot: 0, any: true }); put('barge', riverX(34), 34, { rot: Math.PI / 2 + 0.05, any: true }); },
  dress({ put, at, rz, ra, rand, pick, satellite, tries, woodland, scatter, fenceRun, wallRun, wallUp, row, infill, toRiver, zMax, sg }) {
    // Tall things stand at the back of each yard, low ones at the front, so the
    // yards stay full without shutting out the view across the canal.
    for (const a of SIDINGS) for (let z = -zMax - 4; z < zMax;) { // two sidings, trains where the engine left them
      const n = rand() < (a < 60 ? 0.6 : 0.42) ? 2 + (rand() * 3 | 0) : 0, t = pick(['boxcar', 'hopper', 'tankcar', 'hopper']), len = t === 'boxcar' ? 10.5 : t === 'hopper' ? 9.1 : 9.9;
      for (let i = 0; i < n; i++) { z += len / 2; if (rand() < 0.94) put(t, at(a, z), z, { rot: Math.PI / 2, onRoad: true, gap: 0.6 }); z += len / 2; } for (let i = 0, k = 1 + (rand() * 3 | 0); i < k; i++) { put('railtrack', at(a, z + 3), z + 3, { rot: Math.PI / 2, onRoad: true, gap: 0 }); z += 6.1; }
    }
    { const z = rz(0.4); // the furnace, with its coal and its stoves
      for (let i = 0; i < 14; i++) { const zz = z + ra(-14, 14), x = at(ra(97, 104), zz); if (!put('furnace', x, zz, { rot: toRiver, gap: 0.95 })) continue; satellite(x, zz, 8, 17, ['silos', 'conveyor', 'coal', 'coal', 'coal', 'slag', 'slag', 'coils', 'coils', 'billets', 'transformer', 'pipes', 'lamp', 'barrel'], { gap: 0.8 }); break; } }
    tries(2, () => { const z = rz(0.9), x = at(ra(41, 45), z); return put('signalbox', x, z, { rot: toRiver, gap: 0.9 }) && (satellite(x, z, 5, 9, ['lamp', 'coal', 'barrel', 'crates', 'billets', 'cane'], { gap: 0.75 }), true); });
    tries(3, () => { const a = pick([20, 45, 74]), z = rz(0.9), x = at(a, z); if (!put('gantry', x, z, { rot: a < 30 ? toRiver : toRiver + (rand() < 0.5 ? 0 : Math.PI / 2), gap: 0.9, onRoad: true })) return false; for (let k = 0; k < 7; k++) put(pick(['coils', 'billets', 'coils', 'crates', 'pallet']), x + ra(-4, 4), z + ra(-4, 4), { rot: rand() < 0.5 ? 0 : Math.PI / 2, gap: 0 }); return true; });
    for (const a of [64.5, 91]) wallRun('piperack', a, -zMax + rand() * 40, 7 + (rand() * 5 | 0), 9.2, 0.1); // pipes along the edge of the upper yards
    for (const [a, w] of [[42, 12], [72.5, 9], [100, 16]]) row(17, 24, (z) => {
      const x = at(a + ra(-2, 2), z), k = rand(), o = { gap: 0.86 };
      if (k < 0.26) { // container block: parallel rows with alleys between
        const along = rand() < 0.5, rows = 2 + ((rand() * 2) | 0);
        for (let i = 0; i < rows; i++) for (let j = 0; j < 2; j++) if (rand() > 0.16) put('container', x + sg * (along ? (i - 1) * 3.9 : (j - 0.5) * 7), z + (along ? (j - 0.5) * 7.2 : (i - 1) * 3.9), { rot: (along ? Math.PI / 2 : 0) + (rand() < 0.15 ? (rand() - 0.5) * 0.35 : 0), gap: 0.5 });
        satellite(x, z, 5, 11, ['crates', 'pallet', 'barrel', 'barrel', 'tires', 'billets'], { gap: 0.8 });
      } else if (k < 0.42) { if (put('warehouse', x, z, { ...o, rot: toRiver })) satellite(x, z, 8, 12, ['pallet', 'pallet', 'crates', 'crates', 'barrel', 'spool', 'car', 'lamp', 'coils', 'transformer'], { gap: 0.75 }); }
      else if (k < 0.54) { for (const [dx, dz] of [[-3.6, -3.6], [3.6, -3.6], [0, 3.4]]) put('tank', x + dx, z + dz, { gap: 0.9 }); satellite(x, z, 7, 10, ['pipes', 'pipes', 'barrel', 'barrel', 'barrier', 'billets'], { gap: 0.8 }); }
      else if (k < 0.62) { if (put('smokestack', x, z, o)) satellite(x, z, 4, 8, ['shed', 'pipes', 'crates', 'pipes', 'coal'], { gap: 0.85 }); }
      else if (k < 0.72) { if (put('conveyor', x, z, { ...o, rot: Math.PI / 2 + (rand() < 0.5 ? 0 : Math.PI) })) satellite(x, z, 6, 11, ['coal', 'coal', 'coal', 'slag', 'barrel', 'digger'], { gap: 0.75 }); }
      else if (k < 0.78) put('silos', x, z, { ...o, rot: Math.PI / 2 }); else if (k < 0.86) { for (let i = 0; i < 3; i++) put('transformer', x, z + (i - 1) * 4.2, { rot: toRiver, gap: 0.8 }); wallRun('fence', a - 3.4, z - 6, 4, 3.05, 0); wallUp('fence', z + 7, a - 3, a + 4, 3.05, 0.2); }
      else satellite(x, z, 0, w * 0.6, ['spool', 'spool', 'tires', 'tires', 'crates', 'crates', 'pipes', 'car', 'digger', 'coils', 'billets', 'billets', 'slag', 'pallet'], { gap: 0.8 });
    });
    for (const a of [31.5, 63, 93]) row(18, 26, (z) => { put('lamp', at(a, z), z, { rot: toRiver, gap: 0.6 }); if (rand() < 0.4) fenceRun(a + 1.5, z + 4, 4); else if (rand() < 0.5) for (let i = 0; i < 3; i++) put('barrier', at(a - 1.4, z + 4 + i * 3), z + 4 + i * 3, { rot: Math.PI / 2, gap: 0.5 }); });
    row(8, 14, (z) => satellite(at(18.5, z), z, 0, 4, pick([['crates', 'barrel', 'spool'], ['coal', 'coal', 'barrel'], ['coils', 'pallet', 'billets'], ['container', 'pallet', 'barrel'], ['slag', 'tires', 'pipes']]), { gap: 0.8 })); // the quay
    woodland({ trees: ['deadTree', 'birch', 'pine'], n: 44, lo: 30, hi: 112, thresh: -0.05, size: [0.8, 1.3], under: 0.8, patch: 22 });
    woodland({ trees: ['pine', 'birch'], n: 60, lo: 108, hi: 138, thresh: -0.4, size: [1, 1.6], under: 0.3 });
    scatter('bush', 40, 28, 112, { size: [0.6, 1.1], gap: 0.7 }); scatter('car', 8, 34, 104); scatter('barrel', 22, 16, 108); scatter('barrier', 12, 34, 104, { rot: Math.PI / 2 }); scatter('digger', 3, 36, 104);
    scatter(['coal', 'slag'], 16, 30, 108, { size: [0.6, 1.1], gap: 0.8 }); scatter('billets', 14, 30, 106, { rot: Math.PI / 2, gap: 0.8 }); scatter('coils', 12, 30, 106, { gap: 0.8 }); scatter('rock', 16, 46, 116, { size: [0.6, 1.2] }); scatter('pole', 7, 40, 106); scatter('sandbags', 5, 34, 100, { rot: toRiver });
    infill(5, 26, 112, 1.65, [['bush', 0.45, 0.8], ['stones', 0.7, 1.2], ['tires', 0.9, 1], ['barrel', 1, 1], ['pallet', 1, 1], ['coal', 0.35, 0.55], ['slag', 0.35, 0.6], ['crates', 0.8, 1], ['stones', 0.6, 1.1], ['bush', 0.5, 0.9]]);
  },
};
