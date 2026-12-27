// The playroom: everything except the cars. Static pieces are merged into a few meshes; only toys that move are separate.
import * as THREE from '/vendor/three.module.js';
import { HALF, PIT, SOLIDS, STARS, WINDUP, at, windupAt } from '../track.js';
import { Atlas, Batch, clamp, cyl, extrude, mat, pose, rbox, rng, smooth, starShape, texture, torus } from './util.js';
import { BLOCKS, heightAt, floorMesh, roadMesh, startArch, trackPieces } from './ground.js';
import { flats, key, robot, rug, scenery, solids } from './props.js';

export function createWorld({ track }) {
  const group = new THREE.Group(), lights = new THREE.Group(), own = [];
  group.name = 'playroom';
  // Evening: one warm lamp from the upper left, cool dusk from everywhere else. No light may move: shadows stay calm.
  const sun = new THREE.DirectionalLight('#ffd9a0', 3.1); sun.position.set(-20, 34, 15); sun.target.position.set(0, 0, 0); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3; sun.shadow.intensity = 0.72;
  Object.assign(sun.shadow.camera, { left: -31, right: 31, top: 21, bottom: -21, near: 8, far: 76 });
  const fill = new THREE.DirectionalLight('#9db8ff', 0.55); fill.position.set(18, 16, 20);
  lights.add(sun, sun.target, fill, fill.target, new THREE.HemisphereLight('#bccbff', '#a8693a', 1.55)); group.add(lights);

  group.add(floorMesh(own), roadMesh(track, own));

  const atlas = new Atlas(2048), solid = new Batch(atlas.white), flat = new Batch(atlas.white);
  // Distance from a spot to the nearest road or pit lane. Scenery is only placed where a car cannot be.
  const room = (x, z) => { let d = 1e9; for (let i = 0; i < track.N; i += 2) d = Math.min(d, Math.hypot(track.x[i] - x, track.z[i] - z) - HALF); for (const p of PIT?.path || []) d = Math.min(d, Math.hypot(p.x - x, p.z - z) - PIT.half); for (const p of PIT?.boxes || []) d = Math.min(d, Math.hypot(p.x - x, p.z - z) - 2.6); return d; };
  const put = (kind, x, z, r, { turn = 0, s = 1, y = 0, ...o } = {}) => {
    if (room(x, z) < r) return false;
    if (SOLIDS.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + r * 0.75)) return false;
    solid.base.copy(pose(x, y, z, 0, turn, 0, s)); scenery[kind](solid, atlas, o); solid.base.identity(); return true;
  };
  const cells = {};
  const lay = (kind, x, z, turn, y = 0) => { const [w, d, pw, ph, draw] = flats[kind]; flat.pic(w, d, cells[kind] ||= atlas.cell(pw, ph, draw), pose(x, -0.03 + y, z, 0, turn).multiply(pose(0, 0, 0, -Math.PI / 2))); };

  trackPieces(track, solid, atlas);
  startArch(solid, atlas);
  for (const o of SOLIDS) { solid.base.copy(pose(o.x, 0, o.z, 0, (o.kind === 'block' ? -at(o.s || 0).heading + Math.PI : 0))); if (o.kind === 'block') solid.base.copy(pose(o.x, 0, o.z)); (solids[o.kind] || solids.other)(solid, atlas, o); solid.base.identity(); }

  // Landmarks, clockwise from the start: crayons bottom right, toy castle right, jump over the big book, bear top left, pencil left.
  rug(flat, -11.5, -5.6, 3.2, ['#c8493a', '#f4e3bd', '#d9705f', '#f4e3bd', '#c8493a', '#f7bf2c'], -0.03);
  lay('house', -20.6, 2.5, -0.2, 0.004); lay('coloured', 7.2, -8.4, -0.12, 0.002);
  lay('house', 24.5, 14.9, 0.5); lay('carDrawing', -25, -14.6, 0.35); lay('sticky', -9, 14.8, 0.2);
  put('crayonBox', 28.4, 12.5, 2.6, { turn: 0.5 }); put('crayons', 24.6, 15.2, 2, { turn: -0.4 }); put('crayons', 8, 15.9, 1.4, { turn: 1.2 });
  put('castle', 27.6, -2.6, 2, { turn: -0.3, s: 1.1 }); put('blocks', 26.6, 3.6, 1.4, { seed: 2 }); put('blocks', -27.4, 3.2, 1.4, { seed: 4 });
  put('bear', -27.6, -10.6, 2, { turn: 0.55, s: 1.15 }); put('books', 27.6, -12.6, 2.6, { turn: -0.35 }); put('train', 4, -16.6, 1.6, { turn: 0.03 });
  put('pencil', -12, 15.6, 0.6, { turn: 0.08, l: 9 }); put('scissors', -26.5, 13.6, 1.6, { turn: 0.7 }); put('books', -26.6, 8.6, 2.2, { turn: 0.4, s: 0.9 });
  put('plane', -7.6, -5.6, 1.4, { turn: 0.5 }); put('plane', 26.4, 7.6, 1.2, { turn: 2.4 }); put('blocks', -13.2, -5.6, 1.2, { seed: 7, s: 0.9 }); put('castle', -9.8, -5.7, 1.5, { turn: 0.2, s: 0.8 });
  put('buttons', 11, 14.9, 0.7, { seed: 3 }); put('buttons', -3, -15, 1, { seed: 8 }); put('buttons', 13.6, -8.3, 0.4, { seed: 5, s: 0.7 }); put('blocks', -14, -16.4, 1.2, { seed: 9 }); put('plane', 16, -16.5, 1.2, { turn: -0.6 });
  // back wall: skirting board far behind the track, so the top of the picture is not endless floor
  solid.add(rbox(110, 3.4, 0.6, 0.1, 1), '#f1e2c6', pose(0, 1.6, -27)).add(rbox(110, 0.5, 0.9, 0.12, 1), '#fff3dc', pose(0, 3.4, -27)).add(rbox(110, 30, 0.4, 0.1, 1), '#5f7f8d', pose(0, 18, -27.4));

  const map = texture(atlas.c); own.push(map);
  const M = (m) => { own.push(m); return m; }, G = (g) => { own.push(g); return g; };
  const painted = M(mat('toy', { color: '#ffffff', map }, { vertexColors: true, map, alphaTest: 0.5 }));
  const add = (g, m, cast = true, receive = true) => { const o = new THREE.Mesh(G(g), m); o.castShadow = cast; o.receiveShadow = receive; group.add(o); return o; };
  add(solid.build(), painted); add(flat.build(), M(mat('paper', { map }, { vertexColors: true, alphaTest: 0 })), false);

  // ---- moving things ----
  const inst = (g, m, n) => { const o = new THREE.InstancedMesh(G(g), m, n); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(o); return o; };
  const gold = M(mat('toy', { color: '#ffc21f' }, {})); if (gold.emissive) { gold.emissive.set('#ff9a00'); gold.emissiveIntensity = 0.35; }
  const starGeo = new THREE.ExtrudeGeometry(starShape(0.62, 0.34), { depth: 0.16, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.14, bevelSegments: 3 }); starGeo.translate(0, 0, -0.08);
  const stars = inst(starGeo, gold, STARS.length);
  const pad = new Batch(); pad.add(torus(0.92, 0.07, 28, 5), '#ffd76a', pose(0, 0, 0, Math.PI / 2, 0, 0, 1, 1, 0.4)); const pads = inst(pad.build(), M(mat('toy', { color: '#ffffff' }, { vertexColors: true })), STARS.length); pads.castShadow = false;
  const starH = STARS.map((s) => heightAt(s.s)), O = new THREE.Object3D(), shown = STARS.map(() => 1); O.rotation.order = 'YXZ';
  STARS.forEach((s, i) => { const q = at(s.s), up = Math.atan2(heightAt(s.s + 0.5) - heightAt(s.s - 0.5), 1); O.position.set(s.x, starH[i] + 0.05, s.z); O.rotation.set(0, -q.heading, Math.abs(up) < 0.7 ? up : 0); O.updateMatrix(); pads.setMatrixAt(i, O.matrix); });

  const toy = M(mat('toy', { color: '#ffffff' }, { vertexColors: true })), wind = new THREE.Group(), rb = new Batch(), kb = new Batch(), fb = new Batch(); group.add(wind);
  robot(rb); key(kb); fb.add(rbox(0.62, 0.26, 0.42, 0.1), '#e8573f', pose(0.06, 0.13, 0));
  const part = (b, p) => { const o = new THREE.Mesh(G(b.build()), toy); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
  const torso = part(rb, wind), wkey = part(kb, torso), feet = [1, -1].map(() => { const o = new THREE.Mesh(feet0(), toy); o.castShadow = true; wind.add(o); return o; });
  function feet0() { return feet0.g ||= G(fb.build()); }
  wkey.position.set(-0.48, 1.05, 0);
  const wq = at(WINDUP.s), wdx = -wq.tz, wdz = wq.tx; let face = 1;

  const cube = new Batch(); cube.add(rbox(0.6, 0.6, 0.6, 0.08), '#ffffff', pose()); let loose = null; const cubeMat = M(mat('toy', { color: '#ffffff' }, { vertexColors: true })), C = new THREE.Color();
  const cubeGeo = G(cube.build());
  function looseMesh(n) { loose = new THREE.InstancedMesh(cubeGeo, cubeMat, n); loose.castShadow = loose.receiveShadow = true; loose.frustumCulled = false; for (let i = 0; i < n; i++) loose.setColorAt(i, C.set(BLOCKS[i % BLOCKS.length])); group.add(loose); }

  let last = 0;
  function update(race, time = 0) {
    const dt = clamp(time - last, 0, 0.1); last = time;
    for (let i = 0; i < STARS.length; i++) {
      const on = !(race?.stars?.[i]?.off > 0); shown[i] += ((on ? 1 : 0) - shown[i]) * (1 - Math.exp(-dt * (on ? 6 : 16)));
      const k = shown[i] < 0.02 ? 0 : shown[i] * (1 + 0.05 * Math.sin(time * 4 + i));
      // Leaning back towards the high camera and rocking, never edge-on.
      O.position.set(STARS[i].x, starH[i] + 0.95 + Math.sin(time * 2.2 + i) * 0.12, STARS[i].z); O.rotation.set(-0.85, 0, 0); O.rotateY(Math.sin(time * 1.6 + i * 1.3) * 0.75); O.rotateZ(Math.sin(time * 1.1 + i) * 0.16); O.scale.setScalar(k); O.updateMatrix(); stars.setMatrixAt(i, O.matrix);
    }
    stars.instanceMatrix.needsUpdate = true;
    const w = race?.windup || windupAt(time); face += (Math.sign(w.dir || 1) - face) * (1 - Math.exp(-dt * 9));
    wind.position.set(w.x, 0.02, w.z); wind.rotation.y = -Math.atan2(wdz, wdx) + (1 - face) * Math.PI / 2;
    const st = time * 11; torso.rotation.x = Math.sin(st) * 0.1; torso.position.y = Math.abs(Math.sin(st)) * 0.05; wkey.rotation.x = time * 5;
    feet.forEach((f, i) => { const q = Math.sin(st + i * Math.PI); f.position.set(q * 0.16, Math.max(0, Math.cos(st + i * Math.PI)) * 0.13, (i ? -1 : 1) * 0.32); });
    const L = race?.loose;
    if (L) {
      if (!loose || loose.count !== L.length) { if (loose) { group.remove(loose); loose.dispose(); } looseMesh(L.length); }
      for (let i = 0; i < L.length; i++) {
        const q = L[i], pop = q.pop !== undefined ? smooth((race.time - q.pop) / 0.35) : 1, tumble = Math.abs(q.vx) + Math.abs(q.vz) > 0.3 ? Math.abs(Math.sin(q.a * 2)) * 0.16 : 0;
        O.position.set(q.x, 0.32 + tumble, q.z); O.rotation.set(0, q.a + i * 0.5, 0); O.scale.setScalar(Math.max(0.01, pop)); O.updateMatrix(); loose.setMatrixAt(i, O.matrix);
      }
      loose.instanceMatrix.needsUpdate = true;
    }
    if (loose) loose.visible = !!L;
  }
  update(null, 0);
  return { group, lights, update, dispose() { group.removeFromParent(); for (const o of own) o.dispose(); stars.dispose(); pads.dispose(); loose?.dispose(); sun.shadow.map?.dispose(); } };
}
