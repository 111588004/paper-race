// Pure pixel work: a photo of a drawing on paper -> separate cut-out pieces.
// No DOM here, so node tests and the worker share it. Images are {data: RGBA bytes, width, height}.
//
// Outline: 1. read the paper colour in 8 px blocks and find the paper region, 2. divide the photo by that
// lighting map, 3. everything darker or more colourful than paper is ink, 4. flood the paper from outside with the
// ink slightly thickened (closes small gaps); what the flood cannot reach is a piece, interior included.

const B = 8;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Mean colour of the brighter half of each block: paper wins over thin strokes. */
function blockColours({ data, width: W, height: H }) {
  const bw = Math.ceil(W / B), bh = Math.ceil(H / B), c = new Float32Array(bw * bh * 3);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const x0 = bx * B, y0 = by * B, x1 = Math.min(W, x0 + B), y1 = Math.min(H, y0 + B);
    let sum = 0;
    for (let y = y0; y < y1; y++) for (let i = (y * W + x0) * 4, e = (y * W + x1) * 4; i < e; i += 4) sum += data[i] + 2 * data[i + 1] + data[i + 2];
    const mean = sum / ((x1 - x0) * (y1 - y0));
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let i = (y * W + x0) * 4, e = (y * W + x1) * 4; i < e; i += 4) {
      if (data[i] + 2 * data[i + 1] + data[i + 2] >= mean) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
    }
    const o = (by * bw + bx) * 3;
    c[o] = r / n + 1; c[o + 1] = g / n + 1; c[o + 2] = b / n + 1;
  }
  return { c, bw, bh };
}

/** Regions of blocks whose colour changes only gradually (so a lighting gradient stays one region). */
function smoothRegions(c, bw, bh) {
  const n = bw * bh, lab = new Int32Array(n).fill(-1), log = new Float32Array(n * 3), stack = new Int32Array(n), T = 0.075;
  for (let i = 0; i < n * 3; i++) log[i] = Math.log(c[i]);
  const near = (a, b) => Math.abs(log[a * 3] - log[b * 3]) < T && Math.abs(log[a * 3 + 1] - log[b * 3 + 1]) < T && Math.abs(log[a * 3 + 2] - log[b * 3 + 2]) < T * 1.4;
  const regs = [];
  for (let s = 0; s < n; s++) {
    if (lab[s] >= 0) continue;
    const id = regs.length, R = { id, n: 0, r: 0, g: 0, b: 0, centre: 0, border: 0 };
    let top = 0; stack[top++] = s; lab[s] = id;
    while (top) {
      const p = stack[--top], x = p % bw, y = (p / bw) | 0;
      R.n++; R.r += c[p * 3]; R.g += c[p * 3 + 1]; R.b += c[p * 3 + 2];
      const dx = x / bw - 0.5, dy = y / bh - 0.5; R.centre += Math.exp(-(dx * dx + dy * dy) * 6);
      if (x === 0 || y === 0 || x === bw - 1 || y === bh - 1) R.border++;
      if (x > 0 && lab[p - 1] < 0 && near(p, p - 1)) { lab[p - 1] = id; stack[top++] = p - 1; }
      if (x < bw - 1 && lab[p + 1] < 0 && near(p, p + 1)) { lab[p + 1] = id; stack[top++] = p + 1; }
      if (y > 0 && lab[p - bw] < 0 && near(p, p - bw)) { lab[p - bw] = id; stack[top++] = p - bw; }
      if (y < bh - 1 && lab[p + bw] < 0 && near(p, p + bw)) { lab[p + bw] = id; stack[top++] = p + bw; }
    }
    R.r /= R.n; R.g /= R.n; R.b /= R.n; regs.push(R);
  }
  return { lab, regs };
}

/** Fill the lighting map where there is no paper to read, from paper around it (pull-push pyramid). */
function infill(c, mask, bw, bh) {
  const levels = [];
  let v = new Float32Array(bw * bh * 3), w = new Float32Array(bw * bh), cw = bw, ch = bh;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const p = y * bw + x; if (!mask[p]) continue;
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
      const xx = x + i, yy = y + j; if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) continue;
      const q = yy * bw + xx; if (!mask[q]) continue;
      r += c[q * 3]; g += c[q * 3 + 1]; b += c[q * 3 + 2]; n++;
    }
    w[p] = 1; v[p * 3] = r / n; v[p * 3 + 1] = g / n; v[p * 3 + 2] = b / n;
  }
  levels.push({ v, w, cw, ch });
  while (cw > 1 || ch > 1) {
    const nw = Math.max(1, (cw + 1) >> 1), nh = Math.max(1, (ch + 1) >> 1), nv = new Float32Array(nw * nh * 3), nn = new Float32Array(nw * nh);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const p = y * cw + x, q = (y >> 1) * nw + (x >> 1), k = w[p]; if (!k) continue;
      nn[q] += k; for (let i = 0; i < 3; i++) nv[q * 3 + i] += v[p * 3 + i] * k;
    }
    for (let q = 0; q < nw * nh; q++) if (nn[q]) { for (let i = 0; i < 3; i++) nv[q * 3 + i] /= nn[q]; nn[q] = Math.min(1, nn[q]); }
    v = nv; w = nn; cw = nw; ch = nh; levels.push({ v, w, cw, ch });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const lo = levels[l + 1], hi = levels[l], tmp = [0, 0, 0];
    for (let y = 0; y < hi.ch; y++) for (let x = 0; x < hi.cw; x++) {
      const p = y * hi.cw + x; if (hi.w[p] >= 1) continue;
      bilinear(lo.v, lo.cw, lo.ch, (x + 0.5) / 2 - 0.5, (y + 0.5) / 2 - 0.5, tmp);
      const k = hi.w[p]; for (let i = 0; i < 3; i++) hi.v[p * 3 + i] = hi.v[p * 3 + i] * k + tmp[i] * (1 - k);
      hi.w[p] = 1;
    }
  }
  return levels[0].v;
}
function bilinear(v, w, h, x, y, out) {
  x = clamp(x, 0, w - 1); y = clamp(y, 0, h - 1);
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
  for (let i = 0; i < 3; i++) out[i] = (v[(y0 * w + x0) * 3 + i] * (1 - fx) + v[(y0 * w + x1) * 3 + i] * fx) * (1 - fy) + (v[(y1 * w + x0) * 3 + i] * (1 - fx) + v[(y1 * w + x1) * 3 + i] * fx) * fy;
}

