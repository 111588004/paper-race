// Game flow on the Mac: lobby -> rules (first time) -> countdown -> racing -> results -> next race or lobby.
// Joins the network, the simulation, items, scoring, 3D stage, HUD and sound. This page is authoritative.
import { COLORS, MAX_PLAYERS, LAPS, MAX_LEVEL, UPGRADES, upgradeCost, cleanCar, cleanWallet, cleanInput, cleanAct } from '/shared/protocol.js';
import * as sim from './sim.js';
import { track, at } from './track.js';
import { createStage } from './stage.js';
import * as ui from './ui.js';
import { unlock, setMuted, isMuted, sfx, hum } from './audio.js';

const { $ } = ui, { DT } = sim, BRIDGE = at(track.sUnder);
const q = new URLSearchParams(location.search), MOCK = q.has('mock'), DEV = q.has('dev');
const optional = async (path) => { try { return await import(path); } catch (e) { console.warn(`${path} not available:`, e.message); return null; } };
const [Items, ItemsView, Score, ScoreView, shaders] = await Promise.all(['./items.js', './items-view.js', './score.js', './score-view.js', './shaders/index.js'].map(optional));
if (ScoreView) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/host/score.css' }));

const LAP_COUNT = Number(q.get('laps')) || LAPS;                        // ?laps=1 for quick checks
const RULES = { laps: LAP_COUNT, window: sim.FINISH_WINDOW, items: !!Items, champ: !!Score };
const players = new Map();                                              // seat -> {seat, pid, name, ready, connected, hasCar, spec, wallet, dirty}
let phase = 'lobby', race = null, items = null, itemsView = null, entrants = [], paused = false, busy = false, counters = new Map();
let net = null, online = false, dead = false, urls = [], pickUrl = 0;
const send = (m) => { if (m.seat !== undefined && players.get(m.seat)?.local) return; net?.send(m); };
const failed = new Set();
const guard = (what, fn, fallback = null) => { try { return fn(); } catch (e) { if (!failed.has(what)) { failed.add(what); console.error(what, e); } return fallback; } };

// ---------- championship ----------
const KEY = 'rc-race.champ', STAKE = '最後一名明天早餐洗碗', AGE = 12 * 3600e3;
const champ = { races: 3, stake: STAKE, played: 0, game: null };
const newChamp = (saved = null) => { champ.game = Score ? guard('championship', () => Score.createChampionship({ races: champ.races, stake: champ.stake, saved })) : null; };
const saveChamp = () => { if (!MOCK && champ.game) try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), races: champ.races, stake: champ.stake, played: champ.played, state: champ.game.state() })); } catch { /* storage unavailable */ } };
{
  let old = null;
  try { old = MOCK ? null : JSON.parse(localStorage.getItem(KEY)); } catch { /* damaged */ }
  if (old) { if ([1, 3, 5].includes(old.races)) champ.races = old.races; if (typeof old.stake === 'string' && old.stake) champ.stake = old.stake.slice(0, 24); }
  if (MOCK && q.has('races')) champ.races = Number(q.get('races'));
  const live = old?.played > 0 && old.played < champ.races && Date.now() - old.at < AGE;
  newChamp(live ? old.state : null);
  if (live && champ.game) champ.played = champ.game.state().race ?? old.played;
}
const finished = () => !!champ.game && champ.played >= champ.races;
const champInfo = () => (champ.game ? { race: Math.min(champ.played + 1, champ.races), races: champ.races, double: champ.played + 1 >= champ.races, stake: champ.stake, started: champ.played > 0 } : null);
const phaseChamp = () => { const c = champInfo(); return c ? { champ: { race: c.race, races: c.races, double: c.double, stake: c.stake } } : {}; };
function resetChamp() { champ.played = 0; newChamp(); saveChamp(); lobbyData(); refresh(); }
// The server clears every ready flag on 'lobby', so new settings are only sent while nobody is ready; countdown carries them anyway.
function lobbyData() { if (phase === 'lobby' && ![...players.values()].some((p) => p.ready && !p.local)) send({ t: 'phase', phase: 'lobby', data: phaseChamp() }); }

