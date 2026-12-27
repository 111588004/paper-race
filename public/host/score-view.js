// Championship screens for the Mac: standings between races, and the finale. Interface: DESIGN.md "Points and championship".
// mountStandings(el, { state, players }), mountFinale(el, { state, players, onAgain }) -> { destroy() }. `state` = champ.state().
// Optional: players[n].car (CarSpec, found by pid) puts the player's own drawing on the podium; onCue(kind) for sound:
//   standings 'count' 'move', finale 'third' 'second' 'first' 'plates' 'safe', then the key of the stake's theme ('dishes' without one).
// The stage is 1600 x 900 units (--u), scaled to `el`. In the finale a click or Space jumps to the end.
import { COLORS } from '../shared/protocol.js';
import { themeOf, targetOf } from '../shared/stakes.js';
import { INK, PAPER, s, art, p, line, dot, token, scene, floater } from '../shared/stake-art.js';
import { BONUSES, TIE_REASONS } from './score.js';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const h = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e; };

// ---- drawings
const ICONS = {
  lap: () => [dot(24, 27, 17, PAPER, { stroke: INK, 'stroke-width': 4 }), line('M24 27V16M24 27l7 5M19 4h10M24 4v6')],
  stars: () => [p('M24 4l6 13 14 2-10 10 3 14-13-7-13 7 3-14L4 19l14-2z', '#ffd24a', { stroke: INK, 'stroke-width': 4, 'stroke-linejoin': 'round' })],
  hits: () => [dot(24, 24, 19, '#e8452c', { stroke: INK, 'stroke-width': 4 }), dot(24, 24, 11, PAPER), dot(24, 24, 5, '#e8452c')],
  pit: () => [dot(24, 24, 20, INK), dot(24, 24, 12, PAPER), line('M24 16v16M16 24h16'), dot(24, 24, 4, INK)],
};
const icon = (key) => art('sv-icon', '0 0 48 48', ...ICONS[key]());

const flag = (color) => art('fi-flag', '0 0 60 90', line('M12 86L12 6', 6), p('M14 8L54 20L14 36z', color, { stroke: INK, 'stroke-width': 4, 'stroke-linejoin': 'round' }));
const crown = () => art('fi-crown', '0 0 120 80', p('M10 72L4 18L34 42L60 6L86 42L116 18L110 72z', '#ffd24a', { stroke: INK, 'stroke-width': 5, 'stroke-linejoin': 'round' }), dot(34, 57, 6, '#e8452c'), dot(60, 57, 6, '#2f7de1'), dot(86, 57, 6, '#1fa971'));
const arrow = (up) => { const c = up ? '#1a7d52' : '#c0432f'; return art('sv-tri', '0 0 40 40', p(up ? 'M20 5L36 33H4z' : 'M20 35L4 7H36z', c, { stroke: c, 'stroke-width': 4, 'stroke-linejoin': 'round' })); };
const bunting = () => art('fi-bunting', '0 0 1600 120', line('M0 12Q400 96 800 40T1600 22', 5, '#8a5a30'), ...Array.from({ length: 21 }, (_, n) => {
  const x = 30 + n * 77, v = (x % 800) / 800, [a, b, c] = x < 800 ? [12, 96, 40] : [40, -16, 22], y = a * (1 - v) ** 2 + 2 * b * v * (1 - v) + c * v * v;
  return p(`M${x - 24} ${y}h48l-24 46z`, COLORS[n % 6]);
}));

