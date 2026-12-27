import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import WebSocket from 'ws';
import { start, lanAddresses, isSameMachine, isDirect } from '../server.js';
import { connect } from '../public/shared/net.js';
import { MAX_CAR_BYTES } from '../public/shared/protocol.js';
import { botCar, startBots } from './bots.js';

const timing = { tickMs: 20, heartbeatMs: 100, deadMs: 500, silentInputMs: 200, lobbySeatMs: 300, helloMs: 400 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let app, clients = [];

const room = async (options = {}) => { await app?.close(); app = await start({ port: 0, timing, ...options }); };
before(() => room());
after(() => app.close());
afterEach(async () => { clients.forEach((c) => c.ws.terminate()); clients = []; await room(); });

// A raw protocol client. next(t, where) waits for a message, including ones that came earlier and were not taken yet.
function client(options = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, options);
  const c = { ws, inbox: [], waiting: [], closed: new Promise((r) => ws.on('close', (code) => r(code))) };
  ws.on('error', () => {});
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'hb') return;
    c.inbox.push(m);
    c.waiting.forEach((f) => f());
  });
  c.send = (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  c.next = (t, where = () => true, ms = 2000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { c.waiting = c.waiting.filter((f) => f !== look); reject(new Error(`no '${t}', inbox: ${JSON.stringify(c.inbox).slice(0, 600)}`)); }, ms);
    const look = () => {
      const i = c.inbox.findIndex((m) => m.t === t && where(m));
      if (i < 0) return;
      clearTimeout(timer);
      c.waiting = c.waiting.filter((f) => f !== look);
      resolve(c.inbox.splice(i, 1)[0]);
    };
    c.waiting.push(look);
    look();
  });
  clients.push(c);
  return c;
}
const opened = async (hello, options) => {
  const c = client(options);
  await new Promise((r) => c.ws.on('open', r));
  c.send({ t: 'hello', ...hello });
  return c;
};
const joinHost = async () => { const h = await opened({ role: 'host' }); h.welcome = await h.next('welcome'); h.phase = await h.next('phase'); return h; };
const joinPad = async (id, name = id) => { const p = await opened({ role: 'pad', id, name }); p.welcome = await p.next('welcome'); p.order = p.inbox[0]?.t; p.phase = await p.next('phase'); return p; };
const get = (path, method = 'GET') => new Promise((resolve, reject) => {
  http.request({ port: app.port, host: '127.0.0.1', path, method }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; }).on('end', () => resolve({ code: res.statusCode, headers: res.headers, body }));
  }).on('error', reject).end();
});
const NEUTRAL = { steer: 0, throttle: 0, boost: false };

test('static files, MIME types, vendor whitelist, no way out of public/', async () => {
  const js = await get('/shared/protocol.js');
  assert.equal(js.code, 200);
  assert.match(js.headers['content-type'], /^text\/javascript/);
  assert.equal(js.headers['cache-control'], 'no-store');
  assert.equal((await get('/shared/protocol.js', 'HEAD')).body, '');
  assert.equal((await get('/shared/protocol.js', 'POST')).code, 405);
  const dir = await get('/host');
  assert.equal(dir.code, 302);
  assert.equal(dir.headers.location, '/host/');
  assert.equal((await get('/vendor/three.module.js')).code, 200);
  assert.equal((await get('/vendor/three.core.js')).code, 200);
  for (const p of ['/vendor/three.cjs', '/vendor/../package.json', '/../server.js', '/%2e%2e/server.js', '/..%2fserver.js', '/shared/..%5c..%5cserver.js',
    '//etc/passwd', '/shared/%00', '/.gitignore', '/nope.js']) assert.equal((await get(p)).code, 404, p);
  assert.equal((await get('/%zz')).code, 400);
});

test('QR code', async () => {
  const qr = await get('/qr.svg?text=' + encodeURIComponent('http://192.168.1.20:3000/'));
  assert.equal(qr.code, 200);
  assert.match(qr.headers['content-type'], /svg/);
  assert.match(qr.body, /^<svg .*<\/svg>$/);
  assert.equal((await get('/qr.svg?text=' + 'x'.repeat(501))).code, 400);
});