// ---------- wallets ----------
const walletOf = (p) => (p.wallet ||= cleanWallet());
function pushWallet(p) { walletOf(p); if (!online) p.dirty = true; send({ t: 'wallet', seat: p.seat, data: p.wallet }); }
function buy(p, key) {
  const w = walletOf(p), cost = upgradeCost(w.levels[key]);
  if ((phase === 'lobby' || phase === 'results') && !busy && w.levels[key] < MAX_LEVEL && w.coins >= cost) {
    w.coins -= cost; w.levels[key]++; sfx.upgrade();
    if (phase === 'results' && view === 'race') ui.feed(p, `升級了${ui.UPG[key]}`);
  }
  pushWallet(p); refresh();                                             // also after a refusal, so that the phone shows the truth
}
function resetWallets() { purses.clear(); for (const p of players.values()) { p.wallet = cleanWallet({ tire: p.wallet?.tire }); pushWallet(p); } refresh(); }

// ---------- lobby ----------
const stage = await createStage($('stage'));
ui.buildSeats((seat) => {
  const p = players.get(seat);                                          // only a kick from the Mac takes someone off the score sheet
  if (p?.pid && champ.game?.removePlayer) { guard('removePlayer', () => champ.game.removePlayer(p.pid)); saveChamp(); }
  if (p) p.wallet = null;                                               // a kicked player starts from nothing, as on the server
  send({ t: 'kick', seat });
});
function why() {
  const on = [...players.values()].filter((p) => p.connected), ready = on.filter((p) => p.ready).length;
  if (dead) return [false, '這個視窗不是比賽畫面'];
  if (!on.length) return [false, '還沒有人加入，先用手機掃 QR code'];
  if (!ready) return [false, '等有人在手機上按「準備好了」'];
  return [true, ready === on.length ? `${on.length} 個人都準備好了` : `還有 ${on.length - ready} 個人沒準備好，也可以先開始`];
}
const lookOf = (p) => ({ seat: p.seat, name: p.name, spec: p.spec || null, levels: walletOf(p).levels, tire: p.wallet.tire });
function refresh() {
  for (const p of players.values()) walletOf(p);
  ui.drawSeats(players); ui.drawStart(...why());
  ui.drawChamp(champInfo(), (n) => { champ.races = n; newChamp(); saveChamp(); lobbyData(); refresh(); });
  if (phase === 'results') ui.drawWallets((s) => players.get(s)?.wallet);
  if (phase === 'lobby') for (const p of players.values()) {
    const look = JSON.stringify([p.pid, p.wallet.levels, p.wallet.tire, p.specNo || 0]);
    if (look !== p.look) { p.look = look; stage.portrait(lookOf(p), ui.seatCanvas(p.seat), true); }
  }
}
const drawUrl = () => ui.drawUrls(urls, pickUrl, (i) => { pickUrl = i; drawUrl(); });

function setScreen(s) { document.body.dataset.screen = s; $('hud').hidden = $('tags').hidden = s !== 'race'; $('results').hidden = s !== 'results'; layout(); }
function layout() { stage.resize(innerWidth, innerHeight, document.body.dataset.screen === 'race' ? $('hud').offsetHeight : 0); }
addEventListener('resize', layout);

function toLobby() {
  dropRace(); unmountScore(); closeCard?.(false);
  phase = 'lobby'; paused = false; $('pause').hidden = true;
  if (finished()) { champ.played = 0; newChamp(); saveChamp(); }
  send({ t: 'phase', phase, data: phaseChamp() });
  for (const p of players.values()) if (!p.local) p.ready = false;
  setScreen('lobby'); refresh();
}

