// A drivable car from a CarSpec: the drawing as a lofted paper body on a small RC chassis.
import * as THREE from '/vendor/three.module.js';
import { COLORS } from '/shared/protocol.js';
import { track, HALF, idx } from '../track.js';
import { Atlas, Batch, clamp, cyl, lerp, loadImage, mat, pose, rbox, smooth, texture, torus } from './util.js';
import { trace, loft, paperCell } from './cutout.js';
import { cardboardCar, flagFace, wheelFace } from './flat.js';
import { TYRES, tyreGeometry } from './tyres.js';

const LEN = 2.8, MAX_H = 1.75, FLOOR = 0.2;
const KEYS = ['engine', 'motor', 'tires', 'battery'];
const under = track.sUnder;

export async function createCar(spec, { seat = 0, color, name, levels, tire } = {}) {
  seat = clamp(Math.floor(+seat) || 0, 0, 5); color = color || COLORS[seat];
  let made = null;
  try { made = await build(spec, seat, color); } catch (e) { console.warn('art: car', seat, e); }
  if (!made) made = await build(null, seat, color);
  return rig(made, seat, color, levels, tire);
}

async function build(spec, seat, color) {
  let img = await loadImage(typeof spec?.body?.img === 'string' ? spec.body.img : null), shape = null, pw = LEN, ph = 1;
  const measure = () => {
    pw = LEN; ph = LEN / clamp(spec.body.aspect || 2, 0.2, 8);
    const first = trace(img, pw, ph, 0); if (!first) return null;
    const b = first.box, f = Math.min(LEN / Math.max(0.01, b.x1 - b.x0), MAX_H / Math.max(0.01, b.y1 - b.y0));      // empty margins do not shrink the car
    pw *= f; ph *= f; return trace(img, pw, ph, 0.08);
  };
  if (img) shape = measure();
  if (!shape) { spec = cardboardCar(seat); img = spec.canvas; shape = measure(); if (!shape) throw new Error('no body'); }

  const atlas = new Atlas(1024), hull = new Batch(atlas.white), ox = -(shape.box.x0 + shape.box.x1) / 2;
  atlas.g.fillStyle = '#fff'; atlas.g.fillRect(0, 0, 1024, 1024);
  const wheelSpecs = [0, 1].map((n) => spec.wheels?.[n] || { x: [0.22, 0.78][n], y: 0.95, size: 0.24, img: null });
  const wheelImgs = await Promise.all(wheelSpecs.map((w) => loadImage(w.img)));
  const wheels = wheelSpecs.map((w, n) => ({ x: (w.x - 0.5) * pw + ox, r: clamp(w.size * pw / 2, 0.36, 0.56), uv: atlas.cell(128, 128, (g, s) => wheelFace(g, s, wheelImgs[n], color)) }));
  // A usable wheelbase whatever was drawn: back wheel behind, front wheel ahead, both under the car.
  if (wheels[0].x > wheels[1].x) { const x = wheels[0].x; wheels[0].x = wheels[1].x; wheels[1].x = x; }
  wheels[0].x = clamp(wheels[0].x, -1.15, -0.55); wheels[1].x = clamp(wheels[1].x, 0.55, 1.15);
  const axle = (wheels[0].r + wheels[1].r) / 2;
  const line = (0.5 - (wheelSpecs[0].y + wheelSpecs[1].y) / 2) * ph;
  const y0 = clamp(axle - line, FLOOR - shape.box.y0, 0.46 - shape.box.y0);                                         // image centre height

  // Card slopes: wide at the sill, narrow at the roof.
  const half = (y) => lerp(0.52, 0.15, clamp((y + y0 - 0.25) / 1.65, 0, 1));
  loft(hull, shape, { half, uvOf: paperCell(atlas, img, pw, ph, 560), white: atlas.white.slice(0, 2), place: pose(ox, y0, 0) });
  let top = y0 + shape.box.y1;

  const parts = (Array.isArray(spec.parts) ? spec.parts : []).slice(0, 6), partImgs = await Promise.all(parts.map((p) => loadImage(p.img)));
  parts.forEach((p, i) => {
    if (!partImgs[i]) return;
    try {
      const w = clamp((+p.size || 0.3) * pw, 0.25, 2.4), h = clamp(w / clamp(p.aspect || 1, 0.1, 10), 0.12, 1.5), s = trace(partImgs[i], w, h, 0.055);
      if (!s) return;
      const uvOf = paperCell(atlas, partImgs[i], w, h, 200), x = clamp((p.x - 0.5) * pw + ox, -1.75, 1.75), y = clamp((0.5 - p.y) * ph + y0, 0.3, 2.1), white = atlas.white.slice(0, 2);
      if (p.slot === 'side') for (const f of [1, -1]) {                                                             // a sticker card on each flank
        const m = pose(x, y, f * (half(y - y0) + 0.05), -f * 0.22, 0, -p.rot);
        loft(hull, s, { half: () => 0.035, uvOf, white, card: 0.07, place: m });
      } else {
        // Seen from above: spoilers and bumpers span the car, things on the roof get real depth.
        const depth = { top: 0.24, back: 0.6, front: 0.5 }[p.slot] ?? 0.3;
        loft(hull, s, { half: () => depth + i * 0.013, uvOf, white, place: pose(x, y, 0, 0, 0, -p.rot) });
      }
      top = Math.max(top, y + h / 2);
    } catch (e) { console.warn('art: part', seat, i, e); }
  });

  // Chassis: a tray in the player's colour that shows all round the paper body from above.
  const plate = axle * 0.55 + 0.1;
  hull.add(rbox(2.5, 0.12, 0.96, 0.06), color, pose(0, plate, 0));
  hull.add(rbox(0.22, 0.24, 1.3, 0.09), color, pose(1.36, plate + 0.06, 0)).add(rbox(0.22, 0.24, 1.3, 0.09), color, pose(-1.36, plate + 0.06, 0));
  hull.add(rbox(0.5, 0.3, 0.5, 0.04), '#c98f55', pose(0, -0.13, 0));                                                // jack block: below the floor until the car is lifted
  for (const w of wheels) hull.add(cyl(0.06, 0.06, 1.1, 8), '#5b5f66', pose(w.x, w.r, 0, Math.PI / 2));
  hull.add(cyl(0.1, 0.13, 0.16, 10), '#3b3735', pose(-1.3, plate + 0.18, 0));
  const flagUv = atlas.cell(210, 140, (g, w, h) => flagFace(g, w, h, seat, color));
  return { atlas, hull, wheels, flagUv, top, plate, flagGeo: null };
}

