// Renderer, shared camera, render loop glue. Models come from art/, materials and effects from shaders/.
import * as THREE from 'three';
import * as T from './track.js';
import * as plain from './placeholder.js';
import { COLORS } from '/shared/protocol.js';

const { track } = T;
const load = async (path) => { try { return await import(path); } catch (e) { console.warn(`${path} not used:`, e); return {}; } };
const attempt = (what, fn, fallback) => { try { return fn(); } catch (e) { console.error(what, e); return fallback(); } };
const PITCH = 0.98;                                                     // fixed viewing angle above the floor
const dir = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH)), up = new THREE.Vector3(0, Math.cos(PITCH), -Math.sin(PITCH));
const uvw = (p) => [p.x, p.y * up.y + p.z * up.z, p.y * dir.y + p.z * dir.z];

// The corners of everything drivable, from the real track, so that a changed layout still fits.
function fieldPoints() {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  const grow = (x, z, m) => { x0 = Math.min(x0, x - m); x1 = Math.max(x1, x + m); z0 = Math.min(z0, z - m); z1 = Math.max(z1, z + m); };
  for (let i = 0; i < track.N; i += 4) grow(track.x[i], track.z[i], track.half + 0.5);
  for (const b of T.PIT?.boxes || []) grow(b.x, b.z, 1.5);
  return [[x0, 0, z0], [x1, 0, z0], [x0, 0, z1], [x1, 0, z1], [(x0 + x1) / 2, 1.8, z0]].map(([x, y, z]) => ({ x, y, z }));
}

