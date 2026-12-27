// Item rules: gift boxes, what they give, drops, flight, expiry. Pure: no DOM, no three; same seed + same race = same result.
// Car reactions (spin, knock, slow, immunity) live in sim.js behind race.hit().
import { track, HALF, SOLIDS, WINDUP, STARS, PIT, at, idx, wrap } from './track.js';

export const TUNING = {
  quiet: 3,                       // seconds after the start in which nothing works
  boxBack: 8, boxR: 1.25,       // box return time, pickup distance
  arm: 0.45,                      // toss time; a drop is harmless until it lands, so a tailgater rolls past it
  ownerSafe: 2.5,                 // owner immunity to their own drop
  wait: 4,                        // a press on a ramp or in the air is kept this long, then dropped (the item stays held)
  gap: 1.9,                       // road that must stay free beside a drop; a car is 1.24 wide
  maxDrops: 10, maxOwn: 2,
  streak: 15, mercy: 11,          // a second hit within `streak` s earns `mercy` s without any further one
  fade: 0.3,
  banana: { r: 0.45, life: 22, hit: { kind: 'spin', power: 0.9, time: 1 } },
  glue: { r: 0.95, life: 9, catches: 2, hit: { kind: 'slow', power: 0.8, time: 1.1 } },
  band: { r: 0.55, life: 1.9, speed: 25, seek: 15, turn: 2.6, hit: { kind: 'knock', power: 0.8, time: 1 } },
};
const CAR_R = 0.62, AXLE = 0.72;
const ROWS = [67, 104, 145].map((s) => s / 202.22);   // fractions of a lap: straights with a clear view
const LATS = [[-1.1, 1.1], [-0.3, 1.5], [-1.5, 0.3]];   // per row; two gifts for six cars, so there is something to race for

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const delta = (a, b) => { const d = wrap(a - b); return d > track.L / 2 ? d - track.L : d; };   // signed way from b to a
const random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export const raised = (s) => track.h[idx(s)] > 0.05 || !!track.wall[idx(s)];

// Chances by position: f = 0 for the leader .. 1 for the last car. The leader rarely gets a band, it has nobody to hit.
export function odds(place, count) {
  if (count < 2) return { banana: 0.62, band: 0, glue: 0.38 };
  const f = clamp((place - 1) / (count - 1), 0, 1), band = 0.06 + 0.6 * f;
  return { banana: (1 - band) * 0.62, band, glue: (1 - band) * 0.38 };
}

// Stretches where a drop would be hidden or unavoidable, whatever its lat.
export function forbidden(s) {
  if (raised(s) || raised(s + 1.5) || raised(s - 1.5)) return true;
  if (Math.abs(delta(s, track.sUnder)) < 4.5) return true;                          // in the dark under the bridge
  const ledge = delta(s, track.sLedge); if (ledge > -2 && ledge < 6) return true;   // where jumping cars land
  if (Math.abs(delta(s, WINDUP.s)) < 4) return true;                                // the wind-up toy sweeps the whole road
  const a = delta(s, PIT.s0), b = delta(s, PIT.s1);
  return (a > -3 && a < 6) || (b > -5 && b < 3);                                    // pit lane mouth and exit
}

