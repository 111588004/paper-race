// 2D drawing helpers: paper textures, the default cardboard car, flat car previews for the lobby and podium.
import { COLORS } from '/shared/protocol.js';
export const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const PAPER = '#fdf9ef', INK = '#2b2622';

// Resolves to an <img>, or null when the data is broken. Never rejects, never hangs.
export function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const i = new Image(), t = setTimeout(() => resolve(null), 5000), done = (v) => { clearTimeout(t); resolve(v); };
    i.onload = () => done(i.naturalWidth > 0 && i.naturalHeight > 0 ? i : null);
    i.onerror = () => done(null);
    i.src = src;
  });
}

export function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function wheelFace(g, x, y, r, img) {
  g.save();
  g.beginPath(); g.arc(x, y, r, 0, 7);
  g.fillStyle = img ? PAPER : '#37322f'; g.fill();
  if (img) { g.clip(); g.drawImage(img, x - r, y - r, r * 2, r * 2); } else {
    g.fillStyle = '#efe6d3'; g.beginPath(); g.arc(x, y, r * 0.52, 0, 7); g.fill();
    g.strokeStyle = '#37322f'; g.lineWidth = r * 0.14; g.lineCap = 'round';
    for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3 + 0.3; g.beginPath(); g.moveTo(x - Math.cos(a) * r * 0.4, y - Math.sin(a) * r * 0.4); g.lineTo(x + Math.cos(a) * r * 0.4, y + Math.sin(a) * r * 0.4); g.stroke(); }
  }
  g.restore();
}

// Corrugated cardboard box car, for players who have not made one.
export function cardboardCar(seat = 0) {
  const c = canvas(420, 200), g = c.getContext('2d'), r = rng(seat * 77 + 5);
  const path = () => { g.beginPath(); g.moveTo(14, 178); g.lineTo(12, 104); g.lineTo(92, 92); g.lineTo(136, 24); g.lineTo(272, 20); g.lineTo(322, 90); g.lineTo(404, 106); g.lineTo(408, 180); g.closePath(); };
  path(); g.fillStyle = '#cf9d62'; g.fill();
  g.save(); g.clip();
  g.strokeStyle = 'rgba(120,78,34,.28)'; g.lineWidth = 3;
  for (let x = 4; x < 420; x += 11) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + r() * 3, 200); g.stroke(); }
  g.fillStyle = COLORS[seat] || COLORS[0]; g.fillRect(0, 122, 420, 24);
  g.restore();
  g.strokeStyle = INK; g.lineWidth = 7; g.lineJoin = 'round'; path(); g.stroke();
  g.fillStyle = '#d8eef2';
  for (const p of [[[122, 92], [150, 42], [198, 40], [198, 92]], [[212, 92], [212, 40], [260, 38], [298, 92]]]) { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke(); }
  return { v: 1, body: { img: c.toDataURL(), aspect: 2.1 }, wheels: [{ slot: 'wheelBack', img: null, x: 0.22, y: 0.95, size: 0.23 }, { slot: 'wheelFront', img: null, x: 0.79, y: 0.95, size: 0.23 }], parts: [], stats: { speed: 3, accel: 3, grip: 3, weight: 3 } };
}

// Flat side view of a CarSpec, fitted into a canvas.
export async function drawPreview(cv, spec, seat = 0) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  let body = await loadImage(spec?.body?.img);
  if (!body) { spec = cardboardCar(seat); body = await loadImage(spec.body.img); }
  const bw = 1, bh = 1 / spec.body.aspect;
  const parts = [];
  for (const p of spec.parts) parts.push({ p, img: await loadImage(p.img) });
  const wheels = [];
  for (const w of spec.wheels) wheels.push({ w, img: await loadImage(w.img) });
  let x0 = 0, x1 = 1, y0 = 0, y1 = bh;
  const grow = (x, y, rx, ry) => { x0 = Math.min(x0, x - rx); x1 = Math.max(x1, x + rx); y0 = Math.min(y0, y - ry); y1 = Math.max(y1, y + ry); };
  for (const { p } of parts) { const r = Math.min(0.6, Math.hypot(p.size, p.size / p.aspect) / 2); grow(p.x, p.y * bh, r, r); }
  for (const { w } of wheels) grow(w.x, w.y * bh, w.size / 2, w.size / 2);
  const s = Math.min(W * 0.94 / (x1 - x0), H * 0.94 / (y1 - y0)), ox = (W - (x1 - x0) * s) / 2 - x0 * s, oy = (H - (y1 - y0) * s) / 2 - y0 * s;
  g.clearRect(0, 0, W, H);
  g.save();
  g.shadowColor = PAPER; g.shadowBlur = 0;
  if (body) g.drawImage(body, ox, oy, bw * s, bh * s);
  for (const { p, img } of parts) if (img) { g.save(); g.translate(ox + p.x * s, oy + p.y * bh * s); g.rotate(p.rot); g.drawImage(img, -p.size * s / 2, -p.size / p.aspect * s / 2, p.size * s, p.size / p.aspect * s); g.restore(); }
  for (const { w, img } of wheels) wheelFace(g, ox + w.x * s, oy + w.y * bh * s, w.size * s / 2, img);
  g.restore();
}
