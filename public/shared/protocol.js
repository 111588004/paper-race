// Shared contract between server, host (Mac screen) and pad (phone). See DESIGN.md.
export const MAX_PLAYERS = 6;
export const COLORS = ['#e8452c', '#2f7de1', '#f5b700', '#1fa971', '#8e4ec6', '#ff7fb0'];
export const PHASES = ['lobby', 'countdown', 'racing', 'results'];
export const LAPS = 5;
export const INPUT_HZ = 30;
export const MAX_CAR_BYTES = 1_500_000;
export const WHEEL_SLOTS = ['wheelBack', 'wheelFront'];
export const PART_SLOTS = ['top', 'back', 'front', 'side'];
export const NEUTRAL_INPUT = { steer: 0, throttle: 0, boost: false };

export const TIRES = ['soft', 'hard', 'offroad'];              // 軟胎 / 硬胎 / 越野胎
export const UPGRADES = ['engine', 'motor', 'tires', 'battery']; // 引擎 / 馬達 / 輪胎 / 電池
export const MAX_LEVEL = 3;
export const upgradeCost = (level) => [6, 10, 16][level] ?? Infinity; // coins to go from level to level + 1
export const ACT_KINDS = ['pit', 'upgrade', 'tire', 'item'];
export const ITEMS = ['banana', 'band', 'glue'];               // 香蕉皮 / 橡皮筋 / 膠水

const clamp = (v, a, b) => Math.min(b, Math.max(a, Number.isFinite(+v) ? +v : 0));
export const cleanInput = (i = {}) => ({
  steer: clamp(i.steer, -1, 1), throttle: clamp(i.throttle, -1, 1), boost: !!i.boost,
});

const img = (s) => typeof s === 'string' && /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : null;
// Returns a safe CarSpec, or null when it has no usable body.
export function cleanCar(c) {
  if (!c || !img(c.body?.img)) return null;
  const st = (k) => Math.round(clamp(c.stats?.[k] ?? 3, 1, 5));
  return {
    v: 1,
    body: { img: c.body.img, aspect: clamp(c.body.aspect || 2, 0.4, 5) },
    wheels: WHEEL_SLOTS.map((slot, n) => {
      const w = (Array.isArray(c.wheels) ? c.wheels : []).find((x) => x?.slot === slot) || {};
      return { slot, img: img(w.img), x: clamp(w.x ?? [0.22, 0.78][n], 0, 1), y: clamp(w.y ?? 0.95, 0, 1.3), size: clamp(w.size ?? 0.24, 0.1, 0.5) };
    }),
    parts: (Array.isArray(c.parts) ? c.parts : []).filter((p) => PART_SLOTS.includes(p?.slot) && img(p.img)).slice(0, 6).map((p) => ({
      slot: p.slot, img: p.img, aspect: clamp(p.aspect || 1, 0.1, 10),
      x: clamp(p.x, -0.5, 1.5), y: clamp(p.y, -1, 1.5), size: clamp(p.size ?? 0.3, 0.05, 1), rot: clamp(p.rot, -Math.PI, Math.PI),
    })),
    stats: { speed: st('speed'), accel: st('accel'), grip: st('grip'), weight: st('weight') },
  };
}

// Pad -> host actions. Returns a safe {kind, data} or null.
export function cleanAct(m) {
  if (m?.kind === 'item') return { kind: 'item', data: {} };
  if (m?.kind === 'pit' && TIRES.includes(m.data?.type)) return { kind: 'pit', data: { type: m.data.type } };
  if (m?.kind === 'tire' && TIRES.includes(m.data?.type)) return { kind: 'tire', data: { type: m.data.type } };
  if (m?.kind === 'upgrade' && UPGRADES.includes(m.data?.key)) return { kind: 'upgrade', data: { key: m.data.key } };
  return null;
}
export function cleanWallet(w = {}) {
  w = w || {};
  return {
    coins: Math.floor(clamp(w.coins, 0, 999)),
    levels: Object.fromEntries(UPGRADES.map((k) => [k, Math.floor(clamp(w.levels?.[k], 0, MAX_LEVEL))])),
    tire: TIRES.includes(w.tire) ? w.tire : 'soft',
  };
}
