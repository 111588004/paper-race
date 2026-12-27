// Fake phones, for load tests and demos: node test/bots.js [count] [url]
// e.g. node test/bots.js 6 http://localhost:3000
import { deflateSync, crc32 as zlibCrc } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import WebSocket from 'ws';
import { connect } from '../public/shared/net.js';
import { COLORS, INPUT_HZ, NEUTRAL_INPUT, TIRES, UPGRADES, upgradeCost, cleanCar } from '../public/shared/protocol.js';

const NAMES = ['小紅', '阿藍', '黃豆', '綠茶', '紫薯', '粉圓'];

function crc32(buf) { // zlib.crc32 only exists in newer Node versions
  if (zlibCrc) return zlibCrc(buf);
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
  return ~c >>> 0;
}
// inside(x, y) -> [r,g,b] or null for transparent; x and y run 0..1
function png(w, h, inside) {
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = inside((x + 0.5) / w, (y + 0.5) / h);
      if (c) rows.set([...c, 255], y * (w * 4 + 1) + 1 + x * 4);
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${file.toString('base64')}`;
}

// A side-view car facing right, in the seat's colour, with a different spoiler per seat.
export function botCar(n = 0) {
  const rgb = [1, 3, 5].map((k) => parseInt(COLORS[n % COLORS.length].slice(k, k + 2), 16));
  const glass = [214, 238, 250], ink = [40, 34, 30];
  const body = png(96, 48, (x, y) => {
    const cabin = y > 0.08 && y <= 0.5 && x > 0.2 + (0.5 - y) * 0.2 && x < 0.72 - (0.5 - y) * 0.5;
    const hull = y > 0.45 && y < 0.92 && x > 0.02 && x < 0.98 - Math.max(0, 0.6 - y) * 0.5;
    if (cabin && y > 0.16 && y < 0.42 && x > 0.32 && x < 0.56) return glass;
    if (hull && y > 0.84) return ink;
    return cabin || hull ? rgb : null;
  });
  const wing = png(32, 16, (x, y) => (y < 0.4 || (x > 0.4 && x < 0.6) ? ink : null));
  return cleanCar({
    body: { img: body, aspect: 2 },
    wheels: [{ slot: 'wheelBack', img: null, x: 0.22, y: 0.95, size: 0.24 }, { slot: 'wheelFront', img: null, x: 0.78, y: 0.95, size: 0.24 }],
    parts: [{ slot: 'back', img: wing, aspect: 2, x: 0.1, y: 0.3, size: 0.18 + n * 0.02, rot: 0 }],
    stats: { speed: 2 + (n % 4), accel: 5 - (n % 4), grip: 3 + (n % 2), weight: 3 - (n % 2) },
  });
}

// Bots do not see the track, so they weave with the gas mostly on. Seats differ, so the field spreads out.
const drive = (n, t) => ({
  steer: Math.round(100 * Math.max(-1, Math.min(1, 0.7 * Math.sin(t * (0.5 + n * 0.07) + n) + 0.3 * Math.sin(t * 2.3 + n * 2)))) / 100,
  throttle: Math.sin(t * 0.31 + n) < -0.93 ? -0.6 : 1,
  boost: Math.sin(t * 0.7 + n * 1.3) > 0.9,
});

export function startBots({ count = 6, url = 'http://localhost:3000', log = () => {} } = {}) {
  const u = new URL(url);
  const ws = `${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.host}/ws`;
  const bots = Array.from({ length: count }, (_, n) => {
    const name = n < NAMES.length ? NAMES[n] : `機器人${n + 1}`;
    let phase = 'lobby', pit = null, item = null;
    let soon = 0, buying = 0, tyres = 0, using = 0;
    const act = (kind, data) => link.send({ t: 'act', kind, data });
    const readyUp = () => { clearTimeout(soon); soon = setTimeout(() => link.send({ t: 'ready', ready: true }), 300 + n * 250); };
    // One purchase per wallet message: the host answers each with a new wallet, so this goes on until the coins run out.
    const shop = (wallet) => {
      clearTimeout(buying);
      buying = setTimeout(() => {
        if (phase !== 'lobby' && phase !== 'results') return;
        const level = (k) => wallet?.levels?.[k] ?? 0;
        const key = UPGRADES.map((_, k) => UPGRADES[(k + n) % UPGRADES.length]).sort((a, b) => level(a) - level(b))
          .find((k) => upgradeCost(level(k)) <= (wallet?.coins ?? 0));
        if (key) act('upgrade', { key });
      }, 150);
    };
    let wallet = null;
    const link = connect({
      role: 'pad', id: `bot-${n + 1}`, name, url: ws, WebSocket,
      onStatus: (s, info) => log(`${name}: ${s}${info.reason ? ` (${info.reason})` : ''}`),
      onMessage(m) {
        if (m.t === 'welcome') {
          log(`${name}: seat ${m.seat + 1}, ${m.phase}`);
          if (!m.hasCar) link.send({ t: 'car', car: botCar(m.seat) });
          act('tire', { type: TIRES[m.seat % TIRES.length] });
        } else if (m.t === 'wallet') {
          wallet = m.data;
          shop(wallet);
        } else if (m.t === 'hud') {
          const now = m.data?.pit ?? null;
          if (now !== pit) clearTimeout(tyres);
          if (now === 'stop' && pit !== 'stop') {
            const wait = 2000 + Math.random() * 3000;
            tyres = setTimeout(() => act('pit', { type: TIRES[Math.floor(Math.random() * TIRES.length)] }), wait);
            log(`${name}: pit stop, ${(wait / 1000).toFixed(1)} s`);
          }
          pit = now;
          const held = m.data?.item ?? null;
          if (held !== item) {
            item = held;
            clearInterval(using);
            // The host may refuse (first seconds, pit lane), so keep trying while it is still held.
            if (held) using = setInterval(() => act('item', {}), 1000 + Math.random() * 3000);
          }
        } else if (m.t === 'carBad') log(`${name}: car refused`);
        else if (m.t === 'phase' && m.phase !== phase) log(`${name}: ${m.phase}`);
        if (m.phase) {
          const changed = m.phase !== phase || m.t === 'welcome';
          phase = m.phase;
          if (changed && phase === 'lobby') readyUp();
          if (changed) { shop(wallet); pit = item = null; clearTimeout(tyres); clearInterval(using); }
        }
      },
    });
    const timer = setInterval(() => link.send({ t: 'input', i: phase === 'racing' ? drive(n, Date.now() / 1000) : NEUTRAL_INPUT }), 1000 / INPUT_HZ);
    return { stop() { clearInterval(timer); [soon, buying, tyres, using].forEach(clearTimeout); link.close(); } };
  });
  return { stop: () => bots.forEach((b) => b.stop()) };
}

// Some Node versions run every file in test/ as a test: stay quiet there.
if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startBots({ count: Math.max(1, Number(process.argv[2]) || 6), url: process.argv[3] || 'http://localhost:3000', log: console.log });
}
