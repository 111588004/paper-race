import test from 'node:test';
import assert from 'node:assert/strict';
import { createRace, tune, DT, FINISH_WINDOW, PIT_MIN, PIT_MAX, IMMUNE } from '../public/host/sim.js';
import { track, PIT, HALF, GATES, SOLIDS, BOUNDS, at, idx, wrap, heightAt, pitRoute } from '../public/host/track.js';
import { drive } from '../public/host/ai.js';
import { LAPS } from '../public/shared/protocol.js';

const rng = (a) => () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const field = (n, extra = {}) => Array.from({ length: n }, (_, seat) => ({ seat, stats: {}, connected: true, ...extra }));
const ai = (o) => (race, c) => drive(race, c, 1, o);
// A thumb: 30 Hz, late, noisy, full throttle, no idea about racing lines.
function sloppy(seed, delay = 4, noise = 0.8) {
  const r = rng(seed), q = []; let n = 0;
  return (race, c) => {
    q.push([c.x, c.z, c.heading, c.prog, c.vf]); if (q.length > delay) q.shift();
    const [x, z, h, s, v] = q[0], t = at(s + 3.2 + v * 0.22);
    n = n * 0.8 + (r() - 0.5) * noise;
    const a = Math.atan2(t.z - z, t.x - x) - h - (c.heading - h) * 0.6;
    return { steer: Math.atan2(Math.sin(a), Math.cos(a)) * 2 + n, throttle: 1, boost: r() < 0.3 };
  };
}
// Runs until the race is over or `max` seconds pass; checks every step that nothing is NaN or far outside the room.
function run(race, drivers, max = 300, each) {
  const log = []; let n = 0; const end = race.time + max;
  while (!race.over && race.time < end - 1e-9) {
    if (n++ % 4 === 0) race.cars.forEach((c, i) => { const i2 = drivers[i]?.(race, c); if (i2) race.setInput(c.seat, i2); });
    race.step();
    for (const e of race.events.splice(0)) log.push({ ...e, time: race.time });
    for (const c of race.cars) {
      if (!Number.isFinite(c.x + c.z + c.y + c.heading + c.vx + c.vz + c.energy + c.prog)) assert.fail(`not finite, seat ${c.seat} at ${race.time}`);
      if (Math.abs(c.x) > BOUNDS.x + 8 || Math.abs(c.z) > BOUNDS.z + 8 || c.y < -0.01) assert.fail(`out of the room, seat ${c.seat} at ${race.time}`);
    }
    each?.(race);
  }
  return log;
}
const until = (race, drivers, cond, max = 120) => { let ok = false; run(race, drivers, max, (r) => { if (!ok && cond(r)) { ok = true; } if (ok) r.over = true; }); race.over = false; assert.ok(ok, 'condition reached'); };
// Puts a car on the road at s with matching checkpoint credit.
const put = (c, s, lat = 0, v = 8) => { const p = at(s, lat); Object.assign(c, { x: p.x, z: p.z, y: p.h, heading: p.heading, vx: p.tx * v, vz: p.tz * v, vf: v, prog: s, lat, gates: Math.floor(s / (track.L / GATES) + 1e-6), air: false, ghost: 0 }); };
const intoPit = (race, lap = 1) => race.cars.forEach((c) => { put(c, lap * track.L + PIT.mouth.s0 + 0.5, -2.2); c.heading -= 0.4; c.pitWant = 0.6; c.ghost = 2; race.setInput(c.seat, { steer: -1, throttle: 1 }); });

