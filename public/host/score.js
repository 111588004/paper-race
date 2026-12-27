// Championship scoring (積分賽). Pure: no DOM, no clock, no randomness. See DESIGN.md "Points and championship".
//
// const champ = createChampionship({ races: 3, stake, saved });   // saved = an earlier state(), object or JSON text
// Players are known by `pid` (roster), never by seat or name: whoever comes back on another seat keeps their points.
// champ.addPlayer(pid, { seat, name })   seat taken, moved or renamed. Safe to call for everyone on every roster.
// champ.removePlayer(pid)           seat freed (server 'left'). A line with points stays and wakes up when the pid returns.
// champ.startRace()                 at the countdown: whoever sits now is in this championship, even if they drop out before the results.
// champ.recordRace({ ranking })     after a race. A pid that was never added (AI cars: no pid) is skipped and the others close up.
// champ.state()                     plain JSON: save it, send it as `champ` with the results phase, give it to the views.
// champ.brief()                     { race, races, double, stake } of the coming race, for the lobby and countdown phases.
//
// Ranking entry: { pid, seat, place, timeMs, bestLapMs, stars, hits, pitMs, connected, progress? }.
// `connected: false` without a time means the player dropped out: that race counts as missed (1 point, no bonus).
export const DEFAULT_STAKE = '最後一名明天早餐洗碗';
export const PLACE_POINTS = [10, 7, 5, 3, 2, 1];
export const MISSED_POINTS = 1;
export const RACE_CHOICES = [1, 3, 5];
export const BONUSES = { lap: '最快單圈', stars: '最多星星', hits: '道具命中最多', pit: '最快換胎' };
export const TIE_REASONS = { wins: '勝場比較多', best: '最好名次比較前面', last: '最後一場比較前面', earlier: '前幾場比較前面', order: '先加入積分賽' };

