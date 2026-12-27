// Development only (?mock=1&bots=6): fake phones inside the page, no server needed.
import { TIRES, UPGRADES } from '/shared/protocol.js';
import { drive } from './ai.js';

const draw = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.lineWidth = 9; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#2b2622'; fn(g); return c.toDataURL(); };
const poly = (g, pts, fill) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = fill; g.fill(); g.stroke(); };
const circ = (g, x, y, r, fill) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); g.stroke(); };
const part = (slot, img, aspect, x, y, size, rot = 0) => ({ slot, img, aspect, x, y, size, rot });
const wheel = (a, b) => draw(120, 120, (g) => { circ(g, 60, 60, 52, a); circ(g, 60, 60, 22, b); g.beginPath(); g.moveTo(60, 12); g.lineTo(60, 108); g.moveTo(12, 60); g.lineTo(108, 60); g.stroke(); });
const wh = (img, s = 0.24, y = 0.95, a = 0.2, b = 0.8) => [{ slot: 'wheelBack', img, x: a, y, size: s }, { slot: 'wheelFront', img, x: b, y, size: s }];
const st = (speed, accel, grip, weight) => ({ speed, accel, grip, weight });
export function testCars() {
  const star = draw(120, 120, (g) => poly(g, Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 22 : 52; return [60 + Math.cos(a) * r, 60 + Math.sin(a) * r]; }), '#ffd23f'));
  return [
    { v: 1, body: { aspect: 2.2, img: draw(440, 200, (g) => { poly(g, [[10, 170], [20, 100], [110, 90], [160, 25], [280, 25], [330, 92], [425, 110], [430, 170]], '#e8452c'); poly(g, [[140, 88], [172, 42], [215, 42], [215, 88]], '#cdeaf5'); poly(g, [[232, 88], [232, 42], [272, 42], [305, 88]], '#cdeaf5'); }) }, wheels: wh(wheel('#fff', '#2f7de1')), parts: [part('back', draw(120, 100, (g) => poly(g, [[8, 8], [112, 20], [100, 46], [60, 46], [70, 92], [40, 92], [34, 44], [8, 36]], '#f5b700')), 1.2, 0.05, 0.3, 0.2)], stats: st(5, 2, 2, 3) },
    { v: 1, body: { aspect: 2.0, img: draw(440, 220, (g) => { poly(g, [[14, 160], [60, 110], [120, 150], [150, 80], [260, 70], [300, 15], [400, 20], [428, 62], [390, 92], [330, 92], [330, 200], [40, 200]], '#5bbf5a'); circ(g, 372, 45, 9, '#fff'); for (let i = 0; i < 5; i++) poly(g, [[130 + i * 34, 82], [150 + i * 34, 45], [168 + i * 34, 80]], '#ff9b3d'); }) }, wheels: wh(null, 0.26, 1, 0.24, 0.68), parts: [], stats: st(2, 5, 2, 3) },
    { v: 1, body: { aspect: 2.6, img: draw(460, 250, (g) => { g.beginPath(); g.moveTo(20, 60); g.quadraticCurveTo(230, 210, 440, 30); g.lineTo(450, 60); g.quadraticCurveTo(250, 330, 12, 84); g.closePath(); g.fillStyle = '#ffdc3c'; g.fill(); g.stroke(); }) }, wheels: wh(wheel('#ffb4d0', '#fff'), 0.2, 0.9, 0.28, 0.72), parts: [part('top', star, 1, 0.5, 0.05, 0.22)], stats: st(3, 3, 3, 1) },
    { v: 1, body: { aspect: 1.5, img: draw(360, 240, (g) => { poly(g, [[14, 20], [340, 20], [346, 220], [14, 220]], '#3aa7e0'); for (let i = 0; i < 3; i++) poly(g, [[36 + i * 80, 48], [96 + i * 80, 48], [96 + i * 80, 108], [36 + i * 80, 108]], '#fff6d8'); poly(g, [[14, 140], [346, 140], [346, 164], [14, 164]], '#fff'); }) }, wheels: wh(null, 0.28, 0.98), parts: [part('top', draw(160, 70, (g) => poly(g, [[8, 60], [30, 12], [130, 12], [152, 60]], '#e8452c')), 2.3, 0.5, -0.02, 0.4)], stats: st(3, 3, 3, 5) },
    { v: 1, body: { aspect: 3, img: draw(480, 160, (g) => { poly(g, [[10, 30], [90, 60], [360, 50], [470, 90], [360, 130], [90, 120], [10, 150], [40, 90]], '#c9a6ee'); circ(g, 300, 88, 20, '#fff'); circ(g, 220, 88, 20, '#fff'); }) }, wheels: wh(wheel('#ddd', '#8e4ec6'), 0.2, 1.05), parts: [part('back', draw(120, 80, (g) => poly(g, [[112, 12], [112, 68], [50, 60], [8, 40], [50, 20]], '#ff9a1f')), 1.5, -0.08, 0.56, 0.18), part('side', star, 1, 0.55, 0.55, 0.12)], stats: st(5, 4, 2, 2) },
    { v: 1, body: { aspect: 1.1, img: draw(260, 236, (g) => { circ(g, 130, 130, 98, '#ff9fc4'); poly(g, [[40, 70], [50, 8], [104, 44]], '#ff9fc4'); poly(g, [[156, 44], [212, 8], [220, 72]], '#ff9fc4'); circ(g, 96, 116, 9, '#2b2622'); circ(g, 166, 116, 9, '#2b2622'); circ(g, 130, 150, 10, '#e8452c'); }) }, wheels: wh(null, 0.34, 0.98, 0.15, 0.85), parts: [], stats: st(2, 2, 5, 3) },
  ];
}

