// Pure race simulation: physics, checkpoints, ranking. No DOM, no three; tested in node.
import { track, HALF, GATES, SOLIDS, WINDUP, LOOSE, STARS, windupAt, at, project, idx, wrap, heightAt, gridSlot, gridProg, PIT, pitRoute } from './track.js';
import { drive } from './ai.js';
import { LAPS, TIRES, UPGRADES, MAX_LEVEL } from '../shared/protocol.js';

export const DT = 1 / 120;
export const FINISH_WINDOW = 45;
const GRAV = 38, R = 0.72, AXLE = 0.65;          // each car is two circles, front and back
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const NEUTRAL = { steer: 0, throttle: 0, boost: false };

// top/grip: factors when new. laps: distance until fully worn in calm driving. off: share of the off-road slowdown felt.
export const TIRE = {
  soft: { top: 1.045, grip: 1.12, laps: 2.9, off: 1 },
  hard: { top: 0.968, grip: 0.97, laps: 5.4, off: 1 },
  offroad: { top: 1, grip: 1.03, laps: 4, off: 0.35 },
};
const CATCH_UP = 0.07;                         // extra top speed for those behind, full at 15 units back
const BEND_HELP = 0.6, HOLD = 1.6, HOMING = 3, KERB = 8, EASE = 0.12;
const WORN_TOP = 0.27, WORN_GRIP = 0.35;         // lost at wear 1, growing with the square of wear
export const PIT_MIN = 2, PIT_MAX = 8;           // seconds in the box
export const IMMUNE = 2.5;                       // seconds of protection after a hit wears off

// Stats 1..5 around 3. A car that is high in everything is pulled back, so total points matter less than the shape.
export function tune(stats = {}, levels = {}) {
  const raw = ['speed', 'accel', 'grip', 'weight'].map((k) => clamp(Number(stats?.[k]) || 3, 1, 5));
  const [en, mo, ti, ba] = UPGRADES.map((k) => clamp(Math.floor(Number(levels?.[k]) || 0), 0, MAX_LEVEL));
  const over = (raw[0] + raw[1] + raw[2] - 9) / 3 * 0.92;
  const [sp, ac, gr] = raw.slice(0, 3).map((v) => v - 3 - over), wt = raw[3] - 3;
  return {
    top: 12.6 * (1 + en * 0.011), fast: sp * 0.5,
    acc: (9.5 + ac * 1.6 - wt * 0.45) * (1 + mo * 0.06),
    grip: (6.2 + gr * 0.6) * (1 + ti * 0.035),
    yaw: 3.15 + gr * 0.06,
    mass: 1 + wt * 0.14,
    off: 0.5 + wt * 0.03,                         // top-speed factor off the road; heavy cars plough on
    wear: 1 - ti * 0.055 - gr * 0.05,
    drain: 0.42 * (1 - ba * 0.07), charge: 1 + ba * 0.12 + ac * 0.1,
  };
}