test('LAN address choice', () => {
  const v4 = (address, internal = false) => [{ family: 'IPv6', address: 'fe80::1', internal }, { family: 'IPv4', address, internal }];
  assert.deepEqual(lanAddresses({
    lo0: v4('127.0.0.1', true), utun3: v4('10.8.0.2'), bridge100: v4('192.168.2.1'), docker0: v4('172.17.0.1'),
    en10: v4('10.0.0.10'), en5: v4('169.254.3.3'), en2: v4('10.0.0.2'), en0: v4('192.168.1.5'),
  }), ['192.168.1.5', '10.0.0.2', '10.0.0.10']);
});

test('only this machine may be host', async () => {
  assert.ok(isSameMachine({ remoteAddress: '::ffff:127.0.0.1', localAddress: '::ffff:127.0.0.1' }));
  assert.ok(isSameMachine({ remoteAddress: '::1', localAddress: '::1' }));
  assert.ok(isSameMachine({ remoteAddress: '::ffff:192.168.1.5', localAddress: '192.168.1.5' }));
  assert.ok(!isSameMachine({ remoteAddress: '192.168.1.9', localAddress: '192.168.1.5' }));
  assert.ok(!isSameMachine({}));
  await room({ isLocal: () => false });
  const h = await opened({ role: 'host' });
  assert.equal(await h.closed, 4003);
  assert.equal((await get('/host/')).code, 403);
  assert.equal((await joinPad('a')).welcome.seat, 0);
  await room({ isLocal: () => false, allowRemoteHost: true });
  await joinHost();
});

test('a page from another site cannot connect', async () => {
  const c = client({ origin: 'http://evil.example' });
  assert.equal(await c.closed, 1006);
  await opened({ role: 'pad', id: 'a' }, { origin: `http://127.0.0.1:${app.port}` }).then((p) => p.next('welcome'));
});

