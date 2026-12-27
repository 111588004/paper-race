// The garage: photo of a drawing -> cut-out parts -> an assembled car. See DESIGN.md for the contract.
import { cleanCar } from '../shared/protocol.js';
import { segment, extractPiece, classify, mergePieces, cutPiece, findWheels, restAngle } from './segment.js';
import { clamp, STAT_NAMES, slotFor, statsFor, profile, groundFor, wheelY } from './logic.js';
import { STOCK, findStock, drawStock } from './stock.js';

const WORK = 1200, MAX_PARTS = 6, BYTES = 1_150_000, INK = '#2e2622';
const KINDS = [['body', '車身'], ['wheel', '輪胎'], ['part', '零件'], ['none', '不要']];
const STEPS = ['畫車', '拍照', '組裝', '開車'];
const KIND_COLOR = { body: '#e8452c', wheel: '#2f7de1', part: '#13794f', none: '#6b5b50' };

// ---------- tiny DOM helpers ----------
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false)); return e;
}
const ICON = {
  back: 'M15 5L8 12L15 19', camera: 'M4 8H8L10 5H14L16 8H20V19H4ZM12 16.5A3.2 3.2 0 1 0 12 10A3.2 3.2 0 1 0 12 16.5', album: 'M4 5H20V19H4ZM5 17L10 11L14 15L16 13L19 16M15.5 9H15.6',
  box: 'M4 8L12 4L20 8V17L12 21L4 17ZM4 8L12 12L20 8M12 12V21', merge: 'M4 5H11V12H4ZM13 12H20V19H13ZM11 8.5H16.5V12M7.5 12V15.5H13', cut: 'M8 8L20 18M8 16L20 6M6.5 9A2.5 2.5 0 1 0 6.5 4A2.5 2.5 0 1 0 6.5 9M6.5 20A2.5 2.5 0 1 0 6.5 15A2.5 2.5 0 1 0 6.5 20',
  line: 'M4 17C8 5 11 19 14 10S18 6 20 7', turn: 'M19 12A7 7 0 1 1 16.5 6.6M17 2.8V7.2H12.6', minus: 'M5 12H19', plus: 'M5 12H19M12 5V19', ccw: 'M6 12A6.5 6.5 0 1 0 9 6.6M9.8 2.8L8.6 7L12.8 8.2', cw: 'M18 12A6.5 6.5 0 1 1 15 6.6M14.2 2.8L15.4 7L11.2 8.2',
  flip: 'M12 3V21M9 7L3 17H9ZM15 7L21 17H15Z', pen: 'M4 20L5 15L16 4L20 8L9 19ZM14 6L18 10', undo: 'M9 5L4 10L9 15M4 10H14A5 5 0 0 1 14 20H11', rub: 'M4 15L13 6L20 13L14 19H8ZM9 10L16 17', bin: 'M5 7H19M9 7V4H15V7M7 7L8 20H16L17 7', go: 'M5 12H19M13 6L19 12L13 18', ok: 'M5 13L10 18L19 7', play: 'M7 5L19 12L7 19Z',
};
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'g-ic'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICON[name]); s.append(p); return s;
}
const btn = (cls, ic, text, on, extra) => h('button', { type: 'button', class: 'g-btn ' + cls, onclick: on, ...extra }, ic && icon(ic), text && h('span', { text }));
const canvas = (w, hh) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); return c; };
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ---------- hints: first time only, reopened from 說明 ----------
const SEEN = 'rc-garage-seen';
const seen = { get() { try { return JSON.parse(localStorage.getItem(SEEN)) || {}; } catch { return this.mem || {}; } }, set(v) { this.mem = v; try { localStorage.setItem(SEEN, JSON.stringify(v)); } catch { /* private mode */ } } };
const HINTS = {
  start: [
    ['.g-demo', '畫車', '用白紙畫，車頭朝右，線粗一點。輪胎和零件分開畫，中間留空隙。'],
    ['.g-shoot', '拍照', '從正上方把整張紙拍進去。找亮一點的地方，別讓手擋住圖。'],
  ],
  draw: [
    ['.g-draw-cv', '用手指畫', '上面畫車身，車頭朝右。輪胎和零件畫在下面，彼此留空隙。'],
    ['.g-pens', '換顏色和粗細', '畫錯按「復原」，或用橡皮擦。'],
  ],
  sort: [
    ['.g-photo', '剪下來了', '每個圖都從紙上剪下來了，框框上寫著它是什麼。'],
    ['.g-list', '猜錯了就改', '按一下「車身、輪胎、零件、不要」就改好。'],
    ['.g-tools', '剪得不好？', '黏在一起用「剪開」，斷成兩塊用「合併」。線太淡就調「線條」，也可以重拍。'],
  ],
  build: [
    ['.g-stage', '組裝', '手指拖動零件，兩指放大和轉動。輪胎會自己貼齊地面。'],
    ['.g-bin', '加零件', '點一下就裝上去。沒畫到的，這裡有現成的可以用。'],
    ['.g-done', '完成', '裝好就按這裡，下一步是開車。'],
  ],
};

// ---------- photo ----------
/** Downscale straight from the <img>: browsers apply EXIF rotation there, and iOS decodes big photos subsampled. */
function loadPhoto(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), im = new Image(), end = () => { im.onload = im.onerror = null; im.removeAttribute('src'); URL.revokeObjectURL(url); clearTimeout(timer); };
    const timer = setTimeout(() => { end(); no(new Error('timeout')); }, 25000);
    im.onerror = () => { end(); no(new Error('decode')); };
    im.onload = () => {
      try {
        const w = im.naturalWidth, hh = im.naturalHeight; if (!w || !hh) throw new Error('empty');
        const k = Math.min(1, WORK / Math.max(w, hh)); let src = im;
        if (k < 0.45) { src = canvas(w * k * 2, hh * k * 2); const g = src.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, src.width, src.height); } // two steps keep thin pencil lines
        const c = canvas(w * k, hh * k), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
        if (src !== im) src.width = src.height = 0;
        end(); ok(c);
      } catch (e) { end(); no(e); }
    };
    im.src = url;
  });
}
const pixels = (c) => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);

function makeSegmenter() {
  let worker = null, n = 0; const wait = new Map();
  const local = (c, opts) => new Promise((ok, no) => setTimeout(() => { try { const i = pixels(c); ok(segment({ data: i.data, width: i.width, height: i.height }, opts)); } catch (e) { no(e); } }, 60));
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const w = wait.get(data.id); wait.delete(data.id); if (w) data.r ? w.ok(data.r) : w.fail(); };
    worker.onerror = () => { worker = null; for (const w of wait.values()) w.fail(); wait.clear(); };
  } catch { worker = null; }
  return {
    run(c, opts) {
      if (!worker) return local(c, opts);
      return new Promise((ok, no) => {
        const id = ++n, i = pixels(c), fail = () => { clearTimeout(t); local(c, opts).then(ok, no); }, t = setTimeout(() => { wait.delete(id); worker?.terminate(); worker = null; fail(); }, 12000);
        wait.set(id, { ok: (r) => { clearTimeout(t); ok(r); }, fail }); worker.postMessage({ id, image: { data: i.data, width: i.width, height: i.height }, opts }, [i.data.buffer]);
      });
    },
    stop() { worker?.terminate(); },
  };
}

