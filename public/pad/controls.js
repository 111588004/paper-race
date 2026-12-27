// Multi-touch transmitter input. Pure pointer handling; knows nothing about the network.
// Left half steers relative to where the thumb lands. Right half is a throttle lever: above its neutral line is
// forward, below is reverse, so a blind thumb press works at once. A thumb over the boost button boosts at full throttle,
// so two thumbs can steer, drive and boost; a separate finger on it leaves the throttle thumb in charge.
import { NEUTRAL_INPUT } from '/shared/protocol.js';

const DEAD = 6, STEER_RANGE = 58, GAS_DEAD = 9, GAS_RANGE = 62, BOOST_SLOP = 12, HOLD = 150;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v) => Math.round(v * 100) / 100 || 0;

export function createControls({ surface, steerWell, gasWell, boost, isTurned, onInput }) {
  const pts = new Map(); // pointerId -> {side, x, y, anchor}
  let on = false, geo = null, calmUntil = 0, value = { ...NEUTRAL_INPUT };

  // Screen point -> surface coordinates. When turned, the surface is rotated 90deg clockwise.
  const local = (x, y, s) => (isTurned() ? { x: y - s.top, y: s.right - x } : { x: x - s.left, y: y - s.top });
  const localRect = (el, s) => {
    const r = el.getBoundingClientRect();
    return isTurned() ? { x: r.top - s.top, y: s.right - r.right, w: r.height, h: r.width }
      : { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height };
  };
  function measure() {
    const s = surface.getBoundingClientRect();
    const st = localRect(steerWell, s), g = localRect(gasWell, s);
    geo = {
      s, w: isTurned() ? s.height : s.width, boost: localRect(boost, s),
      steerX: st.x + st.w / 2, band: Math.min(48, st.w * 0.2), gasY: g.y + g.h * 0.6,
    };
  }
  const overBoost = (p) => {
    const b = geo.boost, r = b.w / 2 + BOOST_SLOP;
    return Math.hypot(p.x - b.x - b.w / 2, p.y - b.y - b.h / 2) <= r;
  };

  function compute() {
    const v = { ...NEUTRAL_INPUT };
    let gas = null;
    const now = performance.now();
    for (const p of pts.values()) {
      if (p.from > now) continue;
      if (p.side === 'steer') {
        const d = p.x - p.anchor, m = clamp((Math.abs(d) - DEAD) / (STEER_RANGE - DEAD), 0, 1);
        v.steer = round(Math.sign(d) * Math.pow(m, 1.25));
      } else if (overBoost(p)) v.boost = true;
      else {
        const d = geo.gasY - p.y, m = clamp((Math.abs(d) - GAS_DEAD) / (GAS_RANGE - GAS_DEAD), 0, 1);
        gas = m ? round(Math.sign(d) * (0.3 + 0.7 * m)) : 0;
      }
    }
    v.throttle = gas ?? (v.boost ? 1 : 0);
    const changed = v.steer !== value.steer || v.throttle !== value.throttle || v.boost !== value.boost;
    value = v;
    if (changed) onInput(v);
  }

  function reset() {
    pts.clear();
    if (geo) compute();
  }

  surface.addEventListener('pointerdown', (e) => {
    if (!on || e.target.closest('button, .itemSlot') || (e.pointerType === 'mouse' && e.button)) return;
    if (!pts.size) measure();
    const p = local(e.clientX, e.clientY, geo.s);
    p.side = !overBoost(p) && p.x < geo.w / 2 ? 'steer' : 'gas';
    if (p.side === 'steer') {
      // Landing near the middle is neutral; landing out on an arrow already steers that way.
      p.anchor = clamp(p.x, geo.steerX - geo.band, geo.steerX + geo.band);
      for (const [id, q] of pts) if (q.side === 'steer') pts.delete(id); // newest thumb wins
    } else {
      const b = overBoost(p);
      for (const [id, q] of pts) if (q.side === 'gas' && overBoost(q) === b) pts.delete(id);
    }
    if (performance.now() < calmUntil) { p.from = performance.now() + HOLD; setTimeout(() => { if (pts.size) compute(); }, HOLD + 5); }
    pts.set(e.pointerId, p);
    try { surface.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    compute();
  });
  surface.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    Object.assign(p, local(e.clientX, e.clientY, geo.s));
    // The anchor trails an over-long drag so counter-steering answers immediately.
    if (p.side === 'steer') p.anchor = clamp(p.anchor, p.x - STEER_RANGE, p.x + STEER_RANGE);
    compute();
  });
  const up = (e) => { if (pts.delete(e.pointerId)) compute(); };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) surface.addEventListener(t, up);
  // Safety net: no finger left on the glass means nothing can still be held.
  for (const t of ['touchend', 'touchcancel']) window.addEventListener(t, (e) => { if (!e.touches.length && pts.size) reset(); });
  // Stops iOS edge swipes, magnifier and scrolling. Pointer events still arrive.
  for (const t of ['touchstart', 'touchmove']) {
    surface.addEventListener(t, (e) => { if (!e.target.closest('button') && e.cancelable) e.preventDefault(); }, { passive: false });
  }
  for (const t of ['blur', 'pagehide', 'resize', 'orientationchange']) window.addEventListener(t, reset);
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });

  return {
    reset,
    get value() { return value; },
    local: (x, y) => local(x, y, surface.getBoundingClientRect()),
    // Back from the tyre game: fingers must land again, and for a moment only a press that stays down counts,
    // so a last tap meant for the wheel nut does nothing.
    settle() { reset(); calmUntil = performance.now() + 450; },
    setEnabled(v) { if (v !== on) { on = v; reset(); } },
  };
}