function erodeBlocks(m, bw, bh) {
  const o = new Uint8Array(m.length); let n = 0;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const p = y * bw + x; if (!m[p]) continue;
    let ok = 1;
    for (let j = -1; j < 2 && ok; j++) for (let i = -1; i < 2; i++) { const xx = x + i, yy = y + j; if (xx >= 0 && yy >= 0 && xx < bw && yy < bh && !m[yy * bw + xx]) { ok = 0; break; } }
    o[p] = ok; n += ok;
  }
  return n > 20 ? o : m;
}

/** Divide by the lighting map; the result has paper = 255. */
function flatten({ data, width: W, height: H }, bg, bw, bh, out = new Uint8ClampedArray(W * H * 4)) {
  const row = new Float32Array(bw * 3), inv = new Float32Array(W * 3);
  const X0 = new Int32Array(W), F = new Float32Array(W);
  for (let x = 0; x < W; x++) { const s = clamp((x + 0.5) / B - 0.5, 0, bw - 1); X0[x] = Math.min(bw - 2 < 0 ? 0 : bw - 2, s | 0); F[x] = s - X0[x]; }
  for (let y = 0; y < H; y++) {
    if (y % 2 === 0) { // lighting changes slowly: every second row is enough
      const s = clamp((y + 0.5) / B - 0.5, 0, bh - 1), y0 = s | 0, y1 = Math.min(bh - 1, y0 + 1), f = s - y0;
      for (let i = 0; i < bw * 3; i++) row[i] = bg[y0 * bw * 3 + i] * (1 - f) + bg[y1 * bw * 3 + i] * f;
      for (let x = 0; x < W; x++) {
        const a = X0[x] * 3, b = bw > 1 ? a + 3 : a, g = F[x];
        inv[x * 3] = 255 / (row[a] + (row[b] - row[a]) * g); inv[x * 3 + 1] = 255 / (row[a + 1] + (row[b + 1] - row[a + 1]) * g); inv[x * 3 + 2] = 255 / (row[a + 2] + (row[b + 2] - row[a + 2]) * g);
      }
    }
    for (let x = 0, i = y * W * 4, k = 0; x < W; x++, i += 4, k += 3) {
      out[i] = data[i] * inv[k]; out[i + 1] = data[i + 1] * inv[k + 1]; out[i + 2] = data[i + 2] * inv[k + 2]; out[i + 3] = 255;
    }
  }
  return out;
}

/** How far each pixel is from paper white, 0..255, with a 3x3 mean against sensor noise. */
function inkStrength(clean, W, H) {
  const raw = new Uint8Array(W * H), tmp = new Uint16Array(W * H), out = new Uint8Array(W * H);
  for (let i = 0, p = 0; p < raw.length; p++, i += 4) { const r = clean[i], g = clean[i + 1], b = clean[i + 2]; raw[p] = 255 - (r < g ? (r < b ? r : b) : g < b ? g : b); }
  for (let y = 0; y < H; y++) { const o = y * W; tmp[o] = raw[o] * 3; tmp[o + W - 1] = raw[o + W - 1] * 3; for (let x = 1; x < W - 1; x++) tmp[o + x] = raw[o + x - 1] + raw[o + x] + raw[o + x + 1]; }
  for (let y = 0; y < H; y++) { const u = (y ? y - 1 : 0) * W, o = y * W, d = (y < H - 1 ? y + 1 : y) * W; for (let x = 0; x < W; x++) out[o + x] = (tmp[u + x] + tmp[o + x] + tmp[d + x]) / 9; }
  return out;
}

/** Chamfer distance (3 units = 1 px) to the nearest pixel where src is non-zero. */
export function distance(src, W, H, inverse = false) {
  const d = new Uint16Array(W * H), BIG = 60000;
  for (let i = 0; i < d.length; i++) d[i] = (inverse ? !src[i] : src[i]) ? 0 : BIG;
  for (let y = 0; y < H; y++) for (let x = 0, p = y * W; x < W; x++, p++) {
    let v = d[p]; if (!v) continue;
    if (x && d[p - 1] + 3 < v) v = d[p - 1] + 3;
    if (y) { if (d[p - W] + 3 < v) v = d[p - W] + 3; if (x && d[p - W - 1] + 4 < v) v = d[p - W - 1] + 4; if (x < W - 1 && d[p - W + 1] + 4 < v) v = d[p - W + 1] + 4; }
    d[p] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1, p = y * W + x; x >= 0; x--, p--) {
    let v = d[p]; if (!v) continue;
    if (x < W - 1 && d[p + 1] + 3 < v) v = d[p + 1] + 3;
    if (y < H - 1) { if (d[p + W] + 3 < v) v = d[p + W] + 3; if (x < W - 1 && d[p + W + 1] + 4 < v) v = d[p + W + 1] + 4; if (x && d[p + W - 1] + 4 < v) v = d[p + W - 1] + 4; }
    d[p] = v;
  }
  return d;
}

/**
 * Flood the paper from the seeds without passing within r px of ink, keep the largest pool, then grow back up to the ink. Pools shut inside a drawing are not kept: that is how interiors get filled.
 */
function outsideOf(ink, dist, seeds, W, H, r) {
  const n = W * H, f = new Uint8Array(n), id = new Uint16Array(n), stack = new Int32Array(n), lim = r * 3, pools = [0];
  for (const s of seeds) {
    if (id[s] || dist[s] <= lim || pools.length > 60000) continue;
    const k = pools.length; let top = 0, count = 0; stack[top++] = s; id[s] = k;
    while (top) {
      const p = stack[--top], x = p % W; count++;
      if (x > 0 && !id[p - 1] && dist[p - 1] > lim) { id[p - 1] = k; stack[top++] = p - 1; }
      if (x < W - 1 && !id[p + 1] && dist[p + 1] > lim) { id[p + 1] = k; stack[top++] = p + 1; }
      if (p >= W && !id[p - W] && dist[p - W] > lim) { id[p - W] = k; stack[top++] = p - W; }
      if (p < n - W && !id[p + W] && dist[p + W] > lim) { id[p + W] = k; stack[top++] = p + W; }
    }
    pools.push(count);
  }
  let best = 0; for (let k = 1; k < pools.length; k++) if (pools[k] > pools[best]) best = k;
  for (let i = 0; i < n; i++) if (best && id[i] === best) f[i] = 1;
  const back = distance(f, W, H), out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = back[i] <= lim + 1 && !ink[i] ? 1 : 0;
  return { out, flood: f };
}

