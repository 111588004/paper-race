// From a transparent drawing to solid paper: outline tracing, and the "two thick cards with a coloured spine" body.
// Seen from the high race camera a single upright card is a line, so the outline is lofted across the car's width and
// leans inward: the drawing shows on both slopes, and the spine between them carries the drawing's own colours.
import * as THREE from '/vendor/three.module.js';
import { canvas, clamp, PAPER } from './util.js';

const MASK = 104;
// pw, ph: size of the image in world units. rim: white paper margin, world units.
// Returns {loops: [[x, y] ...] in world units (y up, image centre = 0), tint(x, y, nx, ny) -> [r, g, b], box} or null.
export function trace(img, pw, ph, rim = 0.07) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!(iw > 0 && ih > 0)) return null;
  const k = MASK / Math.max(pw, ph), gw = Math.max(6, Math.round(pw * k)), gh = Math.max(6, Math.round(ph * k));
  const R = Math.max(1.5, rim * k), pad = Math.ceil(R) + 3, W = gw + pad * 2, H = gh + pad * 2;
  const c = canvas(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(img, pad, pad, gw, gh);
  const d = g.getImageData(0, 0, W, H).data, src = new Uint8Array(W * H), on = new Uint8Array(W * H);
  let count = 0;
  for (let i = 0; i < W * H; i++) if (d[i * 4 + 3] > 70) { src[i] = 1; count++; }
  if (count < 10) return null;
  const disc = [];
  for (let y = -Math.ceil(R); y <= R; y++) for (let x = -Math.ceil(R); x <= R; x++) if (x * x + y * y <= R * R) disc.push(y * W + x);
  for (let i = 0; i < W * H; i++) if (src[i]) for (const o of disc) on[i + o] = 1;
  // Boundary edges of filled cells, filled side on the right, linked into loops.
  const next = new Map(), key = (x, y) => y * (W + 1) + x, at = (x, y) => on[y * W + x];
  const add = (x0, y0, x1, y1) => { const q = key(x0, y0), l = next.get(q); if (l) l.push(key(x1, y1)); else next.set(q, [key(x1, y1)]); };
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (at(x, y)) {
    if (!at(x, y - 1)) add(x, y, x + 1, y);
    if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!at(x - 1, y)) add(x, y + 1, x, y);
  }
  let loops = [];
  for (const start of [...next.keys()]) while (next.get(start)?.length) {
    const pts = []; let q = start;
    for (let l = next.get(q); l?.length; l = next.get(q)) { pts.push([q % (W + 1), Math.floor(q / (W + 1))]); q = l.pop(); }
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], r = pts[(i + 1) % pts.length]; area += p[0] * r[1] - r[0] * p[1]; }
    if (area > 0) loops.push({ pts, area });                                       // holes wind the other way: they stay as white paper
  }
  if (!loops.length) return null;
  loops.sort((a, b) => b.area - a.area);
  loops = loops.filter((l, i) => i < 6 && l.area > Math.max(12, loops[0].area * 0.012));
  const out = loops.map(({ pts }) => {
    const n = pts.length;
    const sm = pts.map((_, i) => { let x = 0, y = 0, w = 0; for (let o = -3; o <= 3; o++) { const q = pts[(i + o + n) % n], f = 4 - Math.abs(o); x += q[0] * f; y += q[1] * f; w += f; } return [x / w, y / w]; });
    return simplify(sm, 0.45).map(([x, y]) => [((x - pad) / gw - 0.5) * pw, (0.5 - (y - pad) / gh) * ph]).reverse();   // counter-clockwise with y up
  }).filter((l) => l.length > 2);
  if (!out.length) return null;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const [x, y] of out.flat()) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  // Colour of the drawing just inside the outline: ink lines count little, so a red car gets a red bonnet, not a black one.
  const tint = (x, y, nx, ny) => {
    let r = 0, gg = 0, b = 0, w = 0;
    for (let s = R + 0.5; s < R + 15; s += 1.5) {
      const px = Math.round((x / pw + 0.5) * gw + pad - nx * s), py = Math.round((0.5 - y / ph) * gh + pad + ny * s);
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      const i = (py * W + px) * 4; if (d[i + 3] < 128) continue;
      const hi = Math.max(d[i], d[i + 1], d[i + 2]) / 255, sat = hi ? 1 - Math.min(d[i], d[i + 1], d[i + 2]) / 255 / hi : 0, f = 0.01 + hi * hi * hi * (0.4 + sat);
      r += d[i] * f; gg += d[i + 1] * f; b += d[i + 2] * f; w += f;
    }
    return w ? [r / w / 255, gg / w / 255, b / w / 255] : [0.99, 0.97, 0.92];
  };
  return { loops: out, tint, box: { x0, x1, y0, y1 } };
}

