// Synthetic "phone photos" of paper drawings with known piece masks. Not real photos: see garage.test.js.
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const circle = (cx, cy, r, n = 40, a0 = 0, a1 = Math.PI * 2) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
const move = (pts, x, y, s = 1) => pts.map(([a, b]) => [a * s + x, b * s + y]);

const CAR = [[0, 40], [2, 20], [28, 16], [42, 0], [78, 0], [92, 17], [118, 22], [120, 40], [0, 40]];
// Each item: truth outline, fill colour or null, extra strokes. Units are mm on an A4 sheet (297 x 210).
export function sheet({ fill = '#e23b2e', gap = 0, wheels = true, attached = false, extras = true, open = false } = {}) {
  const items = [];
  const car = move(CAR, 60, 40, 1.25), strokes = [move([[46, 4], [46, 16], [84, 16], [76, 4], [46, 4]], 60, 40, 1.25), move([[60, 16], [60, 38]], 60, 40, 1.25)];
  const body = { name: 'body', truth: [car], fill, strokes };
  let outline = [car];
  if (gap) { const cut = 0.5; const a = car[5], b = car[6], L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = gap / L; // break in the bonnet line
    const p = [a[0] + (b[0] - a[0]) * (cut - t / 2), a[1] + (b[1] - a[1]) * (cut - t / 2)], q = [a[0] + (b[0] - a[0]) * (cut + t / 2), a[1] + (b[1] - a[1]) * (cut + t / 2)];
    outline = [[q, ...car.slice(6), ...car.slice(1, 6), p]]; }
  if (open) outline = [car.slice(0, 8)]; // no line along the bottom
  body.outline = outline; items.push(body);
  if (attached) for (const x of [92, 178]) { const c = circle(x, 92, 14); body.truth.push(c); body.strokes.push(c, circle(x, 92, 5)); }
  else if (wheels) for (const x of [60, 115]) items.push({ name: 'wheel', truth: [circle(x, 145, 17)], fill: '#444444', strokes: [circle(x, 145, 7)] });
  if (extras) {
    items.push({ name: 'part', truth: [move([[0, 0], [38, 6], [38, 16], [22, 14], [20, 30], [12, 30], [12, 12], [0, 10], [0, 0]], 160, 128)], fill: '#2f7de1', strokes: [] });
    items.push({ name: 'part', truth: [move([[0, 0], [22, 7], [4, 15], [4, 40], [0, 40], [0, 0]], 232, 122)], fill: '#ffd21f', strokes: [] });
  }
  return items;
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
function inside(poly, x, y) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [d, e] = poly[j]; if (b > y !== e > y && x < ((d - a) * (y - b)) / (e - b) + a) c = !c; } return c; }

