// Toys and stationery. Each prop paints into a Batch in its own local space; world.js decides where it stands.
import * as THREE from '/vendor/three.module.js';
import { FONT, INK, ball, clamp, cyl, extrude, lathe, pose, rbox, rng, starShape, torus } from './util.js';
import { BLOCKS } from './ground.js';

const HALF_PI = Math.PI / 2, AO = { ao: 0.35 };

// ---------- things that block cars: footprint = collision radius ----------
export const solids = {
  block(b, atlas, o) {
    const s = o.r * 1.72, color = o.letter === '車' ? '#2f7de1' : '#e8452c', m = pose(0, s / 2, 0, 0, 0.12);
    const uv = atlas.cell(128, 128, (g, w, h) => { g.fillStyle = '#ffe9c4'; g.fillRect(0, 0, w, h); g.strokeStyle = color; g.lineWidth = 13; g.strokeRect(9, 9, w - 18, h - 18); g.fillStyle = color; g.font = `900 82px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(o.letter || '紙', w / 2, h * 0.53); });
    b.add(rbox(s, s, s, 0.1), '#f0cf96', m, AO);
    const f = s * 0.88, at = (...a) => m.clone().multiply(pose(...a)), e = s / 2 + 0.006;
    b.pic(f, f, uv, at(0, e, 0, -HALF_PI)).pic(f, f, uv, at(0, 0, e)).pic(f, f, uv, at(0, 0, -e, 0, Math.PI)).pic(f, f, uv, at(e, 0, 0, 0, HALF_PI)).pic(f, f, uv, at(-e, 0, 0, 0, -HALF_PI));
  },
  eraser(b, atlas, o) {
    const l = o.r * 2, m = pose(0, 0.42, 0, 0, 0.5);
    b.add(rbox(l, 0.84, 1.05, 0.14), '#ff8fae', m, AO).add(rbox(l * 0.6, 0.88, 1.09, 0.05), '#2f6fb3', m.clone().multiply(pose(-l * 0.2, 0, 0)), AO).add(rbox(0.16, 0.89, 1.1, 0.03, 1), '#fffaf0', m.clone().multiply(pose(-l * 0.02, 0, 0)));
    const uv = atlas.cell(150, 100, (g, w, h) => { g.fillStyle = '#2f6fb3'; g.fillRect(0, 0, w, h); g.fillStyle = '#fffaf0'; g.font = `900 54px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('橡皮', w / 2, h * 0.53); });
    b.pic(0.78, 0.6, uv, m.clone().multiply(pose(-l * 0.27, 0.446, 0, -HALF_PI)));
  },
  ball(b, atlas, o) {
    const r = Math.max(o.r, 0.55), g = new THREE.SphereGeometry(r, 24, 16), c = new Float32Array(g.attributes.position.count * 3), C = new THREE.Color(), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)) / Math.PI * 3; C.set(p.getY(i) > r * 0.9 ? '#fffaf0' : ['#e8452c', '#fffaf0', '#2f7de1', '#fffaf0', '#f7bf2c', '#fffaf0'][((Math.floor(a + 1e-3) % 6) + 6) % 6]); c.set([C.r, C.g, C.b], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); b.add(g, '#fff', pose(0, r, 0, 0.5, 0.4), AO); g.dispose();
  },
  tower(b, atlas, o) {
    const s = o.r * 1.75, q = ['#3f8fe0', '#f7bf2c', '#e8573f'];
    for (let k = 0; k < 3; k++) b.add(rbox(s * (1 - k * 0.1), s, s * (1 - k * 0.1), 0.08), q[k], pose(0, s * (k + 0.5), 0, 0, k * 0.4), AO);
    b.add(cyl(0.001, s * 0.62, s * 0.85, 4), '#35b07c', pose(0, s * 3.42, 0, 0, 0.6));
  },
  cup(b, atlas, o) {
    const r = o.r;
    b.add(lathe([[0, 0.03], [r * 0.78, 0], [r * 0.84, 0.1], [r * 0.98, 1.7], [r, 1.78], [r * 0.93, 1.78], [r * 0.9, 1.66], [r * 0.88, 1.42], [0, 1.42]], 32), '#fffaf0', pose(), AO);
    b.add(cyl(r * 0.885, r * 0.885, 0.03, 28), '#8a4f2c', pose(0, 1.44, 0));                                      // cocoa
    for (const [x, z] of [[0.25, 0.1], [-0.3, -0.2], [0, 0.42]]) b.add(rbox(0.3, 0.2, 0.3, 0.09), '#fff6ea', pose(x * r, 1.5, z * r, 0, x * 5));
    for (const [y, c] of [[0.5, '#e8452c'], [0.78, '#2f7de1']]) b.add(cyl(r * lerpR(y + 0.18) + 0.012, r * lerpR(y) + 0.012, 0.18, 32), c, pose(0, y + 0.09, 0));
    b.add(torus(0.42, 0.13, 20, 8), '#fffaf0', pose(r * 0.98, 0.9, 0, 0, 0, 0));
  },
  yarn(b, atlas, o) {
    const r = o.r; b.add(ball(r * 0.9, 24), '#d94f7c', pose(0, r * 0.88, 0), AO);
    const q = rng(5); for (let i = 0; i < 18; i++) b.add(torus(r * 0.905, 0.09, 26, 5), i % 3 ? '#ee6d97' : '#c23f6b', pose(0, r * 0.88, 0, q() * 3.1, q() * 3.1, 0, 1), AO);
    for (const s of [1, -1]) b.add(cyl(0.06, 0.06, 3.7, 8), '#e9c98d', pose(0, r * 1.25, 0, 0.35, s * 0.6, HALF_PI - 0.5 * s)).add(ball(0.17, 10), '#8e5a2b', pose(0, r * 1.25, 0, 0.35, s * 0.6, HALF_PI - 0.5 * s).multiply(pose(0, 1.85, 0)));
  },
  other(b, atlas, o) { b.add(cyl(o.r, o.r, 1.1, 24), '#f7bf2c', pose(0, 0.55, 0), AO).add(cyl(o.r * 0.7, o.r * 0.7, 0.3, 24), '#e8573f', pose(0, 1.25, 0)); },
};
const lerpR = (y) => 0.84 + 0.14 * clamp((y - 0.1) / 1.6, 0, 1);

