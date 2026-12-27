// Item button on the driving screen: shows the held item, reports one use per press. Knows nothing about the network.
const NS = 'http://www.w3.org/2000/svg';
const INK = { stroke: '#2e2622', 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
const LINE = { ...INK, fill: 'none' };
export const ITEM_NAMES = { banana: '香蕉皮', band: '橡皮筋', glue: '膠水' };
const ART = {
  none: [
    [{ ...LINE, 'stroke-dasharray': '6 5' }, 'M12 28h40v27H12zM8 17h48v11H8zM32 17v38'],
    [LINE, 'M32 16C22 16 17 12 21 7C26 3 32 10 32 16C32 10 38 3 43 7C47 12 42 16 32 16'],
  ],
  banana: [
    [{ ...INK, fill: '#ffc41f' }, 'M29 11L36 10L38 25C48 30 57 40 60 52C50 47 42 45 37 38C38 47 35 54 31 60C27 54 25 46 26 38C20 45 12 47 4 51C7 39 17 29 28 25z'],
    [{ ...INK, fill: '#fff3c4' }, 'M37 38C40 33 39 28 38 25C48 30 57 40 60 52C52 45 44 43 37 38z'],
    [{ ...INK, fill: '#6b4423' }, 'M28 5L36 4L36 11L29 12z'],
  ],
  band: [
    [{ ...LINE, 'stroke-width': 11 }, 'M20 21C32 10 53 12 57 27C60 42 42 53 28 46C15 40 12 29 20 21z'],
    [{ ...LINE, stroke: '#e8452c', 'stroke-width': 5.5 }, 'M20 21C32 10 53 12 57 27C60 42 42 53 28 46C15 40 12 29 20 21z'],
    [LINE, 'M3 24h7M2 36h9M7 48h9'],
  ],
  glue: [
    [{ ...INK, fill: '#ffffff' }, 'M27 53C27 47 36 46 41 49C46 44 58 46 60 52C62 60 50 62 42 60C34 62 27 59 27 53z'],
    [{ ...INK, fill: '#ffffff' }, 'M53 33C58 39 59 43 55 45C51 46 48 43 50 39z'],
    [{ ...INK, fill: '#2f8fce' }, 'M7 22L22 5C25 3 28 3 30 5L42 15C44 17 44 20 42 22L28 39C26 41 23 41 21 39L8 28C6 26 5 24 7 22z'],
    [{ ...INK, fill: '#fffaf0' }, 'M14 14L36 30L28 39C26 41 23 41 21 39L8 28C6 26 5 24 7 22z'],
    [{ ...INK, fill: '#f08a24' }, 'M42 17L54 32L50 36L33 33z'],
  ],
};
export function itemIcon(item) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 64 64'); s.setAttribute('aria-hidden', 'true');
  for (const [attrs, d] of ART[item] || ART.none) {
    const p = document.createElementNS(NS, 'path');
    for (const k in attrs) p.setAttribute(k, attrs[k]);
    p.setAttribute('d', d); s.append(p);
  }
  return s;
}

export function mountItemButton(el, { onUse } = {}) {
  if (!document.querySelector('link[data-items]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/pad/items.css'; l.dataset.items = '1'; document.head.append(l);
  }
  const b = document.createElement('button'), label = document.createElement('span');
  b.type = 'button'; b.className = 'it-btn'; b.tabIndex = 0;
  el.append(b);
  let item, on = true, finger = null, sent = null, timer = 0;

  function draw() {
    const live = on && item && !sent;
    b.dataset.item = item || 'none';
    b.classList.toggle('it-off', !on);
    b.classList.toggle('it-sent', !!sent);
    b.setAttribute('aria-disabled', String(!live));
    const text = item ? ITEM_NAMES[item] : '沒道具';
    label.textContent = text;
    b.setAttribute('aria-label', !item ? '沒有道具' : !on ? `${text}，現在不能用` : sent ? `${text}，已送出` : `使用${text}`);
  }
  function settle() { clearTimeout(timer); sent = null; }
  function fire() {
    if (!on || !item || sent) return;
    // Wait for the host: it clears the item once used. If it still shows after a moment, the press may be tried again.
    sent = item; timer = setTimeout(() => { sent = null; draw(); }, 900);
    draw();
    try { navigator.vibrate?.(18); } catch { /* not allowed */ }
    onUse?.(item);
  }
  // pointerdown, not click: with a thumb already on the steering, iOS sends no click for a second finger.
  const down = (e) => {
    e.stopPropagation(); if (e.cancelable) e.preventDefault();
    if (finger !== null || (e.pointerType === 'mouse' && e.button)) return;
    finger = e.pointerId; b.classList.add('it-down');
    fire();
  };
  const up = (e) => { if (e.pointerId === finger) { finger = null; b.classList.remove('it-down'); } };
  const reset = () => { finger = null; b.classList.remove('it-down'); };
  const key = (e) => { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fire(); } };
  const click = (e) => { if (e.detail === 0 && !e.pointerType) fire(); };             // screen readers only
  const stop = (e) => { if (e.cancelable) e.preventDefault(); };                       // no zoom, no long-press menu
  b.addEventListener('pointerdown', down);
  b.addEventListener('keydown', key); b.addEventListener('click', click);
  b.addEventListener('touchstart', stop, { passive: false }); b.addEventListener('contextmenu', stop);
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, up);
  for (const t of ['blur', 'pagehide']) window.addEventListener(t, reset);

  const api = {
    set(next) {                                                                        // called at HUD rate; cheap when nothing changed
      next = typeof next === 'string' && ITEM_NAMES.hasOwnProperty(next) ? next : null;
      if (next === item) return;
      item = next; settle();
      b.replaceChildren(itemIcon(item), label);
      b.classList.remove('it-new'); if (item) { void b.offsetWidth; b.classList.add('it-new'); }
      draw();
    },
    enable(v) { v = !!v; if (v === on) return; on = v; settle(); if (!on) reset(); draw(); },
    destroy() {
      clearTimeout(timer);
      for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, up);
      for (const t of ['blur', 'pagehide']) window.removeEventListener(t, reset);
      b.remove();
    },
  };
  api.set(null);
  return api;
}
