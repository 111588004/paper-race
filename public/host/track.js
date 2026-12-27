// Pure track geometry: no DOM, no three. Units: a car is about 2.7 long. x right, z towards the camera, y up.
// Corners of the course as [x, z, radius]; every bend is a true arc, so the tightest radius is known.
const CORNERS = [
  [21.6, 11.2, 5], [22.4, -0.4, 4.6], [4, 1, 30], [-9, -0.6, 30], [-21.4, 0.4, 4.4], [-22, -10.6, 4.8], [-6, -11.2, 40],
  [22.2, -11.2, 2.85], [22.2, -5.5, 2.75], [1.6, -5.6, 4], [-5.4, 5.6, 4], [-14, 5.3, 20], [-22.2, 5.5, 2.8], [-22.2, 11.1, 2.8],
];
export const HALF = 2.3;          // half road width
export const GATES = 14;          // ordered checkpoints per lap, gate 0 = start line
export const BOUNDS = { x: 24.4, z: 14 };
const STEP = 0.25;
const BRIDGE_H = 2.7, LEDGE_H = 0.95;

const smooth = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

function build() {
  const raw = [[-9, 11.12]];
  const push = (x, z) => { const p = raw[raw.length - 1], d = Math.hypot(x - p[0], z - p[1]), n = Math.max(1, Math.round(d / 0.1)); for (let i = 1; i <= n; i++) raw.push([p[0] + (x - p[0]) * i / n, p[1] + (z - p[1]) * i / n]); };
  CORNERS.forEach(([x, z, r], i) => {
    const m = CORNERS.length, a = CORNERS[(i + m - 1) % m], b = CORNERS[(i + 1) % m];
    const la = Math.hypot(a[0] - x, a[1] - z), lb = Math.hypot(b[0] - x, b[1] - z);
    const ux = (a[0] - x) / la, uz = (a[1] - z) / la, vx = (b[0] - x) / lb, vz = (b[1] - z) / lb;
    const half = Math.acos(ux * vx + uz * vz) / 2, t = r / Math.tan(half);
    const bx = ux + vx, bz = uz + vz, bl = Math.hypot(bx, bz), cx = x + bx / bl * r / Math.sin(half), cz = z + bz / bl * r / Math.sin(half);
    const a0 = Math.atan2(z + uz * t - cz, x + ux * t - cx), a1 = Math.atan2(z + vz * t - cz, x + vx * t - cx);
    const da = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)), n = Math.max(3, Math.ceil(Math.abs(da) * r / 0.1));
    for (let k = 0; k <= n; k++) push(cx + Math.cos(a0 + da * k / n) * r, cz + Math.sin(a0 + da * k / n) * r);
  });
  push(raw[0][0], raw[0][1]);
  raw.pop();
  const acc = [0];
  for (let i = 1; i <= raw.length; i++) {
    const p = raw[i - 1], q = raw[i % raw.length];
    acc.push(acc[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  const L = acc[raw.length], N = Math.round(L / STEP), ds = L / N;
  const x = new Float64Array(N), z = new Float64Array(N), tx = new Float64Array(N), tz = new Float64Array(N);
  const k = new Float64Array(N), h = new Float64Array(N), wall = new Uint8Array(N);
  for (let i = 0, j = 0; i < N; i++) {
    const s = i * ds;
    while (acc[j + 1] < s) j++;
    const f = (s - acc[j]) / (acc[j + 1] - acc[j]), p = raw[j], q = raw[(j + 1) % raw.length];
    x[i] = p[0] + (q[0] - p[0]) * f; z[i] = p[1] + (q[1] - p[1]) * f;
  }
  for (let i = 0; i < N; i++) {
    const a = (i + N - 1) % N, b = (i + 1) % N, l = Math.hypot(x[b] - x[a], z[b] - z[a]);
    tx[i] = (x[b] - x[a]) / l; tz[i] = (z[b] - z[a]) / l;
  }
  for (let i = 0; i < N; i++) {
    const a = (i + N - 4) % N, b = (i + 4) % N;
    k[i] = Math.atan2(tx[a] * tz[b] - tz[a] * tx[b], tx[a] * tx[b] + tz[a] * tz[b]) / (8 * ds);
  }
  // The self crossing: two samples close in space, far apart along the track. The later one is the bridge.
  let best = 1e9, under = 0, over = 0;
  for (let i = 0; i < N; i++) for (let j = i + Math.round(20 / ds); j < N; j++) {
    if (N - (j - i) < 20 / ds) continue;
    const d = (x[i] - x[j]) ** 2 + (z[i] - z[j]) ** 2;
    if (d < best) { best = d; under = i; over = j; }
  }
  const sOver = over * ds;
  let li = 0, lb = 1e9;                                   // ledge: on the top straight, near x = 3
  for (let i = 0; i < N; i++) if (z[i] < -9) { const d = Math.abs(x[i] - 3); if (d < lb) { lb = d; li = i; } }
  const sLedge = li * ds, FLAT = 5, RAMP = 8.5, LRAMP = 5;
  for (let i = 0; i < N; i++) {
    const d = Math.abs(i * ds - sOver);
    if (d < FLAT + RAMP) { h[i] = BRIDGE_H * smooth((FLAT + RAMP - d) / RAMP); wall[i] = h[i] > 0.12 ? 1 : 0; }
    const e = sLedge - i * ds;
    if (e >= 0 && e < LRAMP) h[i] = LEDGE_H * (1 - e / LRAMP);
  }
  return { N, L, ds, x, z, tx, tz, k, h, wall, sOver, sUnder: under * ds, sLedge, FLAT, RAMP, LRAMP, BRIDGE_H, LEDGE_H, half: HALF };
}
export const track = build();

export const wrap = (s) => ((s % track.L) + track.L) % track.L;
// Sample index and fraction at s. The nudge keeps an exact sample position (i * ds) on its own sample: plain floor lands
// one early or not depending on the engine's last float digit.
const locate = (s) => { const q = wrap(s) / track.ds, i = Math.floor(q + 1e-6); return [i % track.N, Math.max(0, q - i)]; };
export const idx = (s) => locate(s)[0];
// Road height, smooth between samples; the drop of the ledge stays a clean edge.
export function heightAt(s) {
  const [i, f] = locate(s), a = track.h[i], b = track.h[(i + 1) % track.N];
  return Math.abs(b - a) > 0.5 ? a : a + (b - a) * f;
}
// Point at distance s along the track, lat units to the right of the driving direction.
export function at(s, lat = 0) {
  const t = track, [i, f] = locate(s), j = (i + 1) % t.N;
  const tx = t.tx[i] + (t.tx[j] - t.tx[i]) * f, tz = t.tz[i] + (t.tz[j] - t.tz[i]) * f, dh = t.h[j] - t.h[i];
  return { x: t.x[i] + (t.x[j] - t.x[i]) * f - tz * lat, z: t.z[i] + (t.z[j] - t.z[i]) * f + tx * lat, tx, tz, heading: Math.atan2(tz, tx), h: t.h[i] + (Math.abs(dh) > 0.5 ? 0 : dh * f), k: t.k[i] };
}
// Nearest centreline position, searched ONLY near `s`. A car that cuts across the room is therefore never
// re-attached to a later piece of track: that is what makes shortcuts worthless.
export function project(px, pz, s, reach = 1.5) {
  const t = track, n = Math.ceil(reach / t.ds), c = idx(s);
  let bi = 0, bd = 1e9;
  for (let o = -n; o <= n; o++) {
    const i = (c + o + t.N) % t.N, d = (px - t.x[i]) ** 2 + (pz - t.z[i]) ** 2;
    if (d < bd) { bd = d; bi = o; }
  }
  const i = (c + bi + t.N) % t.N, dx = px - t.x[i], dz = pz - t.z[i];
  const along = Math.max(-t.ds, Math.min(t.ds, dx * t.tx[i] + dz * t.tz[i]));
  const ns = i * t.ds + along;
  let delta = ns - wrap(s);
  if (delta > t.L / 2) delta -= t.L; else if (delta < -t.L / 2) delta += t.L;
  return { delta, lat: -dx * t.tz[i] + dz * t.tx[i], i, dist: Math.sqrt(bd) };
}
const sNear = (px, pz, lo = 0, hi = track.L) => {
  let b = 0, bd = 1e9;
  for (let i = 0; i < track.N; i++) { const s = i * track.ds; if (s < lo || s > hi) continue; const d = (track.x[i] - px) ** 2 + (track.z[i] - pz) ** 2; if (d < bd) { bd = d; b = s; } }
  return b;
};
const place = (s, lat, o) => { const p = at(s, lat); return { ...o, x: p.x, z: p.z, s, lat }; };

const sWind = sNear(9, 0, 0, track.L / 2);
// Solid things. r = collision radius.
export const SOLIDS = [
  place(sNear(-13, 0, 0, track.L * 0.6), 1.25, { kind: 'block', r: 0.75, letter: '紙' }),
  place(sNear(-13.4, 5.2, track.L / 2), -1.5, { kind: 'block', r: 0.75, letter: '車' }),
  place(sNear(-18.6, 5.2, track.L / 2), 1.6, { kind: 'eraser', r: 0.8 }),
  // Inside the tight corners, so cutting them costs more than driving round.
  { kind: 'ball', x: 18.4, z: -8.35, r: 0.5 }, { kind: 'tower', x: -18.5, z: 8.3, r: 0.5 }, { kind: 'cup', x: 16.8, z: 5.6, r: 1.15 },
  { kind: 'yarn', x: -16.6, z: -5.7, r: 1.4 },
];
export const WINDUP = { r: 0.7, s: sWind, range: 2.9, period: 6.5 };
export const windupAt = (time) => { const a = (time / WINDUP.period) * Math.PI * 2, p = at(WINDUP.s, Math.sin(a) * WINDUP.range); return { x: p.x, z: p.z, dir: Math.cos(a) }; };
// Light wooden cubes cars can plough through.
export const LOOSE = [[-0.5, 0], [0.4, -0.6], [0.4, 0.6], [1.3, -1.1], [1.3, 0], [1.3, 1.1]].map(([a, l]) => place(sNear(21.4, 6.2, 0, 80) + 6.5 + a, l, { r: 0.32 }));
const S = track.L;
export const STARS = [[0.085, 1.2], [0.15, -1.3], [0.27, 1.2], [0.36, -1.1], [0.47, 0], [0.55, 1.4], [0.64, -1.3], [0.735, 0], [0.8, 1.0], [0.93, -1.2]].map(([f, l]) => place(f * S, l, {}));
// Two columns, staggered, behind the start line. Seats alternate sides.
export const gridSlot = (n) => at(-2.4 - Math.floor(n / 2) * 3.5 - (n % 2) * 1.5, n % 2 ? 1.05 : -1.05);
export const gridProg = (n) => -2.4 - Math.floor(n / 2) * 3.5 - (n % 2) * 1.5;

// Tyre-change lane, on the infield (left) side of the start straight, just after the line. Everything is given in
// track terms (s along, lat to the right of travel) plus world points, so art can simply draw `path` and `boxes`.
// The lane runs in the middle with three boxes on each side; a car leaves the lane only at its own box.
const pitS = (x) => sNear(x, 11.15, 0, 45);
const PIT_LAT = -5, PIT_SIDE = 1.65;
const blend = (s, a, b) => smooth((s - a) / (b - a));
const pitS0 = pitS(-6.6), pitS1 = pitS(16), pitIn = pitS(-0.9), pitOut = pitS(12.6);
const pitBoxS = [3.2, 7.2, 11.2].map(pitS);
const JOIN = -1.5;                // lat where the lane leaves and rejoins the road
export const pitLat = (s) => JOIN + (PIT_LAT - JOIN) * blend(s, pitS0, pitIn) * (1 - blend(s, pitOut, pitS1));
const pitPoint = (s, lat) => { const p = at(s, lat); return { x: p.x, z: p.z, heading: p.heading, s, lat }; };
export const PIT = {
  width: 2, half: 1, lat: PIT_LAT,
  s0: pitS0, s1: pitS1,                               // lane begins / control returns
  mouth: { s0: pitS(-8), s1: pitS(-1.2), lat: -(HALF + 0.15), side: -1 },   // cross this lat inside this stretch to enter
  entry: pitPoint(pitS0, JOIN), exit: pitPoint(pitS1, JOIN),
  path: Array.from({ length: 61 }, (_, i) => { const s = pitS0 + (pitS1 - pitS0) * i / 60; return pitPoint(s, pitLat(s)); }),
  boxLength: 3.1, boxWidth: 1.5,
  boxes: Array.from({ length: 6 }, (_, seat) => ({ seat, ...pitPoint(pitBoxS[seat >> 1], PIT_LAT + (seat % 2 ? -PIT_SIDE : PIT_SIDE)) })),
};
// Where a guided car for `seat` runs at s: along the lane, into its box, and back to the lane.
export function pitRoute(seat, s) {
  const b = PIT.boxes[seat] || PIT.boxes[0], d = Math.abs(s - b.s), lane = pitLat(s);
  return lane + (b.lat - PIT_LAT) * smooth((3.7 - d) / 3.2);
}