// ---------- cards before the race: auto-continue, Space skips, Esc cancels ----------
let closeCard = null;
function card(id, seconds) {
  return new Promise((resolve) => {
    const box = $(id), bar = box.querySelector('[data-bar]'); let spent = 0, before = performance.now();
    const tick = setInterval(() => {
      const now = performance.now(); if ($('help').hidden) spent += now - before; before = now;
      const f = spent / (seconds * 1000); bar.style.transform = `scaleX(${Math.min(1, f)})`; if (f >= 1) closeCard?.(true);
    }, 60);
    box.hidden = false; document.activeElement?.blur();
    closeCard = (go) => { closeCard = null; clearInterval(tick); box.hidden = true; resolve(go); };
  });
}
const SEEN = 'rc-race.rules';
let rulesSeen = false;
try { rulesSeen = !!sessionStorage.getItem(SEEN); } catch { /* once per page then */ }

async function start() {
  if (busy || (phase !== 'lobby' && phase !== 'results') || !why()[0]) return;
  busy = true;
  try {
    if (!rulesSeen) {
      ui.buildRules(RULES, champ.game && champ.stake);
      if (!await card('rules', 20)) return;
      rulesSeen = true; try { sessionStorage.setItem(SEEN, '1'); } catch { /* fine */ }
    }
    const c = champInfo();
    if (c?.double) { $('lastStake').textContent = `賭注：${c.stake}`; if (!await card('last', 5)) return; }
    if (why()[0]) await begin(); else refresh();
  } catch (e) { console.error('start', e); toLobby(); } finally { busy = false; }
}

// ---------- race ----------
let countdown = 0, shown = 0, over = 0, acc = 0, hudT = 0, clock = 0;
function dropRace() {
  if (itemsView) guard('items view', () => itemsView.dispose());
  itemsView = items = race = null; hum(0); ui.clearBanner(); ui.gridNote(null); stage.clearCars();
}
async function begin() {
  unmountScore(); dropRace();
  const list = [...players.values()].filter((p) => p.connected).sort((a, b) => a.seat - b.seat);
  if (champ.game) guard('championship start', () => { for (const p of list) if (p.pid) champ.game.addPlayer(p.pid, { seat: p.seat, name: p.name }); champ.game.startRace?.(); });
  saveChamp();
  // Drawn by lot in the first race, then the leader starts last: the front slot wins far more often.
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  const table = champ.played > 0 && champ.game ? guard('grid order', () => champ.game.standings().map((s) => s.pid)) : null;
  if (table) { const rank = (p) => { const n = table.indexOf(p.pid); return n < 0 ? Infinity : n; }; list.sort((a, b) => { const x = rank(a), y = rank(b); return x === y ? 0 : y - x; }); }
  entrants = list.map((p) => ({ ...lookOf(p), levels: { ...p.wallet.levels }, pid: p.pid, stats: p.spec?.stats, connected: true }));
  counters = new Map(entrants.map((e) => [e.seat, { stars: 0, hits: 0, pit: null, away: 0 }]));
  const next = sim.createRace(entrants, { laps: LAP_COUNT });
  await stage.setCars(entrants);
  if (Items) items = guard('items', () => Items.createItems(next, { seed: Math.floor(Math.random() * 1e9) }));
  if (items && ItemsView) itemsView = guard('items view', () => ItemsView.createItemsView({ scene: stage.scene, mats: shaders?.mats, fx: { emit: stage.emit } }));
  for (const c of next.cars) next.setConnected(c.seat, samePlayer(c.seat) && !!players.get(c.seat).connected);
  race = next; phase = 'countdown'; paused = false; over = 0; countdown = 3.7; shown = 4;
  const c = champInfo();
  ui.buildRace(entrants, LAP_COUNT, c ? `第 ${c.race}／${c.races} 場${c.double ? ' 加倍' : ''}` : '');
  ui.gridNote(list.length < 2 ? null : table ? [nameOf(list[list.length - 1].seat), '積分最高，排最後起跑'] : ['起跑位置用抽的']);
  setScreen('race'); drawHud(); ui.tagNames(entrants);
  send({ t: 'phase', phase, data: { seconds: 3, ...phaseChamp() } });
}
// Is the one who sits on this seat now still the one who started the race on it?
const entrant = (seat) => entrants.find((e) => e.seat === seat);
const samePlayer = (seat) => { const e = entrant(seat), p = players.get(seat); return !!e && !!p && e.pid === p.pid; };