/** Row spans [l, r] of the convex hull of a mask, pulled in by `inset` px except along the photo frame. */
function hullSpans(m, W, H, inset) {
  const pts = [];
  for (let y = 0; y < H; y++) { let l = -1, r = -1; for (let x = 0; x < W; x++) if (m[y * W + x]) { l = x; break; } if (l < 0) continue; for (let x = W - 1; x >= l; x--) if (m[y * W + x]) { r = x; break; } pts.push([l, y], [r, y]); }
  const L = new Float32Array(H).fill(1), R = new Float32Array(H).fill(0);
  if (pts.length < 6) return { L, R };
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const p of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const hull = [...half(pts), ...half(pts.slice().reverse())];
  L.fill(0); R.fill(W - 1);
  const M = 10;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy); if (!len) continue;
    const frame = (a[0] < M && b[0] < M) || (a[1] < M && b[1] < M) || (a[0] > W - M && b[0] > W - M) || (a[1] > H - M && b[1] > H - M);
    // inside: dx*(y-a1) - dy*(x-a0) >= inset*len
    const k = frame ? -M * len : inset * len;
    for (let y = 0; y < H; y++) {
      const c = dx * (y - a[1]) + dy * a[0] - k; // need c - dy*x >= 0
      if (Math.abs(dy) < 1e-6) { if (c < 0) { L[y] = 1; R[y] = 0; } } else if (dy > 0) R[y] = Math.min(R[y], c / dy); else L[y] = Math.max(L[y], c / dy);
    }
  }
  return { L, R };
}

