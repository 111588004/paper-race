// 升級 shop and starting tyre. Draws only when something changed; the host decides every purchase.
import { TIRES, UPGRADES, MAX_LEVEL, upgradeCost } from '/shared/protocol.js';
import { svg } from './art.js';
import { tireSvg, TIRE_TEXT } from './pit.js';

const TEXT = { engine: ['引擎', '跑得更快'], motor: ['馬達', '起步更有力'], tires: ['輪胎', '抓得牢，磨得慢'], battery: ['電池', '加速更久'] };
const ICON = { engine: '#i-engine', motor: '#i-motor', tires: '#i-tyre', battery: '#i-battery' };
const make = (tag, cls = '', txt = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== '') e.textContent = txt; return e; };
export const icon = (href, cls = 'ic') => svg('svg', { class: cls, 'aria-hidden': 'true' }, svg('use', { href }));

let shown = '';
export function renderShop(list, tyres, { wallet: w, closed, buying, onBuy, onTire }) {
  const key = JSON.stringify([w, closed, buying]);
  if (key === shown) return;
  shown = key;
  list.replaceChildren(...UPGRADES.map((k) => {
    const [name, does] = TEXT[k], lv = w.levels[k], cost = upgradeCost(lv), max = lv >= MAX_LEVEL, short = cost - w.coins;
    const li = make('li'), tx = make('div'), pips = make('span', 'pips'), b = make('button', 'buy'), h = make('b', '', name);
    pips.setAttribute('role', 'img');
    pips.setAttribute('aria-label', `等級 ${lv}，最高 ${MAX_LEVEL}`);
    pips.append(...Array.from({ length: MAX_LEVEL }, (_, i) => make('i', i < lv ? 'on' : '')));
    h.append(pips);
    tx.append(h, make('small', '', does));
    b.type = 'button'; b.dataset.key = k;
    b.disabled = closed || max || short > 0 || !!buying;
    if (max) b.textContent = '滿級';
    else {
      const p = make('span', 'price');
      p.append(icon('#i-coin', 'ic coin'), String(cost));
      b.append(p, make('small', '', short > 0 ? `還差 ${short}` : buying === k ? '安裝中' : '升級'));
    }
    b.onclick = () => onBuy(k);
    li.append(icon(ICON[k]), tx, b);
    return li;
  }));
  tyres.replaceChildren(...TIRES.map((t) => {
    const b = make('button', 'tyre'), tx = make('span'), mine = w.tire === t;
    b.type = 'button'; b.dataset.tire = t; b.disabled = closed;
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', mine);
    tx.append(make('b', '', TIRE_TEXT[t].name), make('small', '', TIRE_TEXT[t].does));
    b.append(tireSvg(t), tx);
    if (mine) b.append(icon('#i-check', 'ic tick'));
    b.onclick = () => onTire(t);
    return b;
  }));
}
