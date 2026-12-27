// Championship block on the phone. mountPadScore(el, { pid, seat, champ }) -> { update(champ), destroy() }. Finds itself by pid; seat only gives the colour.
// champ = state() with standings (results phase), or the short { race, races, double, stake } (lobby, countdown). Anything else shows nothing.
// At the very end the result waits behind a cover, so that phones do not give away the reveal on the Mac: tap to look, or it opens by itself.
import { COLORS } from '../shared/protocol.js';
import { themeOf, targetOf } from '../shared/stakes.js';
import { token } from '../shared/stake-art.js';

export const COVER_MS = 22000;
const NS = 'http://www.w3.org/2000/svg';
const h = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e; };
const s = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
const num = (v) => (Number.isFinite(v) ? v : 0);
const str = (v, d = '') => (typeof v === 'string' && v ? v : d);
const picture = (t) => { if (t.key === 'dishes') return plates(); const e = token(t.key); e.setAttribute('class', 'ps-plates ps-token'); return e; };
const BONUS = { lap: '最快單圈', stars: '最多星星', hits: '道具命中最多', pit: '最快換胎' };

const bubble = (x, y, r) => s('g', { transform: `translate(${x} ${y})` }, s('circle', { r, fill: '#cdeaf2', stroke: '#fff', 'stroke-width': r * 0.2 }), s('path', { d: `M${-r * 0.5} ${-r * 0.1}a${r * 0.5} ${r * 0.5} 0 0 1 ${r * 0.4} ${-r * 0.4}`, fill: 'none', stroke: '#fff', 'stroke-width': r * 0.22, 'stroke-linecap': 'round' }));
function plates() {
  const one = (y, a) => s('g', { transform: `translate(100 ${y}) rotate(${a})` }, s('path', { d: 'M-62 0C-44 22 44 22 62 0z', fill: '#b9cfd6' }), s('path', { d: 'M-62 -5C-44 14 44 14 62 -5z', fill: '#fff' }), s('path', { d: 'M-36 3C-18 7 18 7 36 3', fill: 'none', stroke: '#e8452c', 'stroke-width': 3, 'stroke-linecap': 'round' }));
  return s('svg', { viewBox: '0 22 200 90', class: 'ps-plates', 'aria-hidden': 'true' }, one(84, 0), one(68, -2), one(52, 3), one(36, -2), bubble(34, 82, 17), bubble(58, 96, 12), bubble(164, 78, 20), bubble(142, 97, 12), bubble(176, 38, 9), bubble(26, 44, 8));
}
const crown = () => s('svg', { viewBox: '0 0 120 80', class: 'ps-crown', 'aria-hidden': 'true' }, s('path', { d: 'M10 72L4 18L34 42L60 6L86 42L116 18L110 72z', fill: '#ffd24a', stroke: '#2e2622', 'stroke-width': 6, 'stroke-linejoin': 'round' }));

let css;
function styles() {
  if (css) return;
  css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./score.css', import.meta.url).href; document.head.append(css);
}

