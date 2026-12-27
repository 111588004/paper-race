// Floor, road and everything that follows the centreline: tape, kerbs, bridge on books, jump ramp, pit lane, start line.
import * as THREE from '/vendor/three.module.js';
import { HALF, PIT, WINDUP, at, idx, track } from '../track.js';
import { COLORS } from '/shared/protocol.js';
import { Batch, FONT, INK, canvas, clamp, cyl, extrude, lerp, mat, pose, rbox, rng, starShape, texture } from './util.js';

export const ROAD = '#46536b', CREAM = '#fff3d6', BLOCKS = ['#e8573f', '#3f8fe0', '#f7bf2c', '#35b07c', '#f08a35', '#f4e3bd'];

// at() steps its height per sample; pictures and stars need it exact. near() rounds, where idx() floors on a knife edge.
const near = (s) => Math.round(s / track.ds) % track.N;
export function heightAt(s) { const q = (((s % track.L) + track.L) % track.L) / track.ds, i = Math.floor(q + 1e-6) % track.N, a = track.h[i], b = track.h[(i + 1) % track.N]; return Math.abs(a - b) > 0.5 ? a : a + (b - a) * Math.max(0, q - i); }

export function floorMesh(own) {
  const S = 1024, c = canvas(S, S), g = c.getContext('2d'), r = rng(11), rows = 7, h = S / rows;             // one tile = 16 units
  for (let k = 0; k < rows; k++) {
    const cut = 330 + r() * 360, off = r() * S;                                                                   // two or three boards per row, joints staggered, wrapping cleanly
    for (const [x0, w] of [[0, cut], [cut, S - cut]]) {
      const x = (x0 + off) % S, hue = 28 + r() * 4, l = 55 + r() * 7, seed = Math.floor(r() * 1e6);
      for (const dx of [0, -S]) {
        const q = rng(seed); g.save(); g.beginPath(); g.rect(x + dx, k * h, w, h); g.clip();
        g.fillStyle = `hsl(${hue} 40% ${l}%)`; g.fillRect(x + dx, k * h, w, h);
        for (let i = 0; i < 26; i++) { const y = k * h + q() * h, a = q() * 6; g.strokeStyle = `hsla(${hue - 5} 46% ${l - 16}% / ${0.08 + q() * 0.16})`; g.lineWidth = 1 + q() * 3; g.beginPath(); g.moveTo(x + dx, y); g.bezierCurveTo(x + dx + w * 0.3, y + Math.sin(a) * 9, x + dx + w * 0.6, y - Math.sin(a) * 9, x + dx + w, y + Math.cos(a) * 5); g.stroke(); }
        g.fillStyle = 'rgba(80,42,16,.4)'; g.fillRect(x + dx, k * h, 3, h); g.fillStyle = 'rgba(255,226,170,.22)'; g.fillRect(x + dx + 3, k * h, 2, h);
        g.restore();
      }
    }
    g.fillStyle = 'rgba(80,42,16,.4)'; g.fillRect(0, k * h, S, 3.5); g.fillStyle = 'rgba(255,226,170,.2)'; g.fillRect(0, k * h + 3.5, S, 2);
  }
  const t = texture(c, true), W = 128, D = 96, geo = new THREE.PlaneGeometry(W, D, 32, 24); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, uv = geo.attributes.uv, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i); uv.setXY(i, x / 16, -z / 16);
    const lamp = Math.exp(-((x + 9) ** 2 / 900 + (z - 2) ** 2 / 500)), n = 0.95 + 0.05 * Math.sin(x * 0.41 + z * 0.23) * Math.sin(z * 0.37 - x * 0.11), f = n * (0.62 + 0.38 * lamp);   // pool of lamp light, dusk at the edges
    col[i * 3] = f; col[i * 3 + 1] = f * (0.93 + 0.07 * lamp); col[i * 3 + 2] = f * (1.05 - 0.05 * lamp);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = mat('plain', { map: t }, { vertexColors: true, roughness: 0.72 });                                   // own picture: the shader's wood would draw boards twice
  own.push(t, geo, m);
  const o = new THREE.Mesh(geo, m); o.position.y = -0.04; o.receiveShadow = true; return o;
}