export async function createStage(cv) {
  const [art, shd] = await Promise.all([load('./art/index.js'), load('./shaders/index.js')]);
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  let ratio = Math.min(2, window.devicePixelRatio || 1);
  renderer.setPixelRatio(ratio);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#7a4c2a');
  const camera = new THREE.PerspectiveCamera(26, 16 / 9, 5, 300);
  const addLights = (s, l) => { for (const x of l ? (Array.isArray(l) ? l : [l]) : []) { if (!x.parent) s.add(x); if (x.target && !x.target.parent) s.add(x.target); } };
  const world = attempt('world', () => (art.createWorld || plain.createWorld)({ track }), () => plain.createWorld({ track }));
  scene.add(world.group); addLights(scene, world.lights);
  const fx = attempt('fx', () => (shd.createFx || plain.createFx)(scene), plain.createFx);
  let post = attempt('post', () => (shd.createPost || plain.createPost)(renderer, scene, camera), () => plain.createPost(renderer, scene, camera));

  // ---- camera: fixed direction; moves and zooms so that every focus point stays inside the safe frame ----
  const FIELD = fieldPoints(), cam = { u: 0, v: 0, d: 80, first: true };
  let W = 1, H = 1, safeTop = 0, level = 1;
  const half = () => { const th = Math.tan(camera.fov * Math.PI / 360); return { th, tw: th * W / H, top: th * (1 - 2 * safeTop) }; };
  function fit(points, m) {
    const { th, tw, top } = half(), q = points.map(uvw);
    let lo = 14, hi = 240, u = 0, v = 0;
    for (let i = 0; i < 22; i++) {
      const d = (lo + hi) / 2; let ul = -1e9, uh = 1e9, vl = -1e9, vh = 1e9;
      for (const [a, b, w] of q) { const r = d - w; ul = Math.max(ul, a + m - r * tw); uh = Math.min(uh, a - m + r * tw); vl = Math.max(vl, b + m - r * top); vh = Math.min(vh, b - m + r * th); }
      if (ul <= uh && vl <= vh) { hi = d; u = (ul + uh) / 2; v = (vl + vh) / 2; } else lo = d;
    }
    return { u, v, d: hi };
  }
  let full = null;
  const clamp = THREE.MathUtils.clamp;
  function frame(focus, dt) {
    full ||= fit(FIELD, 0);
    let goal = full;
    if (focus?.length) {
      // Room for every car and for the road it is about to drive.
      const f = fit(focus.flatMap((c) => [c, T.at(c.prog + 5 + Math.max(0, c.vf) * 0.55)]).map((p) => ({ x: p.x, y: p.y ?? p.h ?? 0, z: p.z })), 2.8), d = clamp(f.d, full.d * 0.66, full.d), t = clamp((full.d - d) / (full.d * 0.34), 0, 1), { th, tw } = half();
      const ku = (full.d - d) * tw, kv = (full.d - d) * th;
      goal = { d, u: full.u + (clamp(f.u, full.u - ku, full.u + ku) - full.u) * t, v: full.v + (clamp(f.v, full.v - kv, full.v + kv) - full.v) * t };
    }
    const kd = cam.first ? 1 : 1 - Math.exp(-dt * (goal.d > cam.d ? 2.6 : 0.8)), kp = cam.first ? 1 : 1 - Math.exp(-dt * 1.5);
    cam.d += (goal.d - cam.d) * kd; cam.u += (goal.u - cam.u) * kp; cam.v += (goal.v - cam.v) * kp; cam.first = false;
    if (focus?.length) {                                                // smoothing may never lose a car
      const { th, tw, top } = half();
      for (const [a, b, w] of focus.map(uvw)) cam.d = Math.max(cam.d, w + (Math.abs(a - cam.u) + 1.5) / tw, w + (b - cam.v + 1.6) / top, w + (cam.v - b + 1.3) / th);
    }
    camera.position.set(cam.u, 0, 0).addScaledVector(up, cam.v).addScaledVector(dir, cam.d);
    camera.up.set(0, 1, 0); camera.lookAt(v3.copy(camera.position).sub(dir)); camera.updateMatrixWorld();
  }

  // ---- cars ----
  const cars = new Map();                                               // seat -> {key, model}
  const makeCar = async (spec, o) => { try { return await (art.createCar || plain.createCar)(spec, o); } catch (e) { console.error('car', o.seat, e); return plain.createCar(null, o); } };
  const opts = (p) => ({ seat: p.seat, color: COLORS[p.seat], name: p.name, levels: p.levels, tire: p.tire });
  // list: [{seat, name, spec, levels, tire}]
  async function setCars(list) {
    clearCars();
    const made = await Promise.all(list.map((p) => makeCar(p.spec, opts(p))));
    clearCars();
    list.forEach((p, i) => { cars.set(p.seat, made[i]); scene.add(made[i].group); });
  }
  function clearCars() { try { fx.clear?.(); } catch { /* optional */ } for (const c of cars.values()) { c.group.removeFromParent(); try { c.dispose(); } catch (e) { console.warn(e); } } cars.clear(); }

  // ---- portraits for lobby and podium: the same 3D model, rendered once ----
  let shot = null, queue = Promise.resolve();
  function portrait(p, target, tight = false) {                         // tight: fill the box with the car, let the flag run out of the picture
    const PW = 520, PH = tight ? 270 : 380;
    const job = queue.then(async () => {
      if (!shot) {
        const r = new THREE.WebGLRenderer({ alpha: true, antialias: true }); r.setClearColor(0, 0);
        const s = new THREE.Scene(), l = new THREE.DirectionalLight('#fff0d4', 2.4); l.position.set(-3, 7, 8); s.add(l, new THREE.HemisphereLight('#fff', '#d9b98e', 1.9));
        shot = { r, s, c: new THREE.PerspectiveCamera(22, 1, 0.5, 60) };
      }
      const m = await makeCar(p.spec, opts(p));
      shot.r.setSize(PW, PH, false); shot.c.aspect = PW / PH; shot.c.updateProjectionMatrix();
      try {
        try { m.update({ seat: p.seat, x: 0, y: 0, z: 0, heading: -0.22, vx: 0, vz: 0, vy: 0, vf: 0, vl: 0, steer: 0.35, yawRate: 0, air: false, off: false, boosting: false, ghost: 0, connected: true, finished: false, prog: 0, lat: 0, energy: 0.5, tire: { type: p.tire || 'soft', wear: 0 }, levels: p.levels, pit: null }, 1); } catch (e) { console.warn('portrait pose', e); }
        shot.s.add(m.group); m.group.updateWorldMatrix(true, true);
        const b = new THREE.Box3(); m.group.traverseVisible((o) => { if (o.isMesh && !o.isInstancedMesh) { o.geometry.boundingBox || o.geometry.computeBoundingBox(); b.union(new THREE.Box3().copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); } });
        if (tight && m.height) b.max.y = Math.min(b.max.y, m.height + 0.35);
        const c = b.getCenter(new THREE.Vector3()), z = b.getSize(new THREE.Vector3());
        const d = Math.max(z.y * 0.55, z.x * 0.54 / (PW / PH)) / Math.tan(11 * Math.PI / 180) + z.z / 2;
        shot.c.position.set(c.x, c.y + d * 0.2, c.z + d); shot.c.lookAt(c); shot.r.render(shot.s, shot.c);
        const g = target.getContext('2d'); target.width = PW; target.height = PH; g.drawImage(shot.r.domElement, 0, 0);
      } finally { m.group.removeFromParent(); m.dispose(); }
    }).catch((e) => console.error('portrait', e));
    queue = job; return job;
  }

  // ---- quality: drop when frames are slow for a while ----
  let slow = 0, seen = 0;
  function watch(dt) {
    if (document.hidden || dt > 0.25) { slow = seen = 0; return; }
    seen++; if (dt > 0.0225) slow++;
    if (seen < 150) return;
    if (slow > 90) { if (ratio > 1) { ratio = Math.max(1, ratio - 0.5); resize(W, H, safeTop * H, true); } else if (level > 0) post.quality(--level); }   // level 0 recompiles materials: last resort
    slow = seen = 0;
  }

  const v3 = new THREE.Vector3(), last = new Map(), emitters = { t: 0 }, bad = new Set();
  const once = (k, e) => { if (!bad.has(k)) { bad.add(k); console.error(k, e); } };
  const emit = (kind, d) => { try { fx.emit(kind, d); } catch (e) { once(`fx ${kind}`, e); } };
  const roadY = (c) => (Math.abs(c.lat) < track.half + 0.4 ? track.h[T.idx(c.prog)] : 0);
  function trails(race, dt) {                                           // continuous effects, 24 per second per car at most
    emitters.t += dt; if (emitters.t < 1 / 24) return; emitters.t = 0;
    for (const c of race.cars) {
      const sp = Math.abs(c.vf); if (sp < 2 || c.air || c.pit === 'stop') continue;
      const cs = Math.cos(c.heading), sn = Math.sin(c.heading), o = { x: c.x - cs * 1.1, y: c.y, z: c.z - sn * 1.1, dir: c.heading + Math.PI, key: c.seat, ground: roadY(c), color: COLORS[c.seat], power: Math.min(1, sp / 14) };
      if (c.boosting) emit('boost', o);
      if (c.off) emit('dust', o); else if (Math.abs(c.vl) > 1.8) emit('skid', o);
    }
  }
  function resize(w, h, top = 0, keep = false) {
    W = w; H = h; safeTop = top / h; full = null; cam.first = !keep;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); post.setSize(w, h, ratio);
  }
  return {
    renderer, scene, camera, cars, setCars, clearCars, portrait, emit, resize, roadY,
    get level() { return level; },
    project(x, y, z) { v3.set(x, y, z).project(camera); return [(v3.x + 1) / 2 * W, (1 - v3.y) / 2 * H]; },
    render(race, focus, dt, time, still = false) {
      try { world.update(race, time); } catch (e) { once('world.update', e); }
      if (race) {
        for (const c of race.cars) { const m = cars.get(c.seat); if (m) try { m.update(c, still ? 0 : dt); } catch (e) { once(`car ${c.seat}`, e); } }
        if (!still) trails(race, dt);
      }
      try { fx.update(still ? 0 : dt); } catch (e) { once('fx.update', e); }
      frame(focus, dt);
      try { post.render(dt); } catch (e) { once('post', e); post = plain.createPost(renderer, scene, camera); post.render(); }
      watch(dt);
    },
  };
}
