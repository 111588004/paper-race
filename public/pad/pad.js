// Phone app: join, lobby, transmitter, results. See DESIGN.md for the protocol.
import { COLORS, LAPS, INPUT_HZ, MAX_PLAYERS, MAX_CAR_BYTES, NEUTRAL_INPUT, ITEMS, cleanCar, cleanWallet } from '/shared/protocol.js';
import { connect } from '/shared/net.js';
import { createControls } from './controls.js';
import { fitPad } from './fit.js';
import { mountPit, tireSvg, TIRE_TEXT } from './pit.js';
import { renderShop, icon } from './shop.js';
import { svg, setDigit, carSvg } from './art.js';

const $ = (id) => document.getElementById(id);
const app = $('app');

// Storage may be blocked or full: the game must still work, only without memory.
const box = (get) => ({
  get(k) { try { return get().getItem('rc.' + k); } catch { return null; } },
  set(k, v) { try { if (v == null) get().removeItem('rc.' + k); else get().setItem('rc.' + k, v); return true; } catch { return false; } },
});
const local = box(() => localStorage), session = box(() => sessionStorage);
const loadCar = () => { try { return cleanCar(JSON.parse(local.get('car'))); } catch { return null; } };

const s = {
  id: local.get('id') || session.get('id') || Math.random().toString(36).slice(2) + Date.now().toString(36),
  name: local.get('name') || '',
  car: loadCar(), carState: '', // '' | 'sending' | 'bad'
  net: null, status: 'closed', seat: null, pid: null, // pid: points are kept per person, not per seat
  phase: 'lobby', ready: false, serverHasCar: false,
  players: [], hostConnected: true, notice: null,
  racing: false, // this phone has a car in the current race
  hud: null, place: null, ranking: null, results: null, goAt: 0, went: false,
  guide: '', // '' | 'read' | 'try': the walkthrough
  wallet: cleanWallet(), shop: false, buying: '',
  pit: null, pitSent: false, pitPractice: false, item: null, itemBtn: null,
  brief: null, champ: null, champView: null, // the coming race; the standings after one
  garage: null, garageOpen: false, draft: null, turned: local.get('turned') !== '0', // the remote is held sideways unless the player asks for upright
};
local.set('id', s.id); session.set('id', s.id);

const color = () => COLORS[s.seat] || COLORS[0];
const isRace = () => s.phase === 'countdown' || s.phase === 'racing';
const send = (m) => s.net?.send(m);
const text = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
const show = (id, v) => { $(id).hidden = !v; };

// ---------- connection ----------
function join() {
  s.notice = null;
  s.net?.close();
  s.status = 'connecting';
  session.set('joined', '1');
  const net = connect({
    role: 'pad', id: s.id, name: s.name,
    onMessage: (m) => { if (!s.net || s.net === net) onMessage(m); },
    onStatus: (st, info) => queueMicrotask(() => { if (s.net === net) onStatus(st, info); }),
  });
  s.net = net;
  render();
}

let offlineSince = 0;
function onStatus(st, info = {}) {
  s.status = st;
  if (st !== 'open') {
    controls.reset();
    if (!offlineSince) { offlineSince = Date.now(); setTimeout(render, 750); }
    if (info.final && !s.notice && info.reason !== 'closed') setNotice(info.reason);
  }
  render();
}

function setNotice(kind) {
  s.notice = { replaced: 'replaced', full: 'full' }[kind] || 'kicked';
  controls.reset();
  session.set('joined', null);
  render();
}

function sendCar() {
  if (!s.car) return;
  s.carState = 'sending';
  send({ t: 'car', car: s.car });
}

function setPhase(phase, data, live) {
  const before = s.phase;
  if (data?.champ && typeof data.champ === 'object') s[Array.isArray(data.champ.standings) ? 'champ' : 'brief'] = data.champ;
  s.phase = phase;
  if (phase === 'countdown' && live) {
    s.racing = true;
    session.set('racing', '1');
    s.hud = null; s.place = null; s.results = null; s.went = false; hudSeen = 0;
    s.goAt = Date.now() + (Number(data?.seconds) || 3) * 1000;
    tickCountdown();
    if (s.guide) endGuide(); // a race never waits for the walkthrough
    s.shop = false;
    if (s.garageOpen) show('ask', true);
  } else if (phase === 'racing') {
    raceSince = Date.now();
    if (live && s.racing && before === 'countdown') go();
  } else if (phase === 'results') {
    if (Array.isArray(data?.ranking)) {
      s.results = data.ranking.filter((r) => Number.isInteger(r?.seat)).map((r) => ({ ...r, name: player(r.seat)?.name || `${r.seat + 1} 號` }));
    }
    endRace();
  } else if (phase === 'lobby') {
    s.ready = false;
    s.results = null; s.place = null; s.hud = null;
    endRace();
  }
  if (!isRace()) show('ask', false);
}
function endRace() { s.racing = false; session.set('racing', null); controls.reset(); }