// entrants: [{seat, stats, connected, levels, tire}]
export function createRace(entrants, { laps = LAPS } = {}) {
  const events = [];
  let lead = 0;                                    // progress of the leading car
  const emit = (seat, kind, data = {}) => events.push({ seat, kind, data });
  const cars = entrants.map((e, n) => {
    const g = gridSlot(n);
    return {
      seat: e.seat, t: tune(e.stats, e.levels), connected: e.connected !== false, input: { ...NEUTRAL },
      x: g.x, z: g.z, y: g.h, heading: g.heading, vx: 0, vz: 0, vy: 0, steer: 0, yawRate: 0, vf: 0, vl: 0,
      prog: gridProg(n), lat: n % 2 ? 1.05 : -1.05, gates: -1, lastGateAt: 0, air: false, off: false,
      energy: 0.5 + 0.1 * n, boosting: false, spare: 0, lostT: 0, stuckT: 0, wrongT: 0, wrong: false, ghost: 0, bumpT: 0,
      finished: false, timeMs: null, place: n + 1, respawns: 0, line: n % 2 ? 0.8 : -0.8,
      tire: { type: TIRES.includes(e.tire) ? e.tire : 'soft', wear: 0 }, low: false, stars: 0,
      pit: null, pitT: 0, pitFit: null, pitS: 0, pitOff: 0, pitFrom: 0, pitV: 0, pitWant: 0, pits: 0,   // pit: null | 'enter' | 'stop' | 'exit'
      hit: null, immune: 0,                                        // hit: {kind, t (seconds left), ...} | null
      bestLapMs: null, pitMs: null, lapAt: 0, finishAt: null,      // line to line; shortest stop, box in to box out
    };
  });
  const race = {
    laps, cars, events, time: 0, running: false, over: false, firstFinish: null, emptyT: 0,
    stars: STARS.map((s) => ({ x: s.x, z: s.z, s: s.s, off: 0 })),
    loose: LOOSE.map((b) => ({ x: b.x, z: b.z, hx: b.x, hz: b.z, vx: 0, vz: 0, r: b.r, a: 0, idle: 0 })),
    windup: windupAt(0),
    setInput(seat, i) { const c = cars.find((q) => q.seat === seat); if (c) c.input = { steer: clamp(+i.steer || 0, -1, 1), throttle: clamp(+i.throttle || 0, -1, 1), boost: !!i.boost }; },
    setConnected(seat, on) { const c = cars.find((q) => q.seat === seat); if (c && c.connected !== on) { c.connected = on; if (!on) c.input = { ...NEUTRAL }; else c.ghost = Math.max(c.ghost, 1); } },
    ranking() {
      return [...cars].sort((a, b) => (a.finished && b.finished ? a.finishAt - b.finishAt || b.prog - a.prog || a.seat - b.seat : a.finished ? -1 : b.finished ? 1 : b.prog - a.prog || a.lastGateAt - b.lastGateAt || a.seat - b.seat));
    },
    results() { return race.ranking().map((c, n) => ({ seat: c.seat, place: n + 1, timeMs: c.timeMs })); },
    lapOf: (c) => clamp(Math.floor(c.gates / GATES) + 1, 1, laps),
    hud: (c) => ({ place: c.place, lap: race.lapOf(c), laps, energy: Math.round(c.energy * 100) / 100, finished: c.finished, tire: { type: c.tire.type, wear: Math.round(c.tire.wear * 100) / 100 }, pit: c.pit }),
    step,
    respawn,
    fitTire,
    hit,
  };

  function respawn(c) {
    // Back to the last checkpoint credit or slightly before the present spot, whichever is further along; never forwards.
    const gateS = c.gates < 0 ? gridProg(0) : c.gates * track.L / GATES + 0.5;
    const s = Math.max(c.gates < 0 ? -12 : gateS, Math.min(c.prog - 1, (c.gates + 1) * track.L / GATES - 1));
    let lat = 0, best = -1;
    for (const l of [0, -1.2, 1.2]) {
      const p = at(s, l);
      let room = 9;
      for (const o of SOLIDS) room = Math.min(room, Math.hypot(o.x - p.x, o.z - p.z) - o.r);
      for (const o of cars) if (o !== c) room = Math.min(room, Math.hypot(o.x - p.x, o.z - p.z));
      if (room > best + 0.4) { best = room; lat = l; }
    }
    const p = at(s, lat);
    Object.assign(c, { x: p.x, z: p.z, y: p.h + 1.2, heading: p.heading, vx: 0, vz: 0, vy: 0, vf: 0, vl: 0, prog: s, lat, lostT: 0, stuckT: 0, wrongT: 0, wrong: false, ghost: 1.8, boosting: false, yawRate: 0, air: true, pit: null, hit: null });
    c.respawns++;
    emit(c.seat, 'respawn');
  }

  // The player finished the tyre game. Only counts while standing in the box; the stop still lasts PIT_MIN.
  function fitTire(seat, type) {
    const c = cars.find((q) => q.seat === seat);
    if (!c || c.pit !== 'stop' || c.pitFit || !TIRES.includes(type)) return false;
    c.pitFit = type;
    return true;
  }

  // An item hit. spin: whole turns, ends facing along the road. knock: shove along (dx, dz) and slow. slow: slow only.
  // Steering keeps working in knock and slow; the throttle is only weakened, so the car never feels dead.
  function hit(seat, { kind = 'spin', power = 1, time = 1, dx = 0, dz = 0 } = {}) {
    const c = cars.find((q) => q.seat === seat);
    if (!c || !['spin', 'knock', 'slow'].includes(kind) || !c.connected || c.finished || c.pit || c.air || c.hit || c.immune > 0 || c.ghost > 0) return false;
    power = clamp(Number.isFinite(+power) ? +power : 1, 0, 1); time = clamp(+time || 1, 0.2, 2.5);
    const l = Math.hypot(dx, dz);
    c.hit = { kind, t: time, time, power, from: c.heading, dir: c.steer < 0 ? -1 : 1 };
    c.immune = time + IMMUNE; c.boosting = false;
    if (kind === 'knock' && l > 1e-6) { const v = 5 * power / c.t.mass; c.vx += dx / l * v; c.vz += dz / l * v; }
    return true;
  }

  function spinOut(c) {
    const h = c.hit, dt = DT, p = at(c.prog), f = 1 - h.t / h.time, turns = h.time > 1.4 ? 2 : 1;
    // Aim for the road direction so the player gets the car back pointing forwards, rolling at a third of its speed.
    const want = Math.atan2(Math.sin(p.heading - h.from), Math.cos(p.heading - h.from)), e = 1 - (1 - f) * (1 - f);
    c.heading = h.from + (want + h.dir * turns * Math.PI * 2) * e;
    const sp = Math.hypot(c.vx, c.vz), keep = Math.exp(-(sp > 3.5 ? 2.6 * (0.5 + h.power / 2) : 0) * dt), turn = 1 - Math.exp(-4 * dt);
    const vx = c.vx * keep, vz = c.vz * keep;
    c.vx = vx + (p.tx * sp * keep - vx) * turn; c.vz = vz + (p.tz * sp * keep - vz) * turn;   // carried along the road, not into the furniture
    c.x += c.vx * dt; c.z += c.vz * dt; c.yawRate = 0; c.steer = 0;
  }

  function enterPit(c, s) {
    Object.assign(c, { pit: 'enter', pitT: 0, pitFit: null, pitS: s, pitOff: c.lat - pitRoute(c.seat, s), pitFrom: s, pitV: Math.max(1, c.vf), boosting: false, hit: null, wrong: false, stuckT: 0, lostT: 0, wrongT: 0 });
  }

  // Everything in the lane is on rails: no collisions, no steering, so six cars can stop at once.
  function stepPit(c) {
    const dt = DT, box = PIT.boxes[c.seat] || PIT.boxes[0], x0 = c.x, z0 = c.z;
    c.pitT += dt; c.ghost = Math.max(c.ghost, 0.1);
    let v = c.pitV;
    if (c.pit === 'stop') {
      v = 0;
      if (!c.pitFit && c.pitT >= PIT_MAX) c.pitFit = c.tire.type;
      if (c.pitFit && c.pitT >= PIT_MIN) {
        const ms = Math.round(c.pitT * 1000);
        c.pitMs = c.pitMs === null ? ms : Math.min(c.pitMs, ms);
        c.tire = { type: c.pitFit, wear: 0 }; c.low = false; c.pits++; c.pit = 'exit'; c.pitT = 0;
        c.energy = Math.min(1, c.energy + 0.5);
        emit(c.seat, 'pitDone', { type: c.tire.type });
      }
    } else {
      const goal = c.pit === 'enter' ? Math.min(11, 0.4 + Math.sqrt(2 * 18 * Math.max(0, box.s - c.pitS))) : 12;
      v += clamp(goal - v, -26 * dt, 18 * dt);
      if (c.pit === 'enter') v = Math.max(v, 0.4);
      c.pitV = v; c.pitS += v * dt;
      if (c.pit === 'enter' && c.pitS >= box.s) { c.pitS = box.s; c.pit = 'stop'; c.pitT = 0; c.pitV = 0; }
    }
    const j = clamp((c.pitS - c.pitFrom) / 4, 0, 1), lat = pitRoute(c.seat, c.pitS) + c.pitOff * (1 - j * j * (3 - 2 * j));
    const p = at(c.pitS, lat);
    c.x = p.x; c.z = p.z; c.y = 0; c.vy = 0; c.air = false; c.off = false; c.lat = lat; c.steer = 0;
    c.vx = (c.x - x0) / dt; c.vz = (c.z - z0) / dt;
    const dir = c.pit === 'stop' || v < 0.5 ? p.heading : Math.atan2(c.vz, c.vx), d = Math.atan2(Math.sin(dir - c.heading), Math.cos(dir - c.heading));
    c.yawRate = clamp(d * 12, -5, 5); c.heading += c.yawRate * dt;
    c.energy = clamp(c.energy + 0.035 * c.t.charge * dt, 0, 1);
    if (c.pit === 'exit' && c.pitS >= PIT.s1) { c.pit = null; c.ghost = 1.2; }
  }

  function wearTire(c) {
    const T = TIRE[c.tire.type], w = c.tire, sp = Math.hypot(c.vx, c.vz);
    if (c.air || c.finished) return;
    w.wear = Math.min(1, w.wear + sp * DT / (T.laps * track.L) * c.t.wear * (1 + Math.min(1, Math.abs(c.vl) * 0.12) + (c.off ? 0.8 * T.off : 0) + (c.boosting ? 0.4 : 0)));
    if (w.wear >= 0.7 && !c.low) { c.low = true; emit(c.seat, 'tireLow'); }
  }

  const solid = (c) => c.ghost <= 0 && !c.pit && c.connected && !c.finished;

  function bump(c, power) {
    if (power < 0.15 || c.bumpT > 0) return;
    c.bumpT = 0.5;
    emit(c.seat, 'bump', { power: Math.round(clamp(power, 0, 1) * 100) / 100 });
  }

  function hitCircle(c, ox, oz, or, ovx = 0, ovz = 0) {   // immovable circle
    const cs = Math.cos(c.heading), sn = Math.sin(c.heading);
    for (const e of [AXLE, -AXLE]) {
      const dx = c.x + cs * e - ox, dz = c.z + sn * e - oz, d = Math.hypot(dx, dz), m = R + or;
      if (d >= m || d < 1e-6) continue;
      const nx = dx / d, nz = dz / d, vn = (c.vx - ovx) * nx + (c.vz - ovz) * nz;
      c.x += nx * (m - d); c.z += nz * (m - d);
      // Leaning on an obstacle slides you round it instead of pinning you there.
      if (c.input.throttle > 0.3 && e > 0) { const side = Math.sign(cs * nz - sn * nx) || 1; c.heading += side * 1.5 * DT; c.x += nz * side * 1.2 * DT; c.z -= nx * side * 1.2 * DT; }
      if (vn < 0) {
        c.vx -= nx * vn * 1.35; c.vz -= nz * vn * 1.35;
        c.heading += clamp((cs * nz - sn * nx) * e * -vn * 0.02, -0.1, 0.1);   // glance off instead of sticking
        bump(c, -vn / 11);
      }
    }
  }

  function stepCar(c) {
    const { t } = c, dt = DT;
    c.ghost = Math.max(0, c.ghost - dt); c.bumpT = Math.max(0, c.bumpT - dt); c.immune = Math.max(0, c.immune - dt);
    if (c.pit) return stepPit(c);
    if (c.hit) { c.hit.t -= dt; if (c.hit.t <= 0) c.hit = null; else if (c.hit.kind === 'spin') return spinOut(c); }
    const T = TIRE[c.tire.type], worn = c.tire.wear * c.tire.wear, offK = 1 - (1 - t.off) * T.off, offDrag = c.off ? T.off : 0;
    const inp = c.finished ? drive(race, c, 0.5) : c.input;
    c.steer += clamp(inp.steer - c.steer, -9 * dt, 9 * dt);
    let cs = Math.cos(c.heading), sn = Math.sin(c.heading);
    let vf = c.vx * cs + c.vz * sn, vl = -c.vx * sn + c.vz * cs;

    // boost: needs a little charge to light, then burns to empty
    const want = inp.boost && !c.finished && !c.hit && c.energy > (c.boosting ? 0 : 0.12);
    if (want && !c.boosting) emit(c.seat, 'boost');
    c.boosting = want;
    c.energy = clamp(c.energy + (want ? -t.drain : (0.035 + 0.006 * (c.place - 1)) * t.charge) * dt, 0, 1);

    const th = inp.throttle, grip = c.air ? 0.15 : 1;
    const turn = Math.abs(c.steer);          // cornering scrubs speed, and evens out fast and slow cars
    const top = (t.top * (1 - 0.24 * turn) + t.fast * (1 - turn)) * (c.boosting ? 1.3 : 1) * (c.off ? offK : 1) * (1 - EASE * clamp(Math.abs(at(c.prog + 3).k) * 4, 0, 1)) * T.top * (1 - WORN_TOP * worn) * (1 + CATCH_UP * clamp((lead - c.prog) / 15, 0, 1)) * (c.hit ? 1 - 0.55 * c.hit.power : 1);
    const acc = t.acc * (c.boosting ? 1.7 : 1) * grip;
    if (c.boosting || th > 0.04) {
      const goal = top * (c.boosting ? 1 : clamp(th * 1.1, 0, 1));
      if (vf < goal) vf += Math.min(goal - vf, acc * (vf < 0 ? 2.4 : 1.12 - 0.8 * vf / Math.max(goal, 1)) * dt + 0.1 * dt);
      else vf += (goal - vf) * (c.hit ? 4 : 1.3 + 1.3 * offDrag) * dt * grip;
    } else if (th < -0.04) {
      const goal = 5.2 * th;
      vf -= vf > 0.3 ? (6 + 15 * -th) * dt * grip : (vf > goal ? 10 * dt * grip : 0);
    } else vf -= vf * (1.1 + 1.3 * offDrag) * dt * grip;
    if (th <= 0.04 && vf > top) vf += (top - vf) * (c.hit ? 4 : 1.3 + 1.3 * offDrag) * dt * grip;   // grass and hard steering slow you off the gas too

    // steering: turns with speed, reverses when backing up, never dead at crawl
    const sp = Math.abs(vf), bite = clamp(sp / 2.6, 0, 1) * (vf < -0.2 ? -1 : 1);
    let yaw = c.steer * t.yaw * bite * (1 - 0.2 * clamp(sp / 15, 0, 1));
    const p0 = at(c.prog), rel = Math.atan2(Math.sin(p0.heading - c.heading), Math.cos(p0.heading - c.heading));
    // Help for thumbs: with little steering, ease the nose along the road, and a bit back from the edge.
    if (vf > 2 && !c.off && Math.abs(rel) < 0.9) yaw += (rel * 2.2 - (Math.abs(c.lat) > 1.3 ? Math.sign(c.lat) * (Math.abs(c.lat) - 1.3) * 0.7 : 0)) * (1 - clamp(Math.abs(c.steer) / 0.35, 0, 1));
    // The car leans into the bend by itself for part of the way, so late or timid thumbs still make the corner.
    if (vf > 2 && !c.off && !c.air && Math.abs(rel) < 0.9) yaw += clamp(p0.k * vf, -2.5, 2.5) * BEND_HELP;
    // Off the road the nose is drawn back towards it, unless the player is clearly steering elsewhere.
    if (vf > 1 && c.off && !c.air) {
      const home = p0.heading - Math.sign(c.lat) * 0.6, d = Math.atan2(Math.sin(home - c.heading), Math.cos(home - c.heading));
      if (Math.abs(d) < 1.9) yaw += clamp(d, -1, 1) * HOMING * (1 - 0.6 * Math.abs(c.steer));
    }
    c.yawRate += (yaw * (c.air ? 0.5 : 1) - c.yawRate) * Math.min(1, 14 * dt);
    c.heading += c.yawRate * dt;
    const hold = t.grip * T.grip * (1 - WORN_GRIP * worn) * (c.off ? 0.7 : 1) * (c.hit?.kind === 'knock' ? 0.45 : 1);
    // rotate the velocity frame with the car partly, so cars grip but can slide a little
    cs = Math.cos(c.heading); sn = Math.sin(c.heading);
    const ovf = c.vx * cs + c.vz * sn, ovl = -c.vx * sn + c.vz * cs, k = c.air ? 0 : 1 - Math.exp(-HOLD * hold * dt);
    vl = ovl * (1 - k);
    vf += (Math.hypot(ovf, ovl) - Math.hypot(ovf, vl)) * 0.55 * Math.sign(vf || 1);     // sliding costs only part of the speed
    c.vx = cs * vf - sn * vl; c.vz = sn * vf + cs * vl;
    // Soft kerb: running wide costs a little outward speed, so most slides stay on the road. Left open at the pit entry.
    if (!c.air && Math.abs(c.lat) > 1.5 && !(c.lat < 0 && nearMouth(c))) {
      const sgn = Math.sign(c.lat), out = (-c.vx * p0.tz + c.vz * p0.tx) * sgn;
      if (out > 0) { const cut = out * (1 - Math.exp(-KERB * clamp(Math.abs(c.lat) - 1.5, 0, 1) * dt)) * sgn; c.vx += p0.tz * cut; c.vz -= p0.tx * cut; }
    }
    c.x += c.vx * dt; c.z += c.vz * dt;
  }

  const nearMouth = (c) => { const s = wrap(c.prog + 10); return c.gates >= GATES - 1 && s > PIT.mouth.s0 && s < PIT.mouth.s1 + 10; };

  function settle(c) {       // where am I on the track, height, gates
    const dt = DT, s0 = c.prog, q = project(c.x, c.z, c.prog);
    c.prog += q.delta; c.lat = q.lat;
    const sl = wrap(c.prog), mouth = sl > PIT.mouth.s0 && sl < PIT.mouth.s1 && c.gates >= GATES;
    // Turning in is a choice: the player must have steered left on the way here, and be pointing into the lane.
    c.pitWant = nearMouth(c) && c.steer < -0.25 ? Math.min(0.6, c.pitWant + dt) : Math.max(0, c.pitWant - dt * (c.steer > 0.25 ? 2 : 0.4));
    // On worn tyres, holding left anywhere along the green lane is enough: people turn when they see it, which is late.
    const asks = c.tire.wear >= 0.35 && c.gates >= GATES && sl > PIT.mouth.s0 && sl < PIT.mouth.s1 + 2.5 && c.steer < -0.25 && c.pitWant > 0.25 && c.lat < -0.3;
    const turnsIn = mouth && c.lat < PIT.mouth.lat && c.pitWant > (c.tire.wear < 0.35 ? 0.3 : 0.08) && Math.sin(c.heading) * at(c.prog).tx - Math.cos(c.heading) * at(c.prog).tz < -0.08;
    if ((asks || turnsIn) && !c.pit && !c.finished && !c.air && c.connected && !c.hit && c.vf > 1 && c.prog > s0) enterPit(c, sl);
    if (track.wall[q.i]) {
      const lim = HALF - R;
      if (Math.abs(c.lat) > lim) {
        const sgn = Math.sign(c.lat), push = Math.abs(c.lat) - lim, nx = track.tz[q.i] * sgn, nz = -track.tx[q.i] * sgn;
        c.x += nx * push; c.z += nz * push; c.lat = lim * sgn;
        const vn = c.vx * nx + c.vz * nz;
        if (vn < 0) { c.vx -= nx * vn * 1.2; c.vz -= nz * vn * 1.2; bump(c, -vn / 9); }
      }
    }
    const a = Math.abs(c.lat);
    c.off = a > HALF + 0.15 && !c.pit && !(mouth && c.lat < 0);
    const ground = a < HALF + 0.4 ? heightAt(c.prog) : 0;
    if (c.y > ground + 0.03) { c.vy -= GRAV * dt; c.y += c.vy * dt; c.air = c.y > ground + 0.1; } else c.air = false;
    if (c.y <= ground + 0.03) {
      const rise = (ground - c.y) / dt;
      c.vy = c.air ? 0 : clamp(rise, -6, 6); c.y = ground; c.air = false;
    }
    c.vf = c.vx * Math.cos(c.heading) + c.vz * Math.sin(c.heading);
    c.vl = -c.vx * Math.sin(c.heading) + c.vz * Math.cos(c.heading);

    if (!c.finished) {
      const next = (c.gates + 1) * track.L / GATES;
      if (c.prog >= next) {
        if (a <= HALF + 1.2 || c.pit) {
          c.gates++; c.lastGateAt = race.time - clamp((c.prog - next) / Math.max(1, Math.hypot(c.vx, c.vz)), 0, DT);
          if (c.gates % GATES === 0) {
            if (c.gates) { const ms = Math.round((c.lastGateAt - c.lapAt) * 1000); c.bestLapMs = c.bestLapMs === null ? ms : Math.min(c.bestLapMs, ms); }
            c.lapAt = c.lastGateAt;
          }
          if (c.gates === laps * GATES) {
            c.finished = true; c.finishAt = c.lastGateAt; c.timeMs = Math.round(c.finishAt * 1000);
            if (race.firstFinish === null) race.firstFinish = race.time;
          } else if (c.gates && c.gates % GATES === 0) emit(c.seat, 'lap', { lap: c.gates / GATES + 1 });
        } else if (c.prog > next + 3) return respawn(c);
      }
    }
    wearTire(c);
    if (c.pit) return;
    // recovery
    const p = at(c.prog), along = c.vx * p.tx + c.vz * p.tz, face = Math.cos(c.heading) * p.tx + Math.sin(c.heading) * p.tz;
    c.lostT = a > HALF + 2.4 ? c.lostT + dt : 0;
    c.stuckT = Math.hypot(c.vx, c.vz) < 0.7 && Math.abs(c.input.throttle) > 0.25 && !c.hit ? c.stuckT + dt : 0;
    c.wrongT = face < -0.35 && along < -1 && !c.hit ? c.wrongT + dt : Math.max(0, c.wrongT - dt * 2);
    c.wrong = c.wrongT > 0.7;
    if (a > HALF + 5 || c.lostT > 1.1 || c.stuckT > 2.2 || c.wrongT > 3 || c.prog < c.gates * track.L / GATES - 16 || !Number.isFinite(c.x + c.z + c.y)) respawn(c);
  }

  function collideCars() {
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      if (!solid(a) || !solid(b) || Math.abs(a.y - b.y) > 1.2) continue;
      if (Math.abs(a.x - b.x) + Math.abs(a.z - b.z) > 5) continue;
      for (const ea of [AXLE, -AXLE]) for (const eb of [AXLE, -AXLE]) {
        const dx = a.x + Math.cos(a.heading) * ea - b.x - Math.cos(b.heading) * eb, dz = a.z + Math.sin(a.heading) * ea - b.z - Math.sin(b.heading) * eb;
        const d = Math.hypot(dx, dz);
        if (d >= 2 * R || d < 1e-6) continue;
        const nx = dx / d, nz = dz / d, ma = a.t.mass, mb = b.t.mass, wa = mb / (ma + mb), wb = 1 - wa, pen = (2 * R - d) * 0.6;
        a.x += nx * pen * wa; a.z += nz * pen * wa; b.x -= nx * pen * wb; b.z -= nz * pen * wb;
        const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (vn < 0) {
          const imp = -vn * 1.5;
          a.vx += nx * imp * wa; a.vz += nz * imp * wa; b.vx -= nx * imp * wb; b.vz -= nz * imp * wb;
          bump(a, -vn * wa / 4.5); bump(b, -vn * wb / 4.5);
        }
      }
    }
  }

  function stepLoose() {
    const dt = DT;
    for (const b of race.loose) {
      for (const c of cars) {
        if (c.y > 0.8 || c.ghost > 0 || !c.connected) continue;
        for (const e of [AXLE, -AXLE]) {
          const dx = b.x - c.x - Math.cos(c.heading) * e, dz = b.z - c.z - Math.sin(c.heading) * e, d = Math.hypot(dx, dz), m = R + b.r;
          if (d >= m || d < 1e-6) continue;
          const nx = dx / d, nz = dz / d, vn = (b.vx - c.vx) * nx + (b.vz - c.vz) * nz;
          b.x += nx * (m - d); b.z += nz * (m - d);
          if (vn < 0) { b.vx -= nx * vn * 1.4; b.vz -= nz * vn * 1.4; c.vx += nx * vn * 0.07; c.vz += nz * vn * 0.07; b.idle = 0; bump(c, -vn / 40); }
        }
      }
      for (const o of race.loose) {
        if (o === b) continue;
        const dx = b.x - o.x, dz = b.z - o.z, d = Math.hypot(dx, dz), m = b.r + o.r;
        if (d < m && d > 1e-6) { const q = (m - d) / d / 2; b.x += dx * q; b.z += dz * q; o.x -= dx * q; o.z -= dz * q; }
      }
      const sp = Math.hypot(b.vx, b.vz), f = Math.max(0, 1 - (9 / Math.max(sp, 0.01)) * dt);
      b.x += b.vx * dt; b.z += b.vz * dt; b.vx *= f; b.vz *= f; b.a += sp * dt * 1.6;
      b.idle += dt;
      if (b.idle > 7 && Math.hypot(b.x - b.hx, b.z - b.hz) > 0.05 && cars.every((c) => Math.hypot(c.x - b.hx, c.z - b.hz) > 5)) { b.x = b.hx; b.z = b.hz; b.a = 0; b.vx = b.vz = 0; b.pop = race.time; }
    }
  }

  function step() {
    race.time += DT;
    race.windup = windupAt(race.time);
    const wv = race.windup.dir * WINDUP.range * Math.PI * 2 / WINDUP.period, wp = at(WINDUP.s);
    lead = Math.max(...cars.map((c) => (c.connected || c.finished ? Math.min(c.prog, laps * track.L) : 0)));
    for (const c of cars) stepCar(c);
    collideCars();
    for (const c of cars) {
      if (c.y < 1 && c.ghost <= 0) {
        for (const o of SOLIDS) hitCircle(c, o.x, o.z, o.r);
        hitCircle(c, race.windup.x, race.windup.z, WINDUP.r, -wp.tz * wv, wp.tx * wv);
      }
      settle(c);
      if (!c.finished && c.connected) for (const s of race.stars) {
        if (s.off <= 0 && c.y < track.h[idx(s.s)] + 1.6 && c.y > track.h[idx(s.s)] - 1 && (c.x - s.x) ** 2 + (c.z - s.z) ** 2 < 1.7) {
          s.off = 4; c.stars++; c.energy = Math.min(1, c.energy + 0.35); emit(c.seat, 'star');
        }
      }
    }
    for (const s of race.stars) s.off = Math.max(0, s.off - DT);
    stepLoose();
    race.ranking().forEach((c, n) => { c.place = n + 1; });
    if (race.firstFinish !== null) for (const c of cars) if (c.finished && !c.told) { c.told = true; emit(c.seat, 'finish', { place: c.place }); }
    const live = cars.filter((c) => c.connected);
    race.emptyT = live.length ? 0 : race.emptyT + DT;
    if ((live.length && live.every((c) => c.finished)) || race.emptyT > 10 || (race.firstFinish !== null && race.time - race.firstFinish > FINISH_WINDOW)) race.over = true;
  }
  return race;
}