test('six seats, then full', async () => {
  const h = await joinHost();
  assert.equal(h.welcome.phase, 'lobby');
  assert.ok(Array.isArray(h.welcome.urls));
  const pads = [];
  for (let n = 0; n < 6; n++) pads.push(await joinPad(`p${n}`));
  assert.deepEqual(pads.map((p) => p.welcome.seat), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(pads[0].welcome, { t: 'welcome', seat: 0, pid: pads[0].welcome.pid, phase: 'lobby', name: 'p0', ready: false, hasCar: false });
  const r = await h.next('roster', (m) => m.players.length === 6);
  assert.deepEqual(r.players[5], { seat: 5, pid: pads[5].welcome.pid, name: 'p5', ready: false, connected: true, hasCar: false });
  assert.equal(r.hostConnected, true);
  const extra = await opened({ role: 'pad', id: 'p6' });
  await extra.next('full');
  assert.equal(await extra.closed, 4001);
});

test('names are cleaned, with a default', async () => {
  const h = await joinHost();
  const p = await joinPad('a', '');
  assert.equal(p.welcome.name, '玩家 1');
  p.send({ t: 'name', name: '  小\u202e明\n\u0000 ' + '長'.repeat(50) });
  const r = await h.next('roster', (m) => m.players[0]?.name.startsWith('小'));
  assert.equal(Array.from(r.players[0].name).length, 12);
  assert.doesNotMatch(r.players[0].name, /[\u202e\n\0]/);
});

test('disconnect sends neutral at once, and the same id gets its seat, car and ready flag back', async () => {
  const h = await joinHost();
  await joinPad('a');
  const b = await joinPad('b', '小明');
  const { pid } = b.welcome;
  b.send({ t: 'car', car: botCar(1) });
  await b.next('carOk');
  b.send({ t: 'ready', ready: true });
  await h.next('roster', (m) => m.players[1]?.ready);
  b.send({ t: 'input', i: { steer: 1, throttle: 1, boost: true } });
  assert.deepEqual((await h.next('input')).i, { steer: 1, throttle: 1, boost: true });
  b.ws.terminate();
  assert.deepEqual(await h.next('input'), { t: 'input', seat: 1, i: NEUTRAL });
  await h.next('roster', (m) => m.players[1]?.connected === false);
  const again = await joinPad('b', '');
  assert.deepEqual(again.welcome, { t: 'welcome', seat: 1, pid, phase: 'lobby', name: '小明', ready: true, hasCar: true });
});

test('same id elsewhere takes over', async () => {
  const h = await joinHost();
  const one = await joinPad('a');
  const two = await joinPad('a');
  await one.next('replaced');
  assert.equal(await one.closed, 4000);
  assert.equal(two.welcome.seat, 0);
  two.send({ t: 'input', i: { steer: 0.5 } });
  await h.next('input', (m) => m.i.steer === 0.5);
  await sleep(50);
  const last = h.inbox.filter((m) => m.t === 'roster').pop();
  assert.equal(last.players[0].connected, true, 'closing the old socket must not mark the seat as gone');
});

test('lobby frees a seat after the timeout, and the player can still come back with the car', async () => {
  const h = await joinHost();
  const a = await joinPad('a', '阿明');
  a.send({ t: 'car', car: botCar(0) });
  await h.next('car');
  a.ws.terminate();
  await h.next('left', (m) => m.seat === 0);
  await h.next('roster', (m) => m.players.length === 0);
  const back = await joinPad('a', '');
  assert.deepEqual([back.welcome.seat, back.welcome.name, back.welcome.hasCar], [0, '阿明', true]);
  await h.next('car', (m) => m.seat === 0);
});

test('seats survive a race, and the lobby clock starts on return to the lobby', async () => {
  const h = await joinHost();
  const a = await joinPad('a');
  h.send({ t: 'phase', phase: 'racing' });
  await a.next('phase');
  a.ws.terminate();
  await sleep(timing.lobbySeatMs + 150);
  assert.ok(!h.inbox.some((m) => m.t === 'left'));
  h.send({ t: 'phase', phase: 'lobby' });
  await sleep(timing.lobbySeatMs / 2);
  assert.ok(!h.inbox.some((m) => m.t === 'left'));
  await h.next('left');
});

test('cars: stored, relayed, cleaned, refused', async () => {
  const h = await joinHost();
  const a = await joinPad('a');
  a.send({ t: 'car', car: { ...botCar(2), junk: 1 } });
  await a.next('carOk');
  const got = await h.next('car');
  assert.equal(got.seat, 0);
  assert.deepEqual(got.car, botCar(2));
  const bad = [null, {}, { body: { img: 'https://evil.example/x.png' } }, { body: { img: 'data:image/svg+xml;base64,AAAA' } },
    { ...botCar(0), wheels: [{ slot: 'wheelBack', x: { toString: 1, valueOf: 1 } }] },
    { body: { img: 'data:image/png;base64,' + 'A'.repeat(MAX_CAR_BYTES) } }];
  for (const car of bad) { a.send({ t: 'car', car }); await a.next('carBad'); }
  const big = { body: { img: 'data:image/png;base64,' + 'A'.repeat(1_400_000) } };
  a.send({ t: 'car', car: big });
  await a.next('carOk');
  a.send({ t: 'car', car: { body: { img: 'data:image/png;base64,' + 'A'.repeat(MAX_CAR_BYTES * 2) } } });
  assert.equal(await a.closed, 1009);
  assert.equal((await joinPad('a')).welcome.hasCar, true, 'the last good car is kept');
});

test('silent pad: neutral after the limit, once, and only if it was driving', async () => {
  const h = await joinHost();
  const a = await joinPad('a');
  a.send({ t: 'input', i: { throttle: 1 } });
  await h.next('input', (m) => m.i.throttle === 1);
  const t = Date.now();
  await h.next('input', (m) => m.i.throttle === 0);
  assert.ok(Date.now() - t >= timing.silentInputMs - 30);
  await sleep(timing.silentInputMs * 2);
  assert.equal(h.inbox.filter((m) => m.t === 'input').length, 0);
});

test('a phone that stops answering is noticed without a close', async () => {
  const h = await joinHost();
  const a = await joinPad('a');
  a.ws._socket.pause(); // a locked iPhone: the connection stays, nobody answers
  await h.next('roster', (m) => m.players[0]?.connected === false);
  assert.equal(h.ws.readyState, 1, 'a live client that only answers pings stays');
});

test('a host page that is stuck is not dropped, and gets the newest state afterwards', async () => {
  const h = await joinHost();
  const a = await joinPad('a');
  h.ws._socket.pause();
  for (let k = 0; k < 6; k++) { a.send({ t: 'input', i: { steer: k / 10 } }); await sleep(timing.deadMs / 2); }
  assert.ok(!a.inbox.some((m) => m.t === 'roster' && !m.hostConnected));
  h.ws._socket.resume();
  await h.next('input', (m) => m.i.steer === 0.5);
  assert.equal(h.ws.readyState, 1);
  // A host that is gone still shows at once.
  h.ws.terminate();
  await a.next('roster', (m) => !m.hostConnected);
});

test('phase data follows welcome in every phase', async () => {
  const h = await joinHost();
  for (const phase of ['lobby', 'countdown', 'racing', 'results']) {
    const data = { champ: { race: 2, races: 3, stake: '洗碗', phase } };
    h.send({ t: 'phase', phase, data });
    await h.next('phase', (m) => m.data?.champ.phase === phase);
    const p = await joinPad('a');
    assert.deepEqual(p.phase, { t: 'phase', phase, data });
    if (p.order) assert.equal(p.order, 'phase', 'right after welcome');
    assert.equal(p.welcome.phase, phase);
  }
  const again = await joinHost();
  assert.equal(again.phase.data.champ.phase, 'results');
});

test('a connection that never says hello is dropped', async () => {
  assert.equal(await client().closed, 1006);
});

test('host: phases, feedback, kick, lobby clears ready', async () => {
  const h = await joinHost();
  const a = await joinPad('a'), b = await joinPad('b');
  a.send({ t: 'ready', ready: true });
  await h.next('roster', (m) => m.players[0]?.ready);
  h.send({ t: 'phase', phase: 'countdown', data: { seconds: 3 } });
  assert.deepEqual(await b.next('phase'), { t: 'phase', phase: 'countdown', data: { seconds: 3 } });
  await h.next('phase');
  h.send({ t: 'fx', seat: 1, kind: 'bump', data: { power: 0.5 } });
  h.send({ t: 'hud', seat: 1, data: { place: 2 } });
  assert.deepEqual(await b.next('fx'), { t: 'fx', kind: 'bump', data: { power: 0.5 } });
  assert.deepEqual(await b.next('hud'), { t: 'hud', data: { place: 2 } });
  assert.ok(!a.inbox.some((m) => m.t === 'fx' || m.t === 'hud'));
  const ranking = { ranking: [{ seat: 0, place: 1, timeMs: 5 }] };
  h.send({ t: 'phase', phase: 'results', data: ranking });
  const late = await joinPad('c');
  assert.deepEqual(late.phase.data, ranking, 'joining during results shows them');
  h.inbox.length = 0;
  h.send({ t: 'phase', phase: 'lobby' });
  await h.next('roster', (m) => m.phase === 'lobby' && m.players[0].ready === false);
  h.send({ t: 'kick', seat: 1 });
  assert.equal(await b.closed, 4002);
  assert.equal((await h.next('left')).seat, 1);
});

test('host reload in mid-race gets phase, roster and cars; a second host replaces the first', async () => {
  const one = await joinHost();
  const a = await joinPad('a');
  a.send({ t: 'car', car: botCar(0) });
  await a.next('carOk');
  one.send({ t: 'phase', phase: 'racing' });
  await a.next('phase');
  one.ws.terminate();
  await a.next('roster', (m) => !m.hostConnected);
  const two = await joinHost();
  assert.equal(two.welcome.phase, 'racing');
  assert.equal((await two.next('roster')).players[0].hasCar, true);
  assert.deepEqual((await two.next('car')).car, botCar(0));
  const three = await joinHost();
  await two.next('replaced');
  assert.equal(await two.closed, 4000);
  a.send({ t: 'input', i: { steer: -1 } });
  await three.next('input', (m) => m.i.steer === -1);
  assert.equal(a.ws.readyState, 1);
});

test('acts are cleaned and relayed; wallets are stored, resent, and come back with a returning player', async () => {
  const h = await joinHost();
  await joinPad('a');
  const b = await joinPad('b');
  b.send({ t: 'act', kind: 'pit', data: { type: 'lava' } });
  b.send({ t: 'act', kind: 'steal', data: {} });
  b.send({ t: 'act', kind: 'upgrade', data: { key: 'constructor' } });
  b.send({ t: 'act' });
  b.send({ t: 'act', kind: 'pit', data: { type: 'hard', junk: 1 }, seat: 0 });
  assert.deepEqual(await h.next('act'), { t: 'act', seat: 1, kind: 'pit', data: { type: 'hard' } });
  b.send({ t: 'act', kind: 'upgrade', data: { key: 'motor' } });
  assert.deepEqual(await h.next('act'), { t: 'act', seat: 1, kind: 'upgrade', data: { key: 'motor' } });
  b.send({ t: 'wallet', seat: 1, data: { coins: 999 } }); // a pad may not pay itself
  h.send({ t: 'wallet', seat: 4, data: { coins: 1 } });
  h.send({ t: 'wallet', seat: 1, data: { coins: 7.9, levels: { motor: 2, engine: 99 }, tire: 'lava' } });
  const data = { coins: 7, levels: { engine: 3, motor: 2, tires: 0, battery: 0 }, tire: 'soft' };
  assert.deepEqual(await b.next('wallet'), { t: 'wallet', data });
  b.ws.terminate();
  const again = await joinPad('b');
  assert.deepEqual(await again.next('wallet'), { t: 'wallet', data });
  const two = await joinHost();
  assert.deepEqual(await two.next('wallet'), { t: 'wallet', seat: 1, data });
  again.ws.terminate();
  await two.next('left');
  const other = await joinPad('c'); // takes the free seat 1, without b's coins
  assert.equal(other.welcome.seat, 1);
  await sleep(50);
  assert.ok(![...other.inbox, ...two.inbox].some((m) => m.t === 'wallet'));
  const later = await joinPad('b');
  assert.equal(later.welcome.seat, 2);
  assert.deepEqual(await later.next('wallet'), { t: 'wallet', data });
  assert.deepEqual(await two.next('wallet'), { t: 'wallet', seat: 2, data });
  two.send({ t: 'kick', seat: 2 });
  await later.closed;
  const fresh = await joinPad('b');
  await sleep(50);
  assert.ok(!fresh.inbox.some((m) => m.t === 'wallet'), 'a kicked player starts over');
});

test('pid: one per phone, the same in another seat and after a server restart, and never the id', async () => {
  const secret = 'k3j9x2-secret-pad-id';
  const h = await joinHost();
  const a = await joinPad(secret, '甲');
  const { pid } = a.welcome;
  assert.match(pid, /^[0-9a-f]{16}$/);
  const r = await h.next('roster', (m) => m.players.length === 1);
  assert.equal(r.players[0].pid, pid);
  a.ws.terminate();
  await h.next('left');
  const b = await joinPad('b');
  const back = await joinPad(secret);
  assert.deepEqual([back.welcome.seat, back.welcome.pid], [1, pid]);
  assert.notEqual(b.welcome.pid, pid);
  await sleep(50);
  for (const c of [h, a, b, back]) assert.ok(!JSON.stringify([c.welcome, ...c.inbox]).includes(secret));
  // Knowing a pid is not enough to take the seat.
  assert.equal((await joinPad(pid)).welcome.seat, 2);
  await room();
  assert.equal((await joinPad(secret)).welcome.pid, pid);
});

test('only the last 12 freed players are remembered', async () => {
  await room({ timing: { ...timing, lobbySeatMs: 40 } });
  const h = await joinHost();
  for (let n = 0; n < 13; n++) {
    const p = await joinPad(`old${n}`, `名${n}`);
    p.ws.terminate();
    await h.next('left');
  }
  assert.equal((await joinPad('old0', '')).welcome.name, '玩家 1');
  assert.equal((await joinPad('old12', '')).welcome.name, '名12');
});

test('items: relayed without data, and mashing is limited without blocking other acts', async () => {
  const h = await joinHost();
  const a = await joinPad('a'), b = await joinPad('b');
  a.send({ t: 'act', kind: 'item', data: { x: 1 } });
  assert.deepEqual(await h.next('act'), { t: 'act', seat: 0, kind: 'item', data: {} });
  for (let n = 0; n < 200; n++) a.send({ t: 'act', kind: 'item' });
  a.send({ t: 'act', kind: 'pit', data: { type: 'soft' } });
  b.send({ t: 'act', kind: 'item' });
  await h.next('act', (m) => m.kind === 'pit');
  await h.next('act', (m) => m.seat === 1);
  const passed = h.inbox.filter((m) => m.t === 'act').length;
  assert.ok(passed >= 4 && passed <= 6, `${passed} passed`);
  await sleep(300);
  h.inbox.length = 0;
  a.send({ t: 'act', kind: 'item' });
  await h.next('act');
});

test('malformed and hostile messages do no harm', async () => {
  const h = await joinHost();
  const a = await joinPad('a');
  const junk = ['', 'x', '[]', 'null', '1', '{}', '{"t":1}', '{"t":"__proto__"}', '{"t":"constructor"}', '{"t":"toString"}', '{"t":"input"}', '{"t":"input","i":null}',
    '{"t":"input","i":{"steer":{"toString":1,"valueOf":1}}}', '{"t":"input","i":{"steer":"NaN","throttle":1e999}}', '{"t":"name","name":{}}',
    '{"t":"phase","phase":"racing"}', '{"t":"kick","seat":0}', '{"t":"hello","role":"host"}', '['.repeat(50_000), `{"t":"name","name":"${'x'.repeat(100_000)}"}`];
  for (const s of junk) a.send(s);
  a.ws.send(Buffer.from([0, 255, 1]));
  for (const s of [...junk.slice(0, 15), '{"t":"phase","phase":"evil"}', '{"t":"fx"}', '{"t":"fx","seat":"__proto__"}', '{"t":"hud","seat":99}', '{"t":"kick","seat":-1}', '{"t":"kick"}']) h.send(s);
  const early = client();
  await new Promise((r) => early.ws.on('open', r));
  for (const s of junk.slice(0, 16)) early.send(s);
  a.send({ t: 'input', i: { steer: 9, throttle: -9 } });
  assert.deepEqual((await h.next('input', (m) => m.i.steer === 1)).i, { steer: 1, throttle: -1, boost: false });
  const raw = net.connect(app.port, '127.0.0.1');
  raw.on('error', () => {}).resume();
  raw.write('NOT HTTP\r\n\r\n');
  await new Promise((r) => raw.on('close', r));
  assert.equal((await joinPad('b')).welcome.phase, 'lobby');
});

test('next free port, also when only localhost is taken', async () => {
  const dev = http.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => dev.on('listening', r));
  const { port } = dev.address();
  const other = await start({ port });
  assert.ok(other.port > port);
  await other.close();
  await new Promise((r) => dev.close(r));
});