function gear(levels, plate, wheels) {
  const b = new Batch(), L = levels;
  for (let i = 0; i < L.engine; i++) {                                                                             // exhaust pipes out of the tail
    const z = [0.3, -0.3, 0][i], r = L.engine === 3 ? 0.13 : 0.11;
    b.add(cyl(r, r, 0.75, 12), '#c3ccd6', pose(-1.62, plate + 0.2, z, 0, 0, Math.PI / 2 - 0.2)).add(cyl(r * 1.45, r * 1.2, 0.2, 12), L.engine === 3 ? '#ffc93a' : '#eef3f7', pose(-1.98, plate + 0.28, z, 0, 0, Math.PI / 2 - 0.2)).add(cyl(r, r, 0.02, 12), '#3b2b26', pose(-2.085, plate + 0.302, z, 0, 0, Math.PI / 2 - 0.2));
  }
  if (L.motor) {                                                                                                   // copper coils across the nose
    b.add(cyl(0.09, 0.09, 1.24, 10), '#7e8790', pose(1.6, plate + 0.12, 0, Math.PI / 2));
    for (let i = 0; i < L.motor; i++) { const z = (i - (L.motor - 1) / 2) * 0.4; for (let k = -2; k <= 2; k++) b.add(torus(0.13, 0.045, 14, 6), k % 2 ? '#b8541c' : '#f08a35', pose(1.6, plate + 0.12, z + k * 0.066)); }
  }
  for (let i = 0; i < L.battery; i++) for (const s of [1, -1]) {                                                   // cells strapped along the sills
    const span = Math.max(0.5, wheels[1].x - wheels[1].r - wheels[0].x - wheels[0].r), l = Math.min(0.46, span / 3), x = (i - (L.battery - 1) / 2) * l * 1.06 + (wheels[0].x + wheels[1].x) / 2, m = (dx) => pose(x + dx, plate + 0.05, s * 0.62, 0, 0, Math.PI / 2);
    b.add(cyl(0.125, 0.125, l * 0.62, 12), '#2d9c5a', m(-l * 0.15)).add(cyl(0.125, 0.125, l * 0.26, 12), '#f4c542', m(l * 0.29)).add(cyl(0.05, 0.05, 0.05, 8), '#dfe5ea', m(l * 0.44));
  }
  return b.count ? b.build() : null;
}

const M = new THREE.Matrix4(), O = new THREE.Object3D(), FLIP = new THREE.Matrix4().makeRotationY(Math.PI), CQ = new THREE.Quaternion(), CP = new THREE.Vector3(), CS = new THREE.Vector3(1, 1, 1);
O.rotation.order = 'YXZ';