const FINISH_COINS = [3, 4, 4, 5, 5, 6];
function toResults() {
  const rows = race.results().map((r) => {
    const e = entrant(r.seat), k = counters.get(r.seat), car = race.cars.find((c) => c.seat === r.seat), p = [...players.values()].find((x) => x.pid === e.pid);
    const coins = p ? (car.stars ?? k.stars) + (car.connected ? FINISH_COINS[r.place - 1] : 0) : 0;
    if (coins) { const w = walletOf(p); w.coins = Math.min(999, w.coins + coins); pushWallet(p); send({ t: 'fx', seat: p.seat, kind: 'coin', data: { n: coins } }); }
    return { ...r, name: e.name, coins, wallet: p ? walletOf(p) : cleanWallet(), car, k, pid: e.pid };
  });
  const info = champInfo();
  if (champ.game) guard('recordRace', () => {
    champ.game.recordRace({ ranking: rows.map(({ pid, seat, place, timeMs, car, k }) => ({ pid, seat, place, timeMs, bestLapMs: car.bestLapMs ?? null, stars: car.stars ?? k.stars, hits: items?.hits?.[seat] ?? k.hits, pitMs: car.pitMs ?? null, connected: car.finished || k.away <= race.time / 2, progress: car.prog })) });
    champ.played = champ.game.state().race ?? champ.played + 1; saveChamp();
  });
  phase = 'results';
  send({ t: 'phase', phase, data: { ranking: rows.map(({ seat, place, timeMs }) => ({ seat, place, timeMs })), ...(champ.game ? { champ: guard('champ state', () => champ.game.state()) } : {}) } });
  ui.drawResults(info ? `第 ${info.race}／${info.races} 場結果` : '比賽結果', rows, (seat, cv) => stage.portrait(entrant(seat), cv));
  hum(0); view = 'race'; viewAt = performance.now(); setScreen('results'); againLabel(); refresh();
}
// Results has two pages: this race, then the points table (or the finale after the last race).
let view = 'race', viewAt = 0, mounted = null;
const hasScore = () => !!(champ.game && ScoreView);
function againLabel() { $('againBtn').firstElementChild.textContent = view === 'race' && hasScore() ? (finished() ? '看總結果' : '看積分') : finished() ? '新的積分賽' : champ.game ? `下一場（第 ${champ.played + 1}／${champ.races} 場）` : '再來一場'; }
function unmountScore() { if (mounted) guard('score view', () => mounted.destroy()); mounted = null; $('scoreBox').replaceChildren(); $('scoreBox').hidden = true; $('raceRes').hidden = false; view = 'race'; }
const cues = { count: sfx.tick, move: sfx.move, third: sfx.beep, second: sfx.star, first: sfx.finish, plates: sfx.plates, safe: sfx.coin };
function showScore() {
  view = 'score'; $('raceRes').hidden = true; $('scoreBox').hidden = false;
  const list = [...players.values()].map((p) => ({ seat: p.seat, pid: p.pid, name: p.name, color: COLORS[p.seat], connected: p.connected, car: p.spec || null }));
  const o = { state: champ.game.state(), players: list, onAgain: again, onCue: (kind) => (cues[kind] || sfx[kind])?.() }, fn = finished() ? 'mountFinale' : 'mountStandings';
  mounted = guard('score view', () => ScoreView[fn]($('scoreBox'), o));
  againLabel();
}
function again() {
  if (phase !== 'results' || busy) return;
  if (view === 'race' && hasScore()) return showScore();
  if (finished() || ![...players.values()].some((p) => p.connected)) return toLobby();
  for (const p of players.values()) if (p.connected) p.ready = true;    // everyone still here goes on
  start();
}