test('track: samples map to themselves and height is smooth apart from the ledge', () => {
  for (let i = 0; i < track.N; i++) for (const e of [0, 1e-9, -1e-9]) assert.equal(idx(i * track.ds + e), i);
  assert.equal(track.h[idx(track.sLedge)], track.h[Math.round(track.sLedge / track.ds)]);
  let drops = 0;
  for (let s = 0; s < track.L; s += 0.01) {
    const d = Math.abs(heightAt(s + 0.01) - heightAt(s));
    assert.equal(at(s).h, heightAt(s));
    if (d > 0.5) drops++; else assert.ok(d < 0.01, `step of ${d} at ${s}`);
  }
  assert.equal(drops, 1);
  const a = at(-1e-12), b = at(track.L - 1e-12), c = at(0);
  for (const p of [a, b]) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) < 1e-6);
});

test('pit: six separate boxes, clear of the road and of every solid', () => {
  assert.equal(PIT.boxes.length, 6);
  PIT.boxes.forEach((b, i) => {
    assert.equal(b.seat, i);
    assert.ok(Math.abs(b.lat) - PIT.boxWidth / 2 > HALF, 'off the road');
    for (const o of SOLIDS) assert.ok(Math.hypot(o.x - b.x, o.z - b.z) > o.r + 2);
    for (const q of PIT.boxes) if (q !== b) assert.ok(Math.abs(q.s - b.s) >= PIT.boxLength || Math.abs(q.lat - b.lat) >= PIT.boxWidth);
    assert.ok(Math.abs(pitRoute(i, b.s) - b.lat) < 1e-9);
    for (let k = 0; k < track.N; k++) if (k * track.ds > 60) assert.ok(Math.hypot(track.x[k] - b.x, track.z[k] - b.z) > HALF + 1);
  });
});

test('a full race: laps in order, times, best lap', () => {
  const race = createRace(field(1)), c = race.cars[0]; let early = true;
  const log = run(race, [ai()], 300, () => { if (c.gates < GATES && c.bestLapMs !== null) early = false; });
  assert.ok(early, 'no best lap before a full lap');
  assert.deepEqual(log.filter((e) => e.kind === 'lap').map((e) => e.data.lap), Array.from({ length: LAPS - 1 }, (_, i) => i + 2));
  assert.deepEqual(log.filter((e) => e.kind === 'finish').map((e) => e.data), [{ place: 1 }]);
  assert.ok(c.timeMs > 70e3 && c.timeMs < 110e3, `${c.timeMs}`);
  const marks = log.filter((e) => e.kind === 'lap' || e.kind === 'finish').map((e) => e.time * 1000), laps = marks.slice(1).map((t, i) => t - marks[i]);
  assert.ok(c.bestLapMs <= Math.min(...laps) + 10 && c.bestLapMs > 13e3 && c.bestLapMs < c.timeMs / LAPS + 500);
  assert.equal(c.stars, log.filter((e) => e.kind === 'star').length);
});

test('same inputs give the same race', () => {
  const go = () => { const r = createRace(field(6)); run(r, Array.from({ length: 6 }, (_, i) => sloppy(i)), 40); return r.cars.map((c) => [c.x, c.z, c.prog]); };
  assert.deepEqual(go(), go());
});

test('six late, noisy thumbs all get round without much help', () => {
  for (const seed of [1, 2]) {
    const race = createRace(field(6));
    run(race, Array.from({ length: 6 }, (_, i) => sloppy(seed * 100 + i)), 300);
    assert.ok(race.cars.every((c) => c.finished), 'everyone finished');
    assert.ok(race.cars.reduce((n, c) => n + c.respawns, 0) <= 12);
    assert.ok(race.time < 170, `${race.time}`);
  }
});

test('silly driving stays finite and earns no lap', () => {
  const inputs = { lock: { steer: 1, throttle: 1, boost: true }, left: { steer: -1, throttle: 1 }, reverse: { steer: 0, throttle: -1 }, reverseLock: { steer: 1, throttle: -1 }, idle: { steer: 0, throttle: 0 }, junk: { steer: NaN, throttle: 'x', boost: 1 } };
  for (const [name, i] of Object.entries(inputs)) {
    const race = createRace(field(1)); run(race, [() => i], 60);
    assert.ok(race.cars[0].gates < GATES, `${name} got ${race.cars[0].gates}`);
  }
  const idle = createRace(field(1)); run(idle, [() => ({ steer: 0, throttle: 0 })], 20);
  assert.equal(idle.cars[0].respawns, 0, 'standing still on purpose is left alone');
});

