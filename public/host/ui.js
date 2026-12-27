// DOM for the Mac screen: lobby, race HUD, results, rules. Reads plain data, reports clicks; no game logic.
// Names come from phones: textContent only.
import { STAKES, themeOf } from '/shared/stakes.js';
import { token } from '/shared/stake-art.js';
import { COLORS, MAX_PLAYERS, MAX_LEVEL, UPGRADES } from '/shared/protocol.js';

export const $ = (id) => document.getElementById(id);
export const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k !== null && k !== undefined) e.append(k); return e; };
const SVG = 'http://www.w3.org/2000/svg';
export function icon(id) { const s = document.createElementNS(SVG, 'svg'), u = document.createElementNS(SVG, 'use'); s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', `#i-${id}`); s.append(u); return s; }
const num = (seat) => el('span', 'num', String(seat + 1));
const colored = (e, seat) => { e.style.setProperty('--c', COLORS[seat]); return e; };
const set = (e, v) => { if (e.textContent !== v) e.textContent = v; };
export const TIRE = { soft: '軟胎', hard: '硬胎', offroad: '越野胎' };
export const UPG = { engine: '引擎', motor: '馬達', tires: '輪胎', battery: '電池' };
export const ITEM = { banana: '香蕉皮', band: '橡皮筋', glue: '膠水' };
export const time = (ms) => (ms === null || ms === undefined ? '未完成' : `${Math.floor(ms / 60000)}:${(ms % 60000 / 1000).toFixed(2).padStart(5, '0')}`);

function levels(w) {
  const bought = UPGRADES.filter((k) => w.levels[k] > 0);
  const e = el('div', 'lv', el('span', '', icon('coin'), String(w.coins)), bought.length ? null : el('span', '', '尚未升級'));
  for (const k of bought) { const s = el('span', '', `${UPG[k]}${w.levels[k]}`); s.title = `${UPG[k]}升級 ${w.levels[k]}／${MAX_LEVEL}`; e.append(s); }
  return e;
}

// ---------- lobby ----------
const seats = [];
export function buildSeats(onKick) {
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const cv = el('canvas'), name = el('div', 'name'), st = el('div', 'st'), lv = el('div'), kick = el('button', 'kick', '移除');
    kick.type = 'button'; kick.onclick = () => onKick(i);
    const li = colored(el('li', 'seat empty', num(i)), i);
    seats.push({ li, cv, name, st, lv, kick, sig: '' }); $('seats').append(li);
  }
}
export const seatCanvas = (i) => seats[i].cv;
export function drawSeats(players) {
  seats.forEach((s, i) => {
    const p = players.get(i), sig = p ? JSON.stringify([p.name, p.ready, p.connected, p.hasCar, p.wallet]) : '-';
    if (sig === s.sig) return;
    s.sig = sig;
    s.li.className = `seat${p ? '' : ' empty'}${p?.ready && p.connected ? ' ready' : ''}${p && !p.connected ? ' gone' : ''}`;
    if (!p) return s.li.replaceChildren(num(i), el('p', '', '掃 QR code 加入'));
    set(s.name, p.name); set(s.st, !p.connected ? '斷線了' : p.ready ? '準備好了' : p.hasCar ? '車做好了' : '正在做車');
    s.kick.setAttribute('aria-label', `移除 ${p.name}`);
    s.lv.replaceChildren(levels(p.wallet));
    s.li.replaceChildren(num(i), s.kick, s.cv, s.name, s.lv, s.st);
  });
}
export function drawUrls(urls, pick, onPick) {
  const u = urls[pick];
  $('qrBox').classList.toggle('none', !u);
  if (!u) { set($('url'), '請先連上 Wi-Fi'); return $('urls').replaceChildren(); }
  $('qr').src = `/qr.svg?text=${encodeURIComponent(u)}`;
  set($('url'), u.replace(/^https?:\/\//, '').replace(/\/$/, ''));
  $('url').classList.toggle('long', u.length > 34);
  $('urls').replaceChildren(...(urls.length > 1 ? urls.map((x, i) => { const b = el('button', '', `網路 ${i + 1}`); b.type = 'button'; b.title = x; b.setAttribute('aria-pressed', i === pick); b.onclick = () => onPick(i); return b; }) : []));
}
export function drawStart(ok, why) { $('startBtn').setAttribute('aria-disabled', !ok); set($('why'), why); }
export function drawChamp(c, onRaces) {
  $('champ').hidden = !c; if (!c) return;
  set($('champLbl'), c.started ? `積分賽　下一場是第 ${c.race}／${c.races} 場` : '積分賽');
  $('raceBtns').hidden = c.started; $('newChamp').hidden = !c.started;
  $('raceBtns').replaceChildren(...[1, 3, 5].map((n) => { const b = el('button', '', `${n} 場`); b.type = 'button'; b.setAttribute('aria-pressed', n === c.races); b.onclick = () => onRaces(n); return b; }));
  if (document.activeElement !== $('stake')) $('stake').value = c.stake;
  $('stakeArt').replaceChildren(token(themeOf(c.stake)?.key));
  if (!$('stakePick').length) $('stakePick').append(new Option('選聚會', ''), ...STAKES.map((s) => new Option(`${s.when}：${s.stake}`, s.stake)));
}

// ---------- race ----------
const chips = new Map(), tags = new Map();
export function buildRace(list, laps, raceNo) {
  chips.clear(); tags.clear(); $('board').replaceChildren(); $('tags').replaceChildren(); $('feed').replaceChildren();
  $('lapAll').textContent = laps; set($('raceNo'), raceNo);
  for (const p of list) {
    const place = el('span', 'place'), bar = el('i'), wear = el('span', 'wear', bar), tn = el('span'), it = el('span', 'it');
    const li = colored(el('li', 'chip', place, num(p.seat), el('span', 'nm', p.name), el('span', 'tw', tn, wear, it)), p.seat);
    chips.set(p.seat, { li, place, tn, wear, bar, it, item: 0 }); $('board').append(li);
    const note = el('em'), t = colored(el('div', 'tag', note, num(p.seat)), p.seat);
    tags.set(p.seat, { t, note }); $('tags').append(t);
  }
}
// rows: [{seat, place, connected, finished, tire, pit, item, wrong}], lap: the leader's
export function drawHud(rows, lap, clock, last) {
  set($('lapNow'), String(lap)); set($('clock'), clock); $('clock').classList.toggle('last', last);
  for (const r of rows) {
    const c = chips.get(r.seat); if (!c) continue;
    set(c.place, String(r.place)); c.li.style.transform = `translateX(calc((100% + var(--u) * .8) * ${r.place - 1}))`;
    c.li.classList.toggle('gone', !r.connected);
    set(c.tn, !r.connected ? '斷線了' : r.finished ? '到終點' : r.pit ? '換胎中' : TIRE[r.tire?.type] || '');
    c.wear.hidden = !r.tire || !!r.pit || r.finished || !r.connected;
    if (r.tire) { c.bar.style.transform = `scaleX(${Math.max(0.03, 1 - r.tire.wear)})`; c.wear.className = `wear${r.tire.wear > 0.7 ? ' low' : r.tire.wear > 0.4 ? ' mid' : ''}`; }
    const item = ITEM[r.item] ? r.item : null;
    if (item !== c.item) { c.item = item; c.it.replaceChildren(...(item ? [icon(item)] : [])); c.it.title = item ? ITEM[item] : ''; c.it.hidden = !item; }
    const g = tags.get(r.seat), n = !r.connected ? '斷線了' : r.finished ? `第 ${r.place} 名` : r.wrong ? '逆向' : r.pit === 'stop' ? '換胎中' : '';
    set(g.note, n); g.note.className = r.wrong ? 'warn' : ''; g.t.classList.toggle('gone', !r.connected);
  }
}
// The flag on the car already shows its number, so a tag appears only with a note or when the car is covered.
export function moveTag(seat, x, y, covered) { const g = tags.get(seat); if (!g) return; g.t.classList.toggle('quiet', !covered && !g.note.textContent); g.t.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`; }
export const tagNames = (list) => { for (const p of list) { const g = tags.get(p.seat); if (g) { set(g.note, p.name); g.note.className = ''; } } };
// Call-out. Parts are strings, players {seat, name} or {icon}.
// Parts: a string, {icon} or a player {seat, name}.
function fill(li, parts) {
  for (const p of parts) {
    if (typeof p === 'string') li.append(p);
    else if (p.icon) li.append(icon(p.icon));
    else li.append(colored(num(p.seat), p.seat), el('span', '', p.name));
  }
  return li;
}
export function gridNote(parts) { const g = $('grid'); g.hidden = !parts; g.replaceChildren(); if (parts) fill(g, parts); }
export function feed(...parts) {
  const li = fill(el('li'), parts);
  $('feed').append(li); while ($('feed').children.length > 3) $('feed').firstChild.remove();
  setTimeout(() => li.remove(), 2600);
}
let bt = 0;
export function banner(text, word = false) {
  clearTimeout(bt); const b = $('banner'); b.className = word ? 'word' : ''; b.replaceChildren(el('span', '', text)); void b.offsetWidth; b.classList.add('pop');
  bt = setTimeout(() => b.replaceChildren(), 1000);
}
export const clearBanner = () => { clearTimeout(bt); $('banner').replaceChildren(); };

// ---------- results ----------
let resRows = [];
// rows: [{seat, name, place, timeMs, coins, wallet}]
export function drawResults(title, rows, portrait) {
  $('resT').textContent = title;
  $('podium').replaceChildren(...rows.slice(0, 3).map((r) => { const cv = el('canvas'); portrait(r.seat, cv); return colored(el('li', `p${r.place}`, cv, el('div', 'name', r.name), el('div', 'blk', String(r.place))), r.seat); }));
  resRows = rows.map((r) => { const lv = levels(r.wallet); return { seat: r.seat, lv, li: colored(el('li', '', el('span', 'place', String(r.place)), num(r.seat), el('span', 'nm', r.name), el('span', 'tm', time(r.timeMs)), lv, el('span', 'co', r.coins ? `+${r.coins} 零件幣` : '')), r.seat) }; });
  $('table').replaceChildren(...resRows.map((r) => r.li));
}
export const drawWallets = (get) => { for (const r of resRows) { const w = get(r.seat); if (w) r.lv.replaceChildren(...levels(w).childNodes); } };

// ---------- instructions ----------
// Text with **strong** marks. Only for our own strings.
const rich = (s) => s.split('**').map((t, i) => (i % 2 ? el('b', '', t) : t));
export function buildRules(R, stake) {
  $('rulesList').replaceChildren(...[
    ['drive', '用**方向**轉彎，**油門**往前，**倒車**後退。'], ['flag', `跑 **${R.laps} 圈**，先到終點的人贏。`],
    ['star', '撿**星星**充電，按**加速**衝刺。'], ['tire', '輪胎會磨損。靠邊開進起跑線旁的**換胎區**換新胎。'],
    ...(R.items ? [['gift', '撞**禮物盒**拿道具，對付其他車。']] : []), ['back', '開出跑道會變慢。卡住會自動放回跑道。'],
  ].map(([i, t]) => el('li', '', icon(i), el('p', '', ...rich(t)))), ...(stake ? [el('li', 'stake', token(themeOf(stake)?.key), el('p', '', `賭注：${stake}`))] : []));
}
export function buildHelp(R) {
  const S = (i, h, t) => el('section', '', icon(i), el('h3', '', h), el('p', '', t));
  $('helpBody').replaceChildren(
    S('drive', '操控', '手機上左手拉方向，右手按油門或倒車。倒車也是煞車。加速是另一顆按鈕。'),
    S('flag', '比賽', `每場 ${R.laps} 圈，最多 6 台車。要照順序跑完整條跑道，抄近路不算。第一名到終點後，其他人還有 ${R.window} 秒。`),
    S('star', '星星與加速', '加速會用電。一顆星星補大約三分之一的電，平常也會慢慢充。每顆星星還能換 1 枚零件幣。'),
    S('tire', '輪胎與換胎區', '軟胎最快但磨得快，硬胎慢一點但耐用，越野胎開出跑道時比較不會變慢。甩尾、出跑道、加速都會讓輪胎磨得更快。'),
    ...(R.items ? [S('gift', '道具', '撞禮物盒拿一個道具。香蕉皮讓車打滑，橡皮筋往前彈，膠水把路黏住。被打中後有一小段時間不會再中。')] : []),
    S('coin', '零件幣與升級', '跑完拿 3 到 6 枚，名次越後面拿越多。比賽之間可以在手機上升級引擎、馬達、輪胎和電池。'),
    ...(R.champ ? [S('dish', '積分賽', '每場第一到第六名得 10、7、5、3、2、1 分。最快單圈、最多星星、道具命中最多、最快換胎各加 1 分。最後一場全部加倍。第一場的起跑位置用抽的，之後積分最高的排最後。總分最後一名要履行賭注，中途加入的人不算。')] : []),
    S('back', '出界與卡住', '開出跑道會變慢。離太遠、卡住或逆向太久，車子會自動放回跑道上。'),
  );
}