const wheel = (x, y, r) => [dot(x, y, r, INK), dot(x, y, r * 0.55, PAPER), dot(x, y, r * 0.18, INK)];
const picture = (img) => typeof img === 'string' && img.startsWith('data:image/');
function car(spec, color) {
  if (!picture(spec?.body?.img)) {
    const ink = { stroke: INK, 'stroke-width': 1.8, 'stroke-linejoin': 'round' };
    return art('sv-car', '-3 -17 106 66', line('M14 14L12 -13', 1.8), p('M12 -13L28 -9L13 -3z', color, ink), p('M3 38L2 20L17 15L30 2L62 3L73 17L95 21L97 38z', '#cf9d63', ink), p('M3 32L97 32L97 38L3 38z', '#b98249'),
      p('M24 16L33 6L46 6.5L46 17zM51 7L60 7.3L67 17L51 17z', PAPER, ink), ...wheel(22, 38, 10), ...wheel(78, 38, 10));
  }
  const H = 100 / (spec.body.aspect || 2), box = [0, 0, 100, H];
  const image = (href, cx, cy, w, t, rot = 0) => {
    const c = Math.abs(Math.cos(rot)), n = Math.abs(Math.sin(rot)), bw = (w * c + t * n) / 2, bh = (w * n + t * c) / 2;
    box[0] = Math.min(box[0], cx - bw); box[1] = Math.min(box[1], cy - bh); box[2] = Math.max(box[2], cx + bw); box[3] = Math.max(box[3], cy + bh);
    return href && s('image', { href, x: cx - w / 2, y: cy - t / 2, width: w, height: t, preserveAspectRatio: 'none', transform: `rotate(${rot * 180 / Math.PI} ${cx} ${cy})` });
  };
  const kids = [image(spec.body.img, 50, H / 2, 100, H)];
  for (const q of spec.parts || []) if (picture(q.img)) kids.push(image(q.img, q.x * 100, q.y * H, q.size * 100, q.size * 100 / (q.aspect || 1), q.rot || 0));
  for (const w of spec.wheels || []) { const d = w.size * 100, x = w.x * 100, y = w.y * H, i = image(picture(w.img) ? w.img : null, x, y, d, d); kids.push(...(i ? [i] : wheel(x, y, d / 2))); }
  return art('sv-car', `${box[0] - 2} ${box[1] - 2} ${box[2] - box[0] + 4} ${box[3] - box[1] + 4}`, ...kids);
}

// ---- shared pieces
let css;
const styles = () => (css ??= new Promise((done) => {
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = new URL('./score.css', import.meta.url).href;
  l.onload = l.onerror = done; setTimeout(done, 1500); document.head.append(l);
}));
function badge(seat) { const b = h('span', 'sv-badge', String(seat + 1)); b.style.setProperty('--pc', COLORS[seat] || INK); return b; }
const nameOf = (r) => h('b', `sv-name${Array.from(r.name).length > 8 ? ' long' : ''}`, r.name);
const headline = (stake) => { const e = h('p', 'sv-stake', stake), n = Array.from(stake).length; e.style.setProperty('--fit', n > 20 ? 0.72 : n > 12 ? 0.86 : 1); return e; };
const carsOf = (players) => new Map((Array.isArray(players) ? players : []).filter(Boolean).map((q) => [q.pid, q.car]));

// Root element, scale, and a timeline that can be skipped and is always cleaned up.
function stage(el, cls, start) {
  const root = h('section', `sv ${cls}`), jobs = [];
  let dead = false;
  root.classList.toggle('still', still());
  root.style.visibility = 'hidden';
  const fit = () => root.style.setProperty('--u', `${Math.min((root.clientWidth || innerWidth) / 1600, (root.clientHeight || innerHeight) / 900)}px`);
  const ro = new ResizeObserver(fit);
  const run = (job) => { if (job.done || dead) return; job.done = true; clearTimeout(job.id); job.fn(); };
  const api = {
    root, alive: () => !dead,
    at(ms, fn) { const job = { fn, done: false }; job.id = setTimeout(() => run(job), ms); jobs.push(job); },
    skip() { root.classList.add('skip'); jobs.forEach(run); },
    destroy() { dead = true; ro.disconnect(); jobs.forEach((j) => clearTimeout(j.id)); root.remove(); },
  };
  el.append(root); fit(); ro.observe(root);
  styles().then(() => { if (dead) return; fit(); root.style.visibility = ''; start(api); });
  return api;
}