function components(m, W, H, strong, spans) {
  const n = W * H, lab = new Int32Array(n), stack = new Int32Array(n), list = [];
  for (let s = 0; s < n; s++) {
    if (!m[s] || lab[s]) continue;
    const id = list.length + 1; let top = 0; stack[top++] = s; lab[s] = id;
    let area = 0, hi = 0, edge = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    while (top) {
      const p = stack[--top], x = p % W, y = (p / W) | 0;
      area++; if (strong && strong[p]) hi++;
      if (spans && (x <= spans.L[y] + 1 || x >= spans.R[y] - 1 || y === 0 || y === H - 1 || x < spans.L[y - 1] || x > spans.R[y - 1] || x < spans.L[y + 1] || x > spans.R[y + 1])) edge++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let j = y ? -1 : 0; j <= (y < H - 1 ? 1 : 0); j++) for (let i = x ? -1 : 0; i <= (x < W - 1 ? 1 : 0); i++) { const q = p + j * W + i; if (m[q] && !lab[q]) { lab[q] = id; stack[top++] = q; } }
    }
    list.push({ id, area, hi, edge, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return { lab, list };
}

/**
 * Remove printed ruled or grid lines: many weak, thin, evenly spaced lines right across the paper. Edits the ink strength
 * in place and marks the pixels in `wipe`. Line position o and slope s0 + s1*(o/V - 0.5) allow for perspective.
 */
function removeRuling(D, paper, W, H, low, wipe) {
  let removed = 0;
  for (let dir = 0; dir < 2; dir++) { // lines nearer horizontal, then nearer vertical
    const U = dir ? H : W, V = dir ? W : H, at = dir ? (u, v) => u * W + v : (u, v) => v * W + u, xs = [], ys = [], ds = [], step = 3;
    for (let u = 4; u < U - 4; u += step) for (let v = 5; v < V - 5; v++) {
      const p = at(u, v), d = D[p]; if (d < low * 0.6 || d > 150) continue;
      if (d < D[at(u, v - 1)] || d <= D[at(u, v + 1)] || !paper(p)) continue;
      if (d - D[at(u, v - 5)] > low * 0.45 && d - D[at(u, v + 5)] > low * 0.45) { xs.push(u - U / 2); ys.push(v); ds.push(d); }
    }
    const n = xs.length; if (n < U / step * 2.5) continue;
    const pos = (i, s0, s1) => (ys[i] - V / 2 - s0 * xs[i]) / (1 + s1 * xs[i] / V) + V / 2;
    const every = Math.max(1, (n / 3500) | 0), h = new Float32Array(V + 8);
    const peaky = (s0, s1) => { h.fill(0); for (let i = 0; i < n; i += every) { const o = pos(i, s0, s1); if (o >= 0 && o < V) h[(o / 3) | 0]++; } let e = 0; for (let i = 0; i < V / 3; i++) e += h[i] * h[i]; return e; };
    let best = 0, S0 = 0, S1 = 0;
    for (let k = -50; k <= 50; k++) for (let j = -4; j <= 4; j++) { const s0 = Math.tan(k * 0.4 * Math.PI / 180), s1 = j * 0.03, e = peaky(s0, s1); if (e > best) { best = e; S0 = s0; S1 = s1; } }
    for (const f of [1, 0.4]) { const a = S0, b = S1; for (let k = -3; k <= 3; k++) for (let j = -3; j <= 3; j++) { const e = peaky(a + k * 0.0022 * f, b + j * 0.009 * f); if (e > best) { best = e; S0 = a + k * 0.0022 * f; S1 = b + j * 0.009 * f; } } }
    // peaks that are present in most eighths of the width
    const bins = Math.ceil(V / 3) + 2, seg = new Uint16Array(bins * 8), O = new Float32Array(n); h.fill(0);
    for (let i = 0; i < n; i++) { const o = O[i] = pos(i, S0, S1); if (o < 0 || o >= V) continue; const q = (o / 3) | 0; h[q]++; seg[q * 8 + Math.min(7, ((xs[i] + U / 2) / U * 8) | 0)]++; }
    const lines = [], full = U / 8 / step;
    for (let q = 1; q < bins - 1; q++) {
      const t = h[q - 1] + h[q] + h[q + 1]; if (h[q] < h[q - 1] || h[q] <= h[q + 1] || t < U / step * 0.3) continue;
      let wide = 0; for (let e = 0; e < 8; e++) if (seg[(q - 1) * 8 + e] + seg[q * 8 + e] + seg[(q + 1) * 8 + e] > full * 0.3) wide++;
      if (wide >= 5) lines.push(((q - 1) * h[q - 1] + q * h[q] + (q + 1) * h[q + 1]) / t * 3 + 1.5);
    }
    if (lines.length < 5) continue;
    const gaps = lines.slice(1).map((v, i) => v - lines[i]).sort((x, y) => x - y), mid = gaps[gaps.length >> 1];
    if (mid < 10 || gaps.filter((g) => Math.abs(g / mid - Math.round(g / mid)) < 0.22).length < gaps.length * 0.6) continue;
    const all = [...lines]; // lines interrupted by the drawing follow from the spacing
    for (let i = 1; i < lines.length; i++) { const m = Math.round((lines[i] - lines[i - 1]) / mid); for (let j = 1; j < m; j++) all.push(lines[i - 1] + (lines[i] - lines[i - 1]) * j / m); }
    for (let o = lines[0] - mid; o > -V * 0.3; o -= mid) all.push(o);
    for (let o = lines[lines.length - 1] + mid; o < V * 1.3; o += mid) all.push(o);
    const on = []; for (let i = 0; i < n; i++) if (lines.some((o) => Math.abs(O[i] - o) < 3)) on.push(ds[i]);
    on.sort((x, y) => x - y); const limit = on[(on.length * 0.6) | 0] * 1.3 + 6;
    for (const o of all) {
      const near = Array.from({ length: 13 }, () => []);
      for (let i = 0; i < n; i++) if (Math.abs(O[i] - o) < 4) near[((xs[i] + U / 2) / U * 13) | 0].push(O[i] - o);
      const off = near.map((l) => (l.length < 5 ? null : l.sort((x, y) => x - y)[l.length >> 1]));
      const at13 = (t) => { let a = Math.floor(t), b = a + 1; while (a >= 0 && off[a] == null) a--; while (b < 13 && off[b] == null) b++; if (a < 0) return b < 13 ? off[b] : 0; if (b > 12) return off[a]; return off[a] + (off[b] - off[a]) * (t - a) / (b - a); };
      for (let u = 0; u < U; u++) {
        const c = Math.round(o + at13(u / U * 13 - 0.5) + (S0 + S1 * (o / V - 0.5)) * (u - U / 2)); if (c < 7 || c >= V - 7) continue;
        let bd = 0, bj = 0; for (let j = -2; j <= 2; j++) { const d = D[at(u, c + j)]; if (d > bd) { bd = d; bj = j; } }
        const side = Math.min(D[at(u, c + bj - 5)], D[at(u, c + bj + 5)]);
        if (bd > limit || bd - side < 4 || side > low) continue; // leave lines under colouring alone
        for (let j = bj - 3; j <= bj + 3; j++) { const p = at(u, c + j); if (D[p] <= limit) { D[p] = Math.min(D[p], low * 0.5); wipe[p] = 1; removed++; } }
      }
    }
  }
  return removed;
}

const crop = (lab, W, c, id) => { const m = new Uint8Array(c.w * c.h); for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) if (lab[(c.y + y) * W + c.x + x] === id) m[y * c.w + x] = 1; return m; };

function hullArea(mask, w, h) {
  const { L, R } = hullSpans(mask, w, h, 0); let a = 0; for (let y = 0; y < h; y++) a += Math.max(0, Math.min(w - 1, R[y]) - Math.max(0, L[y]) + 1); return a || 1;
}

/** A long thin strip with different brightness on its two sides is the border of the sheet, not a drawn stick. */
function isPaperEdge({ data, width: W, height: H }, o, scale) {
  let sx = 0, sy = 0, xx = 0, yy = 0, xy = 0, n = 0;
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) if (o.mask[y * o.w + x]) { sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y; n++; }
  sx /= n; sy /= n; xx = xx / n - sx * sx; yy = yy / n - sy * sy; xy = xy / n - sx * sy;
  const t = Math.hypot((xx - yy) / 2, xy), long = Math.sqrt(12 * ((xx + yy) / 2 + t)), wide = Math.sqrt(12 * Math.max(0, (xx + yy) / 2 - t));
  if (wide > 26 * scale || long < wide * 4.5) return false;
  const a = Math.atan2(2 * xy, xx - yy) / 2, ux = Math.cos(a), uy = Math.sin(a), off = wide / 2 + 16 * scale, side = [0, 0]; let k = 0;
  for (let i = -8; i <= 8; i++) {
    const v = [1, -1].map((d) => { const x = Math.round(o.x + sx + ux * i / 20 * long - uy * off * d), y = Math.round(o.y + sy + uy * i / 20 * long + ux * off * d); if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return null; let s = 0; for (let j = -1; j < 2; j++) for (let l = -1; l < 2; l++) { const p = ((y + j) * W + x + l) * 4; s += data[p] + data[p + 1] + data[p + 2]; } return s; });
    if (v[0] !== null && v[1] !== null) { side[0] += v[0]; side[1] += v[1]; k++; }
  }
  return k < 4 || Math.abs(side[0] - side[1]) > 0.07 * Math.max(side[0], side[1]);
}

/** A side left open, such as a car without a line along the bottom: fill what has ink in at least three directions. */
function fillOpen(o) {
  const { w, h, mask } = o, see = new Uint8Array(w * h), scan = (start, step, n) => { let on = 0; for (let i = 0, p = start; i < n; i++, p += step) { if (mask[p]) on = 1; see[p] += on; } };
  for (let y = 0; y < h; y++) { scan(y * w, 1, w); scan(y * w + w - 1, -1, w); }
  for (let x = 0; x < w; x++) { scan(x, w, h); scan((h - 1) * w + x, -w, h); }
  let area = 0; for (let i = 0; i < see.length; i++) if (see[i] > 2) area++;
  if (area > o.area * 1.6) { for (let i = 0; i < see.length; i++) mask[i] = see[i] > 2 ? 1 : mask[i]; o.area = mask.reduce((a, b) => a + b, 0); }
}

/**
 * @param image {data,width,height} around 1200 px on the long side
 * @param opts.sensitivity 0..1, 0.5 normal; higher picks up fainter lines
 * @param opts.drawn drawn on the screen: all of it is paper, so a big box is a car and never the sheet
 * @returns {{width,height,clean,pieces:{x,y,w,h,mask,area}[],info}} coordinates in image pixels
 */