let hudSeen = 0, raceSince = 0;
// Phones short of memory drop the page while the camera is open; garage.js leaves this mark until the photo is back.
let photoLost = !!session.get('photo');
session.set('photo', null);
function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      offlineSince = 0;
      s.status = 'open';
      s.seat = m.seat; s.pid = m.pid ?? null; s.ready = !!m.ready; s.serverHasCar = !!m.hasCar;
      // net.js says hello with the name it was created with, so a later rename has to be repeated.
      if (s.name && m.name !== s.name) send({ t: 'name', name: s.name });
      else if (!s.name) s.name = m.name || '';
      if (m.phase !== s.phase) setPhase(m.phase, null, false);
      if (isRace() && session.get('racing')) s.racing = true; // page was reloaded during the race
      raceSince = Date.now();
      if (!m.hasCar) sendCar(); else s.carState = '';
      document.documentElement.style.setProperty('--c', color());
      shades();
      if (!local.get('guided') && !session.get('guided') && !s.guide && !s.garageOpen) s.guide = 'read';
      if (photoLost) { photoLost = false; openGarage(); toast('手機剛才重開了頁面，照片沒留下來。先用相機拍好，再按「從相簿選」'); }
      break;
    case 'full': case 'replaced': return setNotice(m.t);
    case 'roster':
      s.players = Array.isArray(m.players) ? m.players : [];
      s.hostConnected = m.hostConnected !== false;
      if (PHASE_OK(m.phase) && m.phase !== s.phase) setPhase(m.phase, null, false);
      { const me = player(s.seat); if (me) { s.ready = !!me.ready; s.serverHasCar = !!me.hasCar; } }
      break;
    // The server may repeat the current phase to a phone that has just joined; only a change is an event.
    case 'phase': setPhase(m.phase, m.data, m.phase !== s.phase); break;
    case 'wallet': s.wallet = cleanWallet(m.data); s.buying = ''; break;
    case 'carOk': s.carState = ''; s.serverHasCar = true; break;
    case 'carBad': s.carState = 'bad'; toast('這台車送不出去，請重做一次'); break;
    case 'hud': return onHud(m.data);
    case 'fx': return onFx(m.kind, m.data || {});
    default: return;
  }
  render();
}
const PHASE_OK = (p) => ['lobby', 'countdown', 'racing', 'results'].includes(p);
const player = (seat) => s.players.find((p) => p.seat === seat);

// ---------- render ----------
function screen() {
  if (s.notice) return 'notice';
  if (s.seat == null) return 'join';
  if (isRace() && s.racing && !s.garageOpen) return 'drive';
  if (s.garageOpen) return 'garage';
  if (s.guide) return s.guide === 'try' ? 'practice' : 'guide';
  if (s.shop) return 'shop';
  if (s.phase === 'results') return 'results';
  return 'lobby';
}

function badge(el, seat, small) {
  if (el.dataset.seat === String(seat)) return;
  el.dataset.seat = seat;
  el.style.setProperty('--pc', COLORS[seat]);
  el.setAttribute('aria-label', `${seat + 1} 號`);
  setDigit(el, seat + 1);
}

function render() {
  const sc = screen(), prev = app.dataset.screen;
  app.dataset.screen = sc;
  $('garage').hidden = sc !== 'garage';
  if (sc !== prev) { document.activeElement?.blur?.(); layout(); }
  if (sc === 'join') renderJoin();
  if (sc === 'lobby') renderLobby();
  if (sc === 'drive') renderDrive();
  if (sc === 'practice') renderPractice();
  if (sc === 'shop') drawShop();
  if (sc === 'guide') text('guideSkip', local.get('guided') ? '關閉' : '跳過');
  if (sc !== 'results') dropChamp();
  for (const e of document.querySelectorAll('[data-coins]')) if (e.textContent !== String(s.wallet.coins)) e.textContent = s.wallet.coins;
  syncPit(sc);
  if (sc === 'results') renderResults();
  if (sc === 'notice') renderNotice();
  const live = !s.pit && (sc === 'practice' || sc === 'drive' && s.status === 'open' && s.hostConnected && !s.hud?.finished && !s.place && $('ask').hidden);
  controls.setEnabled(live);
  syncItem(sc, live);
}