function simplify(pts, eps) {                                                      // Douglas-Peucker on a closed loop
  let far = 0, fd = 0; const n = pts.length;
  for (let i = 1; i < n; i++) { const q = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (q > fd) { fd = q; far = i; } }
  const keep = new Uint8Array(n + 1), P = [...pts, pts[0]], stack = [[0, far], [far, n]]; keep[0] = keep[far] = keep[n] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(), dx = P[b][0] - P[a][0], dy = P[b][1] - P[a][1], l = Math.hypot(dx, dy) || 1; let m = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const q = Math.hypot(dx, dy) < 1e-6 ? Math.hypot(P[i][0] - P[a][0], P[i][1] - P[a][1]) : Math.abs((P[i][0] - P[a][0]) * dy - (P[i][1] - P[a][1]) * dx) / l; if (q > m) { m = q; mi = i; } }
    if (m > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const C = new THREE.Color();
// Adds the lofted solid to a Batch-like sink {p,n,u,c,i}. half(y) = half width at height y. uvOf(x, y) -> [u, v] in the atlas.
// card = thickness of the white card edge. place = Matrix4 applied to everything.
export function loft(batch, shape, { half, uvOf, white, card = 0.07, place }) {
  const { loops, tint } = shape, v = new THREE.Vector3(), nm = new THREE.Vector3(), N3 = new THREE.Matrix3().getNormalMatrix(place);
  const put = (x, y, z, nx, ny, nz, u, w, r, g, b) => {
    v.set(x, y, z).applyMatrix4(place); nm.set(nx, ny, nz).applyMatrix3(N3).normalize();
    batch.p.push(v.x, v.y, v.z); batch.n.push(nm.x, nm.y, nm.z); batch.u.push(u, w); batch.c.push(r, g, b); return batch.p.length / 3 - 1;
  };
  C.set('#fff6e6'); const e = [C.r, C.g, C.b];
  for (const loop of loops) {
    const n = loop.length, contour = loop.map(([x, y]) => new THREE.Vector2(x, y));
    let tris; try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { continue; }
    for (const s of [1, -1]) {
      const ids = loop.map(([x, y]) => { const lean = (half(y - 0.05) - half(y + 0.05)) / 0.1, [a, b] = uvOf(x, y); return put(x, y, half(y) * s, 0, lean, s, a, b, 1, 1, 1); });
      for (const [a, b, c] of tris) if (s > 0) batch.i.push(ids[a], ids[b], ids[c]); else batch.i.push(ids[a], ids[c], ids[b]);
    }
    // Outward normals and spine colours (smoothed along the outline).
    const nor = loop.map((p, i) => { const a = loop[(i + n - 1) % n], b = loop[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; });
    const raw = loop.map((p, i) => tint(p[0], p[1], nor[i][0], nor[i][1]));
    const col = raw.map((_, i) => { const o = [0, 1, 2].map((k) => (raw[(i + n - 1) % n][k] + raw[i][k] * 2 + raw[(i + 1) % n][k]) / 4); C.setRGB(o[0], o[1], o[2], THREE.SRGBColorSpace); return [C.r, C.g, C.b]; });
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, [ax, ay] = loop[i], [bx, by] = loop[j], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, nx = dy / l, ny = -dx / l;
      const ha = half(ay), hb = half(by), ia = Math.max(0, ha - card), ib = Math.max(0, hb - card);
      const quad = (x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, mx, my, mz, c0, c1) => { const q = put(x0, y0, z0, mx, my, mz, ...white, ...c0); put(x1, y1, z1, mx, my, mz, ...white, ...c1); put(x2, y2, z2, mx, my, mz, ...white, ...c1); put(x3, y3, z3, mx, my, mz, ...white, ...c0); batch.i.push(q, q + 1, q + 2, q, q + 2, q + 3); };
      quad(ax, ay, ha, ax, ay, ia, bx, by, ib, bx, by, hb, nx, ny, 0, e, e);
      quad(ax, ay, -ia, ax, ay, -ha, bx, by, -hb, bx, by, -ib, nx, ny, 0, e, e);
      if (ia + ib < 0.03) continue;
      const D = Math.min(0.05, card * 0.8), an = nor[i], bn = nor[j], cx = ax - an[0] * D, cy = ay - an[1] * D, ex = bx - bn[0] * D, ey = by - bn[1] * D;   // spine sits a little below the card rims
      const q = put(cx, cy, ia, an[0], an[1], 0, ...white, ...col[i]); put(cx, cy, -ia, an[0], an[1], 0, ...white, ...col[i]); put(ex, ey, -ib, bn[0], bn[1], 0, ...white, ...col[j]); put(ex, ey, ib, bn[0], bn[1], 0, ...white, ...col[j]);
      batch.i.push(q, q + 1, q + 2, q, q + 2, q + 3);
    }
  }
}

// A body picture with white paper around it, as one atlas cell. Returns uvOf(x, y).
export function paperCell(atlas, img, pw, ph, px = 512) {
  const M = 0.16, k = px / Math.max(pw, ph), w = clamp(pw * k, 8, px), h = clamp(ph * k, 8, px);
  const [u0, v0, u1, v1] = atlas.cell(w * (1 + 2 * M), h * (1 + 2 * M), (g, cw, ch) => { g.fillStyle = PAPER; g.fillRect(0, 0, cw, ch); g.imageSmoothingQuality = 'high'; g.drawImage(img, w * M, h * M, w, h); });
  return (x, y) => [u0 + (u1 - u0) * clamp((x / pw + 0.5 + M) / (1 + 2 * M), 0, 1), v0 + (v1 - v0) * clamp((y / ph + 0.5 + M) / (1 + 2 * M), 0, 1)];
}
