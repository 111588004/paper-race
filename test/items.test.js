import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS } from '../public/shared/protocol.js';
import { createRace, DT } from '../public/host/sim.js';
import { drive } from '../public/host/ai.js';
import { track, HALF, PIT, SOLIDS, WINDUP, at, wrap } from '../public/host/track.js';
import { createItems, driveItems, forbidden, odds, TUNING as T } from '../public/host/items.js';

// A still scene: cars sit where the test puts them, only items move.
function scene(progs, opt = {}) {
  const calls = [];
  const cars = progs.map((s, seat) => { const p = at(s, opt.lat ?? 0); return { seat, prog: s, lat: opt.lat ?? 0, x: p.x, z: p.z, y: p.h, heading: p.heading, connected: true, finished: false, pit: null, air: false, ghost: 0, immune: 0, hit: null, place: seat + 1 }; });
  const race = { cars, time: 10, over: false, hit(seat, o) { const c = cars[seat]; if (c.immune > 0 || c.finished || c.pit || c.air) return false; c.immune = o.time + 2.5; calls.push({ seat, ...o }); return true; } };
  const items = createItems(race, { seed: 5 });
  const run = (sec) => { for (let i = 0; i < Math.round(sec / DT); i++) { race.time += DT; for (const c of cars) c.immune = Math.max(0, c.immune - DT); items.step(DT); } };
  const move = (seat, s, lat = 0) => { const c = cars[seat], p = at(s, lat); Object.assign(c, { prog: s, lat, x: p.x, z: p.z, y: p.h, heading: p.heading }); };
  return { race, cars, items, calls, run, move };
}
const FLAT = 98;                                   // a plain bit of straight
const kinds = (items, k) => items.events.filter((e) => e.kind === k);

function fullRace(seed, { laps = 5, wild = false } = {}) {
  const race = createRace([0, 1, 2, 3, 4, 5].map((seat) => ({ seat, stats: {} })), { laps }), items = createItems(race, { seed });
  const log = []; let n = 0;
  while (!race.over && race.time < 240) {
    for (const c of race.cars) { race.setInput(c.seat, drive(race, c)); if (wild ? n % 90 === c.seat * 15 : true) wild ? items.use(c.seat) : driveItems(items, race, c.seat); }
    race.step(); items.step(DT); n++;
    for (const e of items.events.splice(0)) log.push({ t: race.time, ...e, data: { ...e.data } });
    assert.ok(items.drops.filter((d) => !d.out).length <= T.maxDrops);
    for (const d of items.drops) {
      assert.ok(Number.isFinite(d.x + d.y + d.z));
      if (d.kind !== 'band') { assert.ok(!forbidden(d.s), `drop at ${d.s}`); assert.ok(Math.abs(d.lat) <= HALF); }
    }
  }
  return { race, items, log };
}

test('a box gives one item, comes back, and a car holds only one', () => {
  const { items, cars, run, move } = scene([FLAT]);
  const b = items.boxes[0];
  move(0, b.s, b.lat); run(DT);
  assert.ok(ITEMS.includes(items.held[0])); assert.equal(kinds(items, 'itemGet').length, 1); assert.ok(b.off > 0);
  const first = items.held[0];
  move(0, items.boxes[1].s, items.boxes[1].lat); run(DT);
  assert.equal(items.held[0], first); assert.equal(items.boxes[1].off, 0, 'left for someone else');
  move(0, FLAT); run(T.boxBack + 0.1); assert.equal(b.off, 0);
  assert.equal(cars.length, 1);
});

test('quiet start: no pickup and no use in the first 3 seconds', () => {
  const { race, items, run, move } = scene([FLAT]);
  race.time = 0.5; items.held[0] = 'banana'; assert.equal(items.use(0), false);
  items.held[0] = null; move(0, items.boxes[0].s, items.boxes[0].lat); run(1); assert.equal(items.held[0], null);
  run(1.7); assert.ok(items.held[0]);
});

test('odds: always sum to 1, band grows towards the back, never alone on the road', () => {
  for (let n = 1; n <= 6; n++) for (let p = 1; p <= n; p++) { const o = odds(p, n); assert.ok(Math.abs(o.banana + o.band + o.glue - 1) < 1e-9); }
  assert.ok(odds(6, 6).band > 5 * odds(1, 6).band); assert.equal(odds(1, 1).band, 0);
});

