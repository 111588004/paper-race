// Two small tileable textures baked once on the CPU and shared by every material. Mip-mapping is what keeps the detail
// quiet when the camera is far away: colour detail averages out and the slope channels average to zero (flat).
//   paper: r = blotch, g = fibres, ba = surface slope.   wood (u runs along the grain): r = grain, g = pores, ba = slope.
import * as THREE from '/vendor/three.module.js';

const N = 256;
const fract = (v) => v - Math.floor(v);
const hash = (x, y, s) => fract(Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453);
// Value noise with px * py cells over the tile.
function vnoise(u, v, px, py, s) {
  const x = u * px, y = v * py, i = Math.floor(x), j = Math.floor(y);
  let fx = x - i, fy = y - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const w = (a, n) => ((a % n) + n) % n;
  const a = hash(w(i, px), w(j, py), s), b = hash(w(i + 1, px), w(j, py), s), c = hash(w(i, px), w(j + 1, py), s), d = hash(w(i + 1, px), w(j + 1, py), s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (u, v, px, py, s, o) => { let r = 0, a = 0.5, t = 0; for (let k = 0; k < o; k++) { r += a * vnoise(u, v, px << k, py << k, s + k); t += a; a *= 0.5; } return r / t; };

function bake(red, green, height, slope) {
  const h = new Float32Array(N * N), d = new Uint8Array(N * N * 4), byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = height(i, j);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = (j * N + i) * 4, at = (a, b) => h[((b + N) % N) * N + ((a + N) % N)];
    d[o] = byte(red(i, j)); d[o + 1] = byte(green(i, j));
    d[o + 2] = byte(0.5 + (at(i + 1, j) - at(i - 1, j)) * slope); d[o + 3] = byte(0.5 + (at(i, j + 1) - at(i, j - 1)) * slope);
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

let paper, wood;
export function paperNoise() {
  if (paper) return paper;
  // Fibres: short curved strokes stamped into the tile, plus fine tooth.
  const f = new Float32Array(N * N);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 900; k++) {
    let x = rnd() * N, y = rnd() * N, a = rnd() * Math.PI * 2; const len = 8 + rnd() * 26, bend = (rnd() - 0.5) * 0.12, v = rnd() < 0.5 ? 0.5 : -0.4;
    for (let t = 0; t < len; t++) { const o = (Math.floor(y) & 255) * N + (Math.floor(x) & 255); f[o] = f[o] * 0.4 + v * Math.sin((t / len) * Math.PI); x += Math.cos(a); y += Math.sin(a); a += bend; }
  }
  const soft = (i, j) => { let r = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) r += f[((j + b) & 255) * N + ((i + a) & 255)] * (a || b ? 0.09 : 0.28); return r; };
  const tooth = (i, j) => vnoise(i / N, j / N, 128, 128, 3) - 0.5;
  paper = bake((i, j) => fbm(i / N, j / N, 4, 4, 11, 4), (i, j) => 0.5 + soft(i, j) * 0.8 + tooth(i, j) * 0.35, (i, j) => soft(i, j) * 0.8 + tooth(i, j) * 0.6 + fbm(i / N, j / N, 6, 6, 5, 2) * 0.25, 0.7);
  return paper;
}
export function woodNoise() {
  if (wood) return wood;
  const grain = (i, j) => {
    const u = i / N, v = j / N, warp = (fbm(u, v, 2, 3, 21, 3) - 0.5) * 3.2;
    const ring = fract(v * 9 + warp), r = ring < 0.82 ? ring / 0.82 : (1 - ring) / 0.18; // slow light side, sharp dark side
    return 0.62 * (1 - r * r) + 0.38 * fbm(u, v, 3, 48, 31, 2);
  };
  const pore = (i, j) => { const p = vnoise(i / N, j / N, 14, 128, 41) * vnoise(i / N, j / N, 6, 100, 43); return p > 0.5 ? 1 - (p - 0.5) * 2.4 : 1; };
  wood = bake(grain, pore, (i, j) => grain(i, j) * 0.6 + pore(i, j) * 0.7 + fbm(i / N, j / N, 2, 8, 9, 2) * 0.8, 0.7);
  return wood;
}