test('reverse works and lets go at once when driving forward again', () => {
  const race = createRace(field(1)), c = race.cars[0];
  run(race, [() => ({ steer: 0, throttle: -1 })], 0.8);
  assert.ok(c.vf < -2.5 && c.vf > -5.5);
  run(race, [() => ({ steer: 0, throttle: 1 })], 0.6);
  assert.ok(c.vf > 1);
});

test('driving the course backwards never gains a checkpoint and is turned round', () => {
  const race = createRace(field(1)), c = race.cars[0]; put(c, 60); c.heading += Math.PI; c.vx *= -1; c.vz *= -1;
  const g = c.gates; let wrong = false, best = g;
  const log = run(race, [(r, q) => (q.respawns ? { steer: 0, throttle: 0 } : (() => { const t = at(q.prog - 4), a = Math.atan2(t.z - q.z, t.x - q.x) - q.heading; return { steer: Math.atan2(Math.sin(a), Math.cos(a)) * 2, throttle: 1 }; })())], 12, () => { wrong ||= c.wrong; best = Math.max(best, c.gates); });
  assert.ok(wrong); assert.equal(best, g); assert.ok(log.some((e) => e.kind === 'respawn'));
  assert.ok(Math.cos(c.heading - at(c.prog).heading) > 0.9);
});

test('cutting across the room gives no credit; checkpoints come one at a time', () => {
  for (let k = 0; k < 8; k++) {                                        // from the start straight, aim at 8 places further round
    const race = createRace(field(1)), c = race.cars[0], goal = at(track.L * (k + 2) / 10); let last = -1, ok = true;
    run(race, [(r, q) => { const a = Math.atan2(goal.z - q.z, goal.x - q.x) - q.heading; return { steer: Math.atan2(Math.sin(a), Math.cos(a)) * 3, throttle: 1, boost: true }; }], 25, () => { if (c.gates > last + 1 || c.gates < last) ok = false; last = c.gates; });
    assert.ok(ok); assert.ok(c.gates <= 7, `target ${k}: ${c.gates} gates`);
  }
  const race = createRace(field(1)), c = race.cars[0]; put(c, 5);
  const p = at(track.L * 0.6); c.x = p.x; c.z = p.z; run(race, [], 0.1);    // even when moved there outright
  assert.ok(c.prog < track.L * 0.2);
});

test('the race ends 45 s after the first finisher, unfinished cars ranked strictly by progress', () => {
  const race = createRace(field(4));
  run(race, [ai(), () => ({ steer: 0, throttle: 0 }), sloppy(3), () => ({ steer: 0, throttle: 0 })], 400);
  const first = race.cars[0]; assert.ok(first.finished);
  assert.ok(Math.abs(race.time - first.timeMs / 1000 - FINISH_WINDOW) < 0.1 || race.cars.every((c) => c.finished));
  const res = race.results(); assert.deepEqual(res.map((r) => r.place), [1, 2, 3, 4]);
  assert.equal(res[0].seat, 0); assert.equal(res.find((r) => r.seat === 1).timeMs, null);
  const tied = createRace(field(6)); tied.cars.forEach((c) => { c.prog = 50; c.lastGateAt = 1; });
  tied.cars[4].prog = 50.001;
  const seats = () => tied.results().map((r) => r.seat);
  assert.deepEqual(seats(), [4, 0, 1, 2, 3, 5]); tied.cars.reverse(); assert.deepEqual(seats(), [4, 0, 1, 2, 3, 5]);
});

