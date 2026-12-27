// Tyres that can be told apart from the race camera by shape as well as colour, and that visibly wear out.
// 軟胎 soft: fat, round, slick, red band. 硬胎 hard: slim, square, grooved, white band. 越野胎 offroad: big lugs, orange band.
import * as THREE from '/vendor/three.module.js';
import { rng, clamp, lerp } from './util.js';

export const TYRES = {
  soft: { width: 0.36, grow: 1, band: '#ff3b2f', rubber: '#332c2c' },
  hard: { width: 0.24, grow: 0.97, band: '#fbf6ea', rubber: '#3a3f46' },
  offroad: { width: 0.38, grow: 1.1, band: '#ff9d1e', rubber: '#4a3626' },
};
const PROFILE = {                       // [radius, z / half width, band?]
  soft: [[0.6, 0.86], [0.7, 0.98, 1], [0.86, 0.96, 1], [0.93, 0.8], [0.99, 0.62], [1, 0.62, 1], [1, 0.26, 1], [1, 0.26], [1, 0]],
  hard: [[0.6, 0.9], [0.68, 1, 1], [0.88, 1, 1], [0.99, 0.92], [1, 0.62], [0.93, 0.56], [0.93, 0.36], [1, 0.3, 1], [1, 0, 1]],
  offroad: [[0.6, 0.8], [0.66, 0.9, 1], [0.8, 0.9, 1], [0.86, 0.8], [0.88, 0]],
};
const SEG = 22, base = {};
const RIM = ['#8b9097', '#dfe6ee', '#ffc93a', '#ffc93a'];

// kind: 0 rubber, 1 colour band, 2 lug (rubber that wears away), 3 plaster (only on worn tyres), 4 rim ring (upgrade colour)
function make(type) {
  const p = [], n = [], k = [], ix = [], hw = TYRES[type].width / 2;
  const half = PROFILE[type], prof = [...half.map(([r, z, b]) => [r, -z * hw, b]), ...half.slice(0, -1).reverse().map(([r, z, b]) => [r, z * hw, b])];
  const vert = (x, y, z, nx, ny, nz, kind) => { p.push(x, y, z); n.push(nx, ny, nz); k.push(kind); return p.length / 3 - 1; };
  const strip = (r0, z0, r1, z1, kind, seg = SEG) => {
    const dr = r1 - r0, dz = z1 - z0, l = Math.hypot(dr, dz) || 1, nr = dz / l, nz = -dr / l; let q = 0;
    for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); const v = vert(c * r0, s * r0, z0, c * nr, s * nr, nz, kind); vert(c * r1, s * r1, z1, c * nr, s * nr, nz, kind); if (i) ix.push(q, v, v + 1, q, v + 1, q + 1); q = v; }
  };
  for (let i = 0; i + 1 < prof.length; i++) { const [r0, z0, b0] = prof[i], [r1, z1, b1] = prof[i + 1]; if (r0 !== r1 || z0 !== z1) strip(r0, z0, r1, z1, b0 && b1 ? 1 : 0); }
  for (const s of [1, -1]) { const z = s * hw * 1.02; s > 0 ? strip(0.7, z, 0.55, z + 0.02, 4, 16) : strip(0.55, z - 0.02, 0.7, z, 4, 16); }
  const box = (a, z, w, d, r0, r1, kind) => {           // block on the tread at angle a
    const c = Math.cos(a), s = Math.sin(a), pt = (r, t, zz) => [c * r - s * t, s * r + c * t, zz];
    const face = (A, B, C, D) => { const u = B.map((v, i) => v - A[i]), v = D.map((q, i) => q - A[i]), m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...m) || 1; const q = vert(...A, ...m.map((x) => x / l), kind); for (const P of [B, C, D]) vert(...P, ...m.map((x) => x / l), kind); ix.push(q, q + 1, q + 2, q, q + 2, q + 3); };
    const t = w / 2, z0 = z - d / 2, z1 = z + d / 2;
    face(pt(r1, -t, z0), pt(r1, t, z0), pt(r1, t, z1), pt(r1, -t, z1));
    face(pt(r0, t, z0), pt(r0, t, z1), pt(r1, t, z1), pt(r1, t, z0)); face(pt(r0, -t, z1), pt(r0, -t, z0), pt(r1, -t, z0), pt(r1, -t, z1));
    face(pt(r0, -t, z1), pt(r1, -t, z1), pt(r1, t, z1), pt(r0, t, z1)); face(pt(r0, t, z0), pt(r1, t, z0), pt(r1, -t, z0), pt(r0, -t, z0));
  };
  if (type === 'offroad') for (let i = 0; i < 10; i++) for (const s of [1, -1]) box((i + (s > 0 ? 0 : 0.5)) / 10 * Math.PI * 2, s * hw * 0.56, 0.36, hw * 1.02, 0.86, 1.08, 2);
  for (let i = 0; i < 3; i++) for (const t of [0, 1]) box(i / 3 * Math.PI * 2 + 0.4, 0, t ? 0.15 : 0.5, t ? hw * 1.7 : hw * 0.55, 0.9, type === 'offroad' ? 1.09 : 1.035, 3);
  const r = rng(7), patch = Float32Array.from({ length: p.length / 3 }, (_, i) => { const a = Math.atan2(p[i * 3 + 1], p[i * 3]); return 0.5 + 0.5 * Math.sin(a * 3 + p[i * 3 + 2] * 9) * Math.sin(a * 5 + 1) + (r() - 0.5) * 0.2; });
  return { p: new Float32Array(p), n: new Float32Array(n), k, ix, patch };
}

const A = new THREE.Color(), B = new THREE.Color(), WORN = new THREE.Color('#b9ab9b');
// A geometry of radius 1 (axis z) that repaints itself: set(wear 0..1, rim level 0..3).
export function tyreGeometry(type) {
  const b = base[type] ||= make(type), t = TYRES[type], g = new THREE.BufferGeometry(), n = b.p.length / 3;
  const pos = new THREE.BufferAttribute(b.p.slice(), 3), col = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
  g.setAttribute('position', pos); g.setAttribute('normal', new THREE.BufferAttribute(b.n, 3)); g.setAttribute('color', col); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); g.setIndex(b.ix);
  g.userData.set = (wear, level) => {
    wear = clamp(wear, 0, 1);
    for (let i = 0; i < n; i++) {
      const k = b.k[i], x = b.p[i * 3], y = b.p[i * 3 + 1], r = Math.hypot(x, y); let R = r;
      if (k === 2 && r > 1) R = lerp(r, 0.89, wear * 0.9);
      if (k === 3) R = wear > 0.68 ? r : 0.7;
      pos.setXYZ(i, x * R / r, y * R / r, b.p[i * 3 + 2]);
      if (k === 4) A.set(RIM[clamp(level | 0, 0, 3)]);
      else if (k === 3) A.set('#fff3dc');
      else { A.set(k === 1 ? t.band : t.rubber); if (k === 2) A.offsetHSL(0, 0, 0.07); const w = clamp(wear * 1.25 - b.patch[i] * 0.45, 0, 1); A.lerp(B.copy(WORN), w * (k === 1 ? 0.95 : 0.8)); }
      col.setXYZ(i, A.r, A.g, A.b);
    }
    pos.needsUpdate = col.needsUpdate = true;
  };
  g.userData.set(0, 0); g.computeBoundingSphere();
  return g;
}
