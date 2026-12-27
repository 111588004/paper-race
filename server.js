// RC Race server: static files, QR code, and the WebSocket relay between six phones and one Mac screen.
// Protocol: see DESIGN.md. Decisions that the contract leaves open:
// - Host: only this machine may be host (loopback, or the machine's own LAN address). ALLOW_REMOTE_HOST=1 lifts it.
//   One host is authoritative, and the NEWEST wins: the older one gets {t:'replaced'} and is closed. So a reload always works.
// - {t:'left', seat} means the seat was freed (lobby timeout or kick). A mere disconnect shows as connected:false in the roster.
// - A freed player's name, seat, car and wallet are remembered (the last 12 players): the same id gets them back if it
//   returns, and the host is sent the car and wallet again. A kicked player is forgotten.
// - {t:'hb'} is a heartbeat in both directions, sent and swallowed by net.js. Anyone else can ignore it.
// - Close codes 4000-4099 are final, net.js does not reconnect: 4000 replaced, 4001 full, 4002 kicked, 4003 host not allowed here.
import http from 'node:http';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFile, stat, realpath } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import qrcode from 'qrcode-generator';
import { MAX_PLAYERS, PHASES, MAX_CAR_BYTES, NEUTRAL_INPUT, cleanInput, cleanCar, cleanAct, cleanWallet } from './public/shared/protocol.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const VENDOR = new Set(['three.module.js', 'three.core.js']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.glb': 'model/gltf-binary', '.txt': 'text/plain; charset=utf-8',
};
const TIMING = {
  tickMs: 250, heartbeatMs: 2000, deadMs: 6000, // no bytes for deadMs = the phone is gone (locked, out of range)
  silentInputMs: 1000, lobbySeatMs: 180_000, helloMs: 30_000,
  // A host page that is busy for long (building cars) stops reading, so it stops answering pings too. On this machine a page that
  // is really gone closes its connection, so silence never counts against it. A remote host (ALLOW_REMOTE_HOST) gets this long:
  remoteHostDeadMs: 60_000,
};
const SMALL_MESSAGE = 16 * 1024; // anything from a pad that is not a car
const NAME_LENGTH = 12;
const ACTS = { burst: 5, perSecond: 5 }; // per pad and per kind, so that mashing the item button cannot swallow a tyre change

// ---------- network helpers ----------
const VIRTUAL = /^(lo|utun|tun|tap|bridge|br-|docker|veth|virbr|vmnet|vboxnet|vnic|awdl|llw|ap\d|gif|stf|anpi|feth|zt|wg|ppp|ipsec|tailscale|vEthernet|VMware|VirtualBox)/i;
export function lanAddresses(interfaces = os.networkInterfaces()) {
  const rank = (n) => (n === 'en0' ? 0 : /^en\d/.test(n) ? 1 : /^(wl|eth|en)/.test(n) ? 2 : 3);
  const out = [];
  for (const [name, list] of Object.entries(interfaces)) {
    if (VIRTUAL.test(name)) continue;
    for (const a of list || []) {
      if ((a.family !== 'IPv4' && a.family !== 4) || a.internal || a.address.startsWith('169.254.') || a.address.startsWith('127.')) continue;
      out.push({ name, address: a.address });
    }
  }
  return out.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, 'en', { numeric: true })).map((x) => x.address);
}

const v4 = (a = '') => a.replace(/^::ffff:/i, '');
export function isSameMachine({ remoteAddress, localAddress }) {
  const r = v4(remoteAddress);
  return r === '::1' || r.startsWith('127.') || (!!r && r === v4(localAddress));
}

// Through a tunnel every phone seems to connect from this machine, so the address alone is not enough:
// a proxied request carries forwarding headers, or a Host that is not this machine.
export function isDirect(headers = {}, localAddress) {
  if (['cf-ray', 'cf-connecting-ip', 'x-forwarded-for', 'x-forwarded-host', 'forwarded', 'x-real-ip'].some((h) => h in headers)) return false;
  const host = String(headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host) || host === v4(localAddress);
}