test('disconnected cars never hold up a race', () => {
  const race = createRace([...field(2), { seat: 2, connected: false }]);
  race.setConnected(1, false);
  run(race, [ai()], 200); assert.ok(race.over && race.cars[0].finished && !race.cars[1].finished);
  const empty = createRace(field(3)); run(empty, [ai(), ai(), ai()], 5);
  [0, 1, 2].forEach((s) => empty.setConnected(s, false)); run(empty, [], 30);
  assert.ok(empty.over && empty.time < 16);
  const back = createRace(field(1)); back.setConnected(0, false); run(back, [], 5); back.setConnected(0, true); run(back, [ai()], 200);
  assert.ok(back.cars[0].finished);
});

test('nothing passes through solids, bridge walls or other cars', () => {
  for (const o of SOLIDS.filter((q) => q.s !== undefined)) for (const v of [12, 22]) {
    const race = createRace(field(1)), c = race.cars[0]; put(c, o.s - 4, o.lat, v); let min = 9;
    run(race, [() => ({ steer: 0, throttle: 1, boost: true })], 1, () => { for (const e of [0.65, -0.65]) min = Math.min(min, Math.hypot(c.x + Math.cos(c.heading) * e - o.x, c.z + Math.sin(c.heading) * e - o.z) - o.r); });
    assert.ok(min > 0.3, `${o.kind} ${min}`);
  }
  const b = createRace(field(1)), c = b.cars[0]; put(c, track.sOver - 2, 0, 16); c.heading += 1.2;
  run(b, [() => ({ steer: 1, throttle: 1 })], 1, () => assert.ok(Math.abs(c.lat) < HALF));
  const r = createRace(field(2)), [x, y] = r.cars; put(x, 10, 0, 20); put(y, 14, 0, 0); let min = 9;
  run(r, [() => ({ steer: 0, throttle: 1 }), () => ({ steer: 0, throttle: 0 })], 1.5, () => { min = Math.min(min, Math.hypot(x.x - y.x, x.z - y.z)); });
  assert.ok(min > 1.0, `${min}`); assert.ok(y.vf >= 0 && x.respawns + y.respawns === 0);
});

test('stuck and lost cars come back on the road within a few seconds', () => {
  const race = createRace(field(1)), c = race.cars[0]; put(c, 30); const p = at(30, 9); c.x = p.x; c.z = p.z;
  run(race, [() => ({ steer: 0, throttle: 1 })], 0.2);
  assert.equal(c.respawns, 1); assert.ok(Math.abs(c.lat) < HALF && c.prog <= 30);
});

test('pit: six at once, each in its own box, nobody blocked, and the lap counts', () => {
  const race = createRace(field(6)); intoPit(race);
  let shared = 0; const log = run(race, [], 3, () => { shared = Math.max(shared, race.cars.filter((c) => c.pit === 'stop').length); });
  assert.equal(shared, 6);
  for (const c of race.cars) { const b = PIT.boxes[c.seat]; assert.ok(Math.hypot(c.x - b.x, c.z - b.z) < 0.02 && Math.abs(Math.sin(c.heading - b.heading)) < 0.1); assert.equal(race.hud(c).pit, 'stop'); assert.equal(race.fitTire(c.seat, 'hard'), true); assert.equal(race.fitTire(c.seat, 'soft'), false); }
  log.push(...run(race, race.cars.map(() => ai({ pit: false })), 8));
  assert.equal(log.filter((e) => e.kind === 'pitDone' && e.data.type === 'hard').length, 6);
  assert.equal(log.filter((e) => e.kind === 'respawn').length, 0);
  for (const c of race.cars) { assert.equal(c.pit, null); assert.equal(c.tire.type, 'hard'); assert.ok(c.gates > GATES); assert.ok(c.prog > track.L + 40); }
  run(race, race.cars.map(() => ai({ pit: false })), 30);
  for (const c of race.cars) assert.ok(c.gates >= 2 * GATES && c.bestLapMs !== null);
});