// ---------- events ----------
let lastBump = 0;
const buzzed = new Map();                                              // phones feel only real knocks, at most two a second
function buzz(seat, power = 0) { const now = performance.now(); if (power < 0.25 || now - (buzzed.get(seat) ?? -1e9) < 500) return false; buzzed.set(seat, now); return true; }
const nameOf = (seat) => ({ seat, name: entrant(seat)?.name || `${seat + 1} 號` });
function drain(list) {
  for (const { seat, kind, data } of list.splice(0)) {
    const c = race.cars.find((x) => x.seat === seat), k = counters.get(seat);
    if (samePlayer(seat) && (kind !== 'bump' || buzz(seat, data?.power))) send({ t: 'fx', seat, kind, data });
    if (kind === 'bump') { const now = performance.now(); if (now - lastBump > 70) { lastBump = now; sfx.bump(data); } } else if (kind === 'itemUse') sfx[data.item]?.(); else sfx[kind]?.(data);
    if (!c) continue;
    const at = { x: c.x, y: c.y + 0.6, z: c.z, dir: c.heading, color: COLORS[seat], power: data?.power ?? 1, ground: stage.roadY(c), key: seat };
    if (kind === 'star') { k.stars++; stage.emit('star', at); }
    if (kind === 'bump') stage.emit('spark', at);
    if (kind === 'boost') stage.emit('boost', at);
    if (kind === 'lap' && data.lap === LAP_COUNT && c.place === 1) ui.feed(nameOf(seat), '進入最後一圈');
    if (kind === 'finish') { stage.emit('confetti', { ...at, y: 1.5, power: 1 }); ui.feed(nameOf(seat), `第 ${data.place} 名`); }
    if (kind === 'itemHit') {
      stage.emit('spark', at);
      if (data.by != null && data.by !== seat) {
        const h = counters.get(data.by); if (h) h.hits++;
        if (samePlayer(data.by)) send({ t: 'fx', seat: data.by, kind: 'itemScore', data: { item: data.item, to: seat, name: nameOf(seat).name } });
        ui.feed(nameOf(data.by), { icon: data.item }, '打中', nameOf(seat)); } else ui.feed(nameOf(seat), '中了自己的', { icon: data.item });
    }
  }
}
const heldBy = (seat) => items?.held?.[seat] || null;
function drawHud() {
  const rows = race.cars.map((c) => ({ seat: c.seat, place: c.place, connected: c.connected, finished: c.finished, tire: c.tire, pit: c.pit, item: heldBy(c.seat), wrong: c.wrong }));
  const lead = Math.max(...race.cars.map((c) => race.lapOf(c))), left = race.firstFinish === null || race.over ? null : Math.max(0, Math.ceil(sim.FINISH_WINDOW - (race.time - race.firstFinish)));
  ui.drawHud(rows, lead, left === null ? ui.time(race.time * 1000).slice(0, -1) : `剩 ${left} 秒`, left !== null);
  sendHud();
}
// Also sent in the countdown and while paused: a reloaded phone learns from it that it is in the race.
let hudAt = 0;
function sendHud() { hudAt = performance.now(); for (const c of race.cars) if (c.connected) send({ t: 'hud', seat: c.seat, data: { ...race.hud(c), item: heldBy(c.seat) } }); }

