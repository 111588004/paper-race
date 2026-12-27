// 2D art used on the cars: stock wheel hub, seat flag, and the default cardboard car.
import { COLORS } from '/shared/protocol.js';
import { canvas, FONT, INK, rng } from './util.js';

export function wheelFace(g, s, img, color) {
  const r = s / 2;
  g.fillStyle = '#3a3431'; g.fillRect(0, 0, s, s);
  if (img) { g.fillStyle = '#fffaf0'; g.beginPath(); g.arc(r, r, r, 0, 7); g.fill(); const a = img.naturalWidth / img.naturalHeight || 1, w = a > 1 ? s : s * a, h = a > 1 ? s / a : s; g.drawImage(img, r - w / 2, r - h / 2, w, h); return; }
  g.fillStyle = '#fff3da'; g.beginPath(); g.arc(r, r, r * 0.94, 0, 7); g.fill();            // stock: painted cotton-reel hub
  g.fillStyle = color; for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(r, r); g.arc(r, r, r * 0.78, k * 1.2566, k * 1.2566 + 0.62); g.closePath(); g.fill(); }
  g.fillStyle = '#fff3da'; g.beginPath(); g.arc(r, r, r * 0.3, 0, 7); g.fill();
  g.fillStyle = INK; g.beginPath(); g.arc(r, r, r * 0.13, 0, 7); g.fill();
}

export function flagFace(g, w, h, seat, color) {
  g.fillStyle = '#fffaf0'; g.fillRect(0, 0, w, h);
  g.fillStyle = color; g.fillRect(w * 0.05, h * 0.075, w * 0.9, h * 0.85);
  g.font = `900 ${h * 0.86}px "Arial Rounded MT Bold", "Arial Black", ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.strokeStyle = INK; g.lineWidth = h * 0.15; g.strokeText(seat + 1, w / 2, h * 0.54); g.fillStyle = '#fff'; g.fillText(seat + 1, w / 2, h * 0.54);
}

// A cut-up delivery box with crayon on it and a cheerful driver, for players who have not made a car.
export function cardboardCar(seat = 0) {
  const W = 540, H = 270, c = canvas(W, H), g = c.getContext('2d'), r = rng(seat * 77 + 5), color = COLORS[seat] || COLORS[0];
  const poly = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  const wob = (pts) => pts.map(([x, y]) => [x + (r() - 0.5) * 5, y + (r() - 0.5) * 5]);
  const hull = [[16, 236], [12, 148], [96, 132], [104, 96], [150, 28], [330, 24], [392, 124], [506, 142], [526, 168], [522, 238]];
  g.lineJoin = g.lineCap = 'round';
  poly([[30, 146], [2, 62], [40, 54], [84, 138]]); g.fillStyle = '#b97f42'; g.fill(); g.lineWidth = 7; g.strokeStyle = INK; g.stroke();   // box flap = tail fin
  poly(hull); g.fillStyle = '#d9a563'; g.fill();
  g.save(); g.clip();
  g.strokeStyle = 'rgba(126,82,36,.2)'; g.lineWidth = 3; for (let x = 4; x < W; x += 13) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + r() * 3, H); g.stroke(); }
  g.strokeStyle = color; g.lineWidth = 15;                                                                    // crayon scribble stripe
  g.beginPath(); g.moveTo(0, 196); for (let x = 0; x <= W; x += 17) g.lineTo(x, 196 + (Math.round(x / 17) % 2 ? 13 : -13)); g.stroke();
  g.fillStyle = 'rgba(246,226,170,.9)'; g.save(); g.translate(270, 26); g.rotate(-0.03); g.fillRect(-26, -20, 52, 240); g.restore();   // packing tape
  g.restore();
  g.fillStyle = '#cdeaf0'; g.strokeStyle = INK; g.lineWidth = 7;
  poly(wob([[134, 122], [168, 52], [240, 50], [240, 122]])); g.fill(); g.stroke();
  poly(wob([[300, 122], [300, 48], [320, 48], [366, 122]])); g.fill(); g.stroke();
  g.fillStyle = '#ffd9b0'; g.beginPath(); g.arc(196, 92, 26, 0, 7); g.fill(); g.lineWidth = 5; g.stroke();      // driver
  g.fillStyle = INK; for (const x of [192, 208]) { g.beginPath(); g.arc(x, 88, 3.6, 0, 7); g.fill(); }
  g.beginPath(); g.arc(200, 95, 10, 0.2, 2.6); g.stroke();
  g.fillStyle = color; g.beginPath(); g.arc(195, 80, 27, Math.PI, 0); g.fill(); g.stroke();
  g.fillStyle = '#ffe680'; g.beginPath(); g.arc(496, 172, 17, 0, 7); g.fill(); g.lineWidth = 6; g.stroke();
  poly(hull); g.lineWidth = 9; g.stroke();
  g.beginPath(); g.moveTo(470, 214); g.quadraticCurveTo(496, 226, 516, 208); g.stroke();                       // grin
  return { v: 1, canvas: c, body: { img: c, aspect: W / H }, wheels: [{ slot: 'wheelBack', img: null, x: 0.21, y: 0.93, size: 0.26 }, { slot: 'wheelFront', img: null, x: 0.79, y: 0.93, size: 0.26 }], parts: [] };
}