export function mountPadScore(el, { pid, seat, champ } = {}) {
  styles();
  const root = h('section', 'ps'); el.append(root);
  root.style.setProperty('--pc', COLORS[seat] || '#f5b700');
  let now = null, open = false, timer = 0;
  const reveal = () => { clearTimeout(timer); timer = 0; open = true; draw(); };

  function mine(c, rows, me) {
    const n = rows.indexOf(me), ahead = rows[n - 1], behind = rows[n + 1], theme = themeOf(c.stake), pick = targetOf(c), last = pick && rows.find((r) => r.pid === pick.pid);
    const gap = (a, b) => num(a.points) - num(b.points);
    const line = ahead ? (gap(ahead, me) ? c.done ? `和${ahead.label}差 ${gap(ahead, me)} 分` : `差 ${gap(ahead, me)} 分追上${ahead.label}` : `和${ahead.label}同分`)
      : behind ? (gap(me, behind) ? `領先${behind.label} ${gap(me, behind)} 分` : `和${behind.label}同分，你排前面`) : null;
    const tags = [me.missed ? '這場沒跑到' : me.place ? `這場第 ${num(me.place)} 名` : null, ...(Array.isArray(me.bonus) ? me.bonus : []).map((b) => BONUS[b])].filter(Boolean);
    root.append(
      h('p', 'ps-line', h('b', '', c.done ? '積分賽結束' : '積分賽'), !c.done && ` 跑完 ${num(c.race)} 場，共 ${num(c.races)} 場`),
      h('div', 'ps-main', h('span', '', '第 ', h('b', '', String(num(me.rank) || n + 1)), ' 名'), h('span', 'ps-pts', h('b', '', String(num(me.points))), ' 分'), num(me.gained) > 0 && h('span', 'ps-gain', `+${num(me.gained)}`)));
    if (line) root.append(h('p', 'ps-gap', line));
    if (tags.length) root.append(h('p', 'ps-tags', ...tags.map((g) => h('span', '', g))));
    if (!c.done) {
      if (me.last) root.append(h('p', 'ps-gap', theme && !theme.win ? `${theme.now.replace('輪到', '輪到你')}，下一場追回來` : '目前墊底，下一場追回來'));
      if (c.double) root.append(h('p', '', h('strong', 'ps-double', '下一場是最後一場，積分加倍')));
    } else if (last && last === me) {
      root.append(h('div', 'ps-end', theme && picture(theme), h('b', '', str(c.stake)), h('span', '', theme ? theme.you : '這次是你，大家給你掌聲。')));
    } else {
      const other = !last ? '辛苦了，下次再比' : !theme ? `${str(c.stake)}：${last.label}` : `${me.late ? `你臨時加入，${theme.late}。` : ''}${last.label}${theme.other}`;
      root.append(h('div', 'ps-end', n === 0 && crown(), h('b', '', n === 0 ? '冠軍是你' : last && theme ? theme.safe : '安全過關'), h('span', '', other)));
    }
  }
  function draw() {
    root.replaceChildren();
    const c = now, list = Array.isArray(c?.standings) ? c.standings.filter((r) => r && typeof r === 'object') : null;
    root.hidden = !c || (!list && !num(c.races));
    if (root.hidden) return;
    if (!list) {
      root.append(h('p', 'ps-line', h('b', '', `積分賽第 ${num(c.race)} 場`), ` 共 ${num(c.races)} 場`), c.double ? h('p', '', h('strong', 'ps-double', '積分加倍')) : '', str(c.stake) ? h('p', 'ps-gap', `賭注：${c.stake}`) : '');
      return;
    }
    // Two people may use the same name: then the number tells them apart.
    const name = (r) => str(r.name, `${num(r.seat) + 1} 號`), rows = list.map((r) => ({ ...r, label: list.filter((o) => name(o) === name(r)).length > 1 ? ` ${num(r.seat) + 1} 號${name(r)}` : name(r).replace(/^(?=[!-~])/, ' ').replace(/([!-~])$/, '$1 ') }));
    const me = typeof pid === 'string' && rows.find((r) => r.pid === pid);
    if (!me) { root.append(h('p', 'ps-line', h('b', '', '積分賽'), c.done ? ' 比完了' : ' 下一場開始算你的分數')); return; }
    if (c.done && !open) {
      timer ||= setTimeout(reveal, COVER_MS);
      const b = h('button', 'ps-peek', '先看我的結果'); b.type = 'button'; b.onclick = reveal;
      root.append(h('div', 'ps-cover', typeof c.dishes === 'string' && themeOf(c.stake) && picture(themeOf(c.stake)), h('b', '', '抬頭看大螢幕'), h('span', '', c.dishes ? '冠軍和賭注要揭曉了' : '結果要揭曉了'), b));
      return;
    }
    mine(c, rows, me);
  }
  const update = (c) => {
    c = c && typeof c === 'object' ? c : null;
    if (!(now?.done && c?.done)) { open = false; clearTimeout(timer); timer = 0; }
    now = c;
    draw();
  };
  update(champ);
  return { update, destroy() { clearTimeout(timer); root.remove(); } };
}