// ---------- loop ----------
let last = performance.now(), idle = 0;
function tick(dt) {
  if (phase === 'countdown') {
    countdown -= dt;
    const n = Math.ceil(countdown);
    if (n < shown && n > 0) { shown = n; ui.banner(String(n)); sfx.beep(); }
    if (countdown <= 0) { phase = 'racing'; ui.gridNote(null); acc = hudT = 0; send({ t: 'phase', phase, data: phaseChamp() }); ui.banner('出發', true); sfx.go(); drawHud(); }
  } else if (phase === 'racing') {
    if (DEV) keyboard();
    acc += dt;
    while (acc >= DT) { acc -= DT; race.step(); if (items) guard('items.step', () => items.step(DT)); }
    drain(race.events); if (items) drain(items.events);
    for (const c of race.cars) { const k = counters.get(c.seat); if (!c.connected && !c.finished) k.away += dt; if (c.pit !== k.pit) { if (c.pit === 'stop') sfx.pitStop(); k.pit = c.pit; } }
    hudT += dt; if (hudT > 0.2) { hudT = 0; drawHud(); }
    hum(Math.max(0, ...race.cars.map((c) => (c.connected ? Math.abs(c.vf) : 0))) / 17);
    if (race.over) { over += dt; if (over > 1.8) toResults(); }
  }
}
function loop(now) {
  requestAnimationFrame(loop);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (Math.abs(dt - 1 / 60) < 0.004) dt = 1 / 60;                       // even steps on a 60 Hz screen
  const still = paused || !$('help').hidden;
  if (!still) { clock += dt; if (race) guard('tick', () => tick(dt)); } else hum(0);
  if (race && (phase === 'countdown' || phase === 'racing') && now - hudAt > 1000) sendHud();
  const racing = document.body.dataset.screen === 'race' && race;
  const focus = racing ? race.cars.filter((c) => c.connected && !c.finished) : null;
  if (itemsView && items && race) guard('items view update', () => itemsView.update(items, clock));
  if (racing || ++idle % 3 === 0) stage.render(race, focus, racing ? dt : dt * 3, clock, still);   // behind the lobby 20 fps is plenty
  if (racing) for (const c of race.cars) ui.moveTag(c.seat, ...stage.project(c.x, c.y + 2.5, c.z), c.y < 1 && Math.hypot(c.x - BRIDGE.x, c.z - BRIDGE.z) < 4.5);
  if (phase === 'results' && view === 'race' && !busy && hasScore() && $('help').hidden && now - viewAt > 14000) showScore();
}