// ---- standings
export function mountStandings(el, { state, players, onCue } = {}) {
  const rows = (state?.standings || []).slice(0, 8), cars = carsOf(players), theme = themeOf(state?.stake);
  const lead = theme?.win ? rows.find((r) => !r.late && r.points > 0) : null, marked = (r) => (theme?.win ? r === lead : r.last);
  const doubled = !!state?.history?.at(-1)?.double, legend = Object.keys(BONUSES).filter((k) => rows.some((r) => r.bonus.includes(k)));
  // Start from the order before this race, so that people see the places change.
  const start = [...rows].sort((a, b) => (a.before ?? 99) - (b.before ?? 99) || a.seat - b.seat);

  const list = h('ol', 'sv-rows'); list.style.setProperty('--n', Math.max(6, rows.length));
  const items = rows.map((r) => {
    const moved = r.before === null ? 0 : r.before - r.rank;
    const where = !state.race ? '' : r.missed ? '沒跑到' : r.place ? `第 ${r.place} 名` : '下場加入';
    const small = r.late ? `臨時加入，${theme?.late || '不算賭注'}` : !r.here ? '先離開了' : null;
    const total = h('span', 'sv-total', String(r.points - r.gained)), rank = h('span', 'sv-rank');
    const li = h('li', `sv-row${r.here ? '' : ' gone'}`, rank, badge(r.seat), h('span', 'sv-mini', car(cars.get(r.pid), COLORS[r.seat])), h('span', 'sv-who', nameOf(r), small && h('small', '', small)),
      h('span', 'sv-where', where), h('span', 'sv-tags', ...r.bonus.map(icon)), h('span', 'sv-gain', state.race ? `+${r.gained}` : ''),
      h('span', 'sv-move', moved ? arrow(moved > 0) : null, moved ? String(Math.abs(moved)) : null), total, marked(r) && !state.done && h('span', 'sv-last', token(theme?.key)));
    li.style.setProperty('--pc', COLORS[r.seat]);
    list.append(li);
    return { r, li, total, rank };
  });
  const place = (order) => order.forEach((r, n) => { const it = items.find((i) => i.r === r); it.li.style.setProperty('--i', n); it.rank.textContent = n + 1; });
  const totals = (k) => items.forEach(({ r, total }) => { total.textContent = Math.round(r.points - r.gained * (1 - k)); });
  place(start);

  const view = stage(el, 'st', (t) => {
    const settle = () => { totals(1); place(rows); t.root.classList.add('moved'); };
    if (still() || !state.race) { t.root.classList.add('shown'); settle(); return; }
    t.at(500, () => t.root.classList.add('shown'));
    t.at(1700, () => {
      onCue?.('count');
      const t0 = performance.now(), tick = () => { if (!t.alive()) return; const k = Math.min(1, (performance.now() - t0) / 1300); totals(1 - (1 - k) ** 2); if (k < 1) requestAnimationFrame(tick); };
      tick();
    });
    t.at(3300, () => { settle(); onCue?.('move'); });
  });
  view.root.append(h('div', 'sv-board', h('i', 'sv-tape'),
    h('header', 'sv-head', h('h2', '', state.done ? '最終積分' : '積分榜'), h('span', 'sv-count', state.race ? `跑完 ${state.race} 場，共 ${state.races} 場` : `共 ${state.races} 場`), (doubled || state.double) && h('strong', 'sv-double', doubled ? '這場積分加倍' : '下一場是最後一場，積分加倍')), list,
    h('footer', 'sv-foot',
      h('div', 'sv-legend', ...legend.map((k) => h('span', '', icon(k), BONUSES[k])), legend.length > 0 && h('em', '', `各 +${doubled ? 2 : 1}`)),
      !state.done && h('div', 'sv-next', rows.some(marked) && h('span', 'sv-key', token(theme?.key), theme?.now || '目前墊底'), !state.double && h('span', '', `還有 ${state.races - state.race} 場`)))));
  return { destroy: view.destroy };
}