function renderJoin() {
  const busy = !!s.net && !s.notice;
  $('joinBtn').disabled = busy;
  text('joinBtn', busy ? '連線中' : '拿遙控器');
  text('joinHint', busy && offlineSince && Date.now() - offlineSince > 2500 ? '連不上大螢幕，請確認手機和 Mac 用同一個 Wi-Fi' : '和 Mac 用同一個 Wi-Fi 就能玩');
}

const isOffline = () => s.status !== 'open' && offlineSince && Date.now() - offlineSince > 700;

// Race number and stake, as sent by the host with the phase.
function champText() {
  const c = s.brief;
  if (!c || !(c.races > 1 || c.stake) || !Number.isFinite(c.race)) return ['', ''];
  const n = Math.min(Math.max(1, c.race), c.races);
  return [`第 ${n} 場，共 ${c.races} 場` + (c.double ? '，積分加倍' : ''), c.stake ? `賭注：${c.stake}` : ''];
}

let carShown = null;
function renderLobby() {
  badge($('myBadge'), s.seat);
  text('myName', s.name);
  const late = isRace();
  const note = isOffline() ? '連線斷了，正在重新連線' : !s.hostConnected ? '大螢幕還沒打開，請看一下 Mac'
    : late ? '這場已經開跑，下一場就換你' : '';
  text('lobbyNotice', note);
  show('lobbyNotice', !!note);
  const [race, stake] = champText();
  show('lobbyChamp', !!race);
  text('champRace', race); text('champStake', stake);
  const key = s.car || (s.serverHasCar ? 'remote' : 'none') + s.seat;
  if (carShown !== key) {
    carShown = key;
    $('myCar').replaceChildren(carSvg(s.car, color()));
  }
  const has = !!s.car || s.serverHasCar;
  text('carState', s.carState === 'sending' ? '正在把車送到大螢幕' : s.carState === 'bad' ? '車子沒送成功，請再改一次'
    : s.car ? '' : s.serverHasCar ? '你做的車已經在大螢幕上' : '先借你一台紙箱車');
  text('garageTxt', s.garage ? '繼續做車' : has ? '改車' : '拍照做車');
  $('garageIcon').setAttribute('href', has || s.garage ? '#i-pen' : '#i-camera');
  $('who').replaceChildren(...Array.from({ length: MAX_PLAYERS }, (_, i) => {
    const p = player(i), li = document.createElement('li');
    const b = document.createElement('span'), n = document.createElement('b'), st = document.createElement('small');
    b.className = 'badge';
    badge(b, i);
    if (p) {
      n.textContent = p.name;
      st.textContent = !p.connected ? '斷線' : p.ready ? '準備好' : p.hasCar ? '有車了' : '還沒做車';
      li.classList.toggle('ok', p.ready && p.connected);
      li.classList.toggle('off', !p.connected);
      if (i === s.seat) { li.classList.add('mine'); st.textContent = '你，' + st.textContent; }
    } else { li.classList.add('empty'); n.textContent = '空位'; }
    const d = document.createElement('div');
    d.append(n, st);
    li.append(b, d);
    return li;
  }));
  const r = $('readyBtn');
  r.setAttribute('aria-pressed', s.ready);
  r.disabled = late || s.status !== 'open';
  text('readyTxt', late ? '等下一場' : s.ready ? '已準備，看大螢幕' : '準備好了');
}