// ---------- network ----------
const worth = (w) => !!w && (w.coins > 0 || UPGRADES.some((k) => w.levels[k] > 0) || w.tire !== 'soft');
function onMessage(m) {
  if (m.t === 'welcome') {
    urls = Array.isArray(m.urls) ? m.urls : []; pickUrl = Math.max(0, Math.min(pickUrl, urls.length - 1)); drawUrl();
    // This page owns the phase. A reloaded page has no race any more; a restarted server is told what we are doing.
    if (m.phase !== phase) send({ t: 'phase', phase, data: phase === 'countdown' ? { seconds: Math.max(1, Math.ceil(countdown)), ...phaseChamp() } : phaseChamp() });
    else if (phase === 'lobby') setTimeout(lobbyData, 300);
    for (const p of players.values()) p.known = false;
    setTimeout(() => { for (const p of players.values()) if (p.dirty || (!p.known && worth(p.wallet))) { p.dirty = false; pushWallet(p); } }, 1200);
  } else if (m.t === 'roster') roster(m.players || []);
  else if (m.t === 'car') { const p = players.get(m.seat); if (p) { p.spec = cleanCar(m.car); p.hasCar = !!p.spec; p.specNo = (p.specNo || 0) + 1; refresh(); } } else if (m.t === 'input') { if (!(DEV && m.seat === devSeat()) && samePlayer(m.seat)) race?.setInput(m.seat, cleanInput(m.i)); } else if (m.t === 'left') { leave(m.seat); refresh(); } else if (m.t === 'wallet') {
    const p = players.get(m.seat); if (!p) return;
    p.known = true; if (!p.dirty) p.wallet = cleanWallet(m.data); refresh();
  } else if (m.t === 'act') act(m.seat, m);
}
function roster(list) {
  const seen = new Set();
  for (const r of list) {
    if (!Number.isInteger(r.seat) || r.seat < 0 || r.seat >= MAX_PLAYERS) continue;
    seen.add(r.seat);
    let p = players.get(r.seat);
    if (p && p.pid !== r.pid) { const local = p.local; leave(r.seat); p = null; if (local) { players.set(r.seat, { seat: r.seat, pid: r.pid }); p = players.get(r.seat); addLocal(); } }
    if (!p) { p = { seat: r.seat, pid: r.pid }; players.set(r.seat, p); giveBack(p); if (phase === 'lobby') sfx.join(); }
    Object.assign(p, { name: String(r.name), ready: !!r.ready, connected: !!r.connected, hasCar: !!r.hasCar });
  }
  for (const [seat, p] of players) if (!seen.has(seat) && !p.local) leave(seat);
  if (race) for (const c of race.cars) if (!players.get(c.seat)?.local) race.setConnected(c.seat, samePlayer(c.seat) && players.get(c.seat).connected);
  // A renamed or moved player keeps the score line. Newcomers join the score at their first race.
  if (champ.game && phase !== 'countdown') guard('championship names', () => { const known = new Set(champ.game.state().lines?.map((l) => l.pid ?? l.id)); for (const p of players.values()) if (known.has(p.pid)) champ.game.addPlayer(p.pid, { seat: p.seat, name: p.name }); });
  refresh();
}
// A restarted server starts with an empty roster. Wallets are kept here by player and given back if the server has none.
const purses = new Map();
function giveBack(p) {
  const old = purses.get(p.pid); if (!old) return;
  setTimeout(() => { if (players.get(p.seat) !== p || p.known) return; purses.delete(p.pid); p.wallet = old; pushWallet(p); refresh(); }, 800);
}
function leave(seat) { const p = players.get(seat); if (p?.pid && worth(p.wallet)) purses.set(p.pid, p.wallet); players.delete(seat); if (race && entrant(seat)?.pid === p?.pid) race.setConnected(seat, false); }
function act(seat, m) {
  const p = players.get(seat), a = cleanAct(m); if (!p || !a) return;
  if (a.kind === 'upgrade') buy(p, a.data.key);
  if (a.kind === 'tire') { walletOf(p).tire = a.data.type; pushWallet(p); refresh(); }
  if (phase !== 'racing' || !race || paused || !samePlayer(seat)) return;
  if (a.kind === 'pit' && race.fitTire?.(seat, a.data.type) !== false) sfx.pitWork();
  if (a.kind === 'item') guard('items.use', () => items?.use(seat));
}
function onStatus(s, info = {}) {
  online = s === 'open'; dead = !!info.final;
  if (online) $('net').hidden = true;
  if (s === 'closed') {
    $('net').hidden = false;
    $('net').textContent = !dead ? '和伺服器斷線，正在重新連線' : info.reason === 'replaced' ? '比賽畫面已在另一個視窗開啟。重新整理可以拿回來。' : '請在執行遊戲的 Mac 上開啟比賽畫面。';
  }
  refresh();
}