test('banana: behind the owner, harmless until landed, spins one car once', () => {
  const { items, calls, run, move } = scene([FLAT, FLAT - 20]);
  items.held[0] = 'banana'; assert.equal(items.use(0), true); assert.equal(items.held[0], null); assert.equal(items.use(0), false, 'empty');
  const d = items.drops[0]; assert.ok(d.s < FLAT - 2 && d.s > FLAT - 7);
  move(1, d.s, d.lat); run(T.arm - 0.05); assert.equal(calls.length, 0);
  run(0.1); assert.equal(calls.length, 1); assert.equal(calls[0].kind, 'spin'); assert.equal(calls[0].seat, 1);
  assert.deepEqual(kinds(items, 'itemHit')[0], { seat: 1, kind: 'itemHit', data: { item: 'banana', by: 0 } });
  run(0.5); assert.equal(items.drops.length, 0);
});

test('owner is safe at first, but may slip on it later; that is no scored hit', () => {
  const { items, calls, run, move } = scene([FLAT]);
  items.held[0] = 'banana'; items.use(0);
  const d = items.drops[0]; move(0, d.s, d.lat); run(T.ownerSafe - 0.1); assert.equal(calls.length, 0);
  run(0.2); assert.equal(calls.length, 1); assert.equal(items.hits[0], 0);
});

test('hits: counted per seat for other cars only, and only when the hit lands', () => {
  const { items, cars, run, move } = scene([FLAT, 20, 30]);
  assert.deepEqual(items.hits, { 0: 0, 1: 0, 2: 0 });
  items.held[0] = 'glue'; items.use(0);
  const d = items.drops[0]; cars[1].immune = 99; move(1, d.s, d.lat); run(0.6); assert.equal(items.hits[0], 0, 'immune car');
  move(1, 20); move(2, d.s, d.lat); run(0.1);
  assert.deepEqual(items.hits, { 0: 1, 1: 0, 2: 0 });
});

test('glue slows, catches a limited number and dries out', () => {
  const { items, calls, run, move } = scene([FLAT, FLAT - 20, FLAT - 30]);
  items.held[0] = 'glue'; items.use(0); const d = items.drops[0];
  move(1, d.s, d.lat); run(0.6); assert.equal(calls[0].kind, 'slow'); assert.equal(items.drops.length, 1);
  move(1, 20); move(2, d.s, d.lat); run(0.6); assert.equal(calls.length, 2); assert.equal(items.drops.length, 0);
  const b = scene([FLAT]); b.items.held[0] = 'glue'; b.items.use(0); b.move(0, 20); b.run(T.glue.life + 1); assert.equal(b.items.drops.length, 0);
});

test('band flies along the road, takes the first car ahead, pushes it forwards, never its owner', () => {
  const { items, calls, run } = scene([FLAT - 4, FLAT + 4, FLAT + 8]);
  items.held[0] = 'band'; items.use(0); run(1);
  assert.equal(calls.length, 1); assert.equal(calls[0].seat, 1); assert.equal(calls[0].kind, 'knock');
  const p = at(FLAT); assert.ok(calls[0].dx * p.tx + calls[0].dz * p.tz > 0.9);
  const lone = scene([24]); lone.items.held[0] = 'band'; lone.items.use(0);
  for (let i = 0; i < 100; i++) { lone.run(DT); for (const d of lone.items.drops) assert.ok(Math.abs(d.lat) <= HALF + 1); }
  lone.run(3); assert.equal(lone.items.drops.length, 0); assert.equal(lone.calls.length, 0);
});

test('nothing in the pit lane, on the bridge, or for finished and absent cars; a press on the ramp waits', () => {
  const { items, cars, run, move } = scene([track.sOver]);
  items.held[0] = 'banana'; assert.equal(items.use(0), true); run(0.5); assert.equal(items.drops.length, 0); assert.equal(items.held[0], 'banana');
  move(0, FLAT); run(DT); assert.equal(items.drops.length, 1); assert.equal(items.held[0], null);
  for (const o of [{ pit: 'stop' }, { finished: true }, { connected: false }]) { const s = scene([FLAT]); s.items.held[0] = 'glue'; Object.assign(s.cars[0], o); assert.equal(s.items.use(0), false); assert.equal(s.items.drops.length, 0); }
  assert.equal(cars.length, 1);
  assert.equal(items.use(9), false, 'unknown seat');
  // a waiting press is forgotten, the item is not
  const w = scene([track.sOver]); w.items.held[0] = 'glue'; w.items.use(0); w.run(T.wait + 0.2); w.move(0, FLAT); w.run(0.5); assert.equal(w.items.held[0], 'glue'); assert.equal(w.items.drops.length, 0);
});

