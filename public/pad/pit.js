// The tyre-change game: pick, 拆下, 裝上, 鎖緊. Every step works as a gesture anywhere on the stage or as plain taps.
// It reports the chosen type once and never sends anything itself.
import { TIRES } from '/shared/protocol.js';
import { svg } from './art.js';

export const TIRE_TEXT = {
  soft: { name: '軟胎', does: '最快，磨得也快' },
  hard: { name: '硬胎', does: '慢一點，很耐磨' },
  offroad: { name: '越野胎', does: '跑出賽道也不怕' },
};
const INK = '#2e2622', PAPER = '#fffaf0';

// The three types differ in outline and tread, not only in the ring colour.
export function tireSvg(type, { hub = null, worn = false } = {}) {
  const s = svg('svg', { viewBox: '-52 -52 104 104', class: 'tire', role: 'img', 'aria-label': TIRE_TEXT[type]?.name || '輪胎' });
  const dark = worn ? '#8d8178' : INK;
  const ticks = (n, r1, r2, w, stroke) => svg('path', {
    d: Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI, c = Math.cos(a), k = Math.sin(a); return `M${c * r1} ${k * r1}L${c * r2} ${k * r2}`; }).join(''),
    stroke, 'stroke-width': w, fill: 'none' });
  if (type === 'offroad') s.append(svg('circle', { r: 43, fill: dark }), ticks(14, 40, 51, 10, dark), svg('circle', { r: 32, fill: '#c98d3c' }));
  else s.append(svg('circle', { r: 49, fill: dark }), svg('circle', { r: 33, fill: type === 'hard' ? PAPER : '#e8452c' }));
  if (type === 'hard') s.append(ticks(24, 39, 49, 2.6, PAPER));
  if (worn) s.append(svg('path', { d: 'M-40 -14L-33 -8L-41 0M30 -34L26 -26L36 -22M18 42L14 35L24 34', stroke: PAPER, 'stroke-width': 3, fill: 'none' }));
  s.append(svg('circle', { r: 26, fill: PAPER, stroke: INK, 'stroke-width': 3 }));
  if (hub) s.append(svg('image', { href: hub, x: -25, y: -25, width: 50, height: 50 }));
  else s.append(ticks(5, 9, 23, 6, INK));
  return s;
}

const STEPS = ['選胎', '拆下', '裝上', '鎖緊'];
const SAY = ['選一個輪胎', '把舊輪胎滑掉，點一下也行', '把新輪胎拖過去，點一下也行', '轉緊它，或連點三下'];
const TURN = 180, TAP_TURN = TURN / 3 + 1;