function rig(made, seat, color, levels, tire) {
  const group = new THREE.Group(), chassis = new THREE.Group(), body = new THREE.Group(), own = [], mats = [];
  group.add(chassis); chassis.add(body);
  const map = texture(made.atlas.c); own.push(map);
  const M_ = (m) => { mats.push(m); own.push(m); return m; }, G = (g) => { own.push(g); return g; };
  const paper = M_(mat('paper', { map }, { vertexColors: true, alphaTest: 0 }));
  const toy = M_(mat('toy', { color: '#ffffff' }, { vertexColors: true })), rubber = M_(mat('toy', { color: '#ffffff' }, { vertexColors: true, roughness: 0.8 }));
  const mesh = (g, m, parent, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = cast; parent.add(o); return o; };
  mesh(G(made.hull.build()), paper, body);

  // wheels: one instanced tyre mesh, one hub mesh per axle
  let type = TYRES[tire] ? tire : 'soft', lv = { engine: 0, motor: 0, tires: 0, battery: 0 }, tyreMesh = null, wearStep = -1;
  const hubs = made.wheels.map((w) => {
    const b = new Batch(), g = new THREE.CircleGeometry(0.64, 20); b.add(g, '#fff', pose(), { uv: w.uv }); g.dispose();
    const m = new THREE.InstancedMesh(G(b.build()), paper, 2); m.frustumCulled = false; chassis.add(m); return m;
  });
  function fitTyres(t) {
    if (tyreMesh) { chassis.remove(tyreMesh); tyreMesh.geometry.dispose(); tyreMesh.dispose(); }
    type = t; wearStep = -1;
    tyreMesh = new THREE.InstancedMesh(tyreGeometry(t), rubber, 4); tyreMesh.castShadow = true; tyreMesh.frustumCulled = false; chassis.add(tyreMesh);
  }
  fitTyres(type);

  // antenna and flag
  const mast = new THREE.Group(); mast.position.set(-1.3, made.plate + 0.2, 0); body.add(mast);
  const height = clamp(made.top + 0.75, 2.1, 2.9) - made.plate;
  mesh(G(new THREE.CylinderGeometry(0.03, 0.045, height, 6).translate(0, height / 2, 0)), M_(mat('toy', { color: '#3b3735' })), mast);
  const flagMat = M_(mat('paper', { map, side: THREE.DoubleSide }, { vertexColors: true, alphaTest: 0 }));
  if (flagMat.emissive) { flagMat.emissive.set('#ffffff'); flagMat.emissiveMap = map; flagMat.emissiveIntensity = 0.22; }
  const fb = new Batch(); fb.pic(0.96, 0.64, made.flagUv, pose());
  const flag = mesh(G(fb.build()), flagMat, mast); flag.position.y = height + 0.1; flag.receiveShadow = false;
  // The flag always faces whoever is looking, so the number never turns edge-on or reads backwards.
  flag.onBeforeRender = (r, s, cam) => { CP.setFromMatrixPosition(flag.matrixWorld); flag.matrixWorld.compose(CP, cam.getWorldQuaternion(CQ), CS.setFromMatrixScale(group.matrixWorld)); };

  let gearMesh = null, gearPop = 0;
  function setLevels(next) {
    const l = Object.fromEntries(KEYS.map((k) => [k, clamp(Math.floor(+next?.[k]) || 0, 0, 3)]));
    if (gearMesh !== null && KEYS.every((k) => l[k] === lv[k])) return;
    lv = l; wearStep = -1;
    if (gearMesh) { body.remove(gearMesh); gearMesh.geometry.dispose(); }
    const g = gear(lv, made.plate, made.wheels); gearMesh = g ? mesh(g, toy, body) : false; gearPop = 1;
  }
  setLevels(levels);

  let spin = 0, roll = 0, pitch = 0, off = 0, bend = 0, squash = 0, t = seat * 1.7, dim = false, lastY = 0;
  function placeWheels(steer, wear) {
    const wide = 1 + lv.tires * 0.07;
    made.wheels.forEach((w, n) => {
      const r = w.r * TYRES[type].grow, z = 0.5 + TYRES[type].width / 2;
      [1, -1].forEach((side, k) => {
        const o = smooth(off * 1.35 - (n * 2 + k) * 0.11), wob = wear > 0.68 ? Math.sin(spin * 1.3 / r + n + k) * 0.07 : 0;
        O.position.set(w.x, lerp(r, 0.2, o) + Math.sin(o * Math.PI) * 0.5, side * (z + o * 0.5));
        O.rotation.set(-side * o * Math.PI / 2, n ? -steer * 0.5 + wob : wob, -spin / r * (1 - o)); O.scale.set(r, r, wide); O.updateMatrix();
        tyreMesh.setMatrixAt(n * 2 + k, O.matrix);
        O.scale.set(r, r, 1); const hz = TYRES[type].width / 2 * wide * 0.96; O.updateMatrix();
        M.makeTranslation(0, 0, side * hz).premultiply(O.matrix); if (side < 0) M.multiply(FLIP);
        hubs[n].setMatrixAt(k, M);
      });
      hubs[n].instanceMatrix.needsUpdate = true;
    });
    tyreMesh.instanceMatrix.needsUpdate = true;
  }

  function update(s, dt = 0) {
    s = s || {}; dt = clamp(dt || 0, 0, 0.1); t += dt;
    const vf = s.vf || 0, steer = clamp(s.steer || 0, -1, 1), heading = s.heading || 0, ease = 1 - Math.exp(-dt * 12);
    group.position.set(s.x || 0, s.y || 0, s.z || 0); group.rotation.y = -heading;
    // slope of the road under the car, or the arc of the jump
    let want = 0;
    if (s.air) want = clamp((s.vy || 0) * 0.045, -0.32, 0.3);
    else if (Number.isFinite(s.prog) && Math.abs(s.lat || 0) < HALF + 0.4) {
      const a = idx(s.prog + 0.75), b = idx(s.prog - 0.75), i = idx(s.prog);
      const jump = Math.abs(track.h[a] - track.h[i]) > 0.7 ? 0 : (track.h[a] - track.h[b]) / 1.5;
      want = Math.atan(clamp(jump, -0.7, 0.7)) * (Math.cos(heading) * track.tx[i] + Math.sin(heading) * track.tz[i]);
    }
    pitch += (want - pitch) * ease;
    roll += (clamp((s.yawRate || 0) * vf * 0.0065, -0.2, 0.2) - roll) * ease;
    if ((s.y || 0) < lastY - 0.02) squash = Math.min(0.16, squash + (lastY - s.y) * 0.25); lastY = s.y || 0;       // falling loads the springs
    if (!s.air) squash *= Math.exp(-dt * 7);
    const speed = Math.min(1, Math.abs(vf) / 6), stop = s.pit === 'stop';
    off = stop ? Math.min(1, off + dt * 1.7) : Math.max(0, off - dt * 4.5);
    chassis.rotation.set(0, 0, pitch);
    body.rotation.x = -roll; body.rotation.z = (s.boosting ? 0.05 : 0) + Math.sin(t * 23) * 0.006 * speed;
    body.position.y = Math.sin(t * 31) * 0.012 * speed + smooth(off) * 0.27 - (s.air ? 0 : squash);
    body.scale.x = 1 + (s.boosting ? 0.05 : 0);
    const T = s.tire, wear = clamp(+T?.wear || 0, 0, 1);
    if (T && TYRES[T.type] && T.type !== type) fitTyres(T.type);
    const step = Math.round(wear * 12); if (step !== wearStep) { wearStep = step; tyreMesh.geometry.userData.set(step / 12, lv.tires); }
    spin += vf * dt; placeWheels(steer, wear);
    // The antenna whips back with speed and ducks under the bridge.
    const near = Number.isFinite(s.prog) && (s.y || 0) < 1 ? Math.abs(((s.prog - under) % track.L + track.L * 1.5) % track.L - track.L / 2) : 99;
    bend += ((near < 4.2 ? 0.95 : 0) - bend) * (1 - Math.exp(-dt * 9));
    mast.rotation.z = 0.24 + clamp(vf * 0.01, -0.08, 0.16) + Math.sin(t * 7) * 0.03 * (0.3 + speed) + bend; mast.rotation.x = -roll * 0.6;
    if (gearPop > 0) { gearPop = Math.max(0, gearPop - dt * 2.5); if (gearMesh) gearMesh.scale.y = 1 + Math.sin(gearPop * Math.PI) * 0.35; }
    group.visible = !(s.ghost > 0 && s.connected !== false && !s.finished && Math.floor(s.ghost * 9) % 2);
    const d = s.connected === false; if (d !== dim) { dim = d; for (const m of mats) { m.transparent = d; m.opacity = d ? 0.38 : 1; m.needsUpdate = true; } }
  }
  update({ tire: { type, wear: 0 } }, 0);
  return {
    group, update, setLevels, height: Math.max(made.top, 0.5),
    dispose() { group.removeFromParent(); tyreMesh.geometry.dispose(); tyreMesh.dispose(); hubs.forEach((h) => h.dispose()); if (gearMesh) gearMesh.geometry.dispose(); own.forEach((o) => o.dispose()); },
  };
}