// ---------- scenery ----------
const crayon = (b, color, m, l = 3.4) => {
  const M = (...a) => m.clone().multiply(pose(...a)), r = 0.3;
  b.add(cyl(r, r, l, 14), color, m).add(cyl(r + 0.015, r + 0.015, l * 0.72, 14), '#fff3d6', M(0, -0.05, 0)).add(cyl(r + 0.022, r + 0.022, l * 0.56, 14), color, M(0, -0.05, 0)).add(cyl(r * 0.38, r * 0.92, 0.5, 14), color, M(0, l / 2 + 0.25, 0));
};
const flatPose = (x, z, a, y = 0.3) => pose(x, y, z, 0, a, HALF_PI);

export const scenery = {
  crayons(b) { crayon(b, '#e8452c', flatPose(0, 0, 0.35)); crayon(b, '#2f7de1', flatPose(0.5, 1, -0.2)); crayon(b, '#1fa971', flatPose(-0.4, -1, 0.75)); },
  crayonBox(b, atlas) {
    const uv = atlas.cell(200, 150, (g, w, h) => { g.fillStyle = '#f7bf2c'; g.fillRect(0, 0, w, h); g.fillStyle = '#1d7a63'; g.beginPath(); g.ellipse(w / 2, h / 2, w * 0.42, h * 0.36, 0, 0, 7); g.fill(); g.fillStyle = '#fffaf0'; g.font = `900 60px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('蠟筆', w / 2, h * 0.53); });
    b.add(rbox(4, 1.1, 3, 0.07), '#f7bf2c', pose(0, 0.55, 0), AO).pic(3.6, 2.6, uv, pose(0, 1.106, 0, -HALF_PI));
    ['#e8452c', '#8e4ec6', '#2f7de1', '#1fa971', '#ff7fb0'].forEach((c, i) => crayon(b, c, flatPose(2.0, (i - 2) * 0.58, 0, 0.62), 2));
  },
  pencil(b, atlas, o) {
    const l = o?.l || 8, m = pose(0, 0.36, 0, 0, 0, HALF_PI), M = (y) => m.clone().multiply(pose(0, y, 0));
    b.add(cyl(0.38, 0.38, l, 6), '#f7bf2c', m, { ao: 0.25 }).add(cyl(0.05, 0.38, 0.95, 6), '#f0cf96', M(l / 2 + 0.47)).add(cyl(0.01, 0.13, 0.32, 6), INK, M(l / 2 + 0.83)).add(cyl(0.4, 0.4, 0.5, 14), '#c3ccd6', M(-l / 2 - 0.2)).add(cyl(0.38, 0.4, 0.5, 14), '#ff8fae', M(-l / 2 - 0.66));
  },
  books(b, atlas) {
    const uv = atlas.cell(220, 160, (g, w, h) => { g.fillStyle = '#2f6fb3'; g.fillRect(0, 0, w, h); g.strokeStyle = '#ffd76a'; g.lineWidth = 6; g.strokeRect(12, 12, w - 24, h - 24); g.fillStyle = '#fffaf0'; g.font = `900 48px ${FONT}`; g.textAlign = 'center'; g.fillText('賽車', w / 2, 74); g.fillText('大百科', w / 2, 128); });
    [['#c8493a', 5, 3.6, 0.1], ['#3d8f6a', 4.6, 3.3, -0.12], ['#2f6fb3', 4.2, 3, 0.16]].forEach(([c, w, d, a], k) => {
      const m = pose(0, 0.36 + k * 0.72, 0, 0, a), M = (...q) => m.clone().multiply(pose(...q));
      b.add(rbox(w, 0.1, d, 0.04, 1), c, M(0, 0.31, 0)).add(rbox(w, 0.1, d, 0.04, 1), c, M(0, -0.31, 0), AO).add(rbox(0.14, 0.7, d, 0.05, 1), c, M(-w / 2 + 0.05, 0, 0), AO).add(rbox(w - 0.3, 0.54, d - 0.3, 0.02, 1), '#f6ead0', M(0.05, 0, 0), AO);
      if (k === 2) b.pic(3.7, 2.7, uv, M(0.1, 0.366, 0, -HALF_PI));
    });
  },
  bear(b) {
    const f = '#b5763f', l = '#e7bd8a', P = (x, y, z, s = 1, sy = s, sz = s) => pose(x, y, z, 0, 0, 0, s, sy, sz);
    b.add(ball(1.45, 22), f, P(0, 1.35, 0, 1, 1, 0.92), AO).add(ball(1, 18), l, P(0, 1.35, 0.56, 1, 1.05, 0.85)).add(ball(1.15, 22), f, P(0, 3.2, 0.15, 1.05, 0.95, 0.95));
    for (const s of [1, -1]) b.add(ball(0.42, 14), f, P(s * 0.85, 4.1, 0.05)).add(ball(0.26, 12), l, P(s * 0.85, 4.12, 0.28)).add(ball(0.62, 14), f, pose(s * 1.35, 1.75, 0.55, 0.9, 0, s * 0.5, 0.8, 1.5, 0.8)).add(ball(0.66, 14), f, pose(s * 0.85, 0.5, 1.45, HALF_PI, 0, 0, 0.9, 1.5, 0.9), AO).add(ball(0.42, 14), l, P(s * 0.88, 0.55, 2.3, 1, 1, 0.35)).add(ball(0.12, 10), INK, P(s * 0.4, 3.45, 1.2)).add(extrude('bow', () => { const q = new THREE.Shape(); q.moveTo(0, 0); q.lineTo(0.75, 0.38); q.lineTo(0.75, -0.38); q.closePath(); return q; }, 0.16), '#e8452c', pose(0, 2.38, 1.22, -0.2, 0, s > 0 ? 0 : Math.PI));
    b.add(ball(0.48, 14), l, P(0, 2.98, 1.1, 1.1, 0.85, 0.8)).add(ball(0.17, 10), INK, P(0, 3.14, 1.5, 1.2, 0.85, 0.8)).add(ball(0.17, 10), '#c22f1d', P(0, 2.38, 1.3));
  },
  train(b) {
    const wheel = (x, z, r, c) => b.add(cyl(r, r, 0.16, 16), c, pose(x, r, z, HALF_PI)).add(cyl(r * 0.4, r * 0.4, 0.2, 10), '#fffaf0', pose(x, r, z, HALF_PI));
    b.add(rbox(3, 0.3, 1.3, 0.08), '#2f6fb3', pose(0, 0.62, 0), AO).add(cyl(0.6, 0.6, 1.7, 20), '#e8452c', pose(0.5, 1.35, 0, 0, 0, HALF_PI)).add(cyl(0.63, 0.63, 0.2, 20), '#f7bf2c', pose(1.35, 1.35, 0, 0, 0, HALF_PI)).add(rbox(1.15, 1.6, 1.35, 0.08), '#2f7de1', pose(-0.95, 1.5, 0)).add(rbox(1.5, 0.16, 1.65, 0.07), '#f7bf2c', pose(-0.95, 2.38, 0)).add(cyl(0.3, 0.17, 0.7, 14), INK, pose(0.95, 2.15, 0)).add(ball(0.24, 12), '#f7bf2c', pose(0.3, 1.98, 0));
    for (const z of [0.72, -0.72]) { wheel(-1, z, 0.5, '#e8452c'); wheel(0.15, z, 0.4, '#e8452c'); wheel(1.05, z, 0.4, '#e8452c'); }
    ['#1fa971', '#f08a35'].forEach((c, k) => { const x = -3.3 - k * 2.9; b.add(rbox(2.4, 0.9, 1.3, 0.09), c, pose(x, 0.95, 0), AO).add(cyl(0.06, 0.06, 0.6, 6), INK, pose(x + 1.4, 0.6, 0, 0, 0, HALF_PI)); for (const z of [0.7, -0.7]) for (const d of [-0.75, 0.75]) wheel(x + d, z, 0.36, '#f7bf2c'); const q = rng(k + 3); for (let i = 0; i < 6; i++) b.add(rbox(0.6, 0.6, 0.6, 0.08), BLOCKS[(i + k) % 6], pose(x - 0.75 + (i % 3) * 0.75, 1.55 + q() * 0.15, i < 3 ? 0.32 : -0.32, q(), q(), 0)); });
  },
  castle(b) {
    const B = (x, y, z, w, h, d, c, a = 0) => b.add(rbox(w, h, d, 0.08), c, pose(x, y + h / 2, z, 0, a), AO);
    B(-1.4, 0, 0, 1, 2, 1, '#f4e3bd'); B(1.4, 0, 0, 1, 2, 1, '#f4e3bd'); B(0, 0, 0, 1.8, 1.2, 0.9, '#e8573f'); B(0, 1.2, 0, 3.8, 0.5, 1, '#3f8fe0'); B(0, 1.7, 0, 1.2, 1.1, 1, '#f7bf2c');
    for (const x of [-1.4, 1.4]) b.add(cyl(0.001, 0.75, 1.1, 18), '#e8573f', pose(x, 2.55, 0)); b.add(cyl(0.001, 0.85, 1, 4), '#35b07c', pose(0, 3.3, 0, 0, Math.PI / 4));
  },
  blocks(b, atlas, o) { const q = rng(o?.seed || 1); for (let i = 0; i < 5; i++) { const a = i * 1.3 + q(), d = i ? 0.75 + q() * 0.6 : 0; b.add(rbox(0.78, 0.78, 0.78, 0.09), BLOCKS[(i + (o?.seed || 0)) % 6], pose(Math.cos(a) * d, i === 4 ? 1.14 : 0.39, i === 4 ? 0.1 : Math.sin(a) * d, 0, q() * 3), AO); } },
  plane(b) {                                                                                                      // folded paper aeroplane
    const g = new THREE.BufferGeometry(), v = [[1.7, 0.25, 0], [-1.2, 0.5, 1.2], [-1.2, 0.42, 0.16], [1.7, 0.25, 0], [-1.2, 0.42, -0.16], [-1.2, 0.5, -1.2], [1.7, 0.25, 0], [-1.2, 0.42, 0.16], [-1.2, -0.12, 0], [1.7, 0.25, 0], [-1.2, -0.12, 0], [-1.2, 0.42, -0.16]];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3)); g.setIndex([0, 2, 1, 3, 5, 4, 6, 7, 8, 9, 10, 11]); g.computeVertexNormals();
    b.add(g, '#fffaf0', pose(0, 0.16, 0)); g.setIndex([0, 1, 2, 3, 4, 5, 6, 8, 7, 9, 11, 10]); g.computeVertexNormals(); b.add(g, '#f0e4cc', pose(0, 0.155, 0)); g.dispose();
  },
  lamp(b) { b.add(cyl(1.5, 1.7, 0.35, 28), '#f4e3bd', pose(0, 0.18, 0), AO).add(cyl(0.16, 0.16, 2, 12), '#e0a12b', pose(0, 1.3, 0)); },
  scissors(b) { for (const s of [1, -1]) b.add(rbox(3, 0.1, 0.36, 0.04, 1), '#cdd6df', pose(0.9, 0.12 + s * 0.05, s * 0.18, 0, s * 0.17)).add(torus(0.52, 0.15, 20, 8), '#e8573f', pose(-1.25, 0.18, -s * 0.62, HALF_PI, 0, 0, 1.25, 1, 1)); b.add(cyl(0.13, 0.13, 0.3, 12), '#8b9097', pose(-0.1, 0.16, 0)); },
  buttons(b, atlas, o) { const q = rng(o?.seed || 2); for (let i = 0; i < 5; i++) { const x = (q() - 0.5) * 3, z = (q() - 0.5) * 2.2, c = BLOCKS[Math.floor(q() * 5)], r = 0.26 + q() * 0.14; b.add(cyl(r, r, 0.1, 18), c, pose(x, 0.05, z)).add(torus(r * 0.82, 0.045, 18, 5), c, pose(x, 0.1, z, HALF_PI)); for (const d of [-1, 1]) b.add(cyl(0.045, 0.045, 0.12, 6), INK, pose(x + d * 0.08, 0.055, z)); } },
};

// ---------- flat pictures: safe anywhere off the road ----------
export const flats = {
  carDrawing: [5, 3.6, 260, 188, (g, w, h) => { paper(g, w, h); g.strokeStyle = INK; g.lineWidth = 6; g.lineJoin = 'round'; g.fillStyle = '#ff8a7a'; g.beginPath(); g.moveTo(40, 130); g.lineTo(42, 92); g.lineTo(86, 84); g.lineTo(110, 48); g.lineTo(168, 48); g.lineTo(192, 86); g.lineTo(224, 96); g.lineTo(224, 130); g.closePath(); g.fill(); g.stroke(); for (const x of [84, 184]) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x, 132, 18, 0, 7); g.fill(); g.stroke(); } g.strokeStyle = '#f7bf2c'; g.beginPath(); g.arc(220, 34, 13, 0, 7); g.stroke(); }],
  house: [4.4, 3.4, 230, 178, (g, w, h) => { paper(g, w, h); g.lineWidth = 6; g.lineJoin = 'round'; g.strokeStyle = '#2f7de1'; g.strokeRect(70, 80, 84, 66); g.strokeStyle = '#e8452c'; g.beginPath(); g.moveTo(56, 82); g.lineTo(112, 34); g.lineTo(168, 82); g.closePath(); g.stroke(); g.strokeStyle = '#1fa971'; g.beginPath(); for (let x = 16; x < w - 14; x += 14) { g.moveTo(x, 156); g.lineTo(x + 5, 144); } g.stroke(); g.strokeStyle = '#f5a800'; g.beginPath(); g.arc(194, 40, 15, 0, 7); g.stroke(); }],
  sticky: [1.9, 1.9, 110, 110, (g, w, h) => { g.fillStyle = '#ffe066'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(160,110,0,.14)'; g.fillRect(0, 0, w, 20); g.fillStyle = INK; g.font = `900 38px ${FONT}`; g.textAlign = 'center'; g.fillText('衝!', w / 2, 74); }],
  coloured: [2.8, 2.1, 60, 46, (g, w, h) => { g.fillStyle = '#7cc4e8'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke(); }],
};
const paper = (g, w, h) => { g.fillStyle = '#fffaf0'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(80,130,190,.22)'; g.lineWidth = 1.5; for (let y = 22; y < h; y += 18) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } };

// Round rug as rings of colour; r = radius.
export function rug(b, x, z, r, colors, y) { colors.forEach((c, i) => b.add(cyl(r * (1 - i / colors.length), r * (1 - i / colors.length), 0.02, 40), c, pose(x, y + i * 0.004, z))); const n = 48; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; b.add(rbox(0.5, 0.02, 0.1, 0.008, 1), colors[0], pose(x + Math.cos(a) * (r + 0.2), y, z + Math.sin(a) * (r + 0.2), 0, -a)); } }

// Tin wind-up robot, driving towards +x. Returned separately because it moves: body Batch, key and two feet.
export function robot(b) {
  b.add(rbox(0.95, 1, 1.2, 0.14), '#27b3b0', pose(0, 0.95, 0)).add(rbox(0.78, 0.66, 0.9, 0.13), '#ff9d3c', pose(0.03, 1.8, 0)).add(rbox(0.1, 0.5, 0.8, 0.05), '#fffaf0', pose(0.46, 0.95, 0));
  for (const [z, c] of [[-0.22, '#e8452c'], [0, '#f7bf2c'], [0.22, '#2f7de1']]) b.add(cyl(0.08, 0.08, 0.1, 10), c, pose(0.52, 0.95, z, 0, 0, HALF_PI));
  for (const s of [1, -1]) b.add(cyl(0.15, 0.15, 0.1, 14), '#fffaf0', pose(0.43, 1.87, s * 0.21, 0, 0, HALF_PI)).add(cyl(0.07, 0.07, 0.13, 10), INK, pose(0.44, 1.87, s * 0.21, 0, 0, HALF_PI)).add(cyl(0.1, 0.13, 0.8, 10), '#c3ccd6', pose(0.1, 1.02, s * 0.72, 0, 0, 0.5)).add(ball(0.17, 10), '#ff9d3c', pose(0.3, 0.68, s * 0.72)).add(cyl(0.07, 0.07, 0.14, 8), '#c3ccd6', pose(0, 1.8, s * 0.5, HALF_PI));
  b.add(cyl(0.03, 0.03, 0.4, 6), '#c3ccd6', pose(0, 2.3, 0)).add(ball(0.11, 10), '#e8452c', pose(0, 2.52, 0));
}
export function key(b) { b.add(cyl(0.06, 0.06, 0.45, 8), '#ffc93a', pose(-0.2, 0, 0, 0, 0, HALF_PI)); for (const s of [1, -1]) b.add(torus(0.22, 0.075, 16, 6), '#ffc93a', pose(-0.42, s * 0.25, 0, 0, HALF_PI)); }
export { starShape };