// ---------- net.js ----------
const link = (options) => {
  const l = { seen: [], states: [] };
  const c = connect({ url: `ws://127.0.0.1:${app.port}/ws`, WebSocket, ...options, onMessage: (m) => l.seen.push(m), onStatus: (s, info) => l.states.push(info.reason ? `${s}:${info.reason}` : s) });
  return Object.assign(l, c);
};
const until = async (f) => { for (let k = 0; k < 400; k++) { if (f()) return; await sleep(10); } assert.fail(`timeout: ${f}`); };

test('net.js: queue, reconnect after a server restart, no queued inputs', async () => {
  const pad = link({ role: 'pad', id: 'a', name: '甲' });
  pad.send({ t: 'car', car: botCar(0) });
  pad.send({ t: 'ready', ready: false });
  pad.send({ t: 'ready', ready: true });
  pad.send({ t: 'input', i: { steer: 1 } });
  await until(() => pad.seen.some((m) => m.t === 'carOk') && pad.seen.some((m) => m.t === 'roster' && m.players[0].ready));
  assert.deepEqual(pad.states, ['connecting', 'open']);
  assert.ok(!pad.seen.some((m) => m.t === 'hb'));
  const { port } = app;
  await app.close();
  await until(() => pad.states.at(-1) === 'closed');
  pad.send({ t: 'input', i: { steer: 1 } });
  pad.send({ t: 'ready', ready: true });
  app = await start({ port, timing });
  const h = await joinHost();
  await h.next('roster', (m) => m.players[0]?.ready && m.players[0].name === '甲');
  assert.ok(!h.inbox.some((m) => m.t === 'input' && m.i.steer));
  pad.close();
  assert.equal(pad.states.at(-1), 'closed:closed');
});