export function segment(image, { sensitivity = 0.5, sheet = -1, drawn = false } = {}) {
  const { width: W, height: H } = image, scale = Math.max(W, H) / 1200;
  const { c, bw, bh } = blockColours(image), { lab, regs } = smoothRegions(c, bw, bh);
  let maxL = 0; for (const r of regs) if (r.n > bw * bh * 0.01) maxL = Math.max(maxL, r.r + 2 * r.g + r.b);
  let main = regs[0], bestS = -1;
  for (const r of regs) {
    const l = (r.r + 2 * r.g + r.b) / (maxL || 1), mx = Math.max(r.r, r.g, r.b), sat = 1 - Math.min(r.r, r.g, r.b) / mx;
    const s = Math.pow(r.centre, 0.8) * l * l * l * Math.pow(1 - sat * 0.9, 2);
    if (s > bestS) { bestS = s; main = r; }
  }
  if (sheet >= 0) main = regs[sheet];
  const P = new Uint8Array(bw * bh); for (let i = 0; i < P.length; i++) P[i] = lab[i] === main.id ? 1 : 0;
  // other blocks that match the paper next to them, then neutral darker areas from the edge: hand and phone shadows
  let bg = infill(c, erodeBlocks(P, bw, bh), bw, bh);
  for (let pass = 0; pass < 2; pass++) {
    const stat = regs.map(() => null);
    for (let i = 0; i < P.length; i++) {
      if (P[i]) continue;
      const r = c[i * 3] / bg[i * 3], g = c[i * 3 + 1] / bg[i * 3 + 1], b = c[i * 3 + 2] / bg[i * 3 + 2], lo = Math.min(r, g, b), hi = Math.max(r, g, b);
      if (lo > 0.9 && hi < 1.12) { P[i] = 1; continue; }
      const s = stat[lab[i]] || (stat[lab[i]] = { n: 0, ok: 0 }); s.n++; if (hi - lo < 0.09 * hi + 0.02 && lo > 0.4 && hi < 1) s.ok++;
    }
    for (const r of regs) { const s = stat[r.id]; if (s && r.border && r.n > bw * bh * 0.006 && s.ok > s.n * 0.85) for (let i = 0; i < P.length; i++) if (lab[i] === r.id) P[i] = 1; }
    bg = infill(c, erodeBlocks(P, bw, bh), bw, bh);
  }
  let clean = flatten(image, bg, bw, bh);
  const D = inkStrength(clean, W, H);

  // Noise on plain paper sets the lowest usable threshold, per 80 px tile: shadows are much noisier than lit paper.
  const k = Math.pow(2.4, (0.5 - clamp(sensitivity, 0, 1)) * 2), T = 80, tw = Math.ceil(W / T), th = Math.ceil(H / T), tile = new Float32Array(tw * th), sig = [], hist = new Uint32Array(256);
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    hist.fill(0); let n = 0;
    for (let y = ty * T; y < Math.min(H, ty * T + T); y += 2) for (let x = tx * T; x < Math.min(W, tx * T + T); x += 2) if (P[((y / B) | 0) * bw + ((x / B) | 0)]) { hist[D[y * W + x]]++; n++; }
    if (n < 250) { tile[ty * tw + tx] = -1; continue; }
    const pct = (q) => { let s = 0; for (let i = 0; i < 256; i++) { s += hist[i]; if (s >= n * q) return i; } return 255; };
    const p50 = pct(0.5), s = Math.max(1, (pct(0.7) - p50) / 0.524); sig.push(s); tile[ty * tw + tx] = p50 + (sensitivity > 0.7 ? 3 : 4.2) * s;
  }
  sig.sort((a, b) => a - b); const known = [...tile].filter((v) => v >= 0).sort((a, b) => a - b), sigma = sig[sig.length >> 1] || 1, typical = known[known.length >> 1] || 0;
  const low = clamp(Math.max(20 * k, typical), 8, 140), high = Math.max(low * 1.35, 38 * k);
  // Pencil shading also looks like noise, so a tile may only go as high as its darkness explains.
  const lit = (i) => { const o = (Math.min(bh - 1, ((((i / tw) | 0) + 0.5) * T / B) | 0) * bw + Math.min(bw - 1, (((i % tw) + 0.5) * T / B) | 0)) * 3 + 1; return bg[o]; }, lights = [...tile.keys()].filter((i) => tile[i] >= 0).map(lit).sort((a, b) => a - b), usual = lights[lights.length >> 1] || 1;
  for (let i = 0; i < tile.length; i++) tile[i] = clamp(Math.max(low, tile[i] < 0 ? 0 : Math.min(tile[i], typical * 1.1 * Math.max(1, (usual / lit(i)) ** 1.3))), 8, 140);
  const wipe = new Uint8Array(W * H), ruled = removeRuling(D, (p) => P[(((p / W) | 0) / B | 0) * bw + ((p % W) / B | 0)], W, H, low, wipe);

  const ink = new Uint8Array(W * H), strong = new Uint8Array(W * H);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0, row = ((y / T) | 0) * tw; x < W; x++, i++) { const t = tile[row + ((x / T) | 0)]; if (D[i] > t) { ink[i] = 1; if (D[i] > high && D[i] > t * 1.2) strong[i] = 1; } }
  const dist = distance(ink, W, H), seedsAll = []; let seeds = seedsAll;
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) { const p = by * bw + bx; if (P[p]) { const x = Math.min(W - 1, bx * B + 4), y = Math.min(H - 1, by * B + 4); seedsAll.push(y * W + x); } }

  const run = (r) => outsideOf(ink, dist, seeds, W, H, r);
  const r1 = Math.max(2, Math.round(4 * scale)); let first = run(r1), spans = hullSpans(first.flood, W, H, 7 * scale);
  // a bright table can win over the paper; then the sheet itself shows up as one big, straight-edged piece: go inside it
  const sheetOf = () => { const C = components(pieceMask(first.out), W, H), o = C.list.reduce((a, b) => (b.area > (a?.area || 0) ? b : a), null); return o && o.area > W * H * 0.25 && o.area / hullArea(crop(C.lab, W, o, o.id), o.w, o.h) > 0.95 ? (p) => C.lab[p] === o.id : null; };
  const pieceMask = (out) => { const m = new Uint8Array(W * H); for (let y = 0; y < H; y++) { const a = Math.max(0, Math.ceil(spans.L[y])), b = Math.min(W - 1, Math.floor(spans.R[y])); for (let x = a; x <= b; x++) if (!out[y * W + x]) m[y * W + x] = 1; } return m; };
  const within = !drawn && sheetOf();
  if (within) { // start again from the sheet when the table was taken for paper
    const votes = new Map(); for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) if (within(Math.min(H - 1, by * B + 4) * W + Math.min(W - 1, bx * B + 4))) { const l = lab[by * bw + bx]; votes.set(l, (votes.get(l) || 0) + 1); }
    const id = [...votes].reduce((a, b) => (b[1] > a[1] ? b : a))[0]; if (sheet < 0 && id !== main.id) return segment(image, { sensitivity, sheet: id });
    const s = seedsAll.filter(within); if (s.length > 200) { seeds = s; first = run(r1); spans = hullSpans(first.flood, W, H, 7 * scale); }
  }
  const minArea = 260 * scale * scale, minDim = 17 * scale;
  const good = (o) => {
    const size = Math.max(o.w, o.h), thick = o.area / size;
    if (o.area < minArea || size < minDim || o.hi < Math.max(14, o.area * 0.004)) return false;
    if (o.edge && (thick < 14 * scale || o.edge > (o.w + o.h) * 0.75)) return false;         // paper edge, table slivers
    if (!drawn && o.w > W * 0.6 && o.h > H * 0.6 && o.area < o.w * o.h * 0.12) return false;           // frame around everything
    return thick > (o.hi < o.area * 0.5 ? 9 : 3) * scale;                                     // faint lines alone: creases, edges
  };
  const A = components(pieceMask(first.out), W, H, strong, spans);
  let found = A.list.filter(good).map((o) => ({ ...o, mask: crop(A.lab, W, o, o.id) }));
  let stray = 0; for (const o of A.list) if (!found.some((f) => f.id === o.id) && !o.edge) stray += o.hi; // broken strokes too small to be pieces
  const hollow = stray > 120 * scale || found.some((o) => o.area > 900 && o.area / hullArea(o.mask, o.w, o.h) < 0.42);
  if (hollow) for (const mul of [2.5, 5]) {  // an outline with a wider gap: accept a stronger closing only where it gains an interior
    const r = Math.round(r1 * mul), C = components(pieceMask(run(r).out), W, H, strong, spans);
    for (const o of C.list) {
      if (!good(o) || (!drawn && o.area > W * H * 0.25 && o.area / hullArea(crop(C.lab, W, o, o.id), o.w, o.h) > 0.93)) continue; // not the sheet itself
      const inside = found.filter((f) => { let n = 0, t = 0; for (let i = 0; i < f.mask.length; i += 7) if (f.mask[i]) { t++; if (C.lab[(f.y + ((i / f.w) | 0)) * W + f.x + (i % f.w)] === o.id) n++; } return n > t * 0.6; });
      const sum = inside.reduce((s, f) => s + f.area, 0);
      if (inside.length ? o.area > sum * 1.6 : o.area > 3000 * scale * scale && o.hi < o.area * 0.3) found = [...found.filter((f) => !inside.includes(f)), { ...o, mask: crop(C.lab, W, o, o.id) }];
    }
  }
  found = found.filter((o) => drawn || !isPaperEdge(image, o, scale));
  for (const o of found) if (o.area > 900 && o.area / hullArea(o.mask, o.w, o.h) < 0.42) fillOpen(o);
  found.sort((a, b) => b.area - a.area);
  const top = found[0]?.area || 0; found = found.filter((o) => o.area > top * 0.004).slice(0, 14);

  // second lighting map, ignoring everything inside the pieces, so pale colouring is not mistaken for paper
  const Q = P.slice();
  for (const o of found) for (let y = 0; y < o.h; y += 4) for (let x = 0; x < o.w; x += 4) if (o.mask[y * o.w + x]) Q[(((o.y + y) / B) | 0) * bw + (((o.x + x) / B) | 0)] = 0;
  clean = flatten(image, infill(c, erodeBlocks(Q, bw, bh), bw, bh), bw, bh, clean);
  if (ruled) for (let i = 0; i < wipe.length; i++) if (wipe[i]) clean[i * 4] = clean[i * 4 + 1] = clean[i * 4 + 2] = 255;
  enliven(clean, found, W, low);
  let paper = 0; for (let y = 0; y < H; y++) paper += Math.max(0, spans.R[y] - spans.L[y]);
  return {
    width: W, height: H, clean, pieces: found.map(({ x, y, w, h, mask, area }) => ({ x, y, w, h, mask, area })),
    info: { paper: paper / (W * H), ruled: ruled > 0, threshold: low, noise: sigma, dark: maxL / 4 < 60 },
  };
}