test('pit: stop time is real, at least 2 s, 8 s when nobody answers', () => {
  const race = createRace(field(3, { tire: 'offroad' })); intoPit(race);
  race.setConnected(2, false); assert.equal(race.fitTire(0, 'soft'), false, 'not before the box');
  const at0 = {}; const log = run(race, [], 12, () => {
    for (const c of race.cars) if (c.pit === 'stop') at0[c.seat] ??= race.time;
    if (race.cars[0].pit === 'stop') race.fitTire(0, 'soft');
    if (at0[1] && race.time - at0[1] > 4) race.fitTire(1, 'hard');
    race.fitTire(1, 'nonsense');
  });
  const [a, b, c] = race.cars, near = (v, s) => assert.ok(Math.abs(v - s * 1000) < 40, `${v} vs ${s}`);
  near(a.pitMs, PIT_MIN); near(b.pitMs, 4); assert.equal(a.tire.type, 'soft'); assert.equal(b.tire.type, 'hard');
  assert.equal(log.filter((e) => e.kind === 'pitDone').length, race.cars.filter((q) => q.pits).length);
  if (c.pits) near(c.pitMs, PIT_MAX); else assert.equal(c.pit, null);
  const lone = createRace(field(1, { tire: 'offroad' })), l = lone.cars[0]; assert.equal(l.pitMs, null); intoPit(lone); l.tire.wear = 0.9; run(lone, [], 12);
  near(l.pitMs, PIT_MAX); assert.equal(l.tire.type, 'offroad'); assert.ok(l.tire.wear < 0.3);
  intoPit(lone, 2); run(lone, [], 6, () => lone.fitTire(0, 'soft')); near(l.pitMs, PIT_MIN);       // best stop is kept
});

test('pit: on worn tyres turning left when the green lane comes into view gets in', () => {
  for (const v of [8, 13, 18]) for (const lat of [-2, 0, 2]) for (const from of [-2, 0, 2]) { // metres from the mouth where the thumb goes left
    const race = createRace(field(1)), c = race.cars[0]; put(c, track.L + PIT.mouth.s0 - 8, lat, v); c.tire.wear = 0.8; let seen = false;
    run(race, [() => ({ steer: c.prog - track.L - PIT.mouth.s0 > from ? -1 : 0, throttle: 1 })], 5, () => { if ((seen ||= c.pit === 'stop')) race.over = true; });
    assert.ok(seen, `v ${v} lat ${lat} from ${from}`);
  }
});

test('pit: only by choice, only after a lap, and never a shortcut', () => {
  for (const [lap, lat, steer, want] of [[0, -2.2, -1, false], [1, 0, 0, false], [1, -1.6, 0, false]]) {
    const race = createRace(field(1)), c = race.cars[0]; put(c, lap * track.L + PIT.mouth.s0 - 6, lat, 12); let seen = false;
    run(race, [() => ({ steer, throttle: 1 })], 1.2, () => { seen ||= !!c.pit; }); assert.equal(seen, want);
  }
  let n = 0; for (let s = 0; s < 4; s++) { const race = createRace(field(1, { tire: 'hard' })); run(race, [sloppy(s)], 200); n += race.cars[0].pits; }
  assert.ok(n <= 1, `${n} accidental stops in 16 passes`);
  const time = (pit) => { const race = createRace(field(1)), c = race.cars[0]; if (pit) intoPit(race); else put(c, track.L + PIT.mouth.s0 + 0.5); run(race, [pit ? null : ai()], 12, () => { race.fitTire(0, 'soft'); if (c.prog > track.L + PIT.s1) race.over = true; }); return race.time; };
  assert.ok(time(true) > time(false) + PIT_MIN);
});