/** Paint the sheet into a transmittance texture (1 = bare paper) plus an id map of true pieces. */
function paint(items, { pen = 'marker', width, colour = '#222222', ruled = false, seed = 1, S = 5 }) {
  const W = 297 * S, H = 210 * S, tex = new Float32Array(W * H * 3).fill(1), ids = new Uint8Array(W * H), rnd = rng(seed);
  const wide = width ?? { marker: 1.6, pen: 0.6, pencil: 0.6 }[pen], alpha = { marker: 0.95, pen: 0.85, pencil: 0.5 }[pen], col = hex(colour);
  const mul = (p, c, a) => { for (let i = 0; i < 3; i++) tex[p * 3 + i] *= 1 - a + a * c[i]; };
  if (ruled) for (let y = 0; y < H; y++) { const d = Math.abs(((y / S + 3) % 8) - 4); if (d < 0.2) for (let x = 0; x < W; x++) mul(y * W + x, [0.55, 0.72, 0.9], 0.75); }
  if (ruled === 'grid') for (let x = 0; x < W; x++) if (Math.abs(((x / S + 3) % 8) - 4) < 0.2) for (let y = 0; y < H; y++) mul(y * W + x, [0.55, 0.72, 0.9], 0.75);
  const cover = new Float32Array(W * H);
  items.forEach((it, n) => {
    const all = it.truth.flat(), x0 = Math.max(0, Math.floor((Math.min(...all.map((p) => p[0])) - 3) * S)), x1 = Math.min(W - 1, Math.ceil((Math.max(...all.map((p) => p[0])) + 3) * S)), y0 = Math.max(0, Math.floor((Math.min(...all.map((p) => p[1])) - 3) * S)), y1 = Math.min(H - 1, Math.ceil((Math.max(...all.map((p) => p[1])) + 3) * S));
    const fc = it.fill && hex(it.fill), ph = rnd() * 6;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (it.truth.some((t) => inside(t, x / S, y / S))) {
      ids[y * W + x] = n + 1;
      if (fc && inside(it.truth[0], x / S, y / S)) mul(y * W + x, fc, pen === 'pencil' ? 0.45 + 0.2 * Math.sin((x + y) / S * 2 + ph) : 0.82 + 0.1 * Math.sin((x * 0.4 + y) / S * 1.3 + ph));
    }
    for (const line of [...(it.outline || it.truth), ...it.strokes]) {
      let u = rnd() * 9;
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1], [bx, by] = line[i], L = Math.hypot(bx - ax, by - ay), steps = Math.max(1, Math.ceil(L * S / 1.5));
        for (let k = 0; k <= steps; k++) {
          const t = k / steps, w = (wide / 2) * (1 + 0.18 * Math.sin(u)), cx = (ax + (bx - ax) * t + 0.35 * Math.sin(u * 0.31)) * S, cy = (ay + (by - ay) * t + 0.35 * Math.cos(u * 0.27)) * S, R = w * S; u += 0.12;
          for (let y = Math.max(0, Math.floor(cy - R - 1)); y <= Math.min(H - 1, cy + R + 1); y++) for (let x = Math.max(0, Math.floor(cx - R - 1)); x <= Math.min(W - 1, cx + R + 1); x++) { const c = Math.min(1, Math.max(0, R - Math.hypot(x - cx, y - cy) + 0.5)), p = y * W + x; if (c > cover[p]) cover[p] = c; if (c > 0.5) ids[p] = n + 1; }
        }
      }
    }
  });
  for (let p = 0; p < cover.length; p++) if (cover[p]) mul(p, col, alpha * cover[p] * (pen === 'pencil' ? 0.8 + 0.2 * Math.sin(p * 12.9898) : 1));
  return { tex, ids, W, H, S };
}

/**
 * Photograph the sheet. angle in degrees, zoom = paper width / photo width, persp = keystone 0..0.2.
 * table: 'wood' | 'white' | 'dark' | 'grey'; light 0..1 = strength of the falloff; warm = tungsten cast; shadow = soft phone shadow.
 */
export function photo(items, o = {}) {
  const { W = 1200, H = 900, angle = 0, zoom = 0.86, persp = 0, table = 'wood', light = 0.35, warm = 0.5, shadow = 0, noise = 5, jpeg = 70, seed = 7, exposure = 0.86, soft = 22 } = o;
  const P = paint(items, o), rnd = rng(seed * 31 + 5), data = new Uint8ClampedArray(W * H * 4), truth = new Uint8Array(W * H), onPaper = new Uint8Array(W * H);
  const a = angle * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), k = 297 / (zoom * W), cast = [1, 1 - 0.13 * warm, 1 - 0.42 * warm];
  const wood = { wood: [0.62, 0.42, 0.25], white: [0.8, 0.8, 0.79], dark: [0.16, 0.13, 0.12], grey: [0.5, 0.5, 0.5] }[table], paperC = [0.97, 0.965, 0.93];
  let spare = null; const gauss = () => { if (spare !== null) { const v = spare; spare = null; return v; } const u = Math.sqrt(-2 * Math.log(rnd() + 1e-9)), v = rnd() * 6.2831853; spare = u * Math.sin(v); return u * Math.cos(v); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x, dx = x - W / 2, dy = y - H / 2, q = 1 + persp * (dy / H) * 2, X = dx * k / q, Y = dy * k / q;
    const u = X * ca + Y * sa + 148.5, v = -X * sa + Y * ca + 105, s = P.S; let c;
    if (u >= 0 && v >= 0 && u < 296.5 && v < 209.5) {
      const fx = u * s, fy = v * s, ix = fx | 0, iy = fy | 0, gx = fx - ix, gy = fy - iy, i = (iy * P.W + ix) * 3, r = Math.min(ix + 1, P.W - 1) - ix, d = (Math.min(iy + 1, P.H - 1) - iy) * P.W;
      c = [0, 1, 2].map((e) => paperC[e] * ((P.tex[i + e] * (1 - gx) + P.tex[i + r * 3 + e] * gx) * (1 - gy) + (P.tex[i + d * 3 + e] * (1 - gx) + P.tex[i + (d + r) * 3 + e] * gx) * gy));
      truth[p] = P.ids[iy * P.W + ix]; onPaper[p] = 1;
    } else {
      const edge = Math.max(-u, -v, u - 297, v - 210), g = table === 'wood' ? 0.86 + 0.1 * Math.sin(y * 0.09 + 2.2 * Math.sin(x * 0.006)) + 0.05 * Math.sin(y * 0.55 + x * 0.01) + (y % 230 < 3 ? -0.35 : 0) : 1;
      c = wood.map((m) => m * g * (0.75 + 0.25 * Math.min(1, edge / 6)));
    }
    let L = exposure * (1 - light * (0.75 * x / W + 0.45 * y / H));
    if (shadow) { const e = (x * 0.75 + y * 0.66 - (W * 0.95)) / soft; L *= 1 - shadow / (1 + Math.exp(-e)); }
    for (let e = 0; e < 3; e++) data[p * 4 + e] = 255 * Math.pow(Math.max(0, c[e] * L * cast[e]), 1 / 1.25) + gauss() * noise * (e === 2 ? 1.4 : 1);
    data[p * 4 + 3] = 255;
  }
  if (jpeg) jpegish(data, W, H, jpeg);
  return { data, width: W, height: H, truth, onPaper, names: items.map((i) => i.name) };
}