function renderDrive() {
  badge($('driveBadge'), s.seat);
  text('driveName', s.name);
  const h = s.hud || {};
  setDigit($('hudPlace'), h.place || '-');
  const laps = h.laps || LAPS, lap = Math.min(laps, Math.max(1, h.lap || 1));
  text('hudLap', `第 ${lap} 圈，共 ${laps} 圈`);
  const L = $('hudLaps'), key = `${lap}/${laps}`;
  if (L.dataset.k !== key) {
    L.dataset.k = key;
    L.replaceChildren(...Array.from({ length: Math.min(laps, 9) }, (_, i) => { const d = document.createElement('i'); if (i < lap) d.className = 'on'; return d; }));
  }
  renderEnergy(h.energy);
  const ty = h.tire && TIRE_TEXT[h.tire.type] ? h.tire : { type: s.wallet.tire, wear: 0 };
  const wear = Math.min(1, Math.max(0, Number(ty.wear) || 0)), low = wear >= 0.7, ic = $('hudTyreIc');
  if (ic.dataset.k !== ty.type) { ic.dataset.k = ty.type; ic.replaceChildren(tireSvg(ty.type)); }
  text('hudTyreTxt', low ? '該換胎了' : TIRE_TEXT[ty.type].name);
  $('hudTyre').classList.toggle('low', low);
  $('hudTread').style.width = Math.round((1 - wear) * 100) + '%';
  // Exactly one full cover at a time, most urgent first.
  const c = $('cover');
  let kind = '';
  if (isOffline()) kind = 'offline';
  else if (!s.hostConnected) kind = 'host';
  else if (s.place || h.finished) kind = 'finish';
  else if (s.phase === 'countdown') kind = 'count';
  c.hidden = !kind;
  c.className = 'cover ' + kind;
  if (kind === 'offline') cover(null, '重新連線中', '別關掉，車子的位子會留著');
  if (kind === 'host') cover(null, '大螢幕斷線了', '等 Mac 的比賽畫面回來就能繼續');
  if (kind === 'finish') cover(s.place || h.place, '到終點了！', `第 ${s.place || h.place || '?'} 名，等其他人跑完`);
  if (kind === 'count') cover(Math.max(1, Math.ceil((s.goAt - Date.now()) / 1000)), '手指放上來', s.goAt ? champText()[0] || '左手方向，右手油門' : '馬上開始', champText()[1]);
}
function cover(num, title, body, more = '') {
  text('coverMore', more);
  const n = $('coverNum');
  n.hidden = num == null;
  if (num != null) setDigit(n, num);
  text('coverTitle', title);
  text('coverText', body);
}

let countTimer = 0;
function tickCountdown() {
  clearTimeout(countTimer);
  if (s.phase !== 'countdown') return;
  render();
  vibrate(35);
  const left = s.goAt - Date.now();
  if (left > 1000) countTimer = setTimeout(tickCountdown, ((left - 1) % 1000) + 5);
}
function go() { if (!s.went) { s.went = true; banner('出發！', 900); vibrate([120]); } }

const RING = Array.from({ length: 10 }, (_, i) => {
  const a = (-90 + i * 36 + 4) * Math.PI / 180, b = (-90 + i * 36 + 32) * Math.PI / 180, r = 53;
  return svg('path', { d: `M${60 + r * Math.cos(a)} ${60 + r * Math.sin(a)}A${r} ${r} 0 0 1 ${60 + r * Math.cos(b)} ${60 + r * Math.sin(b)}` });
});
function renderEnergy(e) { // undefined until the first hud
  const flat = e < 0.05;
  const n = e > 0 ? Math.max(1, Math.round(e * 10)) : 0;
  RING.forEach((p, i) => p.setAttribute('class', i < n ? 'on' : ''));
  $('boost').classList.toggle('empty', flat);
  text('boostTxt', flat ? '沒電' : '加速');
}