test('tyres wear, warn once, never strand anyone, and a computer driver changes them', () => {
  const wear = (tire, levels) => { const race = createRace(field(1, { tire, levels })); run(race, [ai({ pit: false })], 40); return race.cars[0].tire.wear; };
  const soft = wear('soft'); assert.ok(soft > wear('offroad') && wear('offroad') > wear('hard') && soft > wear('soft', { tires: 3 }));
  const race = createRace(field(1)), c = race.cars[0], log = run(race, [ai({ pit: false })], 300);
  assert.equal(c.tire.wear, 1); assert.equal(log.filter((e) => e.kind === 'tireLow').length, 1);
  put(c, 5, 0, 0); c.finished = false; race.over = false; run(race, [() => ({ steer: 0, throttle: 1 })], 1.5); assert.ok(c.vf > 7.5);
  const r2 = createRace(field(1)); run(r2, [ai()], 300, () => r2.fitTire(0, 'hard')); assert.equal(r2.cars[0].pits, 1);
  assert.deepEqual(createRace(field(1, { tire: 'x', levels: null })).cars[0].tire, { type: 'soft', wear: 0 });
});

test('full upgrades are a help, not a different race', () => {
  const t = (levels) => { let s = 0; for (const k of [1, 2, 3, 4]) { const r = createRace(field(1, { levels, tire: 'hard' })); run(r, [sloppy(k, 3, 0.2)], 300); s += r.cars[0].timeMs; } return s; };
  const gain = 1 - t({ engine: 3, motor: 3, tires: 3, battery: 3 }) / t({});
  assert.ok(gain > 0.035 && gain < 0.11, `${gain}`);
  assert.deepEqual(tune({}, { engine: NaN, motor: -4 }), tune());
});

test('item hits: accepted once, then immune; the car comes back pointing forwards and steerable', () => {
  for (const kind of ['spin', 'knock', 'slow']) {
    const race = createRace(field(1)), c = race.cars[0]; run(race, [ai()], 3); const v = c.vf, turn0 = c.heading;
    assert.equal(race.hit(0, { kind, power: 1, time: 1, dx: 0, dz: 1 }), true); assert.equal(c.hit.kind, kind);
    assert.equal(race.hit(0, { kind }), false);
    run(race, [ai()], 0.5); if (kind === 'spin') assert.ok(Math.abs(c.heading - turn0) > 2); assert.ok(c.vf < v);
    run(race, [ai()], 0.55); assert.equal(c.hit, null); assert.ok(c.immune > IMMUNE - 0.2 && c.immune <= IMMUNE);
    assert.ok(Math.cos(c.heading - at(c.prog).heading) > 0.8, kind); assert.ok(Math.hypot(c.vx, c.vz) > 2, 'still rolling');
    assert.equal(race.hit(0, { kind }), false); run(race, [ai()], IMMUNE); assert.ok(c.vf > v * 0.7); assert.equal(c.respawns, 0);
    if (!c.air) assert.equal(race.hit(0, { kind }), true);
  }
  const race = createRace(field(3)); intoPit(race); run(race, [], 0.3);
  assert.equal(race.hit(0, {}), false, 'in the pit'); race.setConnected(1, false); assert.equal(race.hit(1, {}), false);
  assert.equal(race.hit(9, {}), false); assert.equal(race.hit(0, { kind: 'boom' }), false);
  const air = createRace(field(1)); until(air, [ai()], (r) => r.cars[0].air); assert.equal(air.hit(0, {}), false);
  const odd = createRace(field(1)); run(odd, [ai()], 2); assert.equal(odd.hit(0, { kind: 'knock', power: NaN, time: 'x', dx: NaN, dz: 2 }), true); run(odd, [ai()], 3);
});

test('six cars step far faster than real time', () => {
  const race = createRace(field(6)); run(race, Array.from({ length: 6 }, () => ai()), 5);
  const t = performance.now(); for (let i = 0; i < 3000; i++) race.step();
  assert.ok((performance.now() - t) / 3000 < 0.5 && DT === 1 / 120 && wrap(-1) > 0);
});