/** Paper noise goes to pure white, faint ink gets darker, colours a little stronger. */
function enliven(clean, pieces, W, low) {
  const h = new Uint32Array(256); let n = 0;
  for (const o of pieces) for (let y = 0; y < o.h; y += 2) for (let x = 0; x < o.w; x += 2) if (o.mask[y * o.w + x]) { const i = ((o.y + y) * W + o.x + x) * 4, d = 255 - Math.min(clean[i], clean[i + 1], clean[i + 2]); if (d > low) { h[d]++; n++; } }
  let s = 0, p85 = 200; for (let i = 0; i < 256; i++) { s += h[i]; if (s >= n * 0.85) { p85 = i; break; } }
  const gain = clamp(205 / Math.max(60, p85), 1, 2), a = Math.min(20, low * 0.8), b = a + 26;
  for (let i = 0; i < clean.length; i += 4) {
    const r = clean[i], g = clean[i + 1], bl = clean[i + 2], d = 255 - (r < g ? (r < bl ? r : bl) : g < bl ? g : bl);
    if (d <= a) { clean[i] = clean[i + 1] = clean[i + 2] = 255; continue; }
    const t = d >= b ? 1 : (d - a) / (b - a), dr = (255 - r) * gain, dg = (255 - g) * gain, db = (255 - bl) * gain, m = dr * 0.3 + dg * 0.55 + db * 0.15;
    const c = Math.max(dr, dg, db) - Math.min(dr, dg, db), s = c < 24 ? 0.35 : c > 70 ? 1.24 : 0.35 + 0.89 * (c - 24) / 46; // greys stay grey, colours get stronger
    clean[i] = 255 - (m + (dr - m) * s) * t; clean[i + 1] = 255 - (m + (dg - m) * s) * t; clean[i + 2] = 255 - (m + (db - m) * s) * t;
  }
}