function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(unescape(encodeURIComponent(text)), 'Byte'); // UTF-8 bytes
  qr.make();
  const n = qr.getModuleCount(), quiet = 4, size = n + quiet * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c)) continue;
      let w = 1;
      while (c + w < n && qr.isDark(r, c + w)) w++;
      d += `M${c + quiet} ${r + quiet}h${w}v1h-${w}z`;
      c += w;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * 8}" height="${size * 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${d}"/></svg>`;
}

// Public name for a player: the same for the same phone, also after a server restart, and no way back to the id,
// which works like a password for the seat.
const publicId = (id) => createHash('sha256').update(`rc-race:${id}`).digest('hex').slice(0, 16);

const cleanName = (s) => typeof s !== 'string' ? '' :
  Array.from(s.slice(0, 200).replace(/[\p{Cc}\p{Zl}\p{Zp}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, NAME_LENGTH).join('').trim();

// ---------- HTTP ----------
function httpHandler({ publicDir, urls, isLocal }) {
  const send = (res, code, type, body, extra) => {
    res.writeHead(code, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
    res.end(res.req.method === 'HEAD' ? undefined : body);
  };
  const text = (res, code, s, extra) => send(res, code, MIME['.txt'], s, extra);

  async function file(res, base, rel) {
    const full = path.join(base, rel);
    if (full !== base && !full.startsWith(base + path.sep)) return text(res, 404, 'Not found');
    let body;
    try {
      const real = await realpath(full);
      if (real !== base && !real.startsWith(base + path.sep)) return text(res, 404, 'Not found');
      if ((await stat(real)).isDirectory()) {
        // Trailing slash so that relative asset URLs resolve inside the folder.
        if (!rel.endsWith('/')) return text(res, 302, '', { Location: '/' + rel.split('/').map(encodeURIComponent).join('/') + '/' });
        body = await readFile(path.join(real, 'index.html'));
        return send(res, 200, MIME['.html'], body);
      }
      body = await readFile(real);
    } catch { return text(res, 404, 'Not found'); }
    send(res, 200, MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', body);
  }

  return async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return text(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      const [rawPath, query = ''] = req.url.split(/\?(.*)/s);
      let p;
      try { p = decodeURIComponent(rawPath); } catch { return text(res, 400, 'Bad request'); }
      const segments = p.split('/').filter(Boolean);
      if (!p.startsWith('/') || /[\0\\]/.test(p) || segments.some((s) => s.startsWith('.'))) return text(res, 404, 'Not found');

      if (p === '/qr.svg') {
        const t = new URLSearchParams(query).get('text') || urls()[0] || '';
        if (!t || t.length > 500) return text(res, 400, 'Bad text');
        return send(res, 200, MIME['.svg'], qrSvg(t));
      }
      if (segments[0] === 'vendor') {
        if (segments.length !== 2 || !VENDOR.has(segments[1])) return text(res, 404, 'Not found');
        return await file(res, path.join(ROOT, 'node_modules', 'three', 'build'), segments[1]);
      }
      if (segments[0] === 'host' && (segments.length === 1 || segments[1] === 'index.html') && !isLocal({ remoteAddress: req.socket.remoteAddress, localAddress: req.socket.localAddress, headers: req.headers })) {
        return send(res, 403, MIME['.html'], '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>紙上賽車</title><p style="font:18px/1.6 sans-serif;margin:2em">比賽畫面只能在執行遊戲的 Mac 上開啟。<br><a href="/">手機請從這裡加入遊戲</a></p></html>');
      }
      await file(res, publicDir, segments.join('/') + (p.endsWith('/') && segments.length ? '/' : '') || '/');
    } catch (err) {
      if (!res.headersSent) text(res, 500, 'Server error'); else res.destroy();
      console.error('HTTP error:', err.message);
    }
  };
}

// ---------- game room ----------
function createRoom({ urls, isLocal, timing }) {
  const seats = Array(MAX_PLAYERS).fill(null); // {id, pid, seat, name, ready, car, wallet, acts, ws, goneAt, inputAt, active}
  const remembered = new Map(); // id -> {seat, name, car, wallet} of players whose lobby seat timed out
  const clients = new Set();
  let host = null, phase = 'lobby', phaseData = null, lobbyAt = Date.now();

  const raw = (ws, s) => { if (ws && ws.readyState === 1) ws.send(s, () => {}); };
  const send = (ws, m) => raw(ws, JSON.stringify(m));
  const broadcast = (m) => {
    const s = JSON.stringify(m);
    raw(host, s);
    for (const p of seats) if (p) raw(p.ws, s);
  };
  const record = (p) => ({ seat: p.seat, pid: p.pid, name: p.name, ready: p.ready, connected: !!p.ws, hasCar: !!p.car });
  const roster = () => ({ t: 'roster', players: seats.filter(Boolean).map(record), phase, hostConnected: !!host });
  const sendCar = (p) => p.car && send(host, { t: 'car', seat: p.seat, car: p.car });
  const sendWallet = (p) => p.wallet && send(host, { t: 'wallet', seat: p.seat, data: p.wallet });
  const neutral = (p) => { p.active = false; send(host, { t: 'input', seat: p.seat, i: NEUTRAL_INPUT }); };
  // Closing politely needs the other side to answer; a phone that is gone never does.
  const drop = (ws, code, reason) => { ws.role = null; ws.close(code, reason); setTimeout(() => ws.terminate(), 1000).unref(); };

  function free(p) {
    seats[p.seat] = null;
    neutral(p);
    send(host, { t: 'left', seat: p.seat });
  }

  function helloHost(ws) {
    if (!isLocal(ws.net)) return drop(ws, 4003, 'host only on the Mac');
    const old = host;
    host = ws;
    ws.role = 'host';
    if (old) { send(old, { t: 'replaced' }); drop(old, 4000, 'replaced'); }
    send(ws, { t: 'welcome', phase, urls: urls() });
    send(ws, { t: 'phase', phase, data: phaseData });
    broadcast(roster());
    seats.forEach((p) => p && sendCar(p));
    seats.forEach((p) => p && sendWallet(p));
  }

  function helloPad(ws, m) {
    const id = typeof m.id === 'string' && m.id && m.id.length <= 100 ? m.id : `anon-${Math.random()}`;
    const name = cleanName(m.name);
    let p = seats.find((x) => x?.id === id);
    const returning = !p; // the host dropped this seat's wallet when it was freed
    if (p) {
      if (p.ws) { send(p.ws, { t: 'replaced' }); drop(p.ws, 4000, 'replaced'); }
      neutral(p);
    } else {
      const past = remembered.get(id);
      const seat = past && !seats[past.seat] ? past.seat : seats.indexOf(null);
      if (seat < 0) { send(ws, { t: 'full' }); return drop(ws, 4001, 'full'); }
      remembered.delete(id);
      p = seats[seat] = { id, pid: publicId(id), seat, name: past?.name || `玩家 ${seat + 1}`, ready: false, car: past?.car || null, wallet: past?.wallet || null };
    }
    if (name) p.name = name;
    Object.assign(p, { ws, goneAt: 0, inputAt: 0, active: false });
    ws.role = 'pad';
    ws.player = p;
    send(ws, { t: 'welcome', seat: p.seat, pid: p.pid, phase, name: p.name, ready: p.ready, hasCar: !!p.car });
    send(ws, { t: 'phase', phase, data: phaseData });
    if (p.wallet) send(ws, { t: 'wallet', data: p.wallet });
    broadcast(roster());
    sendCar(p);
    if (returning) sendWallet(p);
  }

  const fromPad = {
    input(p, m) {
      const i = cleanInput(m.i || {});
      p.inputAt = Date.now();
      p.active = i.steer !== 0 || i.throttle !== 0 || i.boost;
      // Do not pile up inputs for a host that is stuck; the next one is 33 ms away.
      if (!host || host.bufferedAmount < 1_000_000) send(host, { t: 'input', seat: p.seat, i });
    },
    name(p, m) {
      const name = cleanName(m.name);
      if (!name || name === p.name) return;
      p.name = name;
      broadcast(roster());
    },
    ready(p, m) {
      if (p.ready === !!m.ready) return;
      p.ready = !!m.ready;
      broadcast(roster());
    },
    act(p, m) {
      const act = cleanAct(m);
      if (!act) return;
      const now = Date.now(), b = (p.acts ??= {})[act.kind] ??= { left: ACTS.burst, at: now };
      b.left = Math.min(ACTS.burst, b.left + (now - b.at) / 1000 * ACTS.perSecond);
      b.at = now;
      if (b.left < 1) return;
      b.left--;
      send(host, { t: 'act', seat: p.seat, ...act });
    },
    car(p, m, bytes) {
      let car = null;
      try { car = bytes <= MAX_CAR_BYTES ? cleanCar(m.car) : null; } catch { /* hostile values */ }
      if (!car) return send(p.ws, { t: 'carBad' });
      p.car = car;
      send(p.ws, { t: 'carOk' });
      sendCar(p);
      broadcast(roster());
    },
  };

  const seated = (m) => (Number.isInteger(m.seat) ? seats[m.seat] : null);
  // Feedback is only worth sending fresh: skip it for a phone whose connection is backed up.
  const feedback = (m, out) => { const ws = seated(m)?.ws; if (ws && ws.bufferedAmount < 32_768) send(ws, out); };
  const fromHost = {
    phase(m) {
      if (!PHASES.includes(m.phase)) return;
      const clearing = m.phase === 'lobby';
      if (clearing && phase !== 'lobby') lobbyAt = Date.now();
      phase = m.phase;
      phaseData = m.data ?? null;
      if (clearing) for (const p of seats) if (p) p.ready = false;
      broadcast({ t: 'phase', phase, data: phaseData });
      broadcast(roster());
    },
    fx(m) { feedback(m, { t: 'fx', kind: String(m.kind), data: m.data ?? null }); },
    hud(m) { feedback(m, { t: 'hud', data: m.data ?? null }); },
    wallet(m) {
      const p = seated(m);
      if (!p) return;
      p.wallet = cleanWallet(m.data);
      send(p.ws, { t: 'wallet', data: p.wallet });
    },
    kick(m) {
      const p = seated(m);
      if (!p) return;
      if (p.ws) drop(p.ws, 4002, 'kicked');
      free(p);
      broadcast(roster());
    },
  };

  function onMessage(ws, data, isBinary) {
    if (isBinary) return;
    let m;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    if (m.t === 'hb') return send(ws, { t: 'hb' });
    if (ws.role === undefined) {
      if (m.t !== 'hello' || data.length > SMALL_MESSAGE) return;
      if (m.role === 'host') helloHost(ws);
      else if (m.role === 'pad') helloPad(ws, m);
    } else if (ws.role === 'host') {
      if (Object.hasOwn(fromHost, m.t)) fromHost[m.t](m);
    } else if (ws.role === 'pad') {
      if (m.t !== 'car' && data.length > SMALL_MESSAGE) return;
      if (Object.hasOwn(fromPad, m.t)) fromPad[m.t](ws.player, m, data.length);
    }
  }

  function onClose(ws) {
    clients.delete(ws);
    if (ws === host) {
      host = null;
      broadcast(roster());
    } else if (ws.role === 'pad' && ws.player.ws === ws) {
      const p = ws.player;
      p.ws = null;
      p.goneAt = Date.now();
      neutral(p);
      broadcast(roster());
    }
  }

  function connection(ws, req) {
    ws.net = { remoteAddress: req.socket.remoteAddress, localAddress: req.socket.localAddress, headers: req.headers };
    ws.tcp = req.socket;
    ws.openedAt = ws.aliveAt = Date.now();
    ws.bytes = 0;
    clients.add(ws);
    ws.on('message', (data, isBinary) => {
      try { onMessage(ws, data, isBinary); } catch (err) { console.error('Ignored a bad message:', err.message); }
    });
    ws.on('error', () => {}); // 'close' follows
    ws.on('close', () => onClose(ws));
  }

  let lastTick = Date.now(), lastBeat = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    const slept = now - lastTick > timing.tickMs + 1500; // the Mac slept or stalled: silence proves nothing
    lastTick = now;
    for (const p of seats) {
      if (!p) continue;
      if (p.ws && p.active && now - p.inputAt > timing.silentInputMs) neutral(p);
      if (!p.ws && phase === 'lobby' && now - Math.max(p.goneAt, lobbyAt) > timing.lobbySeatMs) {
        remembered.set(p.id, { seat: p.seat, name: p.name, car: p.car, wallet: p.wallet });
        if (remembered.size > 12) remembered.delete(remembered.keys().next().value);
        free(p);
        broadcast(roster());
      }
    }
    const beat = now - lastBeat >= timing.heartbeatMs;
    if (beat) lastBeat = now;
    for (const ws of clients) {
      // Raw bytes, so that a slow photo upload counts as life.
      if (slept || ws.tcp.bytesRead !== ws.bytes) { ws.bytes = ws.tcp.bytesRead; ws.aliveAt = now; }
      const limit = ws.role === undefined ? timing.helloMs : ws.role !== 'host' ? timing.deadMs : isSameMachine(ws.net) ? Infinity : timing.remoteHostDeadMs;
      if (now - ws.aliveAt > limit || (ws.role === undefined && now - ws.openedAt > timing.helloMs)) ws.terminate();
      else if (beat && ws.readyState === 1) { ws.ping(() => {}); send(ws, { t: 'hb' }); }
    }
  }, timing.tickMs);

  return { connection, stop() { clearInterval(timer); for (const ws of clients) ws.terminate(); } };
}

// ---------- start ----------
// Something listening on loopback only (a dev server) would not stop us from binding, but would catch http://localhost.
const answers = (port, host) => new Promise((resolve) => {
  const s = net.connect({ port, host });
  const done = (v) => { s.destroy(); resolve(v); };
  s.setTimeout(300, () => done(false));
  s.on('connect', () => done(true)).on('error', () => done(false));
});
const listen = (server, port) => new Promise((resolve, reject) => {
  const fail = (err) => reject(err);
  server.once('error', fail);
  server.listen(port, () => { server.off('error', fail); resolve(); });
});

// Options: port (0 = any), publicDir, timing (partial TIMING), allowRemoteHost, isLocal(socket), lanIp.
export async function start(options = {}) {
  const { port = 3000, publicDir = path.join(ROOT, 'public'), allowRemoteHost = false, lanIp } = options;
  const timing = { ...TIMING, ...options.timing };
  const isLocal = allowRemoteHost ? () => true : options.isLocal || ((c) => isSameMachine(c) && isDirect(c.headers, c.localAddress));
  let actual = port;
  let publicUrl = null;
  const urls = () => [...(publicUrl ? [publicUrl] : []), ...(lanIp ? [lanIp] : lanAddresses()).map((ip) => `http://${ip}:${actual}/`)];

  const server = http.createServer(httpHandler({ publicDir: realpathSync(publicDir), urls, isLocal }));
  server.on('clientError', (err, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); else socket.destroy(); });

  for (let tries = 0; ; tries++) {
    try {
      if (actual && (await answers(actual, '127.0.0.1') || await answers(actual, '::1'))) throw Object.assign(new Error(`Port ${actual} is in use`), { code: 'EADDRINUSE' });
      await listen(server, actual);
      break;
    } catch (err) {
      if (err.code !== 'EADDRINUSE' || tries >= 30) throw err;
      actual++;
    }
  }
  actual = server.address().port;

  const room = createRoom({ urls, isLocal, timing });
  const wss = new WebSocketServer({
    server, path: '/ws',
    maxPayload: MAX_CAR_BYTES * 2, // above the car limit, so that a slightly too big car still gets a carBad answer
    // A page from another site open on the Mac must not be able to pose as the host.
    verifyClient: ({ origin, req }) => { try { return !origin || new URL(origin).host === req.headers.host; } catch { return false; } },
  });
  wss.on('connection', room.connection);
  wss.on('error', (err) => console.error('WebSocket server:', err.message));

  return {
    port: actual, urls, server, setPublicUrl: (u) => { publicUrl = u; },
    close: () => new Promise((resolve) => { room.stop(); wss.close(); server.close(resolve); server.closeAllConnections?.(); }),
  };
}

