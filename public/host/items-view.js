// Paper-craft item models. Reads items state only, never changes it. One instanced draw call per model.
import * as THREE from '/vendor/three.module.js';
import { COLORS } from '/shared/protocol.js';

const MAX = 14;
// Joins coloured pieces into one geometry with vertex colours. pieces: [geometry, colour]
function merge(pieces) {
  const pos = [], nor = [], col = [], c = new THREE.Color();
  for (const [g0, color] of pieces) {
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position; g.computeVertexNormals(); c.set(color);
    pos.push(...p.array); nor.push(...g.attributes.normal.array);
    for (let i = 0; i < p.count; i++) col.push(c.r, c.g, c.b);
    g0.dispose(); if (g !== g0) g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  return g;
}
const slab = (pts, depth, y) => { const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z))); return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y, 0); };
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const CREAM = '#fff7e6';

function giftGeometry() {
  const wrap = '#12a5a8', tie = '#fff3d6', out = [[box(1.24, 0.98, 1.24, 0, 0.49), wrap], [box(1.4, 0.3, 1.4, 0, 1.08), '#0f8f95'], [box(0.34, 1.0, 1.28, 0, 0.5), tie], [box(1.28, 1.0, 0.34, 0, 0.5), tie], [box(0.36, 0.33, 1.44, 0, 1.085), tie], [box(1.44, 0.33, 0.36, 0, 1.085), tie]];
  for (const a of [0.6, 2.17, 3.74, 5.31]) out.push([new THREE.TorusGeometry(0.26, 0.085, 6, 12).scale(1.25, 1, 1.5).rotateX(1.0).translate(0.36, 1.42, 0).rotateY(a), '#ef4f3a']);
  out.push([new THREE.SphereGeometry(0.17, 10, 8).translate(0, 1.4, 0), '#ef4f3a']);
  return merge(out);
}
// One peel flap: a folded paper strip falling from the crown to the floor, ink-edged so it holds at a distance.
function flap(w, lift, inner) {
  const prof = [[0.05, 0.62], [0.34, 0.56], [0.7, 0.24], [1.08, 0.1], [1.26, 0.2]], wid = [0.18, 0.28, 0.3, 0.2, 0.02], v = [];
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = prof[i], [x1, y1] = prof[i + 1], a = wid[i] * w, b = wid[i + 1] * w, q = (x, y, z) => v.push(x, y + lift, z);
    for (const s of inner ? [1] : [1, -1]) {              // two facets with a crease down the middle
      const e = 0.09;
      const A = [x0, y0 + e, 0], B = [x1, y1 + e, 0], C = [x0, y0, a * s], D = [x1, y1, b * s];
      const tri = s > 0 ? [A, C, B, B, C, D] : [A, B, C, B, D, C];
      for (const p of tri) q(...p);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); return g;
}
function bananaGeometry() {
  const ring = (r0, r1, n, k) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, r = i % k === 0 ? r1 : r0; return [Math.cos(a) * r, Math.sin(a) * r]; });
  const out = [[slab(ring(0.8, 1.42, 24, 6).map(([x, z], i) => (i % 6 === 1 || i % 6 === 5 ? [x * 1.12, z * 1.12] : [x, z])), 0.05, 0.01), CREAM]];
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; out.push([flap(1.1, 0.02, false).rotateY(a), i % 2 ? '#ffc21a' : '#ffd23d']); }
  out.push([new THREE.CylinderGeometry(0.13, 0.26, 0.42, 7).translate(0, 0.8, 0), '#ffc21a'], [new THREE.CylinderGeometry(0.15, 0.13, 0.17, 7).translate(0, 1.08, 0), '#5c3a1e']);
  return merge(out);
}
function glueGeometry() {
  const blob = (r, y, h) => slab(Array.from({ length: 40 }, (_, i) => { const a = i / 40 * Math.PI * 2, q = r * (1 + 0.1 * Math.sin(a * 3 + 1) + 0.07 * Math.sin(a * 5)); return [Math.cos(a) * q, Math.sin(a) * q]; }), h, y);
  const tilt = (g) => g.scale(1.25, 1.2, 1.25).rotateZ(-1.5).translate(-0.2, 0.42, -0.12).rotateY(0.35);
  return merge([[blob(1.14, 0.01, 0.03), '#7fb9d6'], [blob(1.02, 0.04, 0.04), '#ffffff'], [blob(0.32, 0.08, 0.02).translate(-0.45, 0, 0.42), '#d7eef8'],
    [tilt(new THREE.CylinderGeometry(0.27, 0.3, 0.86, 12)), '#2386c8'], [tilt(new THREE.CylinderGeometry(0.315, 0.315, 0.3, 12).translate(0, -0.12, 0)), CREAM], [tilt(new THREE.CylinderGeometry(0.06, 0.22, 0.5, 10).translate(0, 0.66, 0)), '#f08a24']]);
}
// White, so the instance colour (the shooter's) shows; ink outline keeps its shape against any floor.
function bandGeometry() {
  const loop = (t) => new THREE.TorusGeometry(0.62, t, 7, 22).scale(1.45, 0.72, 1).rotateX(Math.PI / 2);
  const out = [[loop(0.15), '#ffffff']];
  for (const [z, l] of [[-0.42, 0.9], [0, 1.4], [0.42, 0.9]]) out.push([box(l, 0.05, 0.12, -1.25 - l / 2, 0, z), CREAM]);
  return merge(out);
}