// ---------- canvases ----------
function toCanvas({ data, width, height }) { const c = canvas(width, height); c.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0); return c; }
function trim(c) {
  const { data, width: w, height: hh } = pixels(c); let x0 = w, y0 = hh, x1 = -1, y1 = -1;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return c;
  const o = canvas(x1 - x0 + 1, y1 - y0 + 1); o.getContext('2d').drawImage(c, -x0, -y0); return o;
}
function turned(c, rot, flip) {
  if (!rot && !flip) return c;
  const s = Math.abs(Math.sin(rot)), k = Math.abs(Math.cos(rot)), o = canvas(c.width * k + c.height * s + 2, c.width * s + c.height * k + 2), g = o.getContext('2d');
  g.translate(o.width / 2, o.height / 2); if (flip) g.scale(-1, 1); g.rotate(rot); g.drawImage(c, -c.width / 2, -c.height / 2); return trim(o);
}
/** Shrink in halves: Safari ignores imageSmoothingQuality and would alias. */
function scaled(c, w, hh) {
  let s = c; while (s.width > w * 2 && s.height > hh * 2) { const n = canvas(s.width / 2, s.height / 2); n.getContext('2d').drawImage(s, 0, 0, n.width, n.height); s = n; }
  const o = canvas(w, hh), g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, o.width, o.height); return o;
}
const fit = (c, max) => { const k = Math.min(1, max / Math.max(c.width, c.height)); return scaled(c, c.width * k, c.height * k); };
function roundWheel(c, size = 192) { // a slightly oval drawing becomes a true circle so that it turns without wobble
  const r = c.width / c.height, o = canvas(size, size), g = o.getContext('2d');
  if (r > 0.72 && r < 1.4) g.drawImage(scaled(c, size, size), 0, 0); else { const f = fit(c, size); g.drawImage(f, (size - f.width) / 2, (size - f.height) / 2); }
  return o;
}
const fromURL = (u) => new Promise((ok, no) => { const i = new Image(); i.onload = () => { const c = canvas(i.naturalWidth, i.naturalHeight); c.getContext('2d').drawImage(i, 0, 0); ok(c); }; i.onerror = no; i.src = u; });
const plainWheel = (() => { let c; return () => (c ||= roundWheel(drawStock(findStock('wheel', 'plain'), '#888', 1.6))); })();