test('net.js: replaced, full and kicked are final', async () => {
  const h = await joinHost();
  const one = link({ role: 'pad', id: 'a' });
  await until(() => one.states.includes('open'));
  await h.next('roster', (m) => m.players.length === 1);
  const two = link({ role: 'pad', id: 'a' });
  await until(() => one.states.at(-1) === 'closed:replaced');
  h.send({ t: 'kick', seat: 0 });
  await until(() => two.states.at(-1) === 'closed:kicked');
  for (let n = 0; n < 6; n++) await joinPad(`p${n}`);
  const extra = link({ role: 'pad', id: 'x' });
  await until(() => extra.states.at(-1) === 'closed:full');
  await sleep(600);
  for (const l of [one, two, extra]) assert.equal(l.states.filter((s) => s === 'connecting').length, 1);
});

test('net.js: a car over the limit is refused without sending it', async () => {
  const pad = link({ role: 'pad', id: 'a' });
  pad.send({ t: 'car', car: { body: { img: 'A'.repeat(MAX_CAR_BYTES) } } });
  await until(() => pad.seen.some((m) => m.t === 'carBad'));
  pad.close();
});

test('six bots join, get ready, drive, shop and change tyres', async () => {
  const h = await joinHost();
  const bots = startBots({ count: 6, url: `http://127.0.0.1:${app.port}` });
  try {
    await h.next('roster', (m) => m.players.length === 6 && m.players.every((p) => p.hasCar && p.ready));
    h.send({ t: 'phase', phase: 'racing' });
    for (let s = 0; s < 6; s++) await h.next('input', (m) => m.seat === s && m.i.throttle !== 0);
    for (let s = 0; s < 6; s++) await h.next('act', (m) => m.seat === s && m.kind === 'tire');
    h.send({ t: 'hud', seat: 2, data: { pit: 'stop' } });
    const t = Date.now();
    h.send({ t: 'hud', seat: 2, data: { pit: 'stop' } });
    const pit = await h.next('act', (m) => m.kind === 'pit', 6000);
    assert.equal(pit.seat, 2);
    assert.ok(Date.now() - t > 1900);
    h.send({ t: 'hud', seat: 4, data: { pit: null, item: 'banana' } });
    assert.equal((await h.next('act', (m) => m.kind === 'item', 5000)).seat, 4);
    h.send({ t: 'phase', phase: 'results' });
    h.send({ t: 'wallet', seat: 3, data: { coins: 5 } });
    h.send({ t: 'wallet', seat: 0, data: { coins: 6 } });
    assert.equal((await h.next('act', (m) => m.kind === 'upgrade')).seat, 0);
    await sleep(300);
    assert.ok(!h.inbox.some((m) => m.kind === 'upgrade'), 'nobody buys twice or on credit');
  } finally { bots.stop(); }
});

