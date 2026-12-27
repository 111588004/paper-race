// Simple driver used by tests, mock bots and the cruise after finishing. Pure.
import { track, GATES, SOLIDS, WINDUP, PIT, at, idx, wrap } from './track.js';

// Is a tyre change worth the stop? Worn tyres and at least one more full lap after this one.
export const wantsPit = (race, c, wear = 0.8) => !c.finished && !c.pit && c.tire.wear > wear && c.prog > (GATES - 3) * track.L / GATES
  && race.laps * track.L - c.prog > 1.2 * track.L;
// Tyre a computer driver asks for: soft for a short rest, something longer-lasting otherwise.
export const pickTire = (race, c) => (race.laps - c.prog / track.L > 3.2 ? 'hard' : 'soft');

export function drive(race, c, pace = 1, { careful = true, pit = true } = {}) {
  const look = 2.6 + Math.max(0, c.vf) * 0.26;
  let lane = c.line;
  const near = (s, lat, r) => {
    let d = (s - c.prog) % track.L; if (d < 0) d += track.L;
    if (d < 9 && Math.abs(lat - lane) < r + 0.95) { const side = c.lat >= lat ? 1 : -1; lane = lat + side * (r + 1.05); if (Math.abs(lane) > 1.9) lane = lat - side * (r + 1.05); }
  };
  for (const o of SOLIDS) if (o.s !== undefined) near(o.s, o.lat, o.r);
  const w = race.windup, p = at(WINDUP.s), wl = -(w.x - p.x) * p.tz + (w.z - p.z) * p.tx;
  if (Math.abs(wl) < 2.4) near(WINDUP.s, wl, WINDUP.r);
  for (const o of race.cars) if (o !== c && !o.pit && o.connected && !o.finished && o.vf < c.vf + 1) {      // pull out to pass
    const d = o.prog - c.prog;
    if (d > 1 && d < 7 && Math.abs(o.lat - lane) < 1.4) lane = o.lat > 0 ? o.lat - 1.7 : o.lat + 1.7;
  }
  const sp = wrap(c.prog + 7), toPit = pit && pace === 1 && sp < PIT.mouth.s1 + 7 && wantsPit(race, c);
  const t = toPit ? at(c.prog + 3.2, sp > PIT.mouth.s0 + 1.5 ? -4.6 : -1.9) : at(c.prog + look, Math.max(-1.6, Math.min(1.6, lane)));
  let a = Math.atan2(t.z - c.z, t.x - c.x) - c.heading;
  a = Math.atan2(Math.sin(a), Math.cos(a));
  let bend = 0;
  for (let d = 1; d < 8; d += 1) bend = Math.max(bend, Math.abs(track.k[idx(c.prog + d)]));
  const vmax = careful ? Math.min(toPit ? 9 : 20, 3.0 / Math.max(bend, 0.05)) : 99;
  const throttle = (c.vf > vmax + 2 ? -0.8 : c.vf > vmax ? 0.2 : 1) * pace;
  const steer = a * 2.4, inn = toPit && sp > PIT.mouth.s0 + 3 && c.lat > PIT.mouth.lat;
  return { steer: Math.max(-1, Math.min(inn ? -0.4 : 1, steer)), throttle, boost: !toPit && pace === 1 && bend < 0.09 && c.energy > (c.boosting ? 0.02 : 0.45) };
}