/** RGBA cut-out of one piece with smoothed edge and a thin white paper margin. `others` keep their own pixels. */
export function extractPiece({ clean, width: W, height: H }, piece, others = [], margin = 5) {
  const pad = margin + 4, w = piece.w + pad * 2, h = piece.h + pad * 2, m = new Uint8Array(w * h), no = new Uint8Array(w * h);
  for (let y = 0; y < piece.h; y++) m.set(piece.mask.subarray(y * piece.w, (y + 1) * piece.w), (y + pad) * w + pad);
  const ox = piece.x - pad, oy = piece.y - pad;
  for (const o of others) {
    if (o === piece || o.x > ox + w || o.y > oy + h || o.x + o.w < ox || o.y + o.h < oy) continue;
    for (let y = Math.max(0, oy - o.y); y < Math.min(o.h, oy + h - o.y); y++) for (let x = Math.max(0, ox - o.x); x < Math.min(o.w, ox + w - o.x); x++) if (o.mask[y * o.w + x]) no[(o.y + y - oy) * w + o.x + x - ox] = 1;
  }
  const outD = distance(m, w, h), inD = distance(m, w, h, true); let sd = new Float32Array(w * h);
  for (let i = 0; i < sd.length; i++) sd[i] = (Math.min(outD[i], 60) - Math.min(inD[i], 60)) / 3;
  sd = box(box(sd, w, h, 2), w, h, 2);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, X = ox + x, Y = oy + y, i = p * 4; let a = m[p] ? 1 : clamp(margin - sd[p] + 0.5, 0, 1); if (no[p] && !m[p]) a = 0;
    const q = X >= 0 && Y >= 0 && X < W && Y < H ? (Y * W + X) * 4 : -1, near = outD[p] <= 6 && !no[p];
    data[i] = q < 0 || !near ? 255 : clean[q]; data[i + 1] = q < 0 || !near ? 255 : clean[q + 1]; data[i + 2] = q < 0 || !near ? 255 : clean[q + 2]; data[i + 3] = a * 255;
  }
  return { data, width: w, height: h, x: ox, y: oy };
}
function box(s, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { let a = 0; for (let x = -r; x <= r; x++) a += s[y * w + clamp(x, 0, w - 1)]; for (let x = 0; x < w; x++) { t[y * w + x] = a / n; a += s[y * w + Math.min(w - 1, x + r + 1)] - s[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let a = 0; for (let y = -r; y <= r; y++) a += t[clamp(y, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = a / n; a += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return o;
}

/** Join pieces into one; close neighbours are bridged with paper. */
export function mergePieces(list) {
  const x = Math.min(...list.map((p) => p.x)), y = Math.min(...list.map((p) => p.y)), w = Math.max(...list.map((p) => p.x + p.w)) - x, h = Math.max(...list.map((p) => p.y + p.h)) - y;
  const mask = new Uint8Array(w * h);
  for (const p of list) for (let j = 0; j < p.h; j++) for (let i = 0; i < p.w; i++) if (p.mask[j * p.w + i]) mask[(p.y - y + j) * w + p.x - x + i] = 1;
  // a paper bridge at the closest point of every part to the ones already joined
  const joined = [list[0]];
  for (const p of list.slice(1)) {
    const m = new Uint8Array(w * h); for (const q of joined) for (let j = 0; j < q.h; j++) for (let i = 0; i < q.w; i++) if (q.mask[j * q.w + i]) m[(q.y - y + j) * w + q.x - x + i] = 1;
    const d = distance(m, w, h); let best = 1e9, at = 0;
    for (let j = 0; j < p.h; j++) for (let i = 0; i < p.w; i++) if (p.mask[j * p.w + i]) { const k = (p.y - y + j) * w + p.x - x + i; if (d[k] < best) { best = d[k]; at = k; } }
    let cur = at; const half = 5;
    for (let guard = 0; d[cur] > 0 && guard < 3000; guard++) {
      const cx = cur % w, cy = (cur / w) | 0;
      for (let j = -half; j <= half; j++) for (let i = -half; i <= half; i++) if (i * i + j * j <= half * half && cx + i >= 0 && cy + j >= 0 && cx + i < w && cy + j < h) mask[(cy + j) * w + cx + i] = 1;
      let nx = cur; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (cx + i >= 0 && cy + j >= 0 && cx + i < w && cy + j < h && d[cur + j * w + i] < d[nx]) nx = cur + j * w + i;
      if (nx === cur) break; cur = nx;
    }
    joined.push(p);
  }
  let area = 0; for (const v of mask) area += v;
  return { x, y, w, h, mask, area };
}

/** Scissors: cut along a line (image pixels). Returns the resulting pieces; one entry when nothing came apart. */
export function cutPiece(piece, ax, ay, bx, by, width = 5) {
  const m = piece.mask.slice(), len = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / len, uy = (by - ay) / len;
  for (let y = 0; y < piece.h; y++) for (let x = 0; x < piece.w; x++) {
    const dx = piece.x + x - ax, dy = piece.y + y - ay, t = dx * ux + dy * uy;
    if (t > -4 && t < len + 4 && Math.abs(dx * uy - dy * ux) <= width / 2) m[y * piece.w + x] = 0;
  }
  const C = components(m, piece.w, piece.h), keep = C.list.filter((o) => o.area > Math.max(150, piece.area * 0.01));
  if (keep.length < 2) return [piece];
  return keep.sort((a, b) => b.area - a.area).map((o) => ({ x: piece.x + o.x, y: piece.y + o.y, w: o.w, h: o.h, area: o.area, mask: crop(C.lab, piece.w, o, o.id) }));
}

/** Shape numbers for guessing what a piece is. round: 0..1. */
export function shapeOf(piece) {
  const { w, h, mask } = piece, cx = (w - 1) / 2, cy = (h - 1) / 2, rs = [];
  for (let k = 0; k < 48; k++) { const a = k / 48 * Math.PI * 2, dx = Math.cos(a) * w / 2, dy = Math.sin(a) * h / 2; let r = 0; for (let t = 1.35; t > 0.05; t -= 0.02) { const x = Math.round(cx + dx * t), y = Math.round(cy + dy * t); if (x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x]) { r = t; break; } } rs.push(r); }
  const mean = rs.reduce((a, b) => a + b) / rs.length, dev = Math.sqrt(rs.reduce((a, b) => a + (b - mean) ** 2, 0) / rs.length), fill = piece.area / (Math.PI / 4 * w * h), asp = Math.min(w, h) / Math.max(w, h);
  return { aspect: w / h, fill: piece.area / (w * h), round: clamp(1 - dev * 4.2, 0, 1) * clamp(1 - Math.abs(fill - 1) * 2.2, 0, 1) * clamp((asp - 0.55) / 0.25, 0, 1) };
}

/** 'body' | 'wheel' | 'part' for each piece: largest is the body, round and clearly smaller ones are wheels. */
export function classify(pieces) {
  if (!pieces.length) return [];
  const s = pieces.map(shapeOf); let b = 0;
  const weight = (i) => pieces[i].w * pieces[i].h * (0.4 + 0.6 * s[i].fill) * (s[i].round > 0.6 ? 0.35 : 1) * (s[i].aspect < 0.6 ? 0.6 : 1);
  pieces.forEach((_, i) => { if (weight(i) > weight(b)) b = i; });
  const size = pieces.map((p) => Math.max(p.w, p.h)), round = s.map((q, i) => i !== b && q.round > 0.42), pair = (i) => round.some((r, j) => r && j !== i && Math.abs(size[i] - size[j]) < size[i] * 0.3);
  return pieces.map((_, i) => i === b ? 'body' : round[i] && (size[i] < pieces[b].w * 0.62 || pair(i)) ? 'wheel' : 'part');
}

/** Look for a pair of drawn wheels in the lower part of a body cut-out. Fractions of the image; null when unsure. */
export function findWheels({ data, width: W, height: H }) {
  const w = 160, k = W / w, h = Math.max(10, Math.round(H / k)), dark = new Uint8Array(w * h), solid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let d = 0, a = 0; const X0 = Math.floor(x * k), X1 = Math.max(X0 + 1, Math.floor((x + 1) * k)), Y0 = Math.floor(y * k), Y1 = Math.max(Y0 + 1, Math.floor((y + 1) * k));
    for (let Y = Y0; Y < Y1 && Y < H; Y++) for (let X = X0; X < X1 && X < W; X++) { const i = (Y * W + X) * 4; if (data[i + 3] > 128) { a = 1; d = Math.max(d, 255 - Math.max(data[i], data[i + 1], data[i + 2])); } }
    solid[y * w + x] = a; dark[y * w + x] = a && d > 110 ? 1 : 0;
  }
  const cos = [], sin = []; for (let a = 0; a < 32; a++) { cos.push(Math.cos(a / 16 * Math.PI)); sin.push(Math.sin(a / 16 * Math.PI)); }
  const hits = [];
  for (let r = 9; r <= 32; r++) for (let y = Math.round(h * 0.45); y + r <= h + 3; y++) for (let x = r - 3; x <= w - r + 3; x++) {
    if (y + r < h * 0.8) continue;
    let on = 0, off = 0;
    for (let a = 0; a < 32; a++) {
      let hit = 0; for (let e = -1; e < 2 && !hit; e++) { const X = Math.round(x + cos[a] * (r + e)), Y = Math.round(y + sin[a] * (r + e)); if (X >= 0 && Y >= 0 && X < w && Y < h && dark[Y * w + X]) hit = 1; }
      on += hit;
      if (sin[a] > 0.25) { const X = Math.round(x + cos[a] * (r + 5)), Y = Math.round(y + sin[a] * (r + 5)); if (X >= 0 && Y >= 0 && X < w && Y < h && solid[Y * w + X] && dark[Y * w + X]) off++; }
      if (a === 15 && on < 9) break;
    }
    const s = on / 32 - off / 13 * 0.7; if (s > 0.74) hits.push({ x, y, r, s: s + r * 0.002 });
  }
  hits.sort((a, b) => b.s - a.s); const pick = [];
  for (const c of hits) { if (pick.every((q) => Math.hypot(q.x - c.x, q.y - c.y) > (q.r + c.r) * 0.85)) pick.push(c); if (pick.length > 7) break; }
  let best = null, bs = 0;
  for (const a of pick) for (const b of pick) {
    if (b.x - a.x < (a.r + b.r) * 1.05) continue;
    const s = a.s + b.s - Math.abs(a.r - b.r) / Math.max(a.r, b.r) * 1.2 - Math.abs(a.y - b.y) / h * 1.5 + (b.x - a.x) / w * 0.25;
    if (s > bs) { bs = s; best = [a, b]; }
  }
  return best && bs > 1.55 ? best.map((c) => ({ x: (c.x + 0.5) / w, y: (c.y + 0.5) / h, size: clamp((c.r * 2 + 2) / w, 0.1, 0.5) })) : null;
}

/** Angle (radians) of the line the drawing would rest on if stood on a table; used to level a tilted photo. */
export function restAngle({ w, h, mask }) {
  const pts = []; let sx = 0, n = 0;
  for (let x = 0; x < w; x++) { let b = -1; for (let y = h - 1; y >= 0; y--) if (mask[y * w + x]) { if (b < 0) b = y; sx += x; n++; } if (b >= 0) pts.push([x, b]); }
  const cx = sx / (n || 1), tol = 1.5 + w * 0.006; let best = w * 0.3, sum = 0, k = 0;
  for (let t = -0.4; t <= 0.4001; t += 0.005) { // the tilt with the widest contact on both sides of the middle
    const s = Math.sin(t), c = Math.cos(t); let low = -1e9; for (const p of pts) low = Math.max(low, p[1] * c - p[0] * s);
    let a = 1e9, b = -1; for (const p of pts) if (p[1] * c - p[0] * s > low - tol) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); }
    if (a > cx || b < cx || b - a < best - 1) continue;
    if (b - a > best + w * 0.02) { best = b - a; sum = t; k = 1; } else { sum += t; k++; }
  }
  return k ? sum / k : 0;
}