export function mountPit(el, { type = 'soft', worn = true, hub = null, seconds = 8, local, onDone, onStep = () => {}, onSkip = null }) {
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); e.className = cls; if (txt) e.textContent = txt; return e; };
  let step = 0, chosen = type, ptr = null, turned = 0, dead = false;
  const born = performance.now();
  el.replaceChildren();
  el.hidden = false;
  el.classList.toggle('canSkip', !!onSkip);
  const chips = STEPS.map((t) => mk('li', '', t));
  const ol = mk('ol', 'pitSteps'); ol.append(...chips);
  const say = mk('p', 'pitSay'); say.setAttribute('role', 'status');
  const top = mk('div', 'pitTop'); top.append(ol, say);
  const clock = mk('i', 'pitClock');
  if (seconds) { clock.style.animationDuration = seconds + 's'; top.append(clock); }
  if (onSkip) { const b = mk('button', 'sq pitSkip', '跳過'); b.type = 'button'; b.onclick = onSkip; top.append(b); }
  const stage = mk('div', 'pitStage');
  const axle = mk('div', 'axle'), old = mk('div', 'wheel'), fresh = mk('div', 'wheel fresh'), nut = mk('div', 'nut');
  nut.append(svg('svg', { viewBox: '-50 -50 100 100' },
    svg('path', { d: 'M0 -46L40 -23V23L0 46L-40 23V-23z', fill: '#ffd24a', stroke: INK, 'stroke-width': 6, 'stroke-linejoin': 'round' }),
    svg('circle', { r: 17, fill: INK }), svg('path', { d: 'M0 -38V-24', stroke: INK, 'stroke-width': 7, 'stroke-linecap': 'round' })));
  const arrow = mk('div', 'pitArrow');
  arrow.append(svg('svg', { viewBox: '0 0 100 100' }, svg('path', { d: 'M13.6 71A42 42 0 1 1 86.4 71' }), svg('path', { d: 'M82 80L95 76L78 66z' })));
  old.append(tireSvg(type, { worn, hub }));
  const tray = mk('div', 'tray');
  // Divs rather than buttons: browsers drop the click of one finger while another still rests on the glass.
  tray.append(...TIRES.map((t) => {
    const d = mk('div', 'tile'); d.dataset.tire = t; d.setAttribute('role', 'button');
    const tx = mk('span', ''); tx.append(mk('b', '', TIRE_TEXT[t].name), mk('small', '', TIRE_TEXT[t].does));
    d.append(tireSvg(t, { hub }), tx);
    return d;
  }));
  stage.append(axle, old, fresh, nut, arrow, tray);
  el.append(top, stage);

  let g = null; // stage geometry in stage pixels, plus the stage's own offset
  function place() {
    const w = stage.clientWidth, h = stage.clientHeight, wide = w > h;
    const size = Math.min(230, wide ? Math.min(h * 0.72, w * 0.34) : Math.min(w * 0.56, h * 0.38));
    g = { size, hx: wide ? w * 0.36 : w / 2, hy: wide ? h * 0.5 : h * 0.3, fx: wide ? w * 0.75 : w / 2, fy: wide ? h * 0.5 : h * 0.77, left: stage.offsetLeft, top: stage.offsetTop };
    stage.style.setProperty('--s', size + 'px');
    for (const e of [axle, old, nut, arrow]) { e.style.left = g.hx + 'px'; e.style.top = g.hy + 'px'; }
    fresh.style.left = g.fx + 'px'; fresh.style.top = g.fy + 'px';
  }
  const move = (e, x, y, r = 0) => { e.style.transform = `translate(${x}px, ${y}px) rotate(${r}deg)`; };
  const homing = (e, v) => e.classList.toggle('glide', v);

  function go(n) {
    step = n; ptr = null;
    el.dataset.step = n;
    chips.forEach((c, i) => { c.className = i < n ? 'on' : i === n ? 'now' : ''; });
    say.textContent = SAY[n] || '換好了！';
    if (n) onStep(n);
    if (n === 4) onDone(chosen);
  }
  function takeOff(dx, dy) {
    const l = Math.hypot(dx, dy) || 1;
    homing(old, true);
    move(old, dx / l * g.size * 2.4, dy / l * g.size * 2.4, 200);
    old.classList.add('gone');
    go(2);
  }
  function putOn() {
    homing(fresh, true);
    move(fresh, g.hx - g.fx, g.hy - g.fy);
    go(3);
  }
  function tighten(deg) {
    turned += deg;
    move(nut, 0, 0, Math.min(turned, TURN));
    if (turned >= TURN) go(4);
  }
  const point = (e) => { const p = local(e.clientX, e.clientY); return { x: p.x - g.left, y: p.y - g.top }; };
  const angle = (p) => Math.atan2(p.y - g.hy, p.x - g.hx) * 180 / Math.PI;

  const down = (e) => {
    if (dead || step === 4 || e.target.closest('button') || (e.pointerType === 'mouse' && e.button)) return;
    if (performance.now() - born < 220) return; // a thumb still busy driving
    if (step === 0) {
      const t = e.target.closest('.tile');
      if (t) { chosen = t.dataset.tire; fresh.replaceChildren(tireSvg(chosen, { hub })); go(1); }
      return;
    }
    const p = point(e);
    ptr = { id: e.pointerId, x: p.x, y: p.y, dx: 0, dy: 0, far: 0, a: angle(p) };
    try { el.setPointerCapture(e.pointerId); } catch { /* gone */ }
    if (step === 1) homing(old, false);
    if (step === 2) homing(fresh, false);
  };
  const drag = (e) => {
    if (dead || ptr?.id !== e.pointerId) return;
    const p = point(e), dx = ptr.dx = p.x - ptr.x, dy = ptr.dy = p.y - ptr.y, d = Math.hypot(dx, dy);
    ptr.far = Math.max(ptr.far, d);
    if (step === 1) {
      move(old, dx, dy, dx / 6);
      if (d > 56) takeOff(dx, dy);
    } else if (step === 2) {
      move(fresh, dx, dy);
      if (Math.hypot(g.fx + dx - g.hx, g.fy + dy - g.hy) < g.size * 0.42) putOn();
    } else if (step === 3) {
      const a = angle(p), t = ((a - ptr.a + 540) % 360) - 180;
      ptr.a = a;
      // Either direction counts; a jitter right on the centre does not.
      if (Math.hypot(p.x - g.hx, p.y - g.hy) > 18 && Math.abs(t) < 150) tighten(Math.abs(t));
    }
  };
  const lift = (e) => {
    if (dead || ptr?.id !== e.pointerId) return;
    const { dx, dy, far } = ptr, up = e.type === 'pointerup', tap = far < 12 && up;
    ptr = null;
    if (step === 1) {
      if (tap) takeOff(-1, -0.6);
      else { homing(old, true); move(old, 0, 0); }
    } else if (step === 2) {
      if (tap || (up && Math.hypot(g.fx + dx - g.hx, g.fy + dy - g.hy) < g.size * 0.85)) putOn();
      else { homing(fresh, true); move(fresh, 0, 0); }
    } else if (step === 3 && tap) tighten(TAP_TURN);
  };
  const on = [['pointerdown', down], ['pointermove', drag], ['pointerup', lift], ['pointercancel', lift]];
  for (const [t, f] of on) el.addEventListener(t, f);
  place();
  go(0);
  return {
    place() { place(); if (step >= 3) move(fresh, g.hx - g.fx, g.hy - g.fy); },
    destroy() {
      dead = true;
      for (const [t, f] of on) el.removeEventListener(t, f);
      el.hidden = true;
      el.replaceChildren();
    },
  };
}