// ======================================================================
export function mountGarage(el, { color = '#e8452c', seat = 0, initial = null, onDone, onCancel } = {}) {
  const css = new URL('./garage.css', import.meta.url).href;
  if (!document.querySelector('link[data-garage]')) document.head.append(h('link', { rel: 'stylesheet', href: css, 'data-garage': '' }));
  const seg = makeSegmenter(), off = []; let alive = true, screen = '', job = 0;
  const listen = (t, e, f, o) => { t.addEventListener(e, f, o); off.push(() => t.removeEventListener(e, f, o)); };

  const main = h('div', { class: 'g-main' }), live = h('div', { class: 'g-live', role: 'status', 'aria-live': 'polite' });
  const crumbs = h('ol', { class: 'g-steps', 'aria-label': '步驟' }, STEPS.map((t) => h('li', { text: t })));
  const root = h('div', { class: 'g-root', style: `--g-c:${color}` }, h('header', { class: 'g-top' }, btn('g-round', 'back', '', () => back(), { 'aria-label': '返回' }), crumbs, btn('g-help', null, '說明', () => coach(true))), main, live);
  el.append(root);
  let sayT; const say = (t, ms = 2600) => { live.textContent = t; live.classList.add('g-on'); clearTimeout(sayT); sayT = setTimeout(() => live.classList.remove('g-on'), ms); };

  // ---- state ----
  const S = { photo: null, res: null, items: [], sens: 0.5, sel: null, strokes: [], paper: null, drawn: false };   // drawn: the picture comes from the drawing screen   // items: {piece, kind, cv, id}
  const trail = []; // screens to go back through, each at most once
  let car = null, nextId = 1, leaveBuild = null;

  function go(name, step, ...nodes) {
    closeCoach(); live.classList.remove('g-on'); leaveBuild?.(); leaveBuild = null; screen = name;
    if (HINTS[name]) { const i = trail.indexOf(name); if (i < 0) trail.push(name); else trail.length = i + 1; } root.dataset.screen = name; main.replaceChildren(...nodes); main.scrollTop = 0;
    [...crumbs.children].forEach((li, i) => { li.className = i < step ? 'g-past' : i === step ? 'g-now' : ''; if (i === step) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
    if (HINTS[name] && !seen.get()[name]) requestAnimationFrame(() => alive && screen === name && coach(false));
  }
  function back() {
    if (closeCoach()) return;
    job++; // a photo still being cut no longer matters
    if (screen === 'busy' || screen === 'fail') return start();
    if (trail.length < 2) return onCancel?.(); // the first screen of a visit always leads out
    trail.pop(); ({ start, draw: paint, sort: () => sort(false), build })[trail[trail.length - 1]]();
  }

  // ---- hints ----
  let tip = null;
  function closeCoach() { if (!tip) return false; tip.remove(); tip = null; [...main.children, root.firstChild].forEach((e) => { e.inert = false; }); return true; }
  function coach() {
    const list = HINTS[screen], name = screen; if (!list) return say('先等一下，圖正在剪'); closeCoach(); let i = 0;
    const done = (all) => { const s = seen.get(); if (all) for (const k in HINTS) s[k] = 1; s[name] = 1; seen.set(s); closeCoach(); };
    const step = () => {
      const [sel, title, text] = list[i], target = root.querySelector(sel), last = i === list.length - 1;
      target?.scrollIntoView({ block: 'nearest' });
      const next = btn('g-main-btn', null, last ? '知道了' : '下一個', () => { if (last) done(false); else { i++; step(); } });
      const note = h('div', { class: 'g-note', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('small', { text: `${i + 1} / ${list.length}` }), h('h2', { text: title }), h('p', { text }), h('div', { class: 'g-row' }, btn('g-quiet', null, '略過說明', () => done(true)), next));
      const spot = h('div', { class: 'g-spot' }); tip.replaceChildren(spot, note);
      const box = root.getBoundingClientRect(), r = target ? target.getBoundingClientRect() : box, n = note.getBoundingClientRect(), below = box.bottom - r.bottom, above = r.top - box.top;
      let y = below > n.height + 24 ? r.bottom - box.top + 14 : above > n.height + 24 ? r.top - box.top - n.height - 14 : box.height - n.height - 14;
      spot.style.cssText = `left:${r.left - box.left - 4}px;top:${r.top - box.top - 4}px;width:${r.width + 8}px;height:${r.height + 8}px`;
      note.style.top = clamp(y, 8, Math.max(8, box.height - n.height - 8)) + 'px'; next.focus({ preventScroll: true });
    };
    tip = h('div', { class: 'g-coach', onkeydown: (e) => { if (e.key === 'Escape') done(false); } }); root.append(tip);
    [...main.children, root.firstChild].forEach((e) => { e.inert = true; }); step();
  }

  // ---------- 1. start ----------
  function picker(cls, ic, text, capture) {
    const mark = (on) => { try { if (on) sessionStorage.setItem('rc.photo', '1'); else sessionStorage.removeItem('rc.photo'); } catch { /* private mode */ } }; // read by pad.js after a reload
    const input = h('input', { type: 'file', accept: 'image/*', capture: capture ? 'environment' : null, class: 'g-file', onclick: () => mark(true), oncancel: () => { mark(false); const d = capture && root.querySelector('.g-nocam'); if (d) { d.open = true; d.scrollIntoView({ block: 'nearest' }); } }, onchange: () => { mark(false); const f = input.files[0]; if (f) take(f); input.value = ''; } }); // cleared so the same photo can be picked again
    return h('label', { class: 'g-btn ' + cls }, input, icon(ic), h('span', { text }));
  }
  /** The camera is the phone's own (a file input), so it works on http and the page never asks. What can block it: the browser app has no camera permission, or the page runs inside a chat app. */
  function noCamera() {
    const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1), app = /\bLine\//.test(ua) ? 'LINE' : /FBAN|FBAV|Instagram|MicroMessenger/.test(ua) ? '這個 App' : '';
    const name = /CriOS|Chrome/.test(ua) ? 'Chrome' : ios ? 'Safari' : '瀏覽器', out = new URL(location.href); out.searchParams.set('openExternalBrowser', '1');
    return h('details', { class: 'g-nocam', open: !!app }, h('summary', { text: '拍不了照？' }), h('ol', {},
      app && h('li', {}, app === 'LINE' ? h('a', { href: out.href, text: '你在 LINE 裡，按這裡改用瀏覽器開' }) : '你在別的 App 裡。按「⋯」，選「用瀏覽器開啟」。'),
      h('li', { text: '最快：先用手機的相機拍好，再回來按「從相簿選」。' }),
      h('li', { text: ios ? `開權限：打開「設定」，搜尋「${name}」，把「相機」打開或改成「允許」。` : `開權限：「設定」→「應用程式」→「${name}」→「權限」→「相機」→「允許」。` }),
      h('li', { text: '沒有紙筆，就按「直接在手機畫」。' })));
  }
  function start() {
    go('start', S.photo ? 1 : 0, h('div', { class: 'g-start' },
      h('div', { class: 'g-sheet' }, h('h1', { text: '畫一台車，拍下來' }), demo(), h('ul', { class: 'g-tips' }, ['車頭朝右', '零件分開畫', '線畫粗一點'].map((t) => h('li', { text: t })))),
      h('div', { class: 'g-actions' }, picker('g-big g-main-btn g-shoot', 'camera', '拍照', true), picker('g-big', 'album', '從相簿選', false), btn('g-draw-go', 'pen', '沒有紙筆，直接在手機畫', paint), noCamera(),
        S.items.length > 0 && btn('', 'go', '回到剛才的圖', () => sort(false)),
        btn('g-quiet', 'box', '先不畫，用現成零件', () => { S.items = []; S.photo = null; car = freshCar(); build(); }))));
  }
  function demo() {
    const c = h('canvas', { class: 'g-demo', role: 'img', 'aria-label': '示範：車身朝右，兩個輪胎、尾翼和天線旗分開畫在同一張紙上' }); c.width = 660; c.height = 440;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 660, 440);
    const put = (kind, id, x, y, w, col) => { const s = drawStock(findStock(kind, id), col, 1.6); g.drawImage(s, x, y, w, w * s.height / s.width); };
    put('body', 'race', 90, 62, 380, color); put('wheel', 'knobby', 70, 262, 120, '#ffd24a'); put('wheel', 'knobby', 220, 262, 120, '#ffd24a'); put('part', 'spoiler', 384, 290, 130, '#2f7de1'); put('part', 'flag', 556, 232, 78, '#1fa971');
    g.strokeStyle = g.fillStyle = '#c23a22'; g.lineWidth = 8; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(498, 120); g.lineTo(606, 120); g.moveTo(580, 96); g.lineTo(608, 120); g.lineTo(580, 144); g.stroke();
    g.font = '900 34px "PingFang TC","Noto Sans TC",sans-serif'; g.textAlign = 'center'; g.fillText('車頭', 552, 84);
    return c;
  }

  // ---------- 1b. no paper: draw with a finger; the result goes the way of a photo ----------
  const PENS = [['#2e2622', '黑'], ['#e8452c', '紅'], ['#2f7de1', '藍'], ['#f5b700', '黃'], ['#1fa971', '綠'], ['#e85a9b', '粉紅']], WIDTHS = [[12, '細'], [26, '中'], [60, '粗']];
  let pen = PENS[0][0], wide = 0;
  function paint() {
    S.paper ||= innerWidth > innerHeight ? [1200, 760] : [1000, 1120];
    const cv = Object.assign(canvas(...S.paper), { className: 'g-draw-cv' }), g = cv.getContext('2d', { willReadFrequently: true }), bar = h('div', { class: 'g-pens' }); let now = null, finger = null;
    cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', '畫紙，用手指畫車');
    const seg1 = (k, i) => { g.strokeStyle = k.c; g.lineWidth = k.w; g.beginPath(); g.moveTo(...k.p[Math.max(0, i - 1)]); g.lineTo(...k.p[i]); g.stroke(); };
    const wipe = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); };
    const redraw = () => { g.lineCap = g.lineJoin = 'round'; wipe(); for (const k of S.strokes) if (k.p) k.p.forEach((_, i) => seg1(k, i)); else wipe(); };
    const inked = () => { const i = S.strokes.findLastIndex?.((k) => !k.p) ?? S.strokes.map((k) => !k.p).lastIndexOf(true); return S.strokes.slice(i + 1).some((k) => k.c !== '#fff'); };
    const point = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
    const add = (e) => { now.p.push(point(e)); seg1(now, now.p.length - 1); };
    cv.onpointerdown = (e) => { if (finger != null) return; e.preventDefault(); finger = e.pointerId; try { cv.setPointerCapture(finger); } catch { /* pointer already gone */ } now = { c: pen, w: pen === '#fff' ? 70 : WIDTHS[wide][0], p: [] }; S.strokes.push(now); add(e); };
    cv.onpointermove = (e) => { if (e.pointerId === finger) for (const q of e.getCoalescedEvents?.() || [e]) add(q); };
    cv.onpointerup = cv.onpointercancel = cv.onlostpointercapture = (e) => { if (e.pointerId === finger) { finger = now = null; tools(); } };
    const done = btn('g-main-btn g-big g-draw-done', 'cut', '畫好了，剪下來', () => { if (finger != null) return; S.photo = canvas(cv.width, cv.height); S.photo.getContext('2d').drawImage(cv, 0, 0); S.sens = 0.5; S.drawn = true; cutOut(); });
    function tools() {
      const dot = (c, t) => h('button', { type: 'button', class: 'g-pen', style: `--k:${c}`, 'aria-label': t, 'aria-pressed': String(pen === c), onclick: () => { pen = c; tools(); } });
      const none = !S.strokes.length; done.disabled = !inked();
      bar.replaceChildren(h('div', {}, PENS.map(([c, t]) => dot(c, t))), h('div', {},
        btn('', 'rub', '擦掉', () => { pen = pen === '#fff' ? PENS[0][0] : '#fff'; tools(); }, { 'aria-pressed': String(pen === '#fff') }),
        btn('', 'line', `筆：${WIDTHS[wide][1]}`, () => { wide = (wide + 1) % WIDTHS.length; tools(); }),
        btn('', 'undo', '復原', () => { S.strokes.pop(); redraw(); tools(); }, { disabled: none }),
        btn('', 'bin', '全清', () => { S.strokes.push({}); redraw(); tools(); }, { disabled: !inked() })));   // can be undone
    }
    redraw(); tools();
    go('draw', 0, h('div', { class: 'g-draw' }, h('div', { class: 'g-paper' }, cv), h('p', { class: 'g-draw-tip', text: '上面畫車身，車頭朝右。下面畫輪胎和零件' }), bar, done));
  }

  // ---------- 2. photo -> pieces ----------
  async function take(file) {
    const me = ++job; busy('正在看照片');
    let c; try { c = await loadPhoto(file); } catch (e) { if (me === job && alive) fail('這張照片打不開', e.message === 'timeout' ? '照片太大或讀太久。再試一次，或換一張。' : '換一張照片，或直接按「拍照」。'); return; }
    if (me !== job || !alive) return;
    S.photo = c; S.sens = 0.5; S.drawn = false; await cutOut(me);
  }
  async function cutOut(me = ++job) {
    busy('正在剪下你的圖', S.photo);
    let r; try { r = await seg.run(S.photo, { sensitivity: S.sens, drawn: S.drawn }); } catch { if (me === job && alive) fail('剪圖時出了問題', '再拍一次試試看。'); return; }
    if (me !== job || !alive) return;
    S.res = r; const kinds = classify(r.pieces);
    S.items = r.pieces.map((piece, i) => ({ id: nextId++, piece, kind: kinds[i] })); render(S.items); S.sel = null;
    if (!S.items.length) return S.drawn ? fail('找不到畫好的圖', '線畫粗一點，圖畫大一點。') : fail('找不到畫好的圖', r.info.dark ? '照片太暗了。開燈或靠近窗戶再拍一次。' : '線可能太淡，或紙沒有拍完整。', true);
    sort(true);
  }
  const render = (list) => { const all = S.items.map((i) => i.piece); for (const it of list) it.cv = toCanvas(extractPiece(S.res, it.piece, all, 5)); };
  function busy(text, photo) {
    const pic = photo ? Object.assign(canvas(photo.width / 2, photo.height / 2), { className: 'g-busy-pic' }) : null; pic?.getContext('2d').drawImage(photo, 0, 0, pic.width, pic.height);
    go('busy', 1, h('div', { class: 'g-busy', role: 'status' }, pic, h('div', { class: 'g-scissors' }, icon('cut')), h('p', { text })));
  }
  function fail(title, text, lines) {
    go('fail', 1, h('div', { class: 'g-start' }, h('div', { class: 'g-sheet g-fail', role: 'alert' }, h('h1', { text: title }), h('p', { text }), S.photo && lines && Object.assign(fit(S.photo, 500), { className: 'g-fail-pic' })),
      h('div', { class: 'g-actions' }, picker('g-big g-main-btn', 'camera', '再拍一次', true), picker('', 'album', '從相簿選', false), btn('', 'pen', S.drawn ? '回去改畫' : '直接在手機畫', paint), lines && S.sens < 0.9 && btn('', 'line', '同一張，抓淡一點的線', () => { S.sens = 0.95; cutOut(); }), btn('g-quiet', 'box', '用現成零件', () => { S.items = []; car = freshCar(); build(); }))));
  }

  // ---------- 3. sort ----------
  function sort(lift) {
    const cv = h('canvas', { class: 'g-photo-cv', 'aria-hidden': 'true' }), wrap = h('div', { class: 'g-photo' }, cv), list = h('ul', { class: 'g-list', 'aria-label': '剪下來的圖' }), tools = h('div', { class: 'g-tools' }), msg = h('p', { class: 'g-count' });
    const nextBtn = btn('g-main-btn g-big g-next', 'go', '去組裝', () => { car = carFromItems(); build(); });
    let mode = '', picked = new Set(), line = null, view = { s: 1, x: 0, y: 0 }, t0 = lift && !still() ? performance.now() : -1e9, raf = 0;

    function plan() { // zoom to the drawings, not to the table
      const b = S.items.map((i) => i.piece), W = S.photo.width, H = S.photo.height, m = 40; let x0 = Math.min(...b.map((p) => p.x)) - m, y0 = Math.min(...b.map((p) => p.y)) - m, x1 = Math.max(...b.map((p) => p.x + p.w)) + m, y1 = Math.max(...b.map((p) => p.y + p.h)) + m;
      const w = wrap.clientWidth || 300, hh = wrap.clientHeight || 200, dpr = Math.min(3, devicePixelRatio || 1); cv.width = w * dpr; cv.height = hh * dpr;
      const s = Math.min(w / (x1 - x0), hh / (y1 - y0), Math.max(w / W, hh / H) * 4); view = { s, dpr, x: w / 2 - (x0 + x1) / 2 * s, y: hh / 2 - (y0 + y1) / 2 * s };
    }
    function draw() {
      cancelAnimationFrame(raf); raf = 0; if (!cv.isConnected) return;
      const g = cv.getContext('2d'), k = view.s * view.dpr, now = performance.now(); let more = false;
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#e9dcc4'; g.fillRect(0, 0, cv.width, cv.height); g.setTransform(k, 0, 0, k, view.x * view.dpr, view.y * view.dpr); g.drawImage(S.photo, 0, 0);
      g.fillStyle = 'rgba(46,38,34,.14)'; g.fillRect(-4000, -4000, 9000, 9000);
      S.items.forEach((it, i) => {
        const p = it.piece, t = clamp((now - t0 - 250 - i * 130) / 420, 0, 1), up = 1 - (1 - t) ** 3; if (t < 1) more = true;
        const cx = p.x + p.w / 2, cy = p.y + p.h / 2, L = up * 9 / view.s, dim = it.kind === 'none' ? 0.35 : 1;
        if (up > 0) { it.hole ||= tinted(it.cv, '#cdbda0'); g.globalAlpha = up; g.drawImage(it.hole, cx - it.cv.width / 2, cy - it.cv.height / 2); }
        g.globalAlpha = dim; g.save(); g.translate(cx, cy - L); g.rotate(Math.sin(t * Math.PI) * 0.09 * (i % 2 ? 1 : -1)); g.scale(1 + 0.03 * up, 1 + 0.03 * up); g.shadowColor = `rgba(50,30,10,${0.5 * up})`; g.shadowBlur = 12 * up * view.dpr; g.shadowOffsetY = 7 * up * view.dpr; if (up > 0) g.drawImage(it.cv, -it.cv.width / 2, -it.cv.height / 2); g.restore(); g.globalAlpha = 1;
        const on = mode === 'merge' ? picked.has(it.id) : S.sel === it.id;
        if (t === 1) {
          const u = 1 / view.s, x = p.x - 9, y = p.y - 9 - L, w = p.w + 18, hh = p.h + 18, name = KINDS.find((q) => q[0] === it.kind)[1];
          g.strokeStyle = KIND_COLOR[it.kind]; g.lineWidth = (on ? 5 : 2.5) * u; g.setLineDash(on ? [] : [7 * u, 5 * u]); g.strokeRect(x, y, w, hh); g.setLineDash([]);
          g.font = `800 ${13 * u}px "PingFang TC","Noto Sans TC",sans-serif`; const tw = g.measureText(name).width + 12 * u, ty = Math.max(y - 21 * u, -view.y * u + 2 * u); g.fillStyle = KIND_COLOR[it.kind]; g.fillRect(x - u, ty, tw, 21 * u); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(name, x + 5 * u, ty + 11 * u);
        }
      });
      if (line) { g.strokeStyle = '#c23a22'; g.lineWidth = 4 / view.s; g.setLineDash([10 / view.s, 7 / view.s]); g.beginPath(); g.moveTo(...line[0]); g.lineTo(...line[1]); g.stroke(); g.setLineDash([]); }
      if (more) raf = requestAnimationFrame(draw);
    }
    const setKind = (it, k) => { if (k === 'body') for (const o of S.items) if (o.kind === 'body') o.kind = 'part'; it.kind = k; S.sel = it.id; rows(); draw(); };
    function rows() {
      const shown = S.items.map((it, i) => {
        const pic = Object.assign(fit(it.cv, 128), { className: 'g-thumb' }), group = h('div', { class: 'g-kinds', role: 'group', 'aria-label': `第 ${i + 1} 塊是什麼` }, KINDS.map(([k, t]) => h('button', { type: 'button', class: 'g-kind', 'aria-pressed': String(it.kind === k), style: `--k:${KIND_COLOR[k]}`, text: t, onclick: () => setKind(it, k) })));
        return h('li', { class: it.id === S.sel ? 'g-sel' : '', 'data-id': it.id }, pic, group);
      });
      const keep = list.scrollTop, f = document.activeElement?.closest?.('.g-kind'), at = f && [f.closest('li')?.dataset.id, [...f.parentNode.children].indexOf(f)];
      list.replaceChildren(...shown); list.scrollTop = keep; if (at) list.querySelector(`[data-id="${at[0]}"]`)?.querySelectorAll('.g-kind')[at[1]]?.focus({ preventScroll: true });
      const n = (k) => S.items.filter((i) => i.kind === k).length, b = S.items.find((i) => i.kind === 'body');
      msg.textContent = !b ? '還沒有車身，會先用現成的' : b.piece.h > b.piece.w * 1.35 ? '車子躺著嗎？按「轉正」' : `車身 1、輪胎 ${n('wheel')}、零件 ${n('part')}`;
    }
    function toolbar() {
      const slot = [];
      if (mode === 'merge') slot.push(h('p', { text: picked.size < 2 ? '點兩塊以上，合成一塊' : `選了 ${picked.size} 塊` }), btn('', null, '取消', () => { mode = ''; toolbar(); draw(); }), btn('g-main-btn', 'merge', '合併', join, { disabled: picked.size < 2 }));
      else if (mode === 'cut') slot.push(h('p', { text: '用手指在圖上劃一條線' }), btn('', null, '取消', () => { mode = ''; toolbar(); draw(); }));
      else if (mode === 'line') {
        const r = h('input', { type: 'range', min: 0, max: 100, step: 5, value: S.sens * 100, class: 'g-range', 'aria-label': '抓線條的靈敏度', onchange: () => { S.sens = r.value / 100; const me = ++job; tools.classList.add('g-wait'); say('重新剪圖'); seg.run(S.photo, { sensitivity: S.sens, drawn: S.drawn }).then((res) => { if (me !== job || !alive || screen !== 'sort') return; tools.classList.remove('g-wait'); if (!res.pieces.length) return say('這樣就抓不到圖了，往右一點'); S.res = res; const k = classify(res.pieces); S.items = res.pieces.map((piece, i) => ({ id: nextId++, piece, kind: k[i] })); render(S.items); picked.clear(); rows(); plan(); draw(); }, () => tools.classList.remove('g-wait')); } });
        slot.push(h('span', { text: '只抓粗線' }), r, h('span', { text: '淡線也抓' }), btn('', 'ok', '好', () => { mode = ''; toolbar(); }));
      } else slot.push(btn('', 'merge', '合併', () => { mode = 'merge'; picked = new Set(); toolbar(); draw(); }), btn('', 'cut', '剪開', () => { mode = 'cut'; toolbar(); draw(); }), btn('', 'line', '線條', () => { mode = 'line'; toolbar(); }), btn('', 'turn', '轉正', turn), S.drawn ? btn('', 'pen', '改畫', paint) : btn('', 'camera', '重拍', () => start()));
      tools.dataset.mode = mode; tools.replaceChildren(...slot);
    }
    function turn() { const p = S.photo, o = canvas(p.height, p.width), g = o.getContext('2d', { willReadFrequently: true }); g.translate(o.width, 0); g.rotate(Math.PI / 2); g.drawImage(p, 0, 0); S.photo = o; cutOut(); }
    function join() {
      const on = S.items.filter((i) => picked.has(i.id)), kind = on.some((i) => i.kind === 'body') ? 'body' : 'part', it = { id: nextId++, kind, piece: mergePieces(on.map((i) => i.piece)) };
      S.items = [it, ...S.items.filter((i) => !picked.has(i.id))]; render([it]); mode = ''; S.sel = it.id; toolbar(); rows(); draw(); say('合成一塊了');
    }
    function snip(a, b) {
      let hit = false; const out = [], fresh = [];
      for (const it of S.items) { const parts = cutPiece(it.piece, a[0], a[1], b[0], b[1]); if (parts.length < 2) { out.push(it); continue; } hit = true; const kinds = classify(parts); parts.forEach((piece, i) => { const n = { id: nextId++, piece, kind: i === 0 ? (it.kind === 'wheel' ? 'wheel' : it.kind) : kinds[i] === 'wheel' ? 'wheel' : 'part' }; out.push(n); fresh.push(n); }); }
      if (!hit) return say('這條線沒有剪斷任何圖，要整條劃過去'); S.items = out; render(fresh); mode = ''; toolbar(); rows(); draw(); say('剪開了');
    }
    const at = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left - view.x) / view.s, (e.clientY - r.top - view.y) / view.s]; };
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault(); const p = at(e); if (mode === 'cut') { cv.setPointerCapture(e.pointerId); line = [p, p]; return; }
      let best = null, bd = 22 / view.s; for (const it of S.items) { const q = it.piece, d = Math.hypot(Math.max(q.x - p[0], 0, p[0] - q.x - q.w), Math.max(q.y - p[1], 0, p[1] - q.y - q.h)); if (d < bd || (d === 0 && best && q.area < best.piece.area)) { best = it; bd = d; } }
      if (!best) return;
      if (mode === 'merge') { picked.has(best.id) ? picked.delete(best.id) : picked.add(best.id); toolbar(); } else { S.sel = best.id; rows(); list.querySelector('.g-sel')?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }); }
      draw();
    });
    cv.addEventListener('pointermove', (e) => { if (line) { line[1] = at(e); draw(); } });
    cv.addEventListener('pointerup', () => { if (!line) return; const [a, b] = line; line = null; if (Math.hypot(a[0] - b[0], a[1] - b[1]) * view.s > 20) snip(a, b); draw(); });
    cv.addEventListener('pointercancel', () => { line = null; draw(); });
    go('sort', 1, h('div', { class: 'g-sort' }, wrap, h('div', { class: 'g-side' }, tools, msg, list), h('div', { class: 'g-foot' }, nextBtn)));
    toolbar(); rows(); plan(); draw(); const ro = new ResizeObserver(() => { if (wrap.clientWidth) { plan(); draw(); } }); ro.observe(wrap); leaveBuild = () => { ro.disconnect(); cancelAnimationFrame(raf); };
    if (lift) say(`剪下 ${S.items.length} 塊`);
  }
  const tinted = (c, col) => { const o = canvas(c.width, c.height), g = o.getContext('2d'); g.drawImage(c, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = col; g.fillRect(0, 0, o.width, o.height); return o; };

  // ---------- car model ----------
  // Sizes and x in body widths, part y in body heights, ground in body widths below the body's top.
  function setBody(cr, base, meta) {
    const { rot = 0, flip = false } = meta; cr.body = { ...meta, base, rot, flip, cv: turned(base, rot, flip) };
    const b = cr.body; b.aspect = clamp(b.cv.width / b.cv.height, 0.4, 5); b.prof = profile(pixels(b.cv));
  }
  const settle = (cr) => { cr.ground = groundFor(cr.body.prof, cr.body.aspect, cr.wheels); };
  function freshCar() {
    const cr = { fresh: true, wheels: [{ x: 0.21, size: 0.25 }, { x: 0.79, size: 0.25 }], wheelSrc: { kind: 'stock', id: 'plain' }, parts: [], sel: null, tab: 'body' };
    setBody(cr, drawStock(findStock('body', 'race'), color), { stock: 'race' }); settle(cr); return cr;
  }
  function wheelCanvas(cr, i) {
    const s = cr.wheelSrc;
    if (s.kind === 'items') return (s.cvs[i] || s.cvs[0]);
    if (s.kind === 'stock') { s.cv ||= s.id === 'plain' ? plainWheel() : roundWheel(drawStock(findStock('wheel', s.id), color, 1.6)); return s.cv; }
    const w = cr.wheels[i], b = cr.body.cv, key = [w.x, w.size, cr.ground, b.width, cr.body.rot, cr.body.flip].join(); // lifted out of the body drawing
    if (w.key !== key) {
      const d = w.size * b.width, cx = w.x * b.width, cy = (cr.ground - w.size / 2) * b.width, o = canvas(192, 192), g = o.getContext('2d'); g.beginPath(); g.arc(96, 96, 95, 0, 7); g.fillStyle = '#fff'; g.fill(); g.clip(); g.drawImage(b, cx - d / 2, cy - d / 2, d, d, 0, 0, 192, 192); w.cv = o; w.key = key;
    }
    return w.cv;
  }
  function useBody(cr, it) {
    const tilt = restAngle(it.piece); setBody(cr, trim(it.cv), { item: it.id, rot: Math.abs(tilt) < 0.35 ? -tilt : 0 });
    if (cr.wheelSrc.kind === 'body' || cr.wheelSrc.auto) { cr.wheelSrc = { kind: 'stock', id: 'plain' }; } settle(cr);
  }
  function useDrawnWheels(cr, list) {
    const l = list.slice(0, 2).sort((a, b) => a.piece.x - b.piece.x), bodyIt = S.items.find((i) => i.id === cr.body.item);
    cr.wheelSrc = { kind: 'items', ids: l.map((i) => i.id), cvs: l.map((i) => roundWheel(i.cv)) };
    cr.wheels.forEach((w, n) => { const p = (l[n] || l[0]).piece; w.size = bodyIt ? clamp(Math.max(p.w, p.h) / bodyIt.piece.w, 0.16, 0.36) : 0.25; }); settle(cr);
  }
  /** Wheels drawn on the car: lift them out of the body picture so that they turn, instead of covering them with others. */
  function wheelsOnBody(cr, quiet) {
    const f = findWheels(pixels(cr.body.cv)); if (!f && quiet) return false;
    const a = cr.body.aspect; if (f) { cr.wheels = f.map((w) => ({ x: w.x, size: w.size })); cr.ground = Math.max(...f.map((w) => w.y / a + w.size / 2)); } else { cr.wheels.forEach((w) => { w.size = clamp(w.size, 0.12, 0.26); }); cr.ground = Math.max(...cr.wheels.map((w) => cr.body.prof.bottom(w.x))) / a; }
    cr.wheelSrc = { kind: 'body' }; return !!f;
  }
  function addPart(cr, p) {
    if (cr.parts.length >= MAX_PARTS) { say(`最多 ${MAX_PARTS} 個零件，先拿掉一個`); return; }
    const a = p.cv.width / p.cv.height, top = cr.body.prof.top, asp = cr.body.aspect, used = (x) => cr.parts.some((q) => Math.abs(q.x - x) < 0.07); let where = p.at, x, y;
    if (!where) where = a < 0.75 ? 'roof' : ['back', 'roof', 'nose', 'side'][cr.parts.length % 4];
    const hgt = (p.size / a) * asp; // part height in body heights
    if (where === 'back') x = clamp(p.size * 0.42, 0.08, 0.3); else if (where === 'tail') x = 0; else if (where === 'nose') x = 1; else if (where === 'side') x = 0.5; else { x = 0.45; for (const t of [0.45, 0.6, 0.3, 0.72, 0.18]) if (!used(t)) { x = t; break; } }
    if (where === 'side' || where === 'tail' || where === 'nose') y = (top(clamp(x, 0.04, 0.96)) + cr.body.prof.bottom(clamp(x, 0.04, 0.96))) / 2 + (where === 'side' ? 0.04 : 0); else y = top(x) - hgt / 2 + Math.min(0.12, hgt * 0.16);
    const n = { id: nextId++, x, y: clamp(y, -1, 1.5), size: clamp(p.size, 0.06, 1), rot: 0, flip: false, ...p, at: undefined, born: performance.now() }; cr.parts.push(n); cr.sel = n.id; return n;
  }
  function carFromItems() {
    const by = (k) => S.items.filter((i) => i.kind === k), b = by('body')[0], cr = freshCar(); cr.tab = S.items.length ? 'mine' : 'body';
    if (b) useBody(cr, b);
    if (by('wheel').length) useDrawnWheels(cr, by('wheel')); else if (b && wheelsOnBody(cr, true)) cr.found = true;
    const w = b ? b.piece.w : 500;
    for (const it of by('part').slice(0, MAX_PARTS)) addPart(cr, { item: it.id, cv: it.cv, size: clamp(it.piece.w / w, 0.08, 0.6) });
    cr.sel = null; cr.parts.forEach((p) => { p.born = 0; }); return cr;
  }
  const statsOf = (cr) => statsFor({ aspect: cr.body.aspect, wheels: cr.wheels, parts: cr.parts.map((p) => ({ x: p.x, y: p.y, size: p.size, aspect: p.cv.width / p.cv.height, tag: p.tag })) });

  function toSpec(cr) {
    for (let k = 1; k > 0.2; k *= 0.8) {
      const url = (c, max) => fit(c, Math.round(max * k)).toDataURL('image/png'); let body = cr.body.cv;
      if (cr.wheelSrc.kind === 'body') { // cut the wheel shapes out of the body, as the wheels are separate now
        body = canvas(body.width, body.height); const g = body.getContext('2d'); g.drawImage(cr.body.cv, 0, 0); g.globalCompositeOperation = 'destination-out';
        for (const w of cr.wheels) { g.beginPath(); g.arc(w.x * body.width, (cr.ground - w.size / 2) * body.width, w.size * body.width * 0.5, 0, 7); g.fill(); }
      }
      const order = cr.wheels[0].x <= cr.wheels[1].x ? [0, 1] : [1, 0], plain = cr.wheelSrc.kind === 'stock' && cr.wheelSrc.id === 'plain';
      const spec = cleanCar({
        v: 1, body: { img: url(body, 512), aspect: cr.body.aspect },
        wheels: order.map((i, n) => { const w = cr.wheels[i]; return { slot: ['wheelBack', 'wheelFront'][n], img: plain ? null : url(wheelCanvas(cr, i), 192), x: w.x, y: wheelY(cr.ground, w.size, cr.body.aspect), size: w.size }; }),
        parts: cr.parts.map((p) => { const c = p.flip ? turned(p.cv, 0, true) : p.cv; return { slot: slotFor(p), img: url(c, 256), aspect: c.width / c.height, x: p.x, y: p.y, size: p.size, rot: Math.atan2(Math.sin(p.rot), Math.cos(p.rot)) }; }),
        stats: statsOf(cr).stats,
      });
      if (spec && JSON.stringify(spec).length < BYTES) return spec;
    }
    return null;
  }

  // ---------- 4. build ----------
  function build() {
    car.fresh = false; const cr = car;
    const cv = h('canvas', { class: 'g-stage-cv', tabindex: 0, role: 'img', 'aria-label': '你的車。用方向鍵移動選到的零件。' }), stage = h('div', { class: 'g-stage' }, cv), tools = h('div', { class: 'g-edit', role: 'toolbar', 'aria-label': '調整' }), stats = h('div', { class: 'g-stats' }), tabs = h('div', { class: 'g-tabs' }), bin = h('div', { class: 'g-tiles' });
    const doneBtn = btn('g-main-btn g-big g-done', 'ok', '完成', finish), tryBtn = btn('g-big', 'play', '試開', drive);
    let V = { s: 100, x: 0, y: 0, dpr: 1, w: 1, h: 1 }, raf = 0, run = 0, guide = 0; const ptr = new Map(); let grab = null;

    const layout = () => { V.w = stage.clientWidth || 320; V.h = stage.clientHeight || 220; V.dpr = Math.min(3, devicePixelRatio || 1); cv.width = V.w * V.dpr; cv.height = V.h * V.dpr; frame(); };
    function frame() { const a = cr.body.aspect; V.s = Math.min(V.w * 0.6, V.h * 0.44 * a, V.h * 1.5); V.x = V.w / 2 - V.s / 2; V.y = V.h * 0.86 - Math.max(cr.ground, 1 / a) * V.s; }
    const wy = (i) => cr.ground - cr.wheels[i].size / 2; // wheel centre in body widths
    const redraw = () => { if (!raf) raf = requestAnimationFrame(draw); };
    function draw(now) {
      raf = 0; if (!cv.isConnected) return; const g = cv.getContext('2d'), d = V.dpr; let more = false;
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, V.w, V.h);
      const floor = V.y + cr.ground * V.s; let ox = 0, spin = 0, bob = 0, lean = 0;
      if (run) { const t = (now - run) / 2300; if (t >= 1) run = 0; else { more = true; const span = V.w * 1.15; ox = t < 0.12 ? -t * 160 : t < 0.55 ? ((t - 0.12) / 0.43) ** 2 * span : -span * (1 - (t - 0.55) / 0.45) ** 3; spin = (ox + (t > 0.55 ? 2 * span : 0)) / (V.s * 0.12); bob = Math.abs(Math.sin(t * 40)) * 3; lean = t < 0.12 ? -t * 0.5 : t < 0.55 ? -0.05 : 0.03 * (1 - t); } }
      g.strokeStyle = 'rgba(46,38,34,.28)'; g.lineWidth = 3; g.setLineDash([16, 12]); g.beginPath(); g.moveTo(0, floor + 2); g.lineTo(V.w, floor + 2); g.stroke(); g.setLineDash([]);
      g.save(); g.translate(V.x + ox + V.s / 2, floor); g.rotate(lean); g.translate(-V.s / 2, -(floor - V.y) - bob);
      g.fillStyle = 'rgba(60,34,12,.22)'; g.beginPath(); g.ellipse(V.s / 2, floor - V.y + 3 + bob, V.s * 0.5, 6, 0, 0, 7); g.fill();
      const sh = (on) => { g.shadowColor = on ? 'rgba(50,28,8,.42)' : 'transparent'; g.shadowBlur = 7 * d; g.shadowOffsetY = 4 * d; };
      const part = (p) => { const age = now - (p.born || 0), pop = !still() && age < 280 ? 1 + 0.35 * (1 - age / 280) : 1; if (pop !== 1) more = true; const w = p.size * V.s, hh = w * p.cv.height / p.cv.width; g.save(); g.translate(p.x * V.s, p.y * V.s / cr.body.aspect); g.rotate(p.rot); if (p.flip) g.scale(-1, 1); g.scale(pop, pop); sh(true); g.drawImage(p.cv, -w / 2, -hh / 2, w, hh); g.restore(); };
      const behind = (p) => slotFor(p) !== 'side' && slotFor(p) !== 'front';
      cr.parts.filter(behind).forEach(part); sh(true);
      let bcv = cr.body.cv; g.drawImage(bcv, 0, 0, V.s, V.s / cr.body.aspect); sh(false); cr.parts.filter((p) => !behind(p)).forEach(part);
      cr.wheels.forEach((w, i) => { const D = w.size * V.s; g.save(); g.translate(w.x * V.s, wy(i) * V.s); g.rotate(spin); if (cr.wheelSrc.kind !== 'body') sh(true); g.drawImage(wheelCanvas(cr, i), -D / 2, -D / 2, D, D); g.restore(); });
      if (!run) selection(g);
      g.restore(); if (more) redraw();
    }
    function selection(g) {
      g.strokeStyle = '#c23a22'; g.lineWidth = 3; g.setLineDash([8, 6]);
      if (guide) { g.save(); g.strokeStyle = '#1c6fc4'; g.beginPath(); g.moveTo(-V.s * 0.2, cr.ground * V.s); g.lineTo(V.s * 1.2, cr.ground * V.s); g.stroke(); g.restore(); }
      const s = cr.sel; if (s === 'body') g.strokeRect(-5, -5, V.s + 10, V.s / cr.body.aspect + 10);
      else if (s === 'w0' || s === 'w1') { const i = +s[1], w = cr.wheels[i]; g.beginPath(); g.arc(w.x * V.s, wy(i) * V.s, w.size * V.s / 2 + 5, 0, 7); g.stroke(); }
      else { const p = cr.parts.find((q) => q.id === s); if (p) { const w = p.size * V.s + 10, hh = p.size * V.s * p.cv.height / p.cv.width + 10; g.save(); g.translate(p.x * V.s, p.y * V.s / cr.body.aspect); g.rotate(p.rot); g.strokeRect(-w / 2, -hh / 2, w, hh); g.restore(); } }
      g.setLineDash([]);
    }

    // --- pointer: one finger drags, two scale and turn ---
    const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - V.x) / V.s, y: (e.clientY - r.top - V.y) / V.s }; };
    function hit(p) {
      const slack = 12 / V.s, dist = (q) => { const c = Math.cos(-q.rot), s = Math.sin(-q.rot), dx = p.x - q.x, dy = p.y - q.y / cr.body.aspect, x = Math.abs(dx * c - dy * s), y = Math.abs(dx * s + dy * c); return Math.max(x - q.size / 2, y - q.size * q.cv.height / q.cv.width / 2); };
      const cur = cr.parts.find((q) => q.id === cr.sel); if (cur && dist(cur) < slack) return cur.id;
      for (const i of [1, 0]) if (Math.hypot(p.x - cr.wheels[i].x, p.y - wy(i)) < cr.wheels[i].size / 2 + slack * 0.6) return 'w' + i;
      let best = null, bd = slack; for (const q of cr.parts) { const v = Math.max(0, dist(q)); if (v < bd || (v === 0 && best && q.size < best.size)) { best = q; bd = v; } } if (best) return best.id;
      return p.x > -0.02 && p.x < 1.02 && p.y > -0.02 && p.y < 1 / cr.body.aspect + 0.02 ? 'body' : null;
    }
    const cur = () => (cr.sel === 'body' ? { t: 'body', o: cr.body } : cr.sel === 'w0' || cr.sel === 'w1' ? { t: 'wheel', o: cr.wheels[+cr.sel[1]], i: +cr.sel[1] } : ((o) => o && { t: 'part', o })(cr.parts.find((q) => q.id === cr.sel)));
    function begin() { const c = cur(), l = [...ptr.values()]; if (!c || c.t === 'body') { grab = null; return; } grab = { l: l.map((p) => ({ ...p })), x: c.o.x, y: c.o.y, size: c.o.size, rot: c.o.rot || 0, ground: cr.ground }; }
    function moveWheel(i, x, ground) {
      const w = cr.wheels[i], o = cr.wheels[1 - i], gap = (w.size + o.size) / 2 + 0.01; x = clamp(x, 0.04, 0.96); if (Math.abs(x - o.x) < gap) x = clamp(o.x + (i ? gap : -gap), 0.04, 0.96); w.x = x;
      const was = cr.ground; settle(cr); const natural = cr.ground; cr.ground = clamp(ground ?? was, 0.5 / cr.body.aspect, 1.3 / cr.body.aspect); guide = Math.abs(cr.ground - natural) < 0.035 ? 1 : 0; if (guide) cr.ground = natural;
      if (cr.wheelSrc.kind === 'body') cr.ground = ground ?? was; // stay on the drawn wheel
    }
    cv.addEventListener('pointerdown', (e) => { e.preventDefault(); cv.focus({ preventScroll: true }); run = 0; cv.setPointerCapture?.(e.pointerId); const p = pos(e); if (!ptr.size) { cr.sel = hit(p); edit(); tiles(); } if (ptr.size < 2) ptr.set(e.pointerId, p); begin(); redraw(); });
    cv.addEventListener('pointermove', (e) => {
      if (!ptr.has(e.pointerId)) return; ptr.set(e.pointerId, pos(e)); const c = cur(); if (!grab || !c) return; const l = [...ptr.values()], a = grab.l; let dx = l[0].x - a[0].x, dy = l[0].y - a[0].y;
      if (l.length > 1 && a.length > 1) {
        const v0 = [a[1].x - a[0].x, a[1].y - a[0].y], v1 = [l[1].x - l[0].x, l[1].y - l[0].y], k = Math.hypot(...v1) / (Math.hypot(...v0) || 1); dx = (l[0].x + l[1].x - a[0].x - a[1].x) / 2; dy = (l[0].y + l[1].y - a[0].y - a[1].y) / 2;
        resize(c, grab.size * k); if (c.t === 'part') { let r = grab.rot + Math.atan2(v1[1], v1[0]) - Math.atan2(v0[1], v0[0]); const q = Math.round(r / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(r - q) < 0.09) r = q; c.o.rot = r; }
      }
      if (c.t === 'part') { c.o.x = clamp(grab.x + dx, -0.4, 1.4); c.o.y = clamp(grab.y + dy * cr.body.aspect, -0.95, 1.4); } else if (l.length === 1) moveWheel(c.i, grab.x + dx, grab.ground + dy);
      redraw();
    });
    const up = (e) => { if (!ptr.delete(e.pointerId)) return; guide = 0; begin(); redraw(); numbers(); }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('keydown', (e) => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], c = cur(); if (e.key === 'Delete' || e.key === 'Backspace') return remove(); if (!m || !c || c.t === 'body') return; e.preventDefault(); if (c.t === 'part') { c.o.x = clamp(c.o.x + m[0] * 0.02, -0.4, 1.4); c.o.y = clamp(c.o.y + m[1] * 0.04, -0.95, 1.4); } else moveWheel(c.i, c.o.x + m[0] * 0.02, cr.ground + m[1] * 0.02); guide = 0; redraw(); numbers(); });

    function resize(c, v) { if (c.t === 'part') c.o.size = clamp(v, 0.06, 1); else if (c.t === 'wheel') { const free = cr.ground; c.o.size = clamp(v, 0.12, 0.46); if (cr.wheelSrc.kind === 'body') cr.ground = free; else settle(cr); } }
    function remove() { const c = cur(); if (c?.t !== 'part') return; cr.parts = cr.parts.filter((p) => p !== c.o); cr.sel = null; all(); }
    function spinBody(r) { const b = cr.body; setBody(cr, b.base, { stock: b.stock, item: b.item, rot: r, flip: b.flip }); if (cr.wheelSrc.kind === 'body') wheelsOnBody(cr, false); else settle(cr); frame(); }
    function edit() {
      const c = cur(), act = (f) => () => { f(); redraw(); numbers(); }; let l;
      if (!c) l = [h('p', { text: '點車上的東西來調整' }), btn('g-new', 'camera', '換一張圖', start)];
      else if (c.t === 'body') l = [btn('', 'flip', '車頭換邊', act(() => { const b = cr.body, f = !b.flip; setBody(cr, b.base, { stock: b.stock, item: b.item, rot: b.rot, flip: f }); cr.wheels = cr.wheels.map((w) => ({ x: 1 - w.x, size: w.size })).reverse(); if (cr.wheelSrc.cvs) { cr.wheelSrc.cvs.length > 1 && cr.wheelSrc.cvs.reverse(); } for (const p of cr.parts) { p.x = 1 - p.x; p.flip = !p.flip; p.rot = -p.rot; } if (cr.wheelSrc.kind !== 'body') settle(cr); frame(); })),
        btn('', 'ccw', '往左轉', act(() => spinBody(cr.body.rot + (cr.body.flip ? 1 : -1) * Math.PI / 36))), btn('', 'cw', '往右轉', act(() => spinBody(cr.body.rot + (cr.body.flip ? -1 : 1) * Math.PI / 36)))];
      else { l = [btn('', 'minus', '變小', act(() => resize(c, c.o.size / 1.12))), btn('', 'plus', '變大', act(() => resize(c, c.o.size * 1.12)))]; if (c.t === 'part') l.push(btn('', 'ccw', '左轉', act(() => { c.o.rot -= Math.PI / 12; })), btn('', 'cw', '右轉', act(() => { c.o.rot += Math.PI / 12; })), btn('', 'flip', '翻面', act(() => { c.o.flip = !c.o.flip; c.o.rot = -c.o.rot; })), btn('', 'bin', '拿掉', remove)); else l.push(btn('', null, '兩輪一樣大', act(() => { const o = cr.wheels[1 - c.i]; o.size = c.o.size; if (cr.wheelSrc.kind !== 'body') settle(cr); }))); }
      tools.replaceChildren(...l);
    }
    function numbers() {
      const { stats: v, why } = statsOf(cr);
      stats.replaceChildren(h('dl', null, Object.entries(STAT_NAMES).map(([k, t]) => h('div', null, h('dt', { text: t }), h('dd', { 'aria-label': `${v[k]}，最高 5` }, [1, 2, 3, 4, 5].map((n) => h('i', { class: n <= v[k] ? 'g-f' : '' })))))), h('p', { text: why.length ? why.join('；') : '很平均的一台車' }));
    }
    const tile = (cvs, name, on, active) => { const b = h('button', { type: 'button', class: 'g-tile', 'aria-pressed': active == null ? null : String(!!active), onclick: on }, Object.assign(cvs, { className: 'g-pic' }), h('span', { text: name })); return b; };
    function tiles() {
      const T = [['mine', '我畫的'], ['body', '車身'], ['wheel', '輪胎'], ['part', '零件']].filter(([k]) => k !== 'mine' || S.items.some((i) => i.kind !== 'none')); if (!T.some(([k]) => k === cr.tab)) cr.tab = 'body';
      tabs.replaceChildren(...T.map(([k, t]) => h('button', { type: 'button', class: 'g-tab', 'aria-pressed': String(cr.tab === k), text: t, onclick: () => { cr.tab = k; bin.scrollLeft = 0; tiles(); } })));
      const col = (c) => fit(c, 150); let l;
      if (cr.tab === 'mine') l = S.items.filter((i) => i.kind !== 'none').map((it) => {
        const p = cr.parts.find((q) => q.item === it.id), on = it.kind === 'body' ? cr.body.item === it.id : it.kind === 'wheel' ? cr.wheelSrc.ids?.includes(it.id) : !!p;
        return tile(col(it.cv), KINDS.find((k) => k[0] === it.kind)[1], () => { if (it.kind === 'body') { if (!on) { useBody(cr, it); if (cr.wheelSrc.id === 'plain') wheelsOnBody(cr, true); frame(); } cr.sel = 'body'; } else if (it.kind === 'wheel') { if (!on) { const o = S.items.filter((i) => i.kind === 'wheel' && i !== it && cr.wheelSrc.ids?.includes(i.id)); useDrawnWheels(cr, [it, ...o]); } cr.sel = 'w0'; } else if (p) cr.sel = p.id; else { const b = S.items.find((i) => i.kind === 'body'); addPart(cr, { item: it.id, cv: it.cv, size: clamp(it.piece.w / (b?.piece.w || 500), 0.08, 0.6) }); } all(); }, on);
      });
      else if (cr.tab === 'body') l = STOCK.body.map((s) => tile(col(drawStock(s, color, 0.6)), s.name, () => { setBody(cr, drawStock(s, color), { stock: s.id }); if (cr.wheelSrc.kind === 'body') { cr.wheelSrc = { kind: 'stock', id: 'plain' }; cr.wheels = [{ x: 0.21, size: 0.25 }, { x: 0.79, size: 0.25 }]; } settle(cr); frame(); cr.sel = null; all(); }, cr.body.stock === s.id));
      else if (cr.tab === 'wheel') {
        l = STOCK.wheel.map((s) => tile(col(drawStock(s, color, 1)), s.name, () => { cr.wheelSrc = { kind: 'stock', id: s.id }; settle(cr); cr.sel = 'w0'; all(); }, cr.wheelSrc.kind === 'stock' && cr.wheelSrc.id === s.id));
        if (cr.body.item) { const c = canvas(150, 90), g = c.getContext('2d'), f = fit(cr.body.cv, 140); g.drawImage(f, (150 - f.width) / 2, (90 - f.height) / 2); l.unshift(Object.assign(tile(c, '輪胎已經畫在車上', () => { const ok = wheelsOnBody(cr, false); cr.sel = 'w0'; all(); say(ok ? '找到車上的輪胎，會轉了' : '把紅圈拖到畫好的輪胎上，再調大小', 4200); }, cr.wheelSrc.kind === 'body'), {})); l[0].classList.add('g-wide'); }
      } else l = STOCK.part.map((s) => tile(col(drawStock(s, color, 1)), s.name, () => { addPart(cr, { stock: s.id, cv: drawStock(s, color), size: s.size, at: s.at, tag: s.tag }); all(); }));
      const keep = bin.scrollLeft; bin.replaceChildren(...l); bin.scrollLeft = keep;
    }
    const all = () => { edit(); tiles(); numbers(); redraw(); };
    function drive() { if (still()) return say('這台車可以跑了'); cr.sel = null; edit(); run = performance.now(); redraw(); }
    function finish() {
      const spec = toSpec(cr); if (!spec) return say('車子的圖太大了，拿掉一些零件再試一次', 4000);
      onDone?.(spec, { garage: 1, car: cr, items: S.items, photo: S.photo, res: S.res, sens: S.sens, color });
    }
    go('build', 2, h('div', { class: 'g-build' }, h('div', { class: 'g-left' }, stage, tools), h('div', { class: 'g-right' }, h('div', { class: 'g-bin' }, tabs, bin), stats), h('div', { class: 'g-foot' }, tryBtn, doneBtn)));
    const ro = new ResizeObserver(() => { if (stage.clientWidth) { layout(); redraw(); } }); ro.observe(stage); leaveBuild = () => { ro.disconnect(); cancelAnimationFrame(raf); };
    layout(); all(); if (cr.found) { cr.found = false; say('找到車上的輪胎，會轉了', 4200); }
  }

  // ---------- open: draft, finished CarSpec, or new ----------
  async function restore(d) {
    if (d?.garage && d.car) { Object.assign(S, { items: d.items, photo: d.photo, res: d.res, sens: d.sens }); car = d.car; nextId = 1 + Math.max(0, ...S.items.map((i) => i.id), ...car.parts.map((p) => p.id)); return true; }
    const spec = cleanCar(d); if (!spec) return false;
    const [b, w0, w1, ...ps] = await Promise.all([spec.body.img, spec.wheels[0].img, spec.wheels[1].img, ...spec.parts.map((p) => p.img)].map((u) => u && fromURL(u)));
    const cr = freshCar(); setBody(cr, b, { stock: 'saved' }); cr.wheels = spec.wheels.map((w) => ({ x: w.x, size: w.size })); if (w0 || w1) cr.wheelSrc = { kind: 'items', cvs: [w0 || w1, w1 || w0] };
    cr.ground = spec.wheels[0].y / cr.body.aspect + spec.wheels[0].size / 2; cr.parts = spec.parts.map((p, i) => ({ id: nextId++, cv: ps[i], x: p.x, y: p.y, size: p.size, rot: p.rot, flip: false })); car = cr; return true;
  }
  if (initial) restore(initial).then((ok) => { if (alive) ok ? build() : start(); }, () => alive && start()); else start();
  listen(document, 'gesturestart', (e) => { if (root.contains(e.target)) e.preventDefault(); }); // iOS page zoom

  return { destroy() { if (!alive) return; alive = false; job++; leaveBuild?.(); clearTimeout(sayT); seg.stop(); off.forEach((f) => f()); root.remove(); } };
}