// ---- finale
export function mountFinale(el, { state, players, onAgain, onCue } = {}) {
  const rows = state?.standings || [], cars = carsOf(players), theme = themeOf(state?.stake), win = !!theme?.win;
  const loser = targetOf(state), eligible = rows.filter((r) => !r.late), rest = rows.slice(3);
  const paint = (r) => car(cars.get(r.pid), COLORS[r.seat]);

  const steps = rows.slice(0, 3).map((r, n) => h('div', `fi-step s${n + 1}`,
    h('div', 'fi-top', n === 0 && crown(), paint(r), picture(cars.get(r.pid)?.body?.img) && flag(COLORS[r.seat])),
    h('div', 'fi-box', h('span', 'fi-num', String(n + 1)), h('span', 'fi-name', badge(r.seat), nameOf(r)), h('span', 'fi-pts', `${r.points} 分`))));
  const podium = h('div', 'fi-podium', steps[1], steps[0], steps[2]);
  const strip = rest.length > 0 && h('ol', 'fi-rest', ...rest.slice(0, 5).map((r) => h('li', '', h('span', 'fi-r', String(r.rank)),
    h('span', 'fi-rn', nameOf(r), h('small', '', badge(r.seat), `${r.points} 分${r.late && loser ? `，${theme?.late || '免賭注'}` : ''}`)))));

  // The reveal: a plate (or what fits the stake) for everyone in the bet, they leave one by one, the last one stays.
  // A prize goes to the winner, who is already on the podium: no countdown then.
  let card = null, plates = [];
  if (loser) {
    plates = win ? [] : [...eligible].sort((a, b) => a.seat - b.seat).slice(0, 8).map((r) => ({ r, e: h('span', 'fi-p', token(theme?.key), badge(r.seat)) }));
    // A tie decides who washes: say why, next to the names it is about. Late joiners are not part of the bet.
    const above = eligible[eligible.length - 2], why = !win && loser.tie && above.points === loser.points && rows.indexOf(above) === rows.indexOf(loser) - 1;
    card = h('div', `fi-card${theme ? '' : ' plain'}`, h('i', 'sv-tape'), headline(state.stake),
      h('div', 'fi-mid', h('div', 'fi-plates', ...plates.map((q) => q.e)),
        h('div', 'fi-who', h('div', 'fi-dish', token(theme?.key), paint(loser)), h('div', 'fi-loser', badge(loser.seat), nameOf(loser)),
          h('p', 'fi-thanks', theme ? theme.thanks[(loser.points + rows.length) % theme.thanks.length] : '願賭服輸，大家給一點掌聲。'),
          why && h('p', 'fi-why', '同分，但 ', badge(above.seat), ` ${TIE_REASONS[loser.tie]}`))), theme && scene(theme.key));
  }
  const nobody = !loser && h('p', 'fi-nobody', rows.length > 1 && theme ? theme.nobody : '這次賭注不算');
  const again = h('button', 'fi-again', '再比一次'); again.type = 'button'; again.onclick = (e) => { e.stopPropagation(); onAgain?.(); };
  const pieces = (cls, n, make) => h('div', cls, ...Array.from({ length: n }, (_, i) => { const e = h('i'); make(e, i, (k) => { const v = Math.sin((i + 1) * k * 12.9898) * 43758.5453; return v - Math.floor(v); }); return e; }));
  const confetti = pieces('fi-confetti', 70, (e, i, r) => { e.style.cssText = `left:${r(1) * 100}%;background:${COLORS[i % 6]};--d:${r(2) * 2.2}s;--t:${3 + r(3) * 2.4}s;--r:${r(4) * 720 - 360}deg;--x:${r(5) * 160 - 80}px`; });
  const bubbles = loser && theme && pieces(`fi-bubbles${theme.key === 'gift' ? ' fall' : ''}`, 18, (e, i, r) => { e.append(floater(theme.key, i)); e.style.cssText = `--z:${34 + r(1) * 74};left:${52 + r(2) * 44}%;--d:${r(3) * 6}s;--t:${6 + r(4) * 5}s;--x:${r(5) * 120 - 60}px`; });

  const view = stage(el, `fi${loser ? '' : ' solo'}`, (t) => {
    let ms = 900;
    const step = (gap, name, cue) => { t.at(ms, () => { t.root.classList.add(name); if (cue) onCue?.(cue); }); ms += gap; };
    if (steps[2]) step(1500, 'on3', 'third');
    if (steps[1]) step(1700, 'on2', 'second');
    step(3200, 'on1', 'first');
    if (loser) {
      step(1600, 'bet', 'plates');
      // Best first, so the wait ends on the last two; the last goodbyes take longer.
      const out = win ? [] : eligible.filter((r) => r !== loser);
      out.forEach((r, n) => { t.at(ms, () => { plates.find((q) => q.r === r)?.e.classList.add('safe'); onCue?.('safe'); }); ms += n >= out.length - 2 ? 1000 : 550; });
      step(900, 'told', theme?.key || 'dishes');
    }
    t.at(ms, () => { t.root.classList.add('end'); again.focus({ preventScroll: true }); });
  });
  const over = () => view.root.classList.contains('end');
  const keys = (e) => { if (e.code === 'Space' && !over()) { e.preventDefault(); e.stopPropagation(); view.skip(); } };
  view.root.addEventListener('click', () => { if (!over()) view.skip(); });
  addEventListener('keydown', keys, true);
  view.root.append(h('div', 'fi-wall'), h('div', 'fi-floor'), h('div', 'fi-stage', bunting(), h('div', 'fi-left', h('h2', 'fi-title', '積分賽冠軍'), podium, strip), card || nobody, again), confetti);
  if (bubbles) view.root.append(bubbles);
  return { destroy() { removeEventListener('keydown', keys, true); view.destroy(); } };
}
