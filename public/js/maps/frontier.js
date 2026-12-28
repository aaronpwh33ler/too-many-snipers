import { clamp, lerp, line, sstep, terrace } from '../terrain-gen.js';

const TOWN = 46; // metres of main street either side of the middle

export default {
  id: 'frontier', name: 'Frontier', home: 'cowboy',
  note: 'Two towns, one river, sundown', desc: 'Boom towns facing off beneath red mesas.',
  sound: { space: [2.8, [0.3, 0.58, 1.0, 1.5]], beds: { wind: 0.4, river: 0.2, crickets: 0.1 } },
  bio: {
    mist: 0.0015, puddles: 0,
    air: { dust: 90, mist: 8, shafts: 0 }, ferns: { per: 0, near: [], field: 0 },
    clutter: [['stone', 800, [0xb5754f, 0x9a5f42, 0xcf9468]], ['twig', 420, [0x9a7a55, 0xc2a070, 0x6f5540]]],
    stone: [1.8, 1.16, 0.84], finish: { cover: { color: 0xcf9a70, amount: 0.16, from: 0.55, to: 0.95 } },
    waterY: -10, water: { deep: 0x3f4a3a, shallow: 0xa88a5e, foam: 0.25 },
    sun: { az: 0.78, el: 0.36, color: 0xffc58a, power: 3.6 },
    hemi: { sky: 0xc6cde6, ground: 0xb08463, power: 2.05 },
    sky: { top: 0x3f659c, mid: 0xe0a07c, horizon: 0xffcf94, cloud: 0.52, lit: 0xffb27a },
    fog: { near: 140, far: 1300 }, exposure: 1.2,
    far: { amp: 120, trees: 0 }, snowY: 999,
    grass: { density: 0.36, base: 0x7a6430, tip: 0xdcb866, height: 0.36 },
  },
  ground: { tex: ['sand', 'dirt', 'cliff', 'dirt', 'dirt'], tint: [[1.0, 0.84, 0.69], [0.96, 0.82, 0.7], [1.86, 1.16, 0.84], [1.02, 0.92, 0.82], [1, 0.92, 0.84]], vary: [[0.86, 0.8, 0.76], [1.14, 1.08, 1.0]], litter: [0.84, 0.74, 0.62], patch: 0.5, rocks: [0.95, 0], cliff: [0.17, 0.42] },
  wild: 0.9,
  land: ({ n, ridge }) => ({
    height(a, x, z, side) {
      const bank = 22 + n(side * 20, z, 34, 2) * 5, body = sstep(a, 26, 36);
      let h = lerp(-14.5, -5.6, sstep(a, bank - 7, bank + 3)) + 34 * Math.pow(clamp((a - 26) / 88, 0, 1.5), 1.12);
      h += n(x + side * 50, z, 30, 2) * 6.5 * body + n(x, z, 9, 2) * 0.6 * body;
      const ledge = sstep(n(x - 60, z, 46, 2), -0.2, 0.15); h = lerp(h, terrace(h + 40, 6.2, 0.64, 0.16) - 40, 0.92 * ledge * body); // red steps
      h -= Math.pow(ridge(side * 40 + a * 0.12, z, 52, 2), 8) * 4.5 * body * (1 - sstep(a, 96, 110)); // dry washes
      const town = (1 - sstep(Math.abs(z + side * 8), TOWN + 4, TOWN + 22)) * sstep(a, 34, 41) * (1 - sstep(a, 73, 85));
      h = lerp(h, 3.5 + Math.max(0, a - 58) * 0.05 - Math.max(0, 41 - a) * 0.2 + n(x, z, 26, 2) * 0.1, 0.98 * town); // the street itself is level
      const mesa = sstep(n(x * 0.8, z, 64, 2), -0.16, 0.0); // flat tops, sheer sides
      return h + sstep(a, 110, 124) * (7 + 30 * mesa + 4 * n(x, z, 22, 2)) + sstep(a, 124, 190) * 16;
    },
    far(x, z, out) {
      const m = n(x + 900, z, 200, 2), top = 100 + 70 * n(x, z + 500, 420, 1);
      return sstep(out, 30, 200) * (sstep(m, 0.1, 0.19) * top + sstep(m, -0.02, 0.12) * 26 + 6 * n(x, z, 50, 2)) + 9 * sstep(out, 0, 90);
    },
    road: (a, x, z, side) => Math.max(line(a, 54, 4.2) * (1 - sstep(Math.abs(z + side * 8), TOWN + 6, TOWN + 12)), 0.95 * line(a, 54 + n(side * 30, z, 50, 2) * 10 * sstep(Math.abs(z + side * 8), TOWN, TOWN + 30), 2.2), 0.7 * line(a, 90 + n(side * 12, z, 44, 2) * 8, 1.6)),
  }),
  middle({ put, riverX }) { put('trestle', riverX(-104), -104, { any: true }); },
  dress({ put, at, rz, ra, rand, pick, around, deck, satellite, tries, woodland, outcrops, scatter, wallRun, wallUp, row, infill, shore, toRiver, zMax, sg }) {
    const mid = -sg * 8, up = toRiver + Math.PI, street = (z) => Math.abs(z - mid) < TOWN + 4, trade = deck(10);
    // Main street: the lower row looks up the hill, the upper row out over it.
    for (const [a, face, first] of [[45.6, up, 0], [63.4, toRiver, 1]]) {
      const plan = first ? ['store', 'saloon', 'store', 'store', 'store', 'store'] : ['store', 'store', 'barn', 'store', 'store', 'store']; let z = mid - TOWN + 2 + rand() * 4;
      for (const t of plan) { const w = t === 'saloon' ? 7.4 : t === 'barn' ? 6.6 : 5; z += w; if (z > mid + TOWN) break; const x = at(a + (first ? 1 : -1) * (t === 'saloon' ? 0.8 : t === 'barn' ? 1.6 : 0), z);
        if (put(t, x, z, { rot: face, gap: 0.6, kind: t === 'store' ? trade() : null })) satellite(x, z, w, w + 3, ['kegs', 'crates', 'outhouse', 'cart', 'kegs'].slice(0, 2 + (rand() * 3 | 0)), { gap: 0.7 }); z += w + ra(0.6, 2.6); }
    }
    for (const a of [49.8, 58.4]) row(6, 10, (z) => { if (street(z)) put(pick(['hitch', 'kegs', 'hitch', 'crates', 'bench', 'hay', 'cart']), at(a, z), z, { rot: Math.PI / 2 + (a > 54 ? Math.PI : 0), onRoad: true, gap: 0.62 }); });
    row(24, 34, (z) => { if (street(z)) put('wagon', at(54 + ra(-1.4, 1.4), z), z, { rot: rand() < 0.5 ? 0 : Math.PI, onRoad: true }); });
    { const e = rand() < 0.5 ? 1 : -1, z = mid + e * (TOWN + 22); // church on its rise, with the ones who lost
      for (let i = 0; i < 12; i++) { const zz = z + ra(-9, 9) + i * e * 0.8, x = at(ra(56, 78), zz); if (!put('church', x, zz, { rot: toRiver, gap: 0.95 })) continue; for (let k = 0; k < 7; k++) put('graves', x - sg * ra(-4, 9), zz + ra(6.5, 15) * (rand() < 0.5 ? 1 : -1), { rot: toRiver, gap: 0.8 }); satellite(x, zz, 8, 15, ['deadTree', 'saguaro', 'agave', 'agave', 'scrub', 'scrub'], { gap: 0.7 }); break; }
      const m = mid - e * (TOWN + 26); // and the mine that pays for it all
      for (let i = 0; i < 12; i++) { const zz = m + ra(-10, 10), x = at(ra(58, 88), zz); if (!put('headframe', x, zz, { rot: toRiver, gap: 0.95 })) continue; satellite(x, zz, 7, 14, ['minecart', 'minecart', 'orePile', 'orePile', 'timberStack', 'shed', 'cart', 'kegs', 'kegs', 'crates', 'minecart', 'log'], { gap: 0.75 }); break; } }
    tries(4, () => { const z = rz(), x = at(ra(78, 106), z); return put('adit', x, z, { rot: toRiver + (rand() - 0.5) * 0.3 }) && (satellite(x, z, 4, 8, ['minecart', 'orePile', 'timberStack', 'kegs', 'crates'], { gap: 0.7 }), true); });
    tries(2, () => { // homestead with its corral
      const z = rz(0.95), a = ra(72, 100), x = at(a, z); if (street(z) && a < 78) return false; if (!put('barn', x, z, { rot: toRiver, gap: 0.95 })) return false; satellite(x, z, 8, 14, ['windpump', 'hay', 'hay', 'hay', 'wagon', 'cart', 'outhouse', 'kegs', 'shed', 'hitch'], { gap: 0.8 }); wallRun('fence', a - 9, z - 11, 7); wallUp('fence', z + 12, a - 8, a + 8); return true;
    });
    scatter('watertower', 3, 40, 100, { gap: 1.1 }); scatter('windpump', 3, 36, 104, { gap: 1.1 }); scatter('adobe', 2, 36, 100, { rot: toRiver });
    row(30, 48, (z) => { if (street(z)) return; const x = at(ra(34, 104), z); if (put('wagon', x, z)) satellite(x, z, 3, 7, ['campfire', 'kegs', 'kegs', 'crates', 'log', 'log'], { gap: 0.8 }); });
    scatter('hoodoo', 15, 26, 116, { size: [0.7, 1.35], gap: 0.9 }); outcrops(17, 28, 118, ['rock', 'rock', 'scrub', 'agave', 'prickly']);
    scatter('saguaro', 64, 26, 118, { size: [0.7, 1.25], gap: 0.8 }); scatter('prickly', 46, 27, 114, { size: [0.8, 1.35], gap: 0.8 }); scatter('agave', 60, 26, 114, { size: [0.8, 1.5], gap: 0.8 }); scatter('deadTree', 12, 28, 112, { size: [0.8, 1.3] });
    scatter('rock', 54, 24, 118, { size: [0.5, 1.4], gap: 0.75 }); scatter('stump', 6, 34, 104); scatter('cart', 5, 34, 104); scatter('timberStack', 5, 36, 104); wallRun('fence', 34, -zMax + 12, 14, 3.05, 0.25); wallRun('fence', 97, rz(0.4), 12, 3.05, 0.2);
    woodland({ trees: ['deadTree', 'saguaro', 'saguaro'], n: 24, lo: 100, hi: 134, thresh: -0.1, size: [0.8, 1.3], under: 0.4, brush: 'scrub' });
    infill(4.7, 26, 113, 1.55, [['scrub', 0.75, 1.25], ['stones', 0.8, 1.4], ['agave', 0.9, 1.4], ['scrub', 0.7, 1.1], ['stones', 0.7, 1.2], ['prickly', 0.7, 1], ['stones', 1, 1.6], ['scrub', 0.8, 1.3]]);
    shore('rock', 26, 13, 25); shore('reeds', 22, 17, 24, [0.8, 1.4]); shore('stones', 30, 12, 24, [0.8, 1.6]);
  },
};
