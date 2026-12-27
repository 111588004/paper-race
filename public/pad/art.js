// Marker digits and the flat car drawing, both as inline SVG.
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  e.append(...kids);
  return e;
}

const DIGITS = [
  'M30 12C12 12 9 34 10 52C11 72 16 89 31 89C47 88 51 66 50 47C49 28 45 11 28 13',
  'M17 29C24 25 30 18 34 11C33 36 34 62 33 90',
  'M12 30C14 15 27 9 38 13C52 19 48 37 39 50C31 62 19 74 11 88C24 85 38 87 51 86',
  'M13 17C26 9 46 11 45 28C44 41 33 46 24 47C38 46 50 54 49 69C47 88 25 94 11 82',
  'M38 90C37 64 38 38 38 11C29 29 19 46 9 62C23 61 38 62 53 61',
  'M48 13C37 12 27 13 17 13C16 25 14 36 13 47C25 38 47 41 49 62C50 84 27 95 10 82',
  'M42 11C25 20 11 40 11 62C11 80 21 90 32 89C46 88 52 74 48 62C43 47 22 48 13 62',
];
export function digit(n) {
  const s = svg('svg', { viewBox: '0 0 60 100', class: 'digit', role: 'img', 'aria-label': String(n) });
  if (DIGITS[n]) s.append(svg('path', { d: DIGITS[n] }));
  else {
    const q = svg('path', { d: 'M14 52C24 49 36 51 46 49' });
    s.append(q);
    s.setAttribute('aria-label', '未定');
  }
  return s;
}
export const setDigit = (el, n) => {
  if (el.dataset.n === String(n)) return;
  el.dataset.n = n;
  el.replaceChildren(digit(n));
};

function stockWheel(cx, cy, r) {
  return svg('g', {},
    svg('circle', { cx, cy, r, fill: '#2e2622' }),
    svg('circle', { cx, cy, r: r * 0.55, fill: '#fffaf0' }),
    svg('circle', { cx, cy, r: r * 0.18, fill: '#2e2622' }));
}

// Default cardboard car; the flag takes the player's colour.
export function cardboardCar(color = '#e8452c') {
  const ink = { stroke: '#2e2622', 'stroke-width': 1.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
  return svg('svg', { viewBox: '-3 -17 106 66', role: 'img', 'aria-label': '紙箱車' },
    svg('path', { ...ink, d: 'M14 14L12 -13', fill: 'none' }),
    svg('path', { ...ink, d: 'M12 -13L28 -9L13 -3z', fill: color }),
    svg('path', { ...ink, d: 'M3 38L2 20L17 15L30 2L62 3L73 17L95 21L97 38z', fill: '#cf9d63' }),
    svg('path', { d: 'M3 32L97 32L97 38L3 38z', fill: '#b98249' }),
    svg('path', { ...ink, d: 'M24 16L33 6L46 6.5L46 17zM51 7L60 7.3L67 17L51 17z', fill: '#fffaf0' }),
    svg('path', { d: 'M8 26h5M17 26h5M26 26h5M35 26h5M44 26h5M53 26h5M62 26h5M71 26h5M80 26h5', stroke: '#8f6231', 'stroke-width': 1, fill: 'none' }),
    stockWheel(22, 38, 10), stockWheel(78, 38, 10));
}

// Draws a cleaned CarSpec. Units: body width = 100.
export function carSvg(car, color) {
  if (!car) return cardboardCar(color);
  const W = 100, H = 100 / car.body.aspect;
  let x0 = 0, y0 = 0, x1 = W, y1 = H;
  const grow = (cx, cy, w, h, rot = 0) => {
    const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    const bw = (w * c + h * s) / 2, bh = (w * s + h * c) / 2;
    x0 = Math.min(x0, cx - bw); x1 = Math.max(x1, cx + bw);
    y0 = Math.min(y0, cy - bh); y1 = Math.max(y1, cy + bh);
  };
  const image = (href, cx, cy, w, h, rot = 0) => {
    const a = { href, x: cx - w / 2, y: cy - h / 2, width: w, height: h, preserveAspectRatio: 'none' };
    if (rot) a.transform = `rotate(${rot * 180 / Math.PI} ${cx} ${cy})`;
    return svg('image', a);
  };
  const g = [image(car.body.img, W / 2, H / 2, W, H)];
  for (const p of car.parts) {
    const w = p.size * W, h = w / p.aspect;
    grow(p.x * W, p.y * H, w, h, p.rot);
    g.push(image(p.img, p.x * W, p.y * H, w, h, p.rot));
  }
  for (const w of car.wheels) {
    const d = w.size * W, cx = w.x * W, cy = w.y * H;
    grow(cx, cy, d, d);
    g.push(w.img ? image(w.img, cx, cy, d, d) : stockWheel(cx, cy, d / 2));
  }
  return svg('svg', { viewBox: `${x0 - 2} ${y0 - 2} ${x1 - x0 + 4} ${y1 - y0 + 4}`, role: 'img', 'aria-label': '我的車' }, ...g);
}