// ---------- keyboard ----------
const held = new Set();
const devSeat = () => [...players.values()].find((p) => p.local)?.seat ?? (race?.cars[0].seat ?? -1);
function addLocal() { for (let s = MAX_PLAYERS - 1; s >= 0; s--) if (!players.has(s)) return players.set(s, { seat: s, pid: 'local', name: '鍵盤', ready: true, connected: true, hasCar: false, local: true }); }
function keyboard() {
  const k = (...c) => c.some((x) => held.has(x));
  race.setInput(devSeat(), { steer: k('ArrowRight', 'KeyD') - k('ArrowLeft', 'KeyA'), throttle: k('ArrowUp', 'KeyW') - k('ArrowDown', 'KeyS'), boost: k('ShiftLeft', 'ShiftRight') });
}
// A button that asks for a second press.
function sure(b, ask, done) {
  const label = b.dataset.label ||= b.textContent, back = () => { delete b.dataset.sure; b.textContent = label; };
  clearTimeout(b.timer); b.timer = setTimeout(back, 2500);
  if (b.dataset.sure) { back(); done(); } else { b.dataset.sure = 1; b.textContent = ask; }
}
const actions = {
  help() { const h = $('help'); h.hidden = !h.hidden; if (!h.hidden) ui.buildHelp(RULES); document.activeElement?.blur(); },
  mute() { setMuted(!isMuted()); for (const e of document.querySelectorAll('[data-mute]')) e.textContent = isMuted() ? '聲音 關' : '聲音 開'; },
  reset: () => sure($('resetBtn'), '全部歸零？再按一次', resetWallets),
  lobby: () => phase === 'results' && toLobby(),
  quit: toLobby,
  resume() { paused = false; $('pause').hidden = true; },
  skip: () => closeCard?.(true),
};
document.addEventListener('click', (e) => { unlock(); const a = e.target.closest('[data-act]')?.dataset.act; if (a) actions[a](); if (e.detail) e.target.closest('button')?.blur(); });   // a clicked button must not swallow the next Space
$('startBtn').onclick = start; $('againBtn').onclick = again;
$('newChamp').onclick = () => sure($('newChamp'), '積分歸零？再按一次', resetChamp);
$('stakePick').onchange = () => { $('stake').value = $('stakePick').value; $('stakePick').selectedIndex = 0; $('stakePick').blur(); $('stake').onchange(); };
$('stake').onchange = () => {
  champ.stake = $('stake').value.trim().slice(0, 24) || STAKE; $('stake').value = champ.stake;
  if (champ.game?.configure) champ.game.configure({ stake: champ.stake }); else if (champ.game) newChamp({ ...champ.game.state(), stake: champ.stake });
  saveChamp(); lobbyData();
};
addEventListener('keydown', (e) => {
  unlock();
  if (e.target.tagName === 'INPUT') { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); return; }
  if (e.target.tagName === 'SELECT') return;   // Space and arrows open and move the list
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  held.add(e.code); if (e.repeat) return;
  const go = e.code === 'Space' || e.code === 'Enter';
  if (go && e.target.closest?.('button') && e.target.matches(':focus-visible')) return;   // a button reached with Tab acts on its own
  if (go || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'KeyH') return actions.help();
  if (e.code === 'KeyM') return actions.mute();
  if (e.code === 'Escape') { if (!$('help').hidden) return actions.help(); if (closeCard) return closeCard(false); if (phase === 'racing' || phase === 'countdown') { paused = !paused; $('pause').hidden = !paused; } return; }
  if (!$('help').hidden) return;
  if (e.code === 'KeyL') return actions.lobby();
  if (go) { if (closeCard) closeCard(true); else if (paused) actions.resume(); else if (phase === 'lobby') start(); else if (phase === 'results') again(); return; }
  if (DEV && phase === 'racing') { const t = { Digit1: 'soft', Digit2: 'hard', Digit3: 'offroad' }[e.code]; if (t) act(devSeat(), { kind: 'pit', data: { type: t } }); if (e.code === 'KeyE') act(devSeat(), { kind: 'item' }); }
});
addEventListener('keyup', (e) => { held.delete(e.code); if (e.code === 'Space' && e.target.closest?.('button') && !e.target.matches(':focus-visible')) e.preventDefault(); });
addEventListener('blur', () => held.clear());

if (MOCK) net = (await import('./mock.js')).mockConnect({ onMessage, onStatus, race: () => race, count: Number(q.get('bots') ?? 6) });
else net = (await import('/shared/net.js')).connect({ role: 'host', onMessage, onStatus });
if (DEV) addLocal();
if (DEV || MOCK) window.game = { get race() { return race; }, get items() { return items; }, get phase() { return phase; }, get counters() { return counters; }, players, stage, net, champ, start, again, toLobby, toResults, showScore };
setScreen('lobby'); drawUrl(); refresh(); requestAnimationFrame(loop);
document.body.dataset.boot = 'ok';
