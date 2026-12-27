// Connection used by the host page and the pad page. See DESIGN.md.
// connect({role, id, name, onMessage, onStatus}) -> {send(obj), close()}
// - onStatus(status, info): 'connecting' | 'open' | 'closed'. info.final is true when it will not reconnect by itself;
//   info.reason is then 'replaced' | 'full' | 'kicked' | 'host only on the Mac' | 'closed'. Call connect() again to retry.
// - Messages sent before the server has said 'welcome' wait in a queue. Only the newest of each kind is kept.
// - Inputs are never queued while offline, and never pile up on slow Wi-Fi: only the newest one waits.
// - A pad that goes to the background sends neutral input at once.
// Extra options for tests and bots: url, WebSocket.
import { MAX_CAR_BYTES, NEUTRAL_INPUT } from './protocol.js';

const SILENCE_MS = { pad: 6000, host: 20_000 }; // the server says something at least every 2 s
const PROBE_MS = 1500;
const CONNECT_MS = 4000;
const STALL_MS = 1200; // timer this late (it runs every 500 ms, or 1 s in a hidden tab): the page was stuck, not the link

export function connect({ role, id, name, onMessage = () => {}, onStatus = () => {}, url, WebSocket: WS = globalThis.WebSocket }) {
  const target = url || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  const silence = SILENCE_MS[role] ?? SILENCE_MS.pad;
  const page = typeof document === 'undefined' ? null : document;
  let ws = null, status = '', welcomed = false, ended = false;
  let attempt = 0, retryTimer = 0, inputTimer = 0, heldInput = null;
  let openedAt = 0, deadline = Infinity, lastTick = Date.now();
  let queue = []; // {key, at, text}

  const setStatus = (s, info = {}) => { if (s !== status) { status = s; onStatus(s, info); } };
  const isOpen = () => ws && ws.readyState === 1;

  function open() {
    clearTimeout(retryTimer);
    retryTimer = 0;
    if (ended) return;
    setStatus('connecting');
    if (ended) return;
    let socket;
    try { socket = new WS(target); } catch { return retry(); }
    ws = socket;
    welcomed = false;
    deadline = Infinity;
    openedAt = Date.now();
    // Every handler checks that its socket is still the current one: an abandoned one may still speak.
    socket.onopen = () => {
      if (ws !== socket) return socket.close();
      deadline = Date.now() + silence;
      socket.send(JSON.stringify({ t: 'hello', role, id, name }));
      setStatus('open');
    };
    socket.onmessage = (e) => {
      if (ws !== socket) return;
      deadline = Date.now() + silence;
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hb') return;
      if (m.t === 'welcome') { welcomed = true; attempt = 0; }
      const last = m.t === 'replaced' || m.t === 'full';
      if (last) ended = true; // before onMessage, so that the page may call connect() from it
      try { onMessage(m); } finally {
        if (m.t === 'welcome' && ws === socket) flush();
        if (last) finish(m.t);
      }
    };
    socket.onclose = (e) => {
      if (ws !== socket) return;
      ws = null;
      if (e.code >= 4000 && e.code < 4100) return finish(e.reason || 'closed');
      retry();
    };
    socket.onerror = () => {}; // onclose follows
  }

  // Forget the socket without waiting for it: on a dead link the browser may take a minute to report the close.
  function abandon() {
    const old = ws;
    ws = null;
    welcomed = false;
    if (old) try { old.close(); } catch { /* already gone */ }
  }

  function retry(now = false) {
    abandon();
    if (ended) return;
    heldInput = null;
    clearTimeout(retryTimer);
    setStatus('closed', { final: false });
    if (ended) return;
    if (now) { attempt = 0; return open(); }
    const wait = Math.min(3000, 250 * 1.7 ** attempt++) * (0.8 + Math.random() * 0.4);
    retryTimer = setTimeout(open, wait);
  }

  function finish(reason) {
    ended = true;
    abandon();
    clearTimeout(retryTimer);
    clearTimeout(inputTimer);
    clearInterval(watchdog);
    queue = [];
    page?.removeEventListener('visibilitychange', onVisibility);
    if (page) { removeEventListener('pageshow', onShow); removeEventListener('online', wake); removeEventListener('pagehide', rest); }
    setStatus('closed', { final: true, reason });
  }

  function flush() {
    const waiting = queue;
    queue = [];
    const now = Date.now();
    // An old bump is noise by now, and an item thrown late would surprise its owner.
    for (const q of waiting) if ((q.key !== 'fx' && q.key !== 'act::item:') || now - q.at < 1000) ws.send(q.text);
  }

  function sendInput(m) {
    if (!isOpen() || !welcomed) return;
    if (ws.bufferedAmount > 512) { // Wi-Fi stalled: hold the newest only
      heldInput = m;
      clearTimeout(inputTimer);
      inputTimer = setTimeout(() => { if (heldInput) sendInput(heldInput); }, 30);
      return;
    }
    heldInput = null;
    ws.send(JSON.stringify(m));
  }

  function send(m) {
    if (ended) return;
    if (m.t === 'input') return sendInput(m);
    const text = JSON.stringify(m);
    if (m.t === 'car' && text.length > MAX_CAR_BYTES) { setTimeout(() => { if (!ended) onMessage({ t: 'carBad' }); }); return; }
    if (isOpen() && welcomed) return ws.send(text);
    const key = m.t === 'fx' ? 'fx' : `${m.t}:${m.seat ?? ''}:${m.kind ?? ''}:${m.data?.key ?? ''}`; // acts: one per kind and upgrade
    if (key !== 'fx') queue = queue.filter((q) => q.key !== key);
    queue.push({ key, at: Date.now(), text });
    if (queue.length > 60) queue.splice(Math.max(0, queue.findIndex((q) => q.key === 'fx')), 1);
  }

  // Back from the background: a socket that looks open may be long dead, so ask, and give it little time.
  function wake() {
    if (ended) return;
    if (!ws) return open();
    if (ws.readyState === 0) { if (Date.now() - openedAt > 1000) retry(true); return; }
    if (!isOpen()) return retry(true);
    if (role === 'host') return; // same machine: the link does not die silently, but the page may well be busy
    ws.send('{"t":"hb"}');
    deadline = Math.min(deadline, Date.now() + PROBE_MS);
    if (deadline <= Date.now()) deadline = Date.now() + PROBE_MS;
    lastTick = Date.now();
  }
  function rest() { if (role === 'pad') { heldInput = null; if (isOpen() && welcomed) ws.send(JSON.stringify({ t: 'input', i: NEUTRAL_INPUT })); } }
  const onVisibility = () => (page.visibilityState === 'visible' ? wake() : rest());

  const onShow = (e) => { if (e.persisted) wake(); }; // not on the first load

  const watchdog = setInterval(() => {
    const now = Date.now(), stalled = now - lastTick > STALL_MS;
    lastTick = now;
    if (!ws) return;
    // After a stall, messages may be waiting behind this timer: let them in first.
    if (stalled && ws.readyState === 0) openedAt = now;
    if (ws.readyState === 0) { if (now - openedAt > CONNECT_MS) retry(); return; }
    if (stalled) deadline = Math.max(deadline, now + PROBE_MS);
    else if (now > deadline) retry(true);
  }, 500);

  if (page) {
    page.addEventListener('visibilitychange', onVisibility);
    addEventListener('pageshow', onShow);
    addEventListener('online', wake);
    addEventListener('pagehide', rest);
  }
  open();
  return { send, close: () => { if (!ended) finish('closed'); } };
}