export function mockConnect({ onMessage, onStatus, race, count = 6 }) {
  const names = ['小紅', '阿藍', '香蕉船長', '綠巴士', '火箭', '喵喵'], cars = testCars(), waiting = new Set();
  const players = names.slice(0, count).map((name, seat) => ({ seat, pid: `mock-${seat}`, name, ready: false, connected: true, hasCar: seat !== 5 }));
  let phase = 'lobby';
  const say = (m) => setTimeout(() => onMessage(JSON.parse(JSON.stringify(m))));
  const roster = () => say({ t: 'roster', players, phase, hostConnected: true });
  setTimeout(() => { onStatus('open'); onMessage({ t: 'welcome', phase, urls: ['http://192.168.1.23:3000/', 'http://10.0.0.8:3000/'] }); roster(); players.forEach((p) => p.hasCar && say({ t: 'car', seat: p.seat, car: cars[p.seat] })); });
  const later = () => players.forEach((p, i) => setTimeout(() => { if (phase === 'lobby') { p.ready = true; roster(); } }, 400 + i * 250));
  later();
  const shop = () => players.forEach((p) => { say({ t: 'act', seat: p.seat, kind: 'upgrade', data: { key: UPGRADES[Math.floor(Math.random() * 4)] } }); say({ t: 'act', seat: p.seat, kind: 'tire', data: { type: TIRES[p.seat % 3] } }); });
  const timer = setInterval(() => {
    const r = race(); if (!r || phase !== 'racing') return;
    for (const c of r.cars) {
      const p = players.find((x) => x.seat === c.seat); if (!p?.connected) continue;
      if (c.pit !== 'stop') waiting.delete(c.seat);
      else if (!waiting.has(c.seat)) { waiting.add(c.seat); setTimeout(() => say({ t: 'act', seat: c.seat, kind: 'pit', data: { type: TIRES[(c.seat + 1) % 3] } }), 2500 + Math.random() * 1500); }
      if (Math.random() < 0.012) say({ t: 'act', seat: c.seat, kind: 'item', data: {} });
      onMessage({ t: 'input', seat: c.seat, i: drive(r, c, 1) });
    }
  }, 33);
  return {
    players, roster,
    send(m) {
      if (m.t === 'phase') { phase = m.phase; if (phase === 'lobby') { players.forEach((p) => { p.ready = false; }); later(); } say({ t: 'phase', phase, data: m.data }); roster(); if (phase === 'results') setTimeout(shop, 1500); }
      if (m.t === 'kick') { const i = players.findIndex((p) => p.seat === m.seat); if (i >= 0) { players.splice(i, 1); say({ t: 'left', seat: m.seat }); roster(); } }
    },
    close() { clearInterval(timer); },
  };
}