// Opens a temporary public https address with Cloudflare's quick tunnel. onUrl(url) may come again; onEnd when it stops.
export function openTunnel({ bin, port, onUrl, onEnd }) {
  const child = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  let tail = '', url = null, up = false;
  const read = (d) => {
    tail = (tail + d).slice(-8000);
    url ||= tail.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)?.[0];
    if (!up && url && /Registered tunnel connection/.test(tail)) { up = true; onUrl(`${url}/`); }
  };
  child.stdout.on('data', read); child.stderr.on('data', read);
  child.on('error', (e) => onEnd(e.message)).on('exit', () => onEnd(tail.trim().split('\n').slice(-3).join('\n')));
  return () => child.kill();
}

async function main() {
  const wanted = Number(process.env.PORT) || 3000;
  const app = await start({ port: wanted, allowRemoteHost: process.env.ALLOW_REMOTE_HOST === '1', lanIp: process.env.LAN_IP });
  const hostUrl = `http://localhost:${app.port}/host/`;
  let stopTunnel = () => {}, quitting = false;
  if (process.env.TUNNEL_BIN) {
    console.log('\n正在取得臨時網址，大約 10 到 30 秒…');
    const got = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 45_000);
      stopTunnel = openTunnel({
        bin: process.env.TUNNEL_BIN, port: app.port,
        onUrl: (u) => { clearTimeout(timer); resolve(u); },
        onEnd: (why) => { clearTimeout(timer); resolve(null); if (!quitting) console.log(`\n臨時網址已中斷，用行動網路的手機會連不上。請按 Control + C 後重新啟動。\n${why}\n`); },
      });
    });
    if (got) app.setPublicUrl(got); else { stopTunnel(); console.log('\n沒有拿到臨時網址，現在只有同一個 Wi-Fi 的手機能加入。'); }
  }
  const urls = app.urls(), online = !!urls[0]?.startsWith('https:');
  console.log('\n紙上賽車 RC Race 已啟動\n');
  if (app.port !== wanted) console.log(`（連接埠 ${wanted} 已被使用，改用 ${app.port}）`);
  console.log(`  Mac 比賽畫面：${hostUrl}`);
  if (urls.length) urls.forEach((u) => console.log(`  手機加入：    ${u}`));
  else console.log('  找不到區域網路位址，請先把 Mac 連上 Wi-Fi，再重新整理比賽畫面。');
  if (online) console.log('\n手機用 4G、5G 或任何 Wi-Fi 都能加入。拿到網址的人都能進來，只傳給要玩的人。');
  else console.log('\n手機要和 Mac 連同一個 Wi-Fi。如果 macOS 詢問是否允許 node 接受連入連線，請按「允許」。');
  console.log('要結束遊戲，請按 Control + C。\n');
  if (process.platform === 'darwin') {
    const run = (cmd, args) => spawn(cmd, args, { stdio: 'ignore' }).on('error', () => {}).unref();
    run('caffeinate', ['-d', '-i', '-w', String(process.pid)]); // nobody touches the Mac while racing: keep its screen on
    if (process.env.NO_OPEN !== '1') run('open', [hostUrl]);
  }
  const quit = () => { quitting = true; stopTunnel(); app.close().then(() => process.exit(0)); setTimeout(() => process.exit(0), 1000); };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
  process.on('SIGHUP', quit);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error('伺服器無法啟動：', err.message); process.exit(1); });
}
