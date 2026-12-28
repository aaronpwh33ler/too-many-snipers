// What a falling body can touch: the ground, the real surface of every prop near
// it, and tree trunks. Built only when someone is shot, and only around them.
import * as THREE from 'three';

const v = new THREE.Vector3(), SIZE = 18; // numbers per triangle: corner, two edges, normal, low corner, high corner
const TRUNK = 0.36; // a trunk's share of the circle the game keeps walkers out of

export class Solids {
  constructor(world) { this.world = world; this.known = new Set(); this.props = []; this.trunks = []; this.near = []; this.height = (world.getHeight || world.supportHeight); }

  /** Take in the props within reach of a point. */
  gather(x, z, reach = 2.2) {
    for (const b of this.world.blockers || []) {
      if (this.known.has(b) || (b.cx - x) ** 2 + (b.cz - z) ** 2 > (b.rad + reach) ** 2) continue;
      this.known.add(b);
      if (b.penetrable) { if (b.r) this.trunks.push({ x: b.x, z: b.z, r: b.r * TRUNK, top: b.y1 }); } else this.props.push({ b, tris: triangles(b.meshes) });
    }
  }

  /** Keep only the triangles inside a box: called once a frame, before the many small steps. */
  focus(x0, y0, z0, x1, y1, z1) {
    const near = this.near; near.length = 0;
    for (const { b, tris: t } of this.props) {
      if (b.y0 > y1 || b.y1 < y0 || Math.abs(b.cx - (x0 + x1) / 2) > b.rad + (x1 - x0) / 2 || Math.abs(b.cz - (z0 + z1) / 2) > b.rad + (z1 - z0) / 2) continue;
      for (let i = 0; i < t.length; i += SIZE) if (t[i + 12] <= x1 && t[i + 15] >= x0 && t[i + 13] <= y1 && t[i + 16] >= y0 && t[i + 14] <= z1 && t[i + 17] >= z0) near.push(t, i);
    }
  }
  /** Of those, the ones this ball could reach before the next frame. */
  shortlist(ball, x, y, z, reach) {
    const near = this.near, list = ball.list; list.length = 0;
    for (let k = 0; k < near.length; k += 2) { const t = near[k], i = near[k + 1]; if (t[i + 12] <= x + reach && t[i + 15] >= x - reach && t[i + 13] <= y + reach && t[i + 16] >= y - reach && t[i + 14] <= z + reach && t[i + 17] >= z - reach) list.push(t, i); }
  }

  /** The ground under a ball, as a plane. Remembered until it has moved a little. */
  ground(ball, x, z) {
    if ((x - ball.gx) ** 2 + (z - ball.gz) ** 2 > 0.0016) {
      const H = this.height, e = 0.14, w = this.world;
      ball.gx = x; ball.gz = z; ball.gy = H.call(w, x, z, 1e4);
      ball.sx = (H.call(w, x + e, z, 1e4) - H.call(w, x - e, z, 1e4)) / (2 * e); ball.sz = (H.call(w, x, z + e, 1e4) - H.call(w, x, z - e, 1e4)) / (2 * e);
    }
    return ball.gy + ball.sx * (x - ball.gx) + ball.sz * (z - ball.gz);
  }
}

function triangles(meshes) {
  let n = 0; for (const m of meshes) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 | 0;
  const out = new Float32Array(n * SIZE); let o = 0;
  for (const m of meshes) {
    const { index, attributes: { position: p } } = m.geometry, P = new Float32Array(p.count * 3), flip = m.matrixWorld.determinant() < 0, count = index ? index.count : p.count;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
    for (let i = 0; i + 2 < count; i += 3) {
      const a = (index ? index.getX(i) : i) * 3, b = (index ? index.getX(i + (flip ? 2 : 1)) : i + (flip ? 2 : 1)) * 3, c = (index ? index.getX(i + (flip ? 1 : 2)) : i + (flip ? 1 : 2)) * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, L = Math.hypot(nx, ny, nz); if (L < 1e-9) continue;
      out.set([P[a], P[a + 1], P[a + 2], ux, uy, uz, wx, wy, wz, nx / L, ny / L, nz / L], o);
      for (let k = 0; k < 3; k++) { out[o + 12 + k] = Math.min(P[a + k], P[b + k], P[c + k]); out[o + 15 + k] = Math.max(P[a + k], P[b + k], P[c + k]); }
      o += SIZE;
    }
  }
  return out.subarray(0, o);
}

// Nearest point of one edge, kept if it beats the last.
let best = 0, qx = 0, qy = 0, qz = 0;
function edge(px, py, pz, dx, dy, dz) {
  const s = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz))), x = px - dx * s, y = py - dy * s, z = pz - dz * s, d = x * x + y * y + z * z;
  if (d < best) { best = d; qx = x; qy = y; qz = z; }
}
/** Ball against triangle. Fills `hit` with the way out and how deep it is, or returns false. */
export function meet(t, i, x, y, z, r, hit) {
  const px = x - t[i], py = y - t[i + 1], pz = z - t[i + 2], nx = t[i + 9], ny = t[i + 10], nz = t[i + 11], off = px * nx + py * ny + pz * nz;
  if (off >= r || off < -0.12) return false;
  const ux = t[i + 3], uy = t[i + 4], uz = t[i + 5], wx = t[i + 6], wy = t[i + 7], wz = t[i + 8];
  const uu = ux * ux + uy * uy + uz * uz, uw = ux * wx + uy * wy + uz * wz, ww = wx * wx + wy * wy + wz * wz, pu = px * ux + py * uy + pz * uz, pw = px * wx + py * wy + pz * wz;
  const D = uu * ww - uw * uw || 1e-12; let a = (ww * pu - uw * pw) / D, b = (uu * pw - uw * pu) / D;
  if (a >= 0 && b >= 0 && a + b <= 1) { hit.x = nx; hit.y = ny; hit.z = nz; hit.deep = r - off; hit.behind = off < 0; return true; } // over the face
  if (off <= 0) return false;
  best = Infinity; // beyond an edge: the nearest point on the outline
  edge(px, py, pz, ux, uy, uz); edge(px, py, pz, wx, wy, wz); edge(px - ux, py - uy, pz - uz, wx - ux, wy - uy, wz - uz);
  if (best >= r * r) return false;
  const d = Math.sqrt(best) || 1e-6; hit.x = qx / d; hit.y = qy / d; hit.z = qz / d; hit.deep = r - d; hit.behind = false; return true;
}
