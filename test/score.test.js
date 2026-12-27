import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChampionship, DEFAULT_STAKE, PLACE_POINTS } from '../public/host/score.js';

const NAMES = ['阿明', '小美', '大寶', '二寶', '外公', '阿姨'];
const pid = (n) => `p${n}`; // the pid of the person who first sat on seat n
const make = (n, o = {}) => { const c = createChampionship(o); for (let s = 0; s < n; s++) c.addPlayer(pid(s), { seat: s, name: NAMES[s] }); return c; };
// race(c, [2, 0, 1]) = person 2 first, person 0 second... `more` adds fields per seat.
const race = (c, seats, more = {}) => c.recordRace({ ranking: seats.map((seat, n) => ({ pid: pid(seat), seat, place: n + 1, timeMs: 60000 + n, connected: true, ...more[seat] })) });
const by = (c, seat) => c.standings().find((r) => r.pid === pid(seat));
const order = (c) => c.standings().map((r) => r.seat);
const lasts = (c) => c.standings().filter((r) => r.last);

test('place points, and double in the last race', () => {
  const c = make(6);
  race(c, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(c.standings().map((r) => r.points), PLACE_POINTS);
  assert.equal(c.isLast(), false);
  race(c, [0, 1, 2, 3, 4, 5]);
  assert.equal(c.isLast(), true); assert.equal(c.brief().double, true); assert.equal(c.brief().race, 3);
  race(c, [5, 4, 3, 2, 1, 0], { 5: { stars: 3 } });
  assert.equal(by(c, 5).gained, 22); assert.equal(by(c, 0).points, 22); assert.equal(by(c, 5).points, 24);
  assert.equal(c.done(), true);
  assert.equal(race(c, [0, 1]), null, 'nothing is recorded after the end');
  assert.equal(c.state().race, 3);
});

test('bonuses: shared when tied, need at least one, ignore nonsense', () => {
  const c = make(4);
  const rows = race(c, [0, 1, 2, 3], {
    0: { bestLapMs: 9000, stars: 0, hits: 0, pitMs: null }, 1: { bestLapMs: 8000, stars: 4, hits: 0, pitMs: 0 },
    2: { bestLapMs: 8000, stars: 4, hits: 0, pitMs: 3100 }, 3: { bestLapMs: Infinity, stars: NaN, hits: -2, pitMs: '1' },
  });
  assert.deepEqual(rows.map((r) => r.bonus), [[], ['lap', 'stars'], ['lap', 'stars', 'pit'], []]);
  assert.deepEqual(rows.map((r) => r.points), [10, 9, 8, 3]);
});

test('ties: wins', () => {
  const c = make(6, { races: 5 });
  race(c, [0, 1, 2, 3, 4, 5]); race(c, [2, 3, 1, 4, 5, 0], { 0: { stars: 2 } });   // 0: 10+2, 1: 7+5
  assert.equal(by(c, 0).points, by(c, 1).points);
  assert.ok(by(c, 0).rank < by(c, 1).rank); assert.equal(by(c, 1).tie, 'wins');
});
test('ties: best finish', () => {
  const c = make(6, { races: 5 });
  race(c, [3, 0, 1, 2, 4, 5]); race(c, [3, 4, 1, 0, 2, 5]);                          // 0: 7+3, 1: 5+5
  assert.equal(by(c, 0).points, by(c, 1).points);
  assert.equal(by(c, 0).rank + 1, by(c, 1).rank); assert.equal(by(c, 1).tie, 'best');
});
test('ties: place in the last race', () => {
  const c = make(6, { races: 5 });
  race(c, [0, 1, 2, 3, 4, 5]); race(c, [1, 0, 2, 3, 4, 5]);
  assert.deepEqual(order(c).slice(0, 2), [1, 0]); assert.equal(by(c, 0).tie, 'last');
});
test('ties: both missed the last race, or every race', () => {
  const c = make(5, { races: 5 });
  c.startRace();
  race(c, [2, 0, 1]); race(c, [2, 1, 0]); race(c, [2]);                              // 0 and 1: 7, 5, 1; 3 and 4 never drove
  assert.deepEqual(order(c), [2, 1, 0, 3, 4]);
  assert.deepEqual(c.standings().map((r) => r.tie), [null, null, 'earlier', null, 'order']);
  assert.deepEqual(lasts(c).map((r) => r.seat), [4]);
});
test('dead heat in one race: equal place values fall back to time, progress, seat', () => {
  const c = make(3);
  c.recordRace({ ranking: [{ pid: pid(0), seat: 0, place: 2, progress: 1.5 }, { pid: pid(1), seat: 1, place: 2, progress: 1.7 }, { pid: pid(2), seat: 2, place: 1, timeMs: 5 }] });
  assert.deepEqual(order(c), [2, 1, 0]);
});

test('unfinished cars get their place, dropped out cars get 1, others close up', () => {
  const c = make(4);
  const rows = race(c, [0, 1, 2, 3], { 1: { connected: false, timeMs: null, stars: 9, bestLapMs: 1 }, 2: { timeMs: null }, 0: { connected: false } });
  assert.deepEqual(rows.map((r) => [r.place, r.points]), [[1, 10], [2, 7], [3, 5], [null, 1]]);
  assert.equal(by(c, 1).missed, true);
});
test('missed last race is 1 point, not 2', () => {
  const c = make(3); race(c, [0, 1, 2]); race(c, [0, 1, 2]); race(c, [0, 1]);
  assert.equal(by(c, 2).points, 11); assert.equal(by(c, 2).last, true);
});

test('AI and unknown seats never score and do not take a place', () => {
  const c = make(2); c.addPlayer('p4', { seat: 4, name: 'bot', ai: true });
  race(c, [4, 1, 5, 0]);
  assert.deepEqual(c.standings().map((r) => [r.seat, r.points]), [[1, 10], [0, 7]]);
});

test('late joiners score but never wash; one eligible player means no dishes', () => {
  const c = make(3); race(c, [0, 1, 2]);
  c.addPlayer(pid(3), { seat: 3, name: '晚到' }); assert.equal(by(c, 3).late, true);
  race(c, [0, 1, 2, 3]); race(c, [0, 1, 2, 3]);
  assert.equal(c.standings().at(-1).seat, 3); assert.deepEqual(lasts(c).map((r) => r.seat), [2]);
  const s = c.state(); assert.equal(s.standings.find((r) => r.pid === s.dishes).seat, 2);
  const d = make(1); race(d, [0]); d.addPlayer(pid(1), { seat: 1, name: 'x' }); race(d, [1, 0]); race(d, [1, 0]);
  assert.equal(d.state().dishes, null);
});
test('joined during race 1 = late; dropped out during race 1 = not late', () => {
  const c = make(3); c.startRace(); c.addPlayer(pid(3), { seat: 3, name: '晚到' });
  race(c, [0, 1]);
  assert.equal(by(c, 3).late, true); assert.equal(by(c, 3).points, 0);
  assert.equal(by(c, 2).late, false); assert.equal(by(c, 2).points, 1); assert.equal(by(c, 2).last, true);
});

test('one player, two players', () => {
  const a = make(1); for (let i = 0; i < 3; i++) race(a, [0]);
  assert.equal(a.state().dishes, null); assert.equal(lasts(a).length, 0); assert.equal(by(a, 0).points, 40);
  const b = make(2); race(b, [0, 1]); race(b, [0, 1]); race(b, [1, 0]);
  assert.deepEqual(b.standings().map((r) => r.points), [34, 34]); assert.equal(by(b, 1).tie, 'wins'); assert.equal(b.state().dishes, by(b, 1).pid);
});
test('one race championship counts double at once', () => {
  const c = make(2, { races: 1 }); assert.equal(c.isLast(), true); race(c, [1, 0]);
  assert.equal(c.done(), true); assert.equal(by(c, 1).points, 20);
});

test('returns in a different seat: keeps points, wins and the bet', () => {
  const c = make(3); race(c, [0, 1, 2]);
  c.removePlayer('p0'); assert.equal(by(c, 0).here, false); assert.equal(by(c, 0).points, 10);
  c.addPlayer('p0', { seat: 5, name: NAMES[0] });
  assert.equal(by(c, 0).seat, 5); assert.equal(by(c, 0).here, true); assert.equal(by(c, 0).late, false); assert.equal(c.standings().length, 3);
  c.recordRace({ ranking: [{ pid: 'p1', seat: 1, place: 1 }, { pid: 'p0', seat: 5, place: 2 }, { pid: 'p2', seat: 2, place: 3 }] });
  assert.equal(by(c, 0).points, 17);
});
test('a new person takes the old seat: own line, the one who left still counts', () => {
  const c = make(3); race(c, [0, 1, 2]); c.removePlayer('p2');
  c.addPlayer('new', { seat: 2, name: '新人' });
  const next = () => c.recordRace({ ranking: ['p0', 'p1', 'new'].map((id, n) => ({ pid: id, seat: n, place: n + 1 })) });
  next(); next();
  const find = (id) => c.standings().find((r) => r.pid === id);
  assert.equal(find('new').points, 5 + 10); assert.equal(find('new').late, true); assert.equal(find('new').last, false);
  assert.equal(find('p2').points, 5 + 1 + 1); assert.equal(find('p2').here, false); assert.equal(c.state().dishes, 'p2');
  c.addPlayer('p0', { seat: 1, name: '阿明' });                                       // no 'left' seen: taking a seat frees it
  assert.equal(find('p1').here, false); assert.equal(find('p0').seat, 1);
});
test('two players with the same name stay two players, renames included', () => {
  const c = make(1); c.addPlayer('p1', { seat: 1, name: '阿明' });
  race(c, [0, 1]); c.removePlayer('p0'); c.removePlayer('p1');
  c.addPlayer('p1', { seat: 0, name: '阿明' }); c.addPlayer('p0', { seat: 1, name: '阿明' });
  assert.equal(by(c, 0).points, 10); assert.equal(by(c, 1).points, 7);
  race(c, [0, 1]); race(c, [0, 1]); assert.equal(c.state().dishes, 'p1');
  c.addPlayer('p1', { seat: 0, name: '小明' }); assert.equal(by(c, 1).name, '小明'); assert.equal(c.state().dishes, 'p1');
});
test('leaving before any race was recorded leaves no line', () => {
  const c = make(3); c.startRace(); c.removePlayer('p2'); race(c, [0, 1]);
  assert.equal(c.standings().length, 2);
});

test('save and restore, also as text, then going on', () => {
  const a = make(4, { races: 3, stake: '輸的買豆漿' }); a.startRace(); race(a, [3, 1, 0, 2], { 2: { stars: 5 } });
  for (const saved of [a.state(), JSON.stringify(a.state())]) {
    const b = createChampionship({ races: 5, saved });
    assert.deepEqual(b.state(), a.state());
    for (let s = 0; s < 4; s++) b.addPlayer(pid(s), { seat: s, name: NAMES[s] });
    race(b, [3, 1, 0, 2]); race(b, [3, 1, 0, 2]); assert.equal(b.done(), true);
    assert.equal(b.state().stake, '輸的買豆漿');
  }
  const c = createChampionship({ saved: a.state() });                                // everyone came back on another seat
  [3, 2, 1, 0].forEach((who, seat) => c.addPlayer(pid(who), { seat, name: NAMES[who] }));
  assert.equal(by(c, 3).name, '二寶'); assert.equal(by(c, 3).seat, 0); assert.equal(by(c, 3).points, 10); assert.equal(c.standings().length, 4);
});
test('the score is recomputed from history, edited totals are ignored', () => {
  const a = make(2); race(a, [0, 1]); const s = a.state();
  s.standings[0].points = 999; s.history[0].rows[1].points = 999;
  assert.deepEqual(createChampionship({ saved: s }).standings().map((r) => r.points), [10, 7]);
});
test('malformed saved state starts fresh and never throws', () => {
  const good = () => { const c = make(3); race(c, [0, 1, 2]); return c.state(); };
  const bad = [undefined, null, 0, '', 'x', '{', '[]', [], {}, { v: 1 }, { ...good(), v: 1 }, { ...good(), races: 4 }, { ...good(), lines: null }, { ...good(), history: [null] },
    { ...good(), history: Array(9).fill({ rows: [] }) }, { ...good(), lines: [{ pid: 'a', seat: 9 }] }, { ...good(), lines: [] }];
  const s1 = good(); s1.history[0].rows[1].place = 1; bad.push(s1);
  const s2 = good(); s2.history[0].rows[1].pid = 'p0'; bad.push(s2);
  const s3 = good(); s3.lines[1].pid = 'p0'; bad.push(s3);
  const s4 = good(); s4.lines[1].joined = 'a'; bad.push(s4);
  for (const saved of bad) { const c = createChampionship({ saved }); assert.equal(c.state().race, 0); assert.deepEqual(c.standings(), []); assert.equal(c.state().races, 3); }
});
test('malformed input', () => {
  const c = make(2);
  for (const r of [undefined, null, {}, { ranking: 3 }, { ranking: [] }, { ranking: [null, { seat: 1, place: 1 }, { pid: 'who', seat: 0, place: 1 }, 4] }]) assert.equal(c.recordRace(r), null);
  assert.equal(c.state().race, 0);
  race(c, [0, 0, 1]); assert.deepEqual(c.standings().map((r) => r.points), [10, 7]);
  assert.equal(createChampionship({ races: 7 }).state().races, 3); assert.equal(createChampionship({ stake: ' \n ' }).state().stake, DEFAULT_STAKE);
  assert.equal(Array.from(createChampionship({ stake: '碗'.repeat(99) }).state().stake).length, 30);
});
test('configure and reset', () => {
  const c = make(3, { races: 3 }); race(c, [0, 1, 2]); race(c, [0, 1, 2]);
  c.configure({ races: 1 }); assert.equal(c.state().races, 3);
  c.configure({ races: 5, stake: '洗碗加擦桌子' }); assert.equal(c.isLast(), false);
  c.removePlayer('p2'); c.reset();
  assert.equal(c.state().race, 0); assert.equal(c.standings().length, 2); assert.equal(c.state().races, 5); assert.equal(c.state().stake, '洗碗加擦桌子');
});

test('random championships: exactly one dishwasher, strict order, survives a reload at any time', () => {
  let x = 7; const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647, int = (n) => Math.floor(rnd() * n);
  for (let k = 0; k < 1500; k++) {
    const n = 1 + int(6); let c = make(n, { races: [1, 3, 5][int(3)] });
    let people = n; const seated = new Map(Array.from({ length: n }, (_, i) => [i, i])), away = new Set(); // seat -> person
    const enter = (who) => { const free = [0, 1, 2, 3, 4, 5].filter((q) => !seated.has(q)); if (!free.length) return; const q = free[int(free.length)]; seated.set(q, who); away.delete(who); c.addPlayer(pid(who), { seat: q, name: '同名' }); };
    while (!c.done()) {
      c.startRace();
      const who = [...seated].filter(() => rnd() > 0.1).sort(() => rnd() - 0.5);
      race(c, who.map((w) => w[1]), Object.fromEntries(who.map(([seat, w]) => [w, { seat, stars: int(3), hits: int(2), bestLapMs: 9000 + int(3), pitMs: int(3) * 1000, connected: rnd() > 0.1, timeMs: rnd() > 0.2 ? 6e4 : null }])));
      if (rnd() < 0.2 && seated.size > 1) { const [q, w] = [...seated][int(seated.size)]; seated.delete(q); away.add(w); c.removePlayer(pid(w)); }
      if (rnd() < 0.15) enter(people++);
      if (away.size && rnd() < 0.5) enter([...away][0]);
      if (rnd() < 0.3) { const saved = c.state(); c = createChampionship({ saved: JSON.parse(JSON.stringify(saved)) }); assert.deepEqual(c.state(), saved); }
    }
    const s = c.state(), list = s.standings, eligible = list.filter((r) => !r.late);
    assert.equal(list.filter((r) => r.last).length, eligible.length > 1 ? 1 : 0);
    if (eligible.length > 1) assert.equal(s.dishes, eligible.at(-1).pid); else assert.equal(s.dishes, null);
    list.forEach((r, i) => { assert.equal(r.rank, i + 1); if (i) assert.ok(list[i - 1].points > r.points || (list[i - 1].points === r.points && r.tie)); });
  }
});