const QY = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
/** 8x8 DCT quantisation of luma, and averaged 2x2 chroma: the visible part of JPEG damage. */
function jpegish(d, W, H, q) {
  const f = q < 50 ? 50 / q : 2 - q / 50, C = Array.from({ length: 8 }, (_, u) => Array.from({ length: 8 }, (_, x) => (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos((2 * x + 1) * u * Math.PI / 16)));
  const Y = new Float32Array(W * H), U = new Float32Array(W * H), V = new Float32Array(W * H);
  for (let p = 0, i = 0; p < Y.length; p++, i += 4) { const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; Y[p] = y; U[p] = d[i + 2] - y; V[p] = d[i] - y; }
  const t = new Float32Array(64), b = new Float32Array(64);
  for (let y = 0; y + 8 <= H; y += 8) for (let x = 0; x + 8 <= W; x += 8) {
    for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { let s = 0; for (let i = 0; i < 8; i++) s += (Y[(y + v) * W + x + i] - 128) * C[u][i]; t[v * 8 + u] = s; }
    for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { let s = 0; for (let i = 0; i < 8; i++) s += t[i * 8 + u] * C[v][i]; const z = Math.max(1, QY[v * 8 + u] * f); b[v * 8 + u] = Math.round(s / z) * z; }
    for (let v = 0; v < 8; v++) for (let i = 0; i < 8; i++) { let s = 0; for (let u = 0; u < 8; u++) s += b[v * 8 + u] * C[u][i]; t[v * 8 + i] = s; }
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { let s = 0; for (let v = 0; v < 8; v++) s += t[v * 8 + i] * C[v][j]; Y[(y + j) * W + x + i] = s + 128; }
  }
  for (let y = 0; y + 1 < H; y += 2) for (let x = 0; x + 1 < W; x += 2) for (const c of [U, V]) { const p = y * W + x, m = Math.round((c[p] + c[p + 1] + c[p + W] + c[p + W + 1]) / 4 / 3) * 3; c[p] = c[p + 1] = c[p + W] = c[p + W + 1] = m; }
  for (let p = 0, i = 0; p < Y.length; p++, i += 4) { const y = Y[p], r = y + V[p], bl = y + U[p]; d[i] = r; d[i + 2] = bl; d[i + 1] = (y - 0.299 * r - 0.114 * bl) / 0.587; }
}

/** Best IoU per true piece, and how many found pieces match none. */
export function score(img, pieces) {
  const n = img.names.length, area = new Float64Array(n + 1); for (const t of img.truth) area[t]++;
  const iou = new Array(n).fill(0), used = new Set(), who = new Array(n).fill(-1);
  pieces.forEach((p, k) => {
    const hit = new Float64Array(n + 1); let a = 0;
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.mask[y * p.w + x]) { a++; hit[img.truth[(p.y + y) * img.width + p.x + x]]++; }
    for (let i = 1; i <= n; i++) { const v = hit[i] / (a + area[i] - hit[i]); if (v > iou[i - 1]) { iou[i - 1] = v; who[i - 1] = k; } if (v > 0.5) used.add(k); }
  });
  return { iou, who, spurious: pieces.length - used.size };
}