test('through a tunnel nobody can be host, but phones can join', async () => {
  const direct = { host: 'localhost:3000' }, me = '127.0.0.1';
  assert.ok(isDirect(direct, me));
  assert.ok(isDirect({ host: '192.168.1.5:3000' }, '::ffff:192.168.1.5'));
  assert.ok(!isDirect({ host: 'a-b.trycloudflare.com' }, me));
  assert.ok(!isDirect({ ...direct, 'cf-ray': 'x' }, me));
  assert.ok(!isDirect({ ...direct, 'x-forwarded-for': '1.2.3.4' }, me));
  const s = await start({ port: 0 });
  try {
    const open = (msg) => new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`, { headers: { Host: 'a-b.trycloudflare.com', Origin: 'https://a-b.trycloudflare.com', 'CF-Ray': 'x' } });
      ws.on('open', () => ws.send(JSON.stringify(msg)));
      ws.on('message', (d) => { ws.close(); resolve(JSON.parse(d).t); });
      ws.on('close', (code) => resolve(code)); ws.on('error', () => resolve('error'));
    });
    assert.equal(await open({ t: 'hello', role: 'host' }), 4003);
    assert.equal(await open({ t: 'hello', role: 'pad', id: 'far', name: '遠' }), 'welcome');
  } finally { await s.close(); }
});