export function createItems(race, { seed = 1 } = {}) {
  const T = TUNING, rnd = random(seed | 0), events = [], held = {}, hits = {}, wants = {}, lastHit = {}, safe = {}, drops = [];
  for (const c of race.cars) { held[c.seat] = null; hits[c.seat] = 0; wants[c.seat] = safe[c.seat] = 0; lastHit[c.seat] = -99; }
  const boxes = ROWS.flatMap((f, n) => LATS[n].map((lat) => { const s = f * track.L, p = at(s, lat); return { x: p.x, y: p.h, z: p.z, s, lat, off: 0 }; }));
  let nextId = 1;
  const car = (seat) => race.cars.find((c) => c.seat === seat);
  const emit = (seat, kind, data) => events.push({ seat, kind, data });
  const live = (c) => c.connected && !c.finished;

  // Widest free strip of road around s with a drop of radius r at lat added.
  function widest(s, lat, r) {
    const spans = [[lat - r, lat + r]];
    for (const o of SOLIDS) if (o.s !== undefined && Math.abs(delta(o.s, s)) < o.r + r + 3) spans.push([o.lat - o.r, o.lat + o.r]);
    for (const d of drops) if (d.kind !== 'band' && !d.out && Math.abs(delta(d.s, s)) < d.r + r + 3) spans.push([d.lat - d.r, d.lat + d.r]);
    spans.sort((a, b) => a[0] - b[0]);
    let free = 0, edge = -HALF;
    for (const [a, b] of spans) { free = Math.max(free, a - edge); edge = Math.max(edge, b); }
    return Math.max(free, HALF - edge);
  }
  function spot(c, r) {
    for (let back = 2.7; back < 6.5; back += 0.9) {
      const s = c.prog - back;
      if (forbidden(s)) continue;
      const lim = HALF - r * 0.7, own = clamp(c.lat, -lim, lim);
      for (const lat of [own, ...[-1.55, -1.2, -0.85, 0.85, 1.2, 1.55].filter((l) => Math.abs(l) <= lim).sort((a, b) => Math.abs(a - own) - Math.abs(b - own))]) {
        if (widest(s, lat, r) < T.gap) continue;
        const p = at(s, lat), hides = (o, room) => Math.hypot(o.x - p.x, o.z - p.z) < r + room;
        if (boxes.some((o) => hides(o, 1.1)) || STARS.some((o) => hides(o, 1.1)) || SOLIDS.some((o) => hides(o, o.r + 0.35))) continue;   // must be seen
        return { s: wrap(s), lat, x: p.x, z: p.z, y: p.h };
      }
    }
    return null;
  }

  function end(d, hit = false) { if (!d.out) { d.out = T.fade; d.hit = hit; } }
  function release(c, kind) {
    const k = T[kind], base = { id: nextId++, kind, owner: c.seat, r: k.r, age: 0, life: k.life, caught: 0, heading: c.heading, fromX: c.x, fromZ: c.z, out: 0, hit: false };
    if (kind === 'band') {
      if (raised(c.prog + 1.8)) return false;
      const s = c.prog + 1.8, lat = clamp(c.lat, -HALF, HALF), p = at(s, lat);
      drops.push({ ...base, s: wrap(s), lat, x: p.x, z: p.z, y: p.h, heading: p.heading });
    } else {
      const p = spot(c, k.r);
      if (!p) return false;
      const own = drops.filter((d) => d.owner === c.seat && d.kind !== 'band' && !d.out);
      if (own.length >= T.maxOwn) end(own[0]);
      drops.push({ ...base, ...p });
    }
    const all = drops.filter((d) => !d.out);
    if (all.length > T.maxDrops) end(all[0]);
    return true;
  }
  // 'no' = refused, 'wait' = not here but soon, 'go' = now
  function gate(c, kind) {
    if (!c || !live(c) || c.pit || race.over || race.time < T.quiet) return 'no';
    if (c.air || raised(c.prog)) return 'wait';
    if (kind === 'band') for (let d = 2; d <= 9; d++) if (raised(c.prog + d)) return 'wait';     // it would only smack into the ramp
    return 'go';
  }
  function fire(seat) {
    const c = car(seat), kind = held[seat], g = kind ? gate(c, kind) : 'no';
    if (g !== 'go') return g;
    if (!release(c, kind)) return 'wait';
    held[seat] = null; wants[seat] = 0;
    emit(seat, 'itemUse', { item: kind });
    return 'go';
  }

  function strike(d, c) {
    const k = T[d.kind].hit, p = at(d.s), push = d.kind === 'band';
    if (race.time < safe[c.seat]) return false;
    if (!race.hit?.(c.seat, { ...k, dx: push ? p.tx : 0, dz: push ? p.tz : 0 })) return false;
    if (c.seat !== d.owner) hits[d.owner]++;
    if (race.time - lastHit[c.seat] < T.streak) safe[c.seat] = race.time + T.mercy;
    lastHit[c.seat] = race.time;
    emit(c.seat, 'itemHit', { item: d.kind, by: d.owner });
    return true;
  }
  const touches = (c, d) => {
    if (!live(c) || c.pit || c.air || c.ghost > 0 || Math.abs(c.y - d.y) > 0.9 || raised(c.prog)) return false;
    const m = CAR_R + d.r, dx = c.x - d.x, dz = c.z - d.z;
    if (Math.abs(dx) + Math.abs(dz) > 4) return false;
    const ax = Math.cos(c.heading) * AXLE, az = Math.sin(c.heading) * AXLE;
    return Math.hypot(dx + ax, dz + az) < m || Math.hypot(dx - ax, dz - az) < m;
  };

  function fly(d, dt) {
    let aim = null, best = T.band.seek;
    for (const c of race.cars) {
      if (c.seat === d.owner || !live(c) || c.pit || c.immune > 0 || race.time < safe[c.seat] || Math.abs(c.lat) > HALF + 1) continue;
      const a = delta(c.prog, d.s); if (a > 0 && a < best) { best = a; aim = c; }
    }
    if (aim) d.lat += clamp(aim.lat - d.lat, -T.band.turn * dt, T.band.turn * dt);
    d.s = wrap(d.s + T.band.speed * dt);
    if (raised(d.s + 0.6)) return end(d);
    const p = at(d.s, d.lat);
    d.x = p.x; d.z = p.z; d.y = p.h; d.heading = p.heading;
  }

  function step(dt) {
    if (race.over) return;
    for (const b of boxes) {
      if (b.off > 0) { b.off = Math.max(0, b.off - dt); continue; }
      if (race.time < T.quiet) continue;
      let who = null, near = T.boxR ** 2;                 // the closest car wins the box; ties go to the car further back
      for (const c of race.cars) {
        if (held[c.seat] || !live(c) || c.pit || Math.abs(c.y - b.y) > 1.2) continue;
        const q = (c.x - b.x) ** 2 + (c.z - b.z) ** 2;
        if (q < near || (q === near && who && c.place > who.place)) { near = q; who = c; }
      }
      if (!who) continue;
      b.off = T.boxBack;
      const o = odds(who.place, race.cars.filter((c) => c.connected).length), roll = rnd();
      held[who.seat] = roll < o.band ? 'band' : roll < o.band + o.banana ? 'banana' : 'glue';
      emit(who.seat, 'itemGet', { item: held[who.seat] });
    }
    for (const c of race.cars) {
      if (c.finished) { held[c.seat] = null; wants[c.seat] = 0; }
      if (wants[c.seat] > 0) { wants[c.seat] -= dt; if (!held[c.seat] || fire(c.seat) === 'no') wants[c.seat] = 0; }
    }
    for (const d of drops) {
      if (d.out) { d.out -= dt; if (d.out <= 0) d.dead = true; continue; }
      d.age += dt;
      if (d.age > d.life) { end(d); continue; }
      if (d.kind === 'band') { fly(d, dt); if (d.out) continue; } else if (d.age < T.arm) continue;
      for (const c of race.cars) {
        if (c.seat === d.owner && (d.kind === 'band' || d.age < T.ownerSafe)) continue;
        if (!touches(c, d) || !strike(d, c)) continue;
        if (d.kind !== 'glue' || ++d.caught >= T.glue.catches) { end(d, true); break; }    // glue stays for one more
      }
    }
    for (let i = drops.length - 1; i >= 0; i--) if (drops[i].dead) drops.splice(i, 1);
  }

  return {
    boxes, drops, held, hits, events, step,
    // true = used now, or kept and used as soon as the car is off the ramp; false = refused, the item stays held
    use(seat) {
      if (wants[seat] > 0) return true;
      const r = fire(seat);
      if (r === 'wait') wants[seat] = T.wait;
      return r !== 'no';
    },
  };
}

// Simple item driver for AI cars and tests; call every step. Stateless.
export function driveItems(items, race, seat) {
  const item = items.held[seat], me = item && race.cars.find((c) => c.seat === seat);
  if (!me || me.finished || me.hit) return false;
  for (const c of race.cars) {
    if (c === me || c.finished || !c.connected || c.pit || c.immune > 0) continue;
    const d = delta(c.prog, me.prog);
    if (item === 'band' ? d > 3 && d < 13 && Math.abs(c.lat - me.lat) < 2 : d < -4 && d > -11) return items.use(seat);
  }
  // Nobody about: lay the drop on a bend, where it will still matter to someone later.
  return item !== 'band' && Math.abs(track.k[idx(me.prog)]) > 0.15 ? items.use(seat) : false;
}
