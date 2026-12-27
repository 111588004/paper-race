// Builds a drivable 3D car from a CarSpec: drawings become thick paper cut-outs on a small RC chassis.
import * as THREE from 'three';
import { COLORS } from '/shared/protocol.js';
import { canvas, loadImage, wheelFace, cardboardCar, PAPER } from './flat.js';

const LEN = 2.7, MAX_H = 1.75;
const lam = (o) => new THREE.MeshLambertMaterial(o);
const EDGE = lam({ color: '#fffaf0' }), DARK = lam({ color: '#3a3532' }), CHASSIS = lam({ color: '#54606b' }), TIRE = lam({ color: '#2f2b29' });
export const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

// Outline of the drawing with a paper margin, as polygons in 0..1 space (y up).
function outline(img, w, h) {
  const G = 72, gw = Math.max(8, Math.round(w >= h ? G : G * w / h)), gh = Math.max(8, Math.round(w >= h ? G * h / w : G));
  const pad = 4, W = gw + pad * 2, H = gh + pad * 2, c = canvas(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, pad, pad, gw, gh);
  const a = g.getImageData(0, 0, W, H).data, src = new Uint8Array(W * H), on = new Uint8Array(W * H);
  let count = 0;
  for (let i = 0; i < W * H; i++) if (a[i * 4 + 3] > 90) { src[i] = 1; count++; }
  if (count < 12) return null;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    let hit = 0;
    for (let dy = -2; dy <= 2 && !hit; dy++) for (let dx = -2; dx <= 2; dx++) if (dx * dx + dy * dy < 6 && src[(y + dy) * W + x + dx]) { hit = 1; break; }
    on[y * W + x] = hit;
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : on[y * W + x]);
  // Walk the boundary edges of filled cells (filled side on the right), link them into loops.
  const next = new Map(), key = (x, y) => y * (W + 1) + x;
  const add = (x0, y0, x1, y1) => { const k = key(x0, y0); (next.get(k) || next.set(k, []).get(k)).push([x1, y1]); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y)) {
    if (!at(x, y - 1)) add(x, y, x + 1, y);
    if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!at(x - 1, y)) add(x, y + 1, x, y);
  }
  const loops = [];
  while (next.size) {
    const [k0] = next.keys();
    let x = k0 % (W + 1), y = Math.floor(k0 / (W + 1));
    const pts = [];
    for (let guard = 0; guard < 20000; guard++) {
      const k = key(x, y), l = next.get(k);
      if (!l) break;
      pts.push([x, y]);
      const n = l.pop(); if (!l.length) next.delete(k);
      [x, y] = n;
    }
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; }
    if (area > 24) loops.push({ pts, area });          // holes wind the other way: they stay filled with white paper
  }
  loops.sort((p, q) => q.area - p.area);
  return loops.slice(0, 5).map(({ pts }) => {
    const n = pts.length, sm = pts.map((_, i) => { let x = 0, y = 0; for (let o = -2; o <= 2; o++) { const q = pts[(i + o + n) % n]; x += q[0]; y += q[1]; } return [x / 5, y / 5]; });
    const step = Math.max(1, Math.floor(n / 70));
    return sm.filter((_, i) => i % step === 0).map(([x, y]) => new THREE.Vector2((x - pad) / gw, 1 - (y - pad) / gh));
  }).filter((l) => l.length > 3);
}

// A cut-out mesh `w` x `h`, `t` thick, centred on its image box, facing +z and -z.
export function cutout(img, w, h, t) {
  const loops = outline(img, w, h);
  if (!loops?.length) return null;
  const M = 0.1, iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.min(1, 512 / Math.max(iw, ih));
  const c = canvas(iw * k * (1 + 2 * M), ih * k * (1 + 2 * M)), g = c.getContext('2d');
  g.fillStyle = PAPER; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, iw * k * M, ih * k * M, iw * k, ih * k);
  const geo = new THREE.ExtrudeGeometry(loops.map((l) => new THREE.Shape(l)), { depth: t, bevelEnabled: false, steps: 1 });
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + M) / (1 + 2 * M), (p.getY(i) + M) / (1 + 2 * M));
  geo.translate(-0.5, -0.5, -t / 2); geo.scale(w, h, 1); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, [lam({ map: tex(c), emissive: '#ffffff', emissiveMap: null, emissiveIntensity: 0 }), EDGE]);
  m.castShadow = true;
  return m;
}