test('every place on the lap: a drop always leaves room to pass and avoids forbidden stretches', () => {
  for (let s = 0; s < track.L; s += 0.5) for (const lat of [-2, -0.6, 0, 1.4]) for (const kind of ['banana', 'glue']) {
    const { items, move } = scene([s]); move(0, s, lat); items.held[0] = kind; items.use(0);
    for (const d of items.drops) {
      assert.ok(!forbidden(d.s));
      const spans = [[d.lat - d.r, d.lat + d.r]];
      for (const o of SOLIDS) if (o.s !== undefined && Math.abs(o.s - d.s) < 1.5) spans.push([o.lat - o.r, o.lat + o.r]);
      let free = 0; for (let l = -HALF + 0.62; l <= HALF - 0.62; l += 0.05) if (spans.every(([a, b]) => l + 0.62 < a || l - 0.62 > b)) free++;
      assert.ok(free > 0, `blocked at ${s}`);
    }
  }
  for (const s of [track.sOver, track.sUnder, track.sLedge + 1, WINDUP.s, PIT.s0 + 1, PIT.s1]) assert.ok(forbidden(s));
});

test('many drops in one place never close the road, and the count is capped', () => {
  const { items, move, run } = scene([FLAT, FLAT, FLAT, FLAT, FLAT, FLAT]);
  for (let k = 0; k < 6; k++) for (let seat = 0; seat < 6; seat++) { move(seat, FLAT, (seat - 2.5) * 0.7); items.held[seat] = k % 2 ? 'glue' : 'banana'; items.use(seat); run(0.05); }
  const on = items.drops.filter((d) => !d.out); assert.ok(on.length <= T.maxDrops);
  for (const d of on) {                                          // within one car length some lane stays open
    const near = on.filter((o) => Math.abs(wrap(o.s - d.s + 20) - 20) < 1.3); let open = false;
    for (let l = -HALF + 0.62; l <= HALF - 0.62; l += 0.05) if (near.every((o) => Math.abs(o.lat - l) > o.r + 0.62)) open = true;
    assert.ok(open);
  }
});

test('mercy: two quick hits buy a longer rest', () => {
  const { items, calls, run, move } = scene([FLAT, 20]);
  const again = () => { move(0, FLAT); move(1, 20); items.held[0] = 'banana'; items.use(0); run(T.arm + 0.05); const d = items.drops.find((q) => !q.out); move(1, d.s, d.lat); run(0.1); };
  again(); run(3.6); again(); assert.equal(calls.length, 2); run(3.6); again(); assert.equal(calls.length, 2, 'third one spares the car');
});

test('real sim: a full race is deterministic, everyone finishes, items matter', { timeout: 60000 }, () => {
  const a = fullRace(3), b = fullRace(3);
  assert.deepEqual(a.log, b.log); assert.deepEqual(a.race.results(), b.race.results());
  assert.ok(a.log.some((e) => e.kind === 'itemHit')); assert.ok(a.race.cars.every((c) => c.finished));
  const other = a.log.filter((e) => e.kind === 'itemHit' && e.data.by !== e.seat).length;
  assert.equal(Object.values(a.items.hits).reduce((x, y) => x + y, 0), other);
  for (const c of a.race.cars) assert.equal(a.items.held[c.seat], null);
});

test('real sim: hammering the button stays within the rules, and the next race starts clean', { timeout: 60000 }, () => {
  const { race } = fullRace(8, { laps: 2, wild: true });
  const next = createItems(race, { seed: 1 });
  assert.equal(next.drops.length, 0); assert.equal(next.events.length, 0);
  assert.ok(next.boxes.every((b) => b.off === 0)); assert.ok(Object.values(next.held).every((h) => h === null)); assert.ok(Object.values(next.hits).every((h) => h === 0));
});