const strip = (n, f) => {                    // f(i) -> [[x,y,z,u,v] left, right]; indexed ribbon facing up
  const p = [], u = [], ix = [];
  for (let i = 0; i <= n; i++) { for (const q of f(i)) { p.push(q[0], q[1], q[2]); u.push(q[3], q[4]); } if (i < n) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); g.computeVertexNormals(); return g;
};

export function roadMesh(track, own) {
  const W = 512, H = 512, c = canvas(W, H), g = c.getContext('2d'), r = rng(3), R = HALF + 0.12, px = W / (2 * R);  // sugar paper with masking-tape edges; tile = 5 units
  g.fillStyle = ROAD; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) { g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.045)' : 'rgba(10,16,34,.07)'; g.fillRect(r() * W, r() * H, 1 + r() * 7, 1 + r() * 2); }
  g.fillStyle = 'rgba(16,22,40,.16)'; for (const x of [W * 0.3, W * 0.7]) g.fillRect(x - 26, 0, 52, H);           // where tyres have been
  const tw = 0.3 * px;
  for (const x of [0, W - tw]) { g.fillStyle = CREAM; g.fillRect(x, 0, tw, H); g.fillStyle = 'rgba(180,140,70,.16)'; for (let y = 0; y < H; y += 9) g.fillRect(x, y, tw, 2); g.fillStyle = 'rgba(120,90,40,.35)'; g.fillRect(x, 120, tw, 2); g.fillRect(x, 390, tw, 2); }
  g.fillStyle = 'rgba(255,243,214,.82)'; g.fillRect(W / 2 - 0.06 * px, 60, 0.12 * px, 200);                       // chalk dashes
  const t = texture(c, true); t.wrapS = THREE.ClampToEdgeWrapping;
  const tile = track.L / Math.round(track.L / 5), jump = near(track.sLedge);
  const p = (i, lat, u) => { const q = at((i % track.N) * track.ds, lat), h = track.h[i % track.N]; return [q.x, h + 0.02, q.z, u, i * track.ds / tile]; };
  // The road breaks at the jump, otherwise the ribbon would hang down the drop.
  const geo = strip(track.N, (i) => { const k = jump + 1 + i; return i === track.N ? [p(k - 1, -R, 0), p(k - 1, R, 1)] : [p(k, -R, 0), p(k, R, 1)]; });
  const m = mat('plain', { map: t }, { roughness: 0.95 }); own.push(t, geo, m);
  const o = new THREE.Mesh(geo, m); o.receiveShadow = o.castShadow = true; return o;
}

