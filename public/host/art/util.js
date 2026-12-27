// Shared helpers: canvas, materials (shader package with a plain fallback), and a batcher that merges many small
// coloured pieces plus atlas pictures into one mesh.
import * as THREE from '/vendor/three.module.js';

let shader = null;
try { shader = (await import('../shaders/index.js')).mats || null; } catch { shader = null; }

// mat('toy', {color}) from the shader package when it works, else a plain standard material. `extra` is applied to either.
export function mat(kind, opts = {}, extra = {}) {
  let m = null;
  try { m = shader?.[kind]?.(opts) || null; } catch (e) { console.warn('art: shader material', kind, e); }
  if (!m?.isMaterial) {
    m = new THREE.MeshStandardMaterial({ color: opts.color ?? '#ffffff', roughness: kind === 'toy' ? 0.5 : 0.9, metalness: 0 });
    if (opts.map) m.map = opts.map;
    if (opts.side !== undefined) m.side = opts.side;
  }
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) m[k] = v;
  return m;
}

export const PAPER = '#fffaf0', INK = '#2b2622';
export const FONT = '"PingFang TC", "Noto Sans TC", "Noto Sans CJK TC", "Heiti TC", sans-serif';
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function texture(c, repeat = false) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// Resolves to an <img>, or null when the data is broken. Never rejects, never hangs.
export function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const i = new Image(), t = setTimeout(() => resolve(null), 5000), done = (v) => { clearTimeout(t); resolve(v); };
    i.onload = () => done(i.naturalWidth > 0 && i.naturalHeight > 0 ? i : null);
    i.onerror = () => done(null);
    i.src = src;
  });
}

// Pictures packed in rows on one canvas. Cell 0 is plain white, so untextured pieces share the material.
export class Atlas {
  constructor(size = 1024, height = size) {
    this.c = canvas(size, height); this.g = this.c.getContext('2d');
    this.x = 24; this.y = 0; this.row = 24; this.white = [8 / size, 1 - 8 / height, 8 / size, 1 - 8 / height];
    this.g.fillStyle = '#fff'; this.g.fillRect(0, 0, 20, 20);
  }
  // draw(g, w, h) paints a w x h picture; returns [u0, v0, u1, v1] with v up.
  cell(w, h, draw) {
    const { g, c } = this; w = Math.round(w); h = Math.round(h);
    if (this.x + w > c.width) { this.x = 0; this.y += this.row + 4; this.row = 0; }
    if (this.y + h > c.height) return this.white;
    const x = this.x, y = this.y;
    this.x += w + 4; this.row = Math.max(this.row, h);
    g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip();
    draw(g, w, h); g.restore();
    return [(x + 0.5) / c.width, 1 - (y + h - 0.5) / c.height, (x + w - 0.5) / c.width, 1 - (y + 0.5) / c.height];
  }
}

const M4 = new THREE.Matrix4(), N3 = new THREE.Matrix3(), V = new THREE.Vector3(), C = new THREE.Color(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3();
export const pose = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), S.set(sx, sy, sz));

export class Batch {
  constructor(white = [0, 0, 0, 0]) { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.white = white; this.base = new THREE.Matrix4(); }
  get count() { return this.p.length / 3; }
  // ao: darken towards y = 0 so things sit on the floor.
  add(geo, color, m, { uv, ao = 0 } = {}) {
    const k = this.count, pos = geo.attributes.position, nor = geo.attributes.normal, guv = geo.attributes.uv, own = geo.attributes.color;
    M4.multiplyMatrices(this.base, m || pose()); N3.getNormalMatrix(M4); C.set(color ?? '#fff');
    const [u0, v0, u1, v1] = uv || this.white;
    for (let i = 0; i < pos.count; i++) {
      V.fromBufferAttribute(pos, i).applyMatrix4(M4); this.p.push(V.x, V.y, V.z);
      const f = ao ? 1 - ao * Math.max(0, 1 - V.y / 0.9) : 1;
      if (own) this.c.push(C.r * own.getX(i) * f, C.g * own.getY(i) * f, C.b * own.getZ(i) * f); else this.c.push(C.r * f, C.g * f, C.b * f);
      V.fromBufferAttribute(nor, i).applyMatrix3(N3).normalize(); this.n.push(V.x, V.y, V.z);
      const a = uv && guv ? guv.getX(i) : 0, b = uv && guv ? guv.getY(i) : 0;
      this.u.push(u0 + (u1 - u0) * a, v0 + (v1 - v0) * b);
    }
    const flip = M4.determinant() < 0, ix = geo.index, n = ix ? ix.count : pos.count, at = (j) => k + (ix ? ix.getX(j) : j);
    for (let j = 0; j < n; j += 3) if (flip) this.i.push(at(j), at(j + 2), at(j + 1)); else this.i.push(at(j), at(j + 1), at(j + 2));
    return this;
  }
  // A picture lying on any plane: w x h centred on the matrix, facing its +z.
  pic(w, h, uv, m, color) { return this.add(unitPlane, color, m.clone().scale(new THREE.Vector3(w, h, 1)), { uv }); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i); g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
const unitPlane = new THREE.PlaneGeometry(1, 1);

// ---------- shapes (cached; Batch copies them) ----------
const cache = new Map();
const once = (key, make) => { let g = cache.get(key); if (!g) cache.set(key, g = make()); return g; };
export const rbox = (w, h, d, r = 0.08, s = 1) => once(`b${w},${h},${d},${r},${s}`, () => {
  r = Math.min(r, w / 2, h / 2, d / 2) * 0.999;
  const seg = s * 2 + 1, g = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg).toNonIndexed(), p = g.attributes.position, n = g.attributes.normal, half = 0.5 / seg;
  for (let i = 0; i < p.count; i++) {
    V.fromBufferAttribute(p, i); const sx = Math.sign(V.x), sy = Math.sign(V.y), sz = Math.sign(V.z);
    V.x -= sx * half; V.y -= sy * half; V.z -= sz * half; V.normalize();
    p.setXYZ(i, (w / 2 - r) * sx + V.x * r, (h / 2 - r) * sy + V.y * r, (d / 2 - r) * sz + V.z * r); n.setXYZ(i, V.x, V.y, V.z);
  }
  return g;
});
export const cyl = (r0, r1, h, n = 16) => once(`c${r0},${r1},${h},${n}`, () => new THREE.CylinderGeometry(r0, r1, h, n));
export const ball = (r, n = 16) => once(`s${r},${n}`, () => new THREE.SphereGeometry(r, n, Math.round(n * 0.7)));
export const torus = (r, t, n = 24, k = 8) => once(`t${r},${t},${n},${k}`, () => new THREE.TorusGeometry(r, t, k, n));
export const lathe = (pts, n = 24) => once(`l${pts},${n}`, () => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n));
export const extrude = (key, make, depth, bevel = 0.05) => once(`e${key},${depth},${bevel}`, () => { const g = new THREE.ExtrudeGeometry(make(), { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 10 }); g.translate(0, 0, -depth / 2); return g; });
export function starShape(R = 0.6, r = 0.32, n = 5) {
  const s = new THREE.Shape();
  for (let i = 0; i <= n * 2; i++) { const a = Math.PI / 2 + i * Math.PI / n, q = i % 2 ? r : R; if (i) s.lineTo(Math.cos(a) * q, Math.sin(a) * q); else s.moveTo(Math.cos(a) * q, Math.sin(a) * q); }
  return s;
}