const VERSION = 2, STAKE_LENGTH = 30, NEVER = 99;
const text = (s, max) => Array.from(typeof s === 'string' ? s.replace(/[\p{Cc}\p{Zl}\p{Zp}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').trim() : '').slice(0, max).join('').trim();
const isSeat = (s) => Number.isInteger(s) && s >= 0 && s < 6;
const isPid = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64;
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const positive = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const cleanRaces = (n, fallback = 3) => (RACE_CHOICES.includes(+n) ? +n : fallback);
export const cleanStake = (s) => text(s, STAKE_LENGTH) || DEFAULT_STAKE;

// Rows of one race for the lines that count. `entries` = ranking entries of known pids.
function scoreRace(entries, double) {
  const k = double ? 2 : 1;
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const gone = (e) => e.connected === false && positive(e.timeMs) === null;
  const ran = entries.filter((e) => !gone(e)).sort((a, b) => num(a.place, NEVER) - num(b.place, NEVER)
    || num(a.timeMs, Infinity) - num(b.timeMs, Infinity) || num(b.progress, 0) - num(a.progress, 0) || num(a.seat, 9) - num(b.seat, 9));
  const rows = ran.map((e, n) => ({ pid: e.pid, place: n + 1, points: (PLACE_POINTS[n] ?? 0) * k, bonus: [], timeMs: positive(e.timeMs) }));
  const award = (key, value, better) => {
    const values = ran.map((e) => positive(value(e)));
    const top = values.reduce((m, v) => (v !== null && (m === null || better(v, m)) ? v : m), null);
    if (top !== null) values.forEach((v, n) => { if (v === top) { rows[n].bonus.push(key); rows[n].points += k; } });
  };
  award('lap', (e) => e.bestLapMs, (a, b) => a < b);
  award('stars', (e) => e.stars, (a, b) => a > b);
  award('hits', (e) => e.hits, (a, b) => a > b);
  award('pit', (e) => e.pitMs, (a, b) => a < b);
  return rows.concat(entries.filter(gone).map((e) => missed(e.pid)));
}
const missed = (pid) => ({ pid, place: null, points: MISSED_POINTS, bonus: [], timeMs: null });

// Order after `upto` races. Every step below points answers "why is this one ahead", which the views show.
function order(lines, history, upto) {
  const list = lines.map((line, joined) => {
    const rows = history.slice(0, upto).map((h) => h.rows.find((r) => r.pid === line.pid) || null);
    const places = rows.map((r) => r?.place ?? NEVER);
    return { line, joined, rows, places, points: rows.reduce((s, r) => s + (r?.points || 0), 0), wins: places.filter((p) => p === 1).length, best: Math.min(NEVER, ...places) };
  });
  const compare = (a, b) => {
    if (a.points !== b.points) return [b.points - a.points, null];
    if (a.wins !== b.wins) return [b.wins - a.wins, 'wins'];
    if (a.best !== b.best) return [a.best - b.best, 'best'];
    // Places within a race are unique, so the last race decides unless both missed it; then the one before, and so on.
    for (let n = upto - 1; n >= 0; n--) if (a.places[n] !== b.places[n]) return [a.places[n] - b.places[n], n === upto - 1 ? 'last' : 'earlier'];
    return [a.joined - b.joined, 'order'];
  };
  list.sort((a, b) => compare(a, b)[0]);
  list.forEach((x, n) => { x.tie = n ? compare(list[n - 1], x)[1] : null; });
  return list;
}

function restore(saved) {
  try {
    const s = typeof saved === 'string' ? JSON.parse(saved) : saved;
    if (!isObj(s) || s.v !== VERSION || !RACE_CHOICES.includes(s.races) || !Array.isArray(s.lines) || !Array.isArray(s.history) || s.history.length > s.races) return null;
    if (s.lines.length > 60) return null;
    const pids = new Set(), seats = new Set();
    const lines = s.lines.map((l) => {
      if (!isObj(l) || !isPid(l.pid) || pids.has(l.pid) || !isSeat(l.seat)) throw 0;
      if (l.joined !== null && !(Number.isInteger(l.joined) && l.joined >= 0 && l.joined <= s.history.length)) throw 0;
      const here = l.here === true && !seats.has(l.seat);
      pids.add(l.pid); if (here) seats.add(l.seat);
      return { pid: l.pid, seat: l.seat, name: text(l.name, 40) || `玩家 ${l.seat + 1}`, joined: l.joined, here };
    });
    const history = s.history.map((h, n) => {
      if (!isObj(h) || !Array.isArray(h.rows)) throw 0;
      const double = n === s.races - 1, k = double ? 2 : 1, seen = new Set(), places = new Set();
      return { double, rows: h.rows.map((r) => {
        if (!isObj(r) || !pids.has(r.pid) || seen.has(r.pid)) throw 0;
        seen.add(r.pid);
        if (r.place === null) return missed(r.pid);
        if (!Number.isInteger(r.place) || r.place < 1 || r.place > 6 || places.has(r.place)) throw 0;
        places.add(r.place);
        const bonus = Object.keys(BONUSES).filter((b) => Array.isArray(r.bonus) && r.bonus.includes(b));
        return { pid: r.pid, place: r.place, bonus, points: (PLACE_POINTS[r.place - 1] + bonus.length) * k, timeMs: positive(r.timeMs) };
      }) };
    });
    return { races: s.races, stake: cleanStake(s.stake), lines, history };
  } catch { return null; }
}

export function createChampionship({ races = 3, stake, saved = null } = {}) {
  let c = restore(saved) || { races: cleanRaces(races), stake: cleanStake(stake), lines: [], history: [] };
  const find = (pid) => c.lines.find((l) => l.pid === pid);
  // A line that has no recorded race yet leaves nothing behind.
  const drop = (line) => { line.here = false; if ((line.joined ?? c.history.length) >= c.history.length) c.lines = c.lines.filter((l) => l !== line); };
  const isLate = (line) => (line.joined ?? c.history.length) > 0;

  const api = {
    addPlayer(pid, { seat, name, ai } = {}) {
      if (!isPid(pid) || !isSeat(seat) || ai) return false;
      // Whoever sat here before has left: one line per seat is active.
      for (const l of [...c.lines]) if (l.here && l.seat === seat && l.pid !== pid) drop(l);
      let line = find(pid);
      if (!line) c.lines.push(line = { pid, joined: null });
      Object.assign(line, { seat, name: text(name, 40) || line.name || `玩家 ${seat + 1}`, here: true });
      return true;
    },
    removePlayer(pid) { const l = find(pid); if (l) drop(l); },
    startRace() { if (!api.done()) for (const l of c.lines) if (l.here) l.joined ??= c.history.length; },
    // Returns the rows of this race, or null when the championship is already over or nobody took part.
    recordRace(result) {
      if (api.done()) return null;
      const seen = new Set(), entries = [];
      for (const e of Array.isArray(result?.ranking) ? result.ranking : []) {
        const line = isObj(e) && !e.ai && find(e.pid);
        if (!line || seen.has(line.pid)) continue;
        seen.add(line.pid); entries.push(e);
      }
      if (!entries.length) return null;
      for (const l of c.lines) if (seen.has(l.pid)) l.joined ??= c.history.length;
      const rows = scoreRace(entries, api.isLast());
      for (const l of c.lines) if (l.joined !== null && !seen.has(l.pid)) rows.push(missed(l.pid));
      c.history.push({ double: api.isLast(), rows });
      return rows;
    },
    // Best first. `gained`, `place` and `bonus` are of the latest race; `before` is the rank before it (null = first race or newcomer).
    standings() {
      const n = c.history.length, over = api.done();
      const lines = c.lines.filter((l) => l.joined !== null || (l.here && !over));
      const was = n > 1 ? order(lines, c.history, n - 1) : [];
      const list = order(lines, c.history, n);
      const eligible = list.filter((x) => x.line.joined === 0 || (n === 0 && !isLate(x.line)));
      const last = n && eligible.length > 1 ? eligible.at(-1) : null;
      return list.map((x, i) => {
        const row = n ? x.rows[n - 1] : null, earlier = was.findIndex((w) => w.line === x.line);
        return {
          pid: x.line.pid, seat: x.line.seat, name: x.line.name, here: x.line.here, rank: i + 1,
          before: earlier >= 0 && x.line.joined < n - 1 ? earlier + 1 : null,
          points: x.points, gained: row?.points || 0, place: row?.place ?? null, bonus: row ? [...row.bonus] : [], missed: !!row && row.place === null,
          wins: x.wins, best: x.best === NEVER ? null : x.best, tie: x.tie,
          late: isLate(x.line), last: x === last, // last: washes the dishes if it ends like this
        };
      });
    },
    state() {
      const standings = api.standings(), over = api.done();
      return {
        v: VERSION, races: c.races, stake: c.stake, race: c.history.length, done: over, double: api.isLast(),
        dishes: over ? standings.find((r) => r.last)?.pid ?? null : null,
        standings,
        lines: c.lines.map(({ pid, seat, name, joined, here }) => ({ pid, seat, name, joined, here })),
        history: c.history.map((h) => ({ double: h.double, rows: h.rows.map((r) => ({ ...r, bonus: [...r.bonus] })) })),
      };
    },
    brief() { return { race: Math.min(c.history.length + 1, c.races), races: c.races, double: api.isLast(), stake: c.stake }; },
    isLast: () => c.history.length === c.races - 1, // the coming (or running) race is the last one
    done: () => c.history.length >= c.races,
    // Change the stake at any time; the number of races only while it still leaves one to drive.
    configure({ races: r, stake: s } = {}) {
      if (r !== undefined && !api.done()) { const n = cleanRaces(r, c.races); if (n > c.history.length) c.races = n; }
      if (s !== undefined) c.stake = cleanStake(s);
    },
    // New championship with whoever is seated now; keeps the number of races and the stake.
    reset() { c.history = []; c.lines = c.lines.filter((l) => l.here); for (const l of c.lines) l.joined = null; },
  };
  return api;
}