// Coloured pieces that follow the track. b: Batch for lit solids, atlas for signs.
export function trackPieces(track, b, atlas) {
  const N = track.N, ds = track.ds, flat = (i) => track.h[(i + N) % N] < 0.02;
  const block = (s, lat, w, h, d, color, y = 0, ry = 0) => { const p = at(s, lat); b.add(rbox(w, h, d, 0.05, 1), color, pose(p.x, p.h + y + h / 2, p.z, 0, -p.heading + ry), { ao: 0.25 }); return p; };

  // Kerbs of red and white bricks on both edges of real corners.
  let acc = 0, alt = 0;
  for (let i = 0; i < N; i += 1) {
    if (Math.abs(track.k[i]) < 0.13 || !flat(i)) { acc = 0; continue; }
    acc += ds; if (acc < 0.75) continue; acc = 0; alt++;
    for (const e of [1, -1]) { const f = 1 + Math.abs(track.k[i]) * (HALF + 0.25) * (Math.sign(track.k[i]) === e ? -1 : 1); if (f > 0.15) block(i * ds, e * (HALF + 0.27), 0.75 * f, 0.09, 0.36, alt % 2 ? '#e8452c' : '#fff6e4', -0.02); }
  }

  // Books under the bridge and the jump: vertical stacks cut off at the height of the road.
  const books = ['#c8493a', '#efe2c4', '#2f6fb3', '#efe2c4', '#e0a12b', '#efe2c4', '#3d8f6a', '#efe2c4', '#8c5aa8', '#efe2c4'], thick = [0.1, 0.36, 0.1, 0.42, 0.1, 0.34, 0.1, 0.44, 0.1, 0.9];
  const skirt = (i, j, lat, side) => {
    const p = at(i * ds, lat), q = at((j % N) * ds, lat), hp = track.h[i % N] - 0.02, hq = track.h[j % N] - 0.02; let y = 0;
    for (let k = 0; k < books.length && y < Math.max(hp, hq); k++) {
      const y1 = y + thick[k], quad = new THREE.BufferGeometry(), P = (o, h, v) => [o.x, Math.min(h, v), o.z], v = [P(p, hp, y), P(q, hq, y), P(q, hq, y1), P(p, hp, y1)];
      quad.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3)); quad.setIndex(side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
      const nx = -p.tz * side, nz = p.tx * side; quad.setAttribute('normal', new THREE.Float32BufferAttribute([nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz], 3));
      b.add(quad, books[k], pose(), { ao: 0.3 }); y = y1;
    }
  };
  const under = idx(track.sUnder), clearOf = (x, z) => { let d = 1e9; for (let o = -60; o <= 60; o++) { const i = (under + o + N) % N; d = Math.min(d, Math.hypot(track.x[i] - x, track.z[i] - z)); } return d; };
  const R = HALF + 0.12, over = (i) => { const d = Math.abs(i * ds - track.sOver); return d < track.FLAT + track.RAMP; };
  const ends = [];
  for (let i = 0; i < N; i += 2) {
    const h0 = track.h[i], h1 = track.h[(i + 2) % N]; if (h0 < 0.03 && h1 < 0.03) continue;
    const jumpEnd = Math.abs(h0 - h1) > 0.5;
    if (jumpEnd) { ends.push(i); continue; }
    for (const e of [1, -1]) {
      const p = at(i * ds, e * R); if (over(i) && clearOf(p.x, p.z) < HALF + 0.55) { p.open = true; }
      if (!p.open) skirt(i, i + 2, e * R, e);
    }
  }
  // the drop after the jump ramp: book pages facing the landing
  const e0 = near(track.sLedge), pe = at(e0 * ds), hh = track.h[e0];
  b.add(rbox(0.1, Math.max(0.2, hh - 0.04), R * 2, 0.03, 1), '#c8493a', pose(pe.x - pe.tx * 0.02, hh / 2 - 0.03, pe.z - pe.tz * 0.02, 0, -pe.heading), { ao: 0.3 });
  // bridge slab, rails made of rulers, and block towers either side of the tunnel
  const open = []; for (let i = 0; i < N; i++) if (over(i) && track.h[i] > 0.1) open.push(i);
  const slab = open.filter((i) => clearOf(track.x[i], track.z[i]) < HALF + 3.6), T = 0.2;
  if (slab.length) {
    const i0 = slab[0], len = slab.length - 1, P = (k, lat, dy) => { const p = at((i0 + k) * ds, lat); return [p.x, track.h[(i0 + k) % N] + dy, p.z, 0, 0]; };
    b.add(strip(len, (k) => [P(k, R, -T), P(k, -R, -T)]), '#c98f4e');
    b.add(strip(len, (k) => [P(k, R, 0.01), P(k, R, -T)]), '#e6b572'); b.add(strip(len, (k) => [P(k, -R, -T), P(k, -R, 0.01)]), '#e6b572');
  }
  let n = 0;
  for (let i = open[0]; i + 6 <= open[open.length - 1]; i += 6, n++) for (const e of [1, -1]) {
    if (track.h[i] < 0.14 || track.h[i + 6] < 0.14) continue;
    const p = { ...at(i * ds, e * (R + 0.06)), h: track.h[i] }, q = { ...at((i + 6) * ds, e * (R + 0.06)), h: track.h[i + 6] }, l = Math.hypot(q.x - p.x, q.z - p.z), up = Math.atan2(q.h - p.h, l);
    const m = pose((p.x + q.x) / 2, (p.h + q.h) / 2 + 0.17, (p.z + q.z) / 2, 0, -Math.atan2(q.z - p.z, q.x - p.x), up);
    b.add(rbox(l + 0.02, 0.4, 0.14, 0.04, 1), n % 2 ? '#f7c93b' : '#ffdf7a', m);
  }
  const feet = open.filter((i) => track.h[i] > 2.2);
  for (const e of [1, -1]) for (const dir of [1, -1]) {
    let i = idx(track.sOver); for (let g = 0; g < 60; g++) { const p = at(i * ds, e * 1.75); if (clearOf(p.x, p.z) > HALF + 0.95) break; i += dir; }
    const p = at(i * ds, e * 1.75), h = track.h[i] - 0.14, u = h / 3;
    if (feet.includes(i)) for (let k = 0; k < 3; k++) b.add(rbox(1, u - 0.01, 1, 0.08), BLOCKS[(k + (e > 0 ? 0 : 2) + (dir > 0 ? 1 : 0)) % 5], pose(p.x, u * (k + 0.5), p.z, 0, -p.heading + (k - 1) * 0.07), { ao: 0.3 });
  }

  // ---- pictures lying on the road ----
  const lay = (s, lat, w, h, uv, y = 0.035, turn = 0, color) => { const p = at(s, lat), slope = Math.atan2(heightAt(s + 0.4) - heightAt(s - 0.4), 0.8); b.pic(w, h, uv, pose(p.x, heightAt(s) + y, p.z, 0, -p.heading).multiply(pose(0, 0, 0, 0, 0, Math.abs(slope) < 0.8 ? slope : 0)).multiply(pose(0, 0, 0, -Math.PI / 2, 0, turn - Math.PI / 2)), color); };
  const arrow = atlas.cell(96, 128, (g, w, h) => { g.strokeStyle = '#ffd76a'; g.lineWidth = 18; g.lineJoin = g.lineCap = 'round'; for (const y of [30, 72]) { g.beginPath(); g.moveTo(16, y + 34); g.lineTo(w / 2, y); g.lineTo(w - 16, y + 34); g.stroke(); } });
  for (let s = 14; s < track.L; s += 11.3) { const i = idx(s); if (Math.abs(track.k[i]) < 0.1 && flat(i) && flat(idx(s + 1)) && flat(idx(s - 1)) && (s > track.sLedge + 2 || s < track.sLedge - 8) && Math.abs(s - WINDUP.s) > 2.5 && Math.abs(s - track.sUnder) > 4) lay(s, 0, 0.95, 1.25, arrow); }
  const chev = atlas.cell(256, 128, (g, w, h) => { g.fillStyle = '#e8452c'; g.fillRect(0, 0, w, h); g.strokeStyle = CREAM; g.lineWidth = 24; g.lineJoin = 'miter'; for (const y of [0, 62]) { g.beginPath(); g.moveTo(-10, y + 78); g.lineTo(w / 2, y + 14); g.lineTo(w + 10, y + 78); g.stroke(); } });
  lay(track.sLedge - 1.3, 0, HALF * 2 - 0.5, 2.2, chev, 0.05);
  const check = atlas.cell(256, 96, (g, w, h) => { for (let y = 0; y < 3; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? INK : '#fffaf0'; g.fillRect(x * 32, y * 32, 32, 32); } });
  lay(0, 0, HALF * 2 - 0.36, 1.55, check);
  for (let k = 0; k < 6; k++) {                                                                                       // numbered starting boxes in chalk
    const uv = atlas.cell(96, 128, (g, w, h) => { g.strokeStyle = CREAM; g.lineWidth = 9; g.beginPath(); g.moveTo(5, h * 0.55); g.lineTo(5, 5); g.lineTo(w - 5, 5); g.lineTo(w - 5, h * 0.55); g.stroke(); });
    const s = -2.4 - Math.floor(k / 2) * 3.5 - (k % 2) * 1.5; lay(s + 0.75, k % 2 ? 1.05 : -1.05, 1.5, 2, uv);
  }
  const haz = atlas.cell(256, 32, (g, w, h) => { g.fillStyle = '#ffc93a'; g.fillRect(0, 0, w, h); g.fillStyle = INK; for (let x = -32; x < w; x += 42) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 21, h); g.lineTo(x + 21 + h, 0); g.lineTo(x + h, 0); g.fill(); } });
  for (const d of [-1.25, 1.25]) lay(WINDUP.s + d, 0, HALF * 2 - 0.4, 0.3, haz, 0.045);                                           // the wind-up toy crosses between these
  pitLane(track, b, atlas, haz);
}