const box = (w, h, d, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.castShadow = true; return b; };

export function numberTexture(seat, w = 128, h = 128, round = false) {
  const c = canvas(w, h), g = c.getContext('2d');
  g.fillStyle = COLORS[seat];
  if (round) { g.beginPath(); g.arc(w / 2, h / 2, w / 2, 0, 7); g.fill(); } else g.fillRect(0, 0, w, h);
  g.font = `900 ${h * 0.8}px "Arial Rounded MT Bold", "PingFang TC", Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.strokeStyle = '#2b2622'; g.lineWidth = h * 0.12; g.strokeText(seat + 1, w / 2, h * 0.54);
  g.fillStyle = '#fff'; g.fillText(seat + 1, w / 2, h * 0.54);
  return tex(c);
}

// Resolves to {group, update(state, dt, camDir), dispose()}. Whatever is broken in the spec is left out.
export async function buildCar(spec, seat) {
  let body = await loadImage(spec?.body?.img), bodyMesh = null, bw = LEN, bh = 1;
  const size = () => { const a = spec.body.aspect || 2; bw = Math.min(LEN, MAX_H * a); bh = bw / a; };
  if (body) try { size(); bodyMesh = cutout(body, bw, bh, 0.16); } catch (e) { console.warn('car body', seat, e); }
  if (!bodyMesh) { spec = cardboardCar(seat); body = await loadImage(spec.body.img); size(); if (body) bodyMesh = cutout(body, bw, bh, 0.16); }

  const group = new THREE.Group(), tilt = new THREE.Group(), lean = new THREE.Group();
  group.add(tilt);
  const px = (x) => (x - 0.5) * bw, py = (y) => (0.5 - y) * bh;
  const spread = Math.max(1, 1.5 / bw);                       // very short drawings still get a usable wheelbase
  const wheels = [];
  const imgs = await Promise.all(spec.wheels.map((w) => loadImage(w.img)));
  spec.wheels.forEach((w, n) => {
    const r = Math.min(0.62, Math.max(0.27, w.size * bw / 2));
    const c = canvas(128, 128);
    try { wheelFace(c.getContext('2d'), 64, 64, 64, imgs[n]); } catch { wheelFace(c.getContext('2d'), 64, 64, 64, null); }
    const cap = lam({ map: tex(c) }), geo = new THREE.CylinderGeometry(r, r, 0.24, 20);
    for (const side of [1, -1]) {
      const steer = new THREE.Group(), spin = new THREE.Mesh(geo, [TIRE, cap, cap]);
      spin.rotation.x = Math.PI / 2 * side; spin.castShadow = true;
      const roll = new THREE.Group(); roll.add(spin); steer.add(roll);
      steer.position.set(Math.max(-1.25, Math.min(1.25, px(w.x) * spread)), r, side * 0.5);
      tilt.add(steer);
      wheels.push({ steer, roll, r, front: n === 1 });
    }
  });
  const base = Math.max(0.27, ...wheels.map((w) => w.r));
  const deck = box(Math.max(1.7, Math.min(2.5, bw)), 0.12, 0.62, CHASSIS); deck.position.y = base + 0.02; tilt.add(deck);
  const bumper = box(0.12, 0.2, 0.9, lam({ color: COLORS[seat] })); bumper.position.set(1.3, base, 0); tilt.add(bumper);
  const tail = bumper.clone(); tail.position.x = -1.3; tilt.add(tail);

  // Body stands so that its drawn wheel line meets the real axles.
  const wy = Math.min(1, (spec.wheels[0].y + spec.wheels[1].y) / 2);
  const by = Math.max(base + 0.06 + bh / 2 - bh * 0.12, base - py(wy));
  lean.position.y = base; tilt.add(lean);
  const paper = new THREE.Group(); paper.position.y = by - base; lean.add(paper);
  if (bodyMesh) paper.add(bodyMesh);
  let topY = bh / 2;
  const partImgs = await Promise.all((spec.parts || []).map((p) => loadImage(p.img)));
  spec.parts.forEach((p, i) => {
    if (!partImgs[i]) return;
    try {
      const w = Math.min(LEN, p.size * bw), h = Math.min(2, w / p.aspect);
      const m = cutout(partImgs[i], w, h, p.slot === 'side' ? 0.34 : 0.22 + i * 0.012);
      if (!m) return;
      m.position.set(Math.max(-2.2, Math.min(2.2, px(p.x))), Math.max(-bh, Math.min(bh / 2 + 1, py(p.y))), 0);
      m.rotation.z = -p.rot;
      paper.add(m); topY = Math.max(topY, m.position.y + h / 2);
    } catch (e) { console.warn('part skipped', seat, i, e); }
  });

  const ant = new THREE.Group(); ant.position.set(-0.95, base, -0.18); tilt.add(ant);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 2.3, 6), DARK); rod.position.y = 1.15; ant.add(rod);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.55), new THREE.MeshLambertMaterial({ map: numberTexture(seat, 148, 96), side: THREE.DoubleSide, emissive: COLORS[seat], emissiveIntensity: 0.15 }));
  flag.position.y = 2.05; ant.add(flag);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.2, 8), new THREE.MeshBasicMaterial({ color: '#ff9a1f' })); cone.rotation.z = Math.PI / 2; cone.position.set(-1.95, base + 0.15, 0); cone.visible = false; tilt.add(cone);

  let side = 1, roll = 0, pitch = 0, leanA = 0, spin = 0, wob = seat;
  const mats = new Set(); group.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) mats.add(m); });
  return {
    group, height: by + topY,
    update(s, dt, cam) {
      group.position.set(s.x, s.y, s.z);
      group.rotation.y = -s.heading;
      const k = 1 - Math.exp(-dt * 10);
      // Lean the drawing towards the shared camera: side on it stands, driving away it shows its face.
      const facing = -Math.sin(s.heading) * cam.x + Math.cos(s.heading) * cam.z;
      if (Math.abs(facing) > 0.22) side = Math.sign(facing);
      leanA += (-side * (0.8 - 0.5 * Math.abs(facing)) - leanA) * (1 - Math.exp(-dt * 7));
      roll += (THREE.MathUtils.clamp(s.yawRate * s.vf * 0.006, -0.16, 0.16) - roll) * k;
      pitch += ((s.air ? THREE.MathUtils.clamp(s.vy * 0.05, -0.35, 0.35) : Math.atan(s.slope || 0)) - pitch) * k;
      lean.rotation.x = leanA - roll;
      tilt.rotation.z = pitch; tilt.rotation.x = -roll * 0.5;
      spin += s.vf * dt; wob += dt * (3 + Math.abs(s.vf));
      paper.rotation.z = Math.sin(wob * 1.7) * 0.012 * Math.min(1, Math.abs(s.vf) / 4);
      for (const w of wheels) { w.roll.rotation.z = -spin / w.r; if (w.front) w.steer.rotation.y = -s.steer * 0.5; }
      ant.rotation.z = THREE.MathUtils.clamp(s.vf * 0.012, -0.1, 0.25) + Math.sin(wob) * 0.05;
      flag.quaternion.copy(group.quaternion).invert(); flag.rotateX(-0.5);
      cone.visible = !!s.boosting; if (cone.visible) cone.scale.set(1, 0.7 + Math.random() * 0.7, 1);
      group.visible = !(s.ghost > 0 && !s.finished && Math.floor(s.ghost * 8) % 2);
      const dim = s.connected === false;
      if (dim !== group.userData.dim) { group.userData.dim = dim; for (const m of new Set([...mats].filter((q) => ![EDGE, DARK, CHASSIS, TIRE].includes(q)))) { m.transparent = dim; m.opacity = dim ? 0.4 : 1; m.needsUpdate = true; } }
    },
    dispose() { group.removeFromParent(); group.traverse((o) => { if (!o.isMesh) return; o.geometry.dispose(); for (const m of [o.material].flat()) if (![EDGE, DARK, CHASSIS, TIRE].includes(m)) { m.map?.dispose(); m.dispose(); } }); },
  };
}