export function createItemsView({ scene, mats, fx } = {}) {
  const group = new THREE.Group(); group.name = 'items'; scene.add(group);
  const make = (geometry, o = {}, n = MAX) => {
    const plain = () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 });
    let m; try { m = mats?.[o.mat || 'paper']?.({ color: '#ffffff', side: THREE.DoubleSide }) || plain(); } catch { m = plain(); }
    m.vertexColors = true; m.side = THREE.DoubleSide;
    const mesh = new THREE.InstancedMesh(geometry, m, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0;
    group.add(mesh); return mesh;
  };
  const meshes = { gift: make(giftGeometry(), {}, 24), banana: make(bananaGeometry()), glue: make(glueGeometry(), { mat: 'toy' }), band: make(bandGeometry(), { mat: 'toy' }) };
  meshes.band.setColorAt(0, new THREE.Color('#fff'));
  const o = new THREE.Object3D(), colors = COLORS.map((c) => new THREE.Color(c)), seen = new Map(), wasOff = [], pop = [];
  o.rotation.order = 'YXZ';
  const put = (mesh) => { if (mesh.count >= mesh.instanceMatrix.count) return; o.updateMatrix(); mesh.setMatrixAt(mesh.count++, o.matrix); };
  const emit = (kind, d) => { try { fx?.emit(kind, d); } catch { /* effects are optional */ } };
  let last = null, clock = 0;

  return {
    group,
    update(items, time) {
      const dt = Math.min(0.1, Math.max(0, time - clock)); clock = time;
      for (const k in meshes) meshes[k].count = 0;
      if (!items) { last = null; return; }
      if (items !== last) { last = items; seen.clear(); wasOff.length = 0; pop.length = 0; }
      items.boxes.forEach((b, i) => {
        if (b.off > 0) { if (wasOff[i] === false) emit('confetti', { x: b.x, y: b.y + 0.8, z: b.z, color: '#12a5a8', power: 0.35 }); wasOff[i] = true; pop[i] = 0; return; }
        wasOff[i] = false; pop[i] = Math.min(1, (pop[i] ?? 1) + dt * 3);
        const p = pop[i], q = p < 1 ? p * (1 + 0.5 * Math.sin(p * Math.PI)) : 1;
        o.position.set(b.x, b.y + 0.16 + 0.1 * Math.sin(time * 2.4 + i * 1.7), b.z);
        o.rotation.set(0, 0.5 + 0.35 * Math.sin(time * 1.1 + i), 0.05 * Math.sin(time * 3 + i)); o.scale.setScalar(0.92 * Math.max(0.01, q)); put(meshes.gift);
      });
      for (const d of items.drops) {
        const out = d.out > 0 ? Math.max(0.01, d.out / 0.3) : 1;
        if (d.out > 0 && d.hit && !seen.get(d.id)) { seen.set(d.id, true); emit('spark', { x: d.x, y: d.y + 0.7, z: d.z, dir: d.heading, color: d.kind === 'band' ? COLORS[d.owner] : '#ffd23d', power: 0.8 }); }
        if (d.kind === 'band') {
          o.position.set(d.x, d.y + 0.95, d.z); o.rotation.set(0.5 * Math.sin(d.age * 26), -d.heading, 0);
          o.scale.set(1.15 + 0.16 * Math.sin(d.age * 40), 1.15, 1.15 - 0.16 * Math.sin(d.age * 40)).multiplyScalar(out);
          if (meshes.band.count < MAX) meshes.band.setColorAt(meshes.band.count, colors[d.owner] || colors[0]);
          put(meshes.band); continue;
        }
        const t = Math.min(1, d.age / 0.42), left = d.life - d.age, fade = left < 1.2 && !d.out ? 0.82 + 0.18 * Math.abs(Math.sin(left * 9)) : 1;
        o.position.set(d.fromX + (d.x - d.fromX) * t, d.y + 0.02 + 2.2 * t * (1 - t) * 2, d.fromZ + (d.z - d.fromZ) * t);
        o.rotation.set(0, d.id * 2.4 + (1 - t) * 7, 0);
        const land = d.kind === 'glue' ? 0.35 + 0.65 * Math.min(1, d.age / 0.75) : 1;
        o.scale.setScalar(land * out * fade); put(meshes[d.kind]);
      }
      if (seen.size > 60) seen.clear();
      for (const k in meshes) { const m = meshes[k]; m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    },
    dispose() { for (const k in meshes) { meshes[k].geometry.dispose(); meshes[k].material.dispose(); meshes[k].dispose(); } group.removeFromParent(); },
  };
}