function pitLane(track, b, atlas, haz) {
  const P = PIT.path, n = P.length - 1, w = PIT.half + 0.15;
  if (!PIT?.path?.length) return;
  // Mint craft paper: a colour the road never has. White stitched border, green so it reads as "service", not "track".
  const mint = '#8fd3bd', deep = '#1d7a63', y = -0.022;
  const apronUv = atlas.cell(256, 128, (g, W, H) => { g.fillStyle = '#d9efe4'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(29,122,99,.18)'; g.lineWidth = 2; for (let i = 0; i < W; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, H); g.stroke(); } for (let i = 0; i < H; i += 16) { g.beginPath(); g.moveTo(0, i); g.lineTo(W, i); g.stroke(); } });
  const xs = PIT.boxes.map((o) => o.x), zs = PIT.boxes.map((o) => o.z), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const L = Math.max(...xs) - Math.min(...xs) + PIT.boxLength + 0.8, D = Math.max(...zs) - Math.min(...zs) + PIT.boxWidth + 0.5;
  b.pic(L, D, apronUv, pose(cx, y - 0.02, cz, -Math.PI / 2));                                                         // cutting-mat apron
  const lane = (lat0, lat1, color, yy, i0 = 0, i1 = n) => {
    const g = strip(i1 - i0, (k) => { const i = i0 + k, a = P[Math.max(0, i - 1)], c = P[Math.min(n, i + 1)], l = Math.hypot(c.x - a.x, c.z - a.z), nx = -(c.z - a.z) / l, nz = (c.x - a.x) / l; return [lat0, lat1].map((q) => [P[i].x + nx * q, yy, P[i].z + nz * q, 0, 0]); });
    b.add(g, color); g.dispose();
  };
  const offRoad = P.map((p) => Math.abs(p.lat) > HALF + 0.2), i0 = offRoad.indexOf(true), i1 = offRoad.lastIndexOf(true);
  lane(-w, w, mint, y + 0.012, Math.max(0, i0 - 4), Math.min(n, i1 + 4));
  for (const e of [-1, 1]) lane(e * w - 0.07, e * w + 0.07, '#fffaf0', y + 0.02, Math.max(0, i0 - 3), Math.min(n, i1 + 3));
  // The road's edge tape turns into mint dashes where the lane leaves and rejoins.
  const gate = (s0, s1) => { for (let s = s0; s < s1; s += 0.9) { const p = at(s + 0.28, -(HALF - 0.03)); b.add(rbox(0.6, 0.02, 0.34, 0.008, 1), mint, pose(p.x, p.h + 0.035, p.z, 0, -p.heading)); } };
  gate(PIT.mouth?.s0 ?? P[i0].s - 2, PIT.mouth?.s1 ?? P[i0].s + 1); gate(P[i1].s - 1.4, P[i1].s + 1.8);
  const arrow = atlas.cell(96, 96, (g, W, H) => { g.fillStyle = deep; g.beginPath(); g.moveTo(W / 2, 10); g.lineTo(W - 12, 50); g.lineTo(W * 0.63, 50); g.lineTo(W * 0.63, 86); g.lineTo(W * 0.37, 86); g.lineTo(W * 0.37, 50); g.lineTo(12, 50); g.fill(); });
  for (let i = i0 + 11; i < i1 - 1; i += 7) { const p = P[i], q = P[i + 1]; b.pic(0.9, 0.9, arrow, pose(p.x, y + 0.035, p.z, 0, -Math.atan2(q.z - p.z, q.x - p.x)).multiply(pose(0, 0, 0, -Math.PI / 2, 0, -Math.PI / 2))); }
  // six boxes in the players' colours and numbers
  for (const o of PIT.boxes) {
    const uv = atlas.cell(248, 124, (g, W, H) => {
      g.fillStyle = '#fffaf0'; g.fillRect(0, 0, W, H); g.fillStyle = COLORS[o.seat]; g.fillRect(6, 6, W - 12, H - 12); g.fillStyle = '#fffaf0'; g.fillRect(16, 16, W - 32, H - 32); g.globalAlpha = 0.3; g.fillStyle = COLORS[o.seat]; g.fillRect(16, 16, W - 32, H - 32); g.globalAlpha = 1;
      g.font = `900 84px "Arial Rounded MT Bold", "Arial Black", ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = COLORS[o.seat]; g.strokeStyle = INK; g.lineWidth = 9; g.lineJoin = 'round'; g.strokeText(o.seat + 1, W / 2, H * 0.54); g.fillText(o.seat + 1, W / 2, H * 0.54);
    });
    b.pic(PIT.boxLength, PIT.boxWidth, uv, pose(o.x, y + 0.028, o.z, -Math.PI / 2, 0, -o.heading));
    // tyre stack and tools on the side of the box away from the lane
    const far = Math.sign(o.z - cz) || 1, z = o.z + far * (PIT.boxWidth / 2 + 0.42), roadSide = far > 0 && Math.abs(z - at(o.s).z) < HALF + 0.6;
    if (roadSide) continue;                                                                                          // no clutter within reach of the road
    const bands = ['#ff3b2f', '#fbf6ea', '#ff9d1e'];
    for (let k = 0; k < 3; k++) { b.add(cyl(0.34, 0.34, 0.24, 16), '#332f2f', pose(o.x - 1.05, 0.13 + k * 0.25, z, 0, k), { ao: 0.2 }).add(cyl(0.25, 0.25, 0.25, 14), bands[(k + o.seat) % 3], pose(o.x - 1.05, 0.135 + k * 0.25, z)); }
    if (o.seat % 4 < 2) { b.add(rbox(1, 0.42, 0.5, 0.08), '#d8402f', pose(o.x + 0.7, 0.21, z, 0, 0.08), { ao: 0.3 }).add(rbox(1.04, 0.12, 0.54, 0.05), '#f05a45', pose(o.x + 0.7, 0.45, z, 0, 0.08)).add(rbox(0.5, 0.07, 0.09, 0.03, 1), '#3b3735', pose(o.x + 0.7, 0.6, z, 0, 0.08)); }
    else { b.add(rbox(1.2, 0.09, 0.14, 0.04, 1), '#b9c3cd', pose(o.x + 0.65, 0.06, z, 0, 0.35)); for (const f of [-1, 1]) b.add(cyl(0.17, 0.17, 0.1, 6), '#9aa6b2', pose(o.x + 0.65 + f * 0.6 * Math.cos(0.35), 0.06, z - f * 0.6 * Math.sin(0.35))); b.add(cyl(0.1, 0.1, 0.5, 10), '#f7bf2c', pose(o.x + 0.2, 0.1, z + 0.5, 0, 1, Math.PI / 2)); }
  }
  // The sign lies back like a sandwich board, so the high camera can read it.
  const sign = atlas.cell(420, 132, (g, W, H) => {
    g.fillStyle = deep; g.fillRect(0, 0, W, H); g.strokeStyle = '#fffaf0'; g.lineWidth = 7; g.strokeRect(8, 8, W - 16, H - 16);
    g.fillStyle = '#fffaf0'; g.font = `900 86px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText('換胎區', 132, H * 0.53);
    g.strokeStyle = '#ffd76a'; g.lineWidth = 17; g.beginPath(); g.arc(70, H / 2, 32, 0, 7); g.stroke();
  });
  const sx = Math.max(...xs) + PIT.boxLength / 2 + 1.75, sz = Math.min(...zs) - 0.5;
  const m = pose(sx, 0.62, sz, -0.62); b.add(rbox(3.4, 1.2, 0.1, 0.05), '#fffaf0', m.clone().multiply(pose(0, 0, -0.06))); b.pic(3.26, 1.06, sign, m.clone().multiply(pose(0, 0, 0.005)));
  for (const f of [-1, 1]) b.add(cyl(0.07, 0.07, 1.15, 8), '#a9743f', pose(sx + f * 1.3, 0.5, sz - 0.55, 0.35), { ao: 0.3 });
  // the same words lie on the lane right after the turn-off
  const e = P[Math.min(n, i0 + 5)], q = P[Math.min(n, i0 + 6)], tag = atlas.cell(190, 84, (g, W, H) => { g.fillStyle = deep; g.font = `900 78px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('換胎', W / 2, H * 0.54); });
  b.pic(1.95, 0.86, tag, pose(e.x, y + 0.035, e.z, 0, -Math.atan2(q.z - e.z, q.x - e.x)).multiply(pose(0, 0, 0, -Math.PI / 2)));
}

// Start arch: two block towers and a wide lid whose top carries the words, since that is the face the camera sees.
export function startArch(b, atlas) {
  const p = at(0.9), R = HALF + 0.75, H = 3.3, m = pose(p.x, 0, p.z, 0, -p.heading);
  b.base.copy(m);
  for (const e of [1, -1]) for (let k = 0; k < 3; k++) b.add(rbox(0.98, H / 3 - 0.01, 0.98, 0.09), BLOCKS[(k * 2 + (e > 0 ? 0 : 1)) % 5], pose(0, H / 3 * (k + 0.5), e * R, 0, (k - 1) * 0.06 * e), { ao: 0.3 });
  b.add(rbox(1.3, 0.3, R * 2 + 1.5, 0.09), '#f4e3bd', pose(0, H + 0.15, 0));
  const uv = atlas.cell(130, 460, (g, w, h) => {
    for (let y = 0; y < 18; y++) for (let x = 0; x < 5; x++) { g.fillStyle = (x + y) % 2 ? INK : '#fffaf0'; g.fillRect(x * 26, y * 26, 26, 26); }
    g.fillStyle = '#e8452c'; g.fillRect(0, h * 0.24, w, h * 0.52);
    g.fillStyle = '#fffaf0'; g.font = `900 104px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('起', w / 2, h * 0.38); g.fillText('點', w / 2, h * 0.63);
  });
  b.pic(1.2, R * 2 + 1.3, uv, pose(0, H + 0.306, 0, -Math.PI / 2));
  for (const e of [1, -1]) b.add(extrude('star', () => starShape(0.5, 0.25), 0.16), '#ffc93a', pose(0, H + 0.75, e * (R + 0.1), -0.7, p.heading, 0));
  b.base.identity();
}