const time = (ms) => { const t = ms / 1000, m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(2).padStart(5, '0')}`; };
function renderResults() {
  const list = [...(s.results || [])].sort((a, b) => a.place - b.place), me = list.find((r) => r.seat === s.seat);
  show('resPre', !!me); show('resPost', !!me);
  $('resNum').hidden = !me;
  if (me) setDigit($('resNum'), me.place);
  text('resLine', !me ? '這場比完了，下一場一起跑' : Number.isFinite(me.timeMs) ? `你花了 ${time(me.timeMs)}` : '時間到了，下次再衝快一點');
  drawChamp();
  $('resList').replaceChildren(...list.map((r) => {
    const li = document.createElement('li'), n = document.createElement('span'), b = document.createElement('span'), w = document.createElement('b'), t = document.createElement('span');
    n.className = 'pos'; n.textContent = r.place;
    b.className = 'badge'; badge(b, r.seat);
    w.textContent = r.name;
    t.className = 'time'; t.textContent = Number.isFinite(r.timeMs) ? time(r.timeMs) : '沒跑完';
    if (r.seat === s.seat) li.className = 'mine';
    li.append(n, b, w, t);
    return li;
  }));
  const has = s.car || s.serverHasCar || s.garage;
  text('resGarageTxt', s.garage ? '繼續做車' : has ? '改車' : '拍照做車');
  $('resGarageIcon').setAttribute('href', has ? '#i-pen' : '#i-camera');
}

const NOTICES = {
  full: ['六台車都滿了', '等有人離開，再按一次就能加入。', '再試一次'],
  replaced: ['遙控器在別的地方打開了', '同一台車一次只能用一個畫面遙控。', '改用這個畫面'],
  kicked: ['你被請下車了', '想再玩的話，可以重新加入。', '重新加入'],
};
function renderNotice() {
  const [a, b, c] = NOTICES[s.notice];
  text('noTitle', a); text('noText', b); text('noBtn', c);
}

function shades() {
  const n = parseInt(color().slice(1), 16);
  const mix = (t, k) => `rgb(${[16, 8, 0].map((b) => Math.round(((n >> b) & 255) * (1 - k) + t * k)).join(',')})`;
  document.documentElement.style.setProperty('--c-dark', mix(20, 0.38));
  document.documentElement.style.setProperty('--c-lite', mix(255, 0.3));
}

// ---------- drive ----------
const controls = createControls({
  surface: $('surface'), steerWell: $('steerWell'), gasWell: $('gasWell'), boost: $('boost'),
  isTurned: () => app.classList.contains('turned'),
  onInput(v) {
    $('steerKnob').style.setProperty('--v', v.steer);
    $('gasKnob').style.setProperty('--v', -v.throttle);
    $('steerWell').classList.toggle('live', !!v.steer);
    $('gasWell').dataset.dir = Math.sign(v.throttle);
    $('boost').classList.toggle('down', v.boost);
    if (app.dataset.screen === 'practice') practise(v); else pushInput();
  },
});

let lastSent = 0, pushTimer = 0, moving = false;
function pushInput() {
  const v = controls.value, neutral = !v.steer && !v.throttle && !v.boost;
  const wait = 1000 / INPUT_HZ - (performance.now() - lastSent);
  clearTimeout(pushTimer);
  if (neutral || wait <= 0) sendInput(); // letting go never waits
  else pushTimer = setTimeout(sendInput, wait);
}
function sendInput() {
  if (s.seat == null || s.status !== 'open') return;
  // Off the drive screen only one thing may go out: the neutral that ends a drive.
  const driving = app.dataset.screen === 'drive';
  if (!driving && !moving) return;
  const i = driving ? controls.value : NEUTRAL_INPUT;
  moving = !!(i.steer || i.throttle || i.boost);
  lastSent = performance.now();
  send({ t: 'input', i });
}
setInterval(() => {
  if (app.dataset.screen === 'drive' && performance.now() - lastSent > 180) sendInput();
}, 100);

function onHud(d) {
  if (!d || typeof d !== 'object') return;
  hudSeen = Date.now();
  const was = s.racing, pit = s.hud?.pit || null;
  s.hud = d;
  if (d.pit === 'enter' && pit !== 'enter') banner('進換胎區了', 1500);
  if (d.pit === 'exit' && pit === 'stop') banner(s.pitSent ? '換好了，出發！' : '自動裝好了，出發！', 1300);
  if (isRace() && !was) { s.racing = true; session.set('racing', '1'); }
  if (d.finished && d.place && !s.place) s.place = d.place;
  render();
}
// The host sends hud about five times a second to everyone who is racing. Silence means this seat has no car in this race.
setInterval(() => {
  if (s.phase === 'racing' && s.racing && s.status === 'open' && s.hostConnected && !hudSeen && Date.now() - raceSince > 4000) {
    s.racing = false; session.set('racing', null); render();
  }
  if (['join', 'lobby', 'shop'].includes(app.dataset.screen) && s.net && offlineSince) render();
}, 1000);

// ---------- feedback ----------
const vibrate = (p) => { try { navigator.vibrate?.(p); } catch { /* not allowed */ } };
let bannerTimer = 0;
function banner(t, ms = 1200, good = false) {
  const b = $('banner');
  b.classList.toggle('good', good);
  b.textContent = t;
  b.classList.remove('in'); void b.offsetWidth; b.classList.add('in');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { b.classList.remove('in'); b.textContent = ''; }, ms);
}
function pop(cls, ms, vars = {}) {
  const e = document.createElement('i');
  e.className = cls;
  for (const k in vars) e.style.setProperty(k, vars[k]);
  $('fxLayer').append(e);
  setTimeout(() => e.remove(), ms);
}
function replay(el, cls, ms) {
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  clearTimeout(el['_' + cls]);
  el['_' + cls] = setTimeout(() => el.classList.remove(cls), ms);
}
function onFx(kind, d) {
  if (app.dataset.screen !== 'drive') return;
  if (kind === 'bump') {
    const p = Math.min(1, Math.max(0.15, Number(d.power) || 0.5));
    vibrate(Math.round(30 + p * 110));
    $('shell').style.setProperty('--p', p);
    replay($('shell'), 'bump', 380);
    pop('hit', 400, { '--p': p });
  } else if (kind === 'star') {
    vibrate([20, 40, 20]);
    replay($('boost'), 'gain', 700);
    banner('撿到星星，加電！', 900);
  } else if (kind === 'boost') {
    vibrate([15, 20, 15, 20, 60]);
    replay($('boost'), 'fire', 600);
    pop('whoosh', 520);
  } else if (kind === 'lap') {
    vibrate([60, 60, 60]);
    const laps = s.hud?.laps || LAPS, n = Number(d.lap) || 0;
    banner(n >= laps ? '最後一圈！' : n ? `第 ${n} 圈` : '過線！', 1400);
  } else if (kind === 'finish') {
    s.place = Number(d.place) || s.hud?.place || null;
    vibrate([100, 60, 100, 60, 250]);
    render();
  } else if (kind === 'tireLow') {
    vibrate([140, 80, 140]);
    banner('該換胎了', 2200);
  } else if (kind === 'pitDone') {
    vibrate([40, 40, 120]);
  } else if (kind === 'coin') {
    vibrate(25);
    pop('coinUp', 800);
  } else if (kind === 'itemGet') {
    vibrate([20, 30, 50]);
    replay($('itemSlot'), 'gain', 700);
    if (ITEM_TEXT[d.item]) banner(`拿到${ITEM_TEXT[d.item][0]}`, 1000);
  } else if (kind === 'itemUse') {
    vibrate(45);
    replay($('itemSlot'), 'used', 400);
  } else if (kind === 'itemScore') {
    vibrate([25, 35, 25, 35, 25, 35, 70]); // a light rattle; being hit is one long thud
    const who = String(d.name || player(d.to)?.name || (Number.isInteger(d.to) ? `${d.to + 1} 號` : '')).trim();
    banner(`打中${/^[!-~]/.test(who) ? ' ' : ''}${who}！`, 1300, true);
  } else if (kind === 'itemHit') {
    vibrate([160, 50, 90]);
    $('shell').style.setProperty('--p', 1);
    replay($('shell'), 'bump', 380);
    pop('hit', 400, { '--p': 0.8 });
    const by = Number.isInteger(d.by) && d.by !== s.seat ? ` ${d.by + 1} 號的` : '';
    if (ITEM_TEXT[d.item]) banner(ITEM_TEXT[d.item][1] + by + ITEM_TEXT[d.item][0], 1400);
  } else if (kind === 'respawn') {
    vibrate(80);
    banner('放回賽道上', 1100);
  }
}

// ---------- items ----------
const ITEM_TEXT = { banana: ['香蕉皮', '踩到'], band: ['橡皮筋', '中了'], glue: ['膠水', '黏到'] };
// The button is another module; the pad works without it.
import('./items.js').then(({ mountItemButton }) => {
  s.itemBtn = mountItemButton($('itemSlot'), {
    onUse() {
      if (app.dataset.screen === 'practice') { did.add('item'); vibrate(45); renderPractice(); render(); } else if (app.dataset.screen === 'drive' && s.phase === 'racing') act('item', {});
    },
  });
  show('itemSlot', true);
  itemState = '';
  render();
}).catch((err) => console.warn('No item button:', err.message));
let itemState = '';
function syncItem(sc, live) {
  if (!s.itemBtn) return;
  const item = sc === 'practice' ? (did.has('item') ? null : ITEMS[0]) : sc === 'drive' && ITEMS.includes(s.hud?.item) ? s.hud.item : null;
  const on = live && (sc === 'practice' || (s.phase === 'racing' && !s.hud?.pit));
  if (itemState === `${item} ${on}`) return;
  itemState = `${item} ${on}`;
  s.itemBtn.set(item);
  s.itemBtn.enable(on);
}

// ---------- championship ----------
let champLoading = false;
function drawChamp() {
  const el = $('resChamp'), c = s.champ;
  if (!Array.isArray(c?.standings)) return dropChamp();
  if (s.champView) { if (s.champView.data !== c) { s.champView.data = c; s.champView.update(c); } return; }
  if (champLoading) return;
  champLoading = true;
  import('./score.js').then(({ mountPadScore }) => {
    if (app.dataset.screen !== 'results' || s.champView) return;
    el.hidden = false;
    el.closest('.results').classList.add('scored');
    s.champView = mountPadScore(el, { seat: s.seat, pid: s.pid, champ: s.champ });
    s.champView.data = s.champ;
  }).catch((err) => { console.warn('No points view:', err.message); el.hidden = true; }).finally(() => { champLoading = false; });
}
function dropChamp() {
  if (s.champView) { try { s.champView.destroy(); } catch (err) { console.error(err); } }
  s.champView = null;
  $('resChamp').replaceChildren();
  show('resChamp', false);
  $('resChamp').closest('.results').classList.remove('scored');
}

// ---------- tyre change ----------
function syncPit(sc) {
  const race = sc === 'drive' && s.phase === 'racing' && s.hud?.pit === 'stop' && !s.hud.finished;
  const want = race || (sc === 'practice' && s.pitPractice);
  if (want && !s.pit) {
    controls.setEnabled(false);
    s.pitSent = false;
    s.pit = mountPit($('pit'), {
      type: (race && TIRE_TEXT[s.hud.tire?.type]) ? s.hud.tire.type : s.wallet.tire,
      hub: s.car?.wheels[0]?.img || null, seconds: race ? 8 : 0, local: controls.local,
      onStep: () => vibrate(35),
      onDone(type) {
        if (race) { s.pitSent = true; act('pit', { type }); return; }
        did.add('pit');
        setTimeout(() => { if (s.pitPractice) { s.pitPractice = false; render(); } }, 700);
      },
      onSkip: race ? null : () => { endGuide(); render(); },
    });
  } else if (!want && s.pit) {
    s.pit.destroy();
    s.pit = null;
    controls.settle();
  }
}

// ---------- upgrades ----------
function act(kind, data) { send({ t: 'act', kind, data }); }
function openShop() { s.shop = true; render(); }
function drawShop() {
  const closed = s.status !== 'open' || !s.hostConnected || isRace();
  text('shopNote', isRace() ? '比賽中先看看，跑完再買' : closed ? '等大螢幕連上才能買' : '跑完比賽和撿星星都能拿零件幣。不升級也能玩。');
  renderShop($('shopList'), $('shopTyres'), {
    wallet: s.wallet, closed, buying: s.buying,
    onBuy(k) {
      s.buying = k; act('upgrade', { key: k }); vibrate(30); render();
      setTimeout(() => { if (s.buying === k) { s.buying = ''; render(); } }, 2000); // no answer: let them try again
    },
    onTire(t) { s.wallet = { ...s.wallet, tire: t }; act('tire', { type: t }); vibrate(20); render(); },
  });
}

// ---------- walkthrough ----------
// Practice uses the real controls and stays on this phone.
const LESSONS = [
  { k: '方向', el: 'steerWell', say: '左手按住，往左再往右', need: ['left', 'right'] },
  { k: '油門', el: 'gasWell', say: '右手往上推，車子前進', need: ['gas'] },
  { k: '倒車', el: 'gasWell', say: '右手往下拉，車子後退', need: ['back'] },
  { k: '加速', el: 'boost', say: '右手拇指滑到加速鈕', need: ['boost'] },
  { k: '道具', el: 'itemSlot', say: '點一下，把道具用掉', need: ['item'] },
  { k: '換胎', say: '手放開，來換輪胎', need: ['pit'] },
];
let did = new Set(), lessonNow = -1;
const learned = (l) => l.need.every((n) => did.has(n));
const openGuide = () => { s.guide = 'read'; render(); };
function endGuide() {
  s.guide = ''; s.pitPractice = false;
  if (!local.set('guided', '1')) session.set('guided', '1');
}
function practise(v) {
  if (v.steer < -0.6) did.add('left');
  if (v.steer > 0.6) did.add('right');
  if (v.throttle > 0.6 && !v.boost) did.add('gas');
  if (v.throttle < -0.6) did.add('back');
  if (v.boost) did.add('boost');
  renderPractice();
}
function renderPractice() {
  badge($('driveBadge'), s.seat);
  text('driveName', s.name);
  renderEnergy(1);
  show('cover', false);
  const list = LESSONS.filter((l) => l.k !== '道具' || s.itemBtn), count = list.filter(learned).length, next = list.find((l) => !learned(l));
  if (count === lessonNow) return;
  if (lessonNow >= 0 && count > lessonNow) { vibrate(40); replay($('lesson'), 'yes', 400); }
  lessonNow = count;
  for (const l of LESSONS) if (l.el) $(l.el).classList.remove('focus');
  if (next?.el) $(next.el).classList.add('focus');
  if (next?.k === '換胎') setTimeout(() => { if (s.guide === 'try' && !did.has('pit')) { s.pitPractice = true; render(); } }, 900);
  text('lessonText', next ? next.say : '都會了，可以上場！');
  text('lessonBtn', next ? '跳過' : '完成');
  $('lessonBtn').classList.toggle('done', !next);
  $('lessonList').replaceChildren(...list.map((l) => {
    const li = document.createElement('li'), box = document.createElement('i');
    li.className = learned(l) ? 'on' : l === next ? 'next' : '';
    li.setAttribute('aria-label', l.k + (learned(l) ? '，完成' : ''));
    if (learned(l)) box.append(icon('#i-check'));
    li.append(box, l.k);
    return li;
  }));
}

// ---------- garage ----------
async function openGarage() {
  if (s.ready) { s.ready = false; send({ t: 'ready', ready: false }); }
  s.garageOpen = true;
  if (!s.garage) {
    s.garage = { destroy() {} };
    render();
    try {
      const { mountGarage } = await import('/garage/garage.js');
      s.garage = mountGarage($('garage'), {
        color: color(), seat: s.seat, initial: s.draft || s.car,
        onDone(car, draft) {
          const ok = cleanCar(car);
          if (!ok) return toast('車子還沒做好，請再試一次');
          if (JSON.stringify({ t: 'car', car: ok }).length > MAX_CAR_BYTES) return toast('車子的圖太大了，請少放幾個零件');
          s.car = ok; s.draft = draft || null;
          local.set('car', null); // free the room first
          local.set('car', JSON.stringify(ok));
          closeGarage();
          sendCar();
          render();
        },
        onCancel: closeGarage,
      }) || s.garage;
    } catch (err) {
      console.error(err);
      closeGarage();
      toast('做車工具打不開，請重新整理頁面');
    }
  }
  render();
}
function closeGarage() {
  s.garageOpen = false;
  const g = s.garage;
  s.garage = null;
  show('ask', false);
  // Leave the garage's own event handler before taking its DOM away.
  setTimeout(() => { if (s.garage) return; try { g?.destroy(); } catch (err) { console.error(err); } $('garage').replaceChildren(); });
  render();
}

// ---------- layout ----------
function layout() {
  const w = app.clientWidth, h = app.clientHeight, { portrait, turned, wide, short } = fitPad(w, h, app.dataset.screen, s.turned);
  app.classList.toggle('turned', turned);
  app.classList.toggle('wide', wide);
  app.classList.toggle('short', short);
  app.style.setProperty('--w', (turned ? h : w) + 'px');
  app.style.setProperty('--h', (turned ? w : h) + 'px');
  $('turnBtn').hidden = !portrait;
  text('turnTxt', turned ? '直著拿' : '橫著拿');
  $('turnBtn').setAttribute('aria-label', turned ? '把遙控器轉成直的' : '把遙控器轉成橫的');
  controls.reset();
  s.pit?.place();
}
new ResizeObserver(layout).observe(app); // also when browser bars slide in or out, which may not fire 'resize'

let toastTimer = 0;
function toast(t) {
  text('toast', t); show('toast', true);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => show('toast', false), 3200);
}

// ---------- wiring ----------
$('joinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  s.name = $('nameIn').value.trim();
  local.set('name', s.name);
  $('nameIn').blur();
  join();
});
$('nameBtn').onclick = () => {
  const n = prompt('你的名字', s.name)?.trim().slice(0, 10);
  if (!n || n === s.name) return;
  s.name = n; local.set('name', n); send({ t: 'name', name: n }); render();
};
$('readyBtn').onclick = () => { s.ready = !s.ready; if (s.ready) fullScreen(); send({ t: 'ready', ready: s.ready }); vibrate(20); render(); };
$('garageBtn').onclick = openGarage;
$('resGarage').onclick = openGarage;
$('shopBtn').onclick = $('resShop').onclick = openShop;
$('shopClose').onclick = () => { s.shop = false; render(); };
$('helpBtn').onclick = $('resHelp').onclick = openGuide;
$('guideSkip').onclick = $('lessonBtn').onclick = () => { endGuide(); for (const l of LESSONS) if (l.el) $(l.el).classList.remove('focus'); render(); };
$('guideTry').onclick = () => { did = new Set(); lessonNow = -1; s.guide = 'try'; render(); };
text('guideLaps', `${LAPS} 圈`);
$('askStay').onclick = () => { show('ask', false); render(); };
$('askGo').onclick = () => { show('ask', false); s.garageOpen = false; render(); };
$('turnBtn').onclick = () => { s.turned = !s.turned; local.set('turned', s.turned ? '1' : '0'); layout(); };
$('noBtn').onclick = join;
// Hides the browser bars before a race. Not on iPhone: Safari there has no full screen for pages.
function fullScreen() {
  if (document.fullscreenEnabled && !document.fullscreenElement && matchMedia('(pointer: coarse)').matches) document.documentElement.requestFullscreen().catch(() => {});
}
if (document.fullscreenEnabled) {
  show('fullBtn', true);
  $('fullBtn').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
}
$('ring').append(...RING);
$('nameIn').value = s.name;
for (const t of ['gesturestart', 'contextmenu', 'dblclick', 'dragstart']) document.addEventListener(t, (e) => e.preventDefault());
shades();
layout();
if (session.get('joined')) join(); else render();
