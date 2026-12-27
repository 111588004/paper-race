// Pure helpers: where parts belong, what they do to the car, and the numbers in the CarSpec.
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const STAT_NAMES = { speed: '速度', accel: '起步', grip: '抓地', weight: '重量' };
const BUDGET = 12;

/** Slot from the part centre, in fractions of the body. */
export function slotFor({ x, y }) {
  if (x < 0.13) return 'back';
  if (x > 0.87) return 'front';
  return y < 0.32 ? 'top' : 'side';
}

/**
 * car: { aspect, wheels:[{size}], parts:[{x,y,size,aspect,tag}] }. Four values 1..5 that always add up to 12,
 * so a clever drawing changes how a car drives, not how good it is.
 */
export function statsFor({ aspect, wheels, parts }) {
  const wheel = (wheels[0].size + wheels[1].size) / 2, area = parts.reduce((s, p) => s + Math.min(0.5, p.size * p.size / p.aspect * aspect), 0);
  const wing = parts.some((p) => p.tag === 'spoiler' || (!p.tag && p.x < 0.32 && p.y < 0.4 && p.aspect > 1.15)), rocket = parts.some((p) => p.tag === 'rocket');
  const why = [];
  const raw = { speed: 3, accel: 3, grip: 3, weight: 3 }, add = (k, v, text) => { raw[k] += v; if (text && Math.abs(v) > 0.4) why.push({ v: Math.abs(v), text }); };
  const long = clamp((aspect - 2.2) * 0.9, -1.3, 1.5), big = clamp((wheel - 0.24) * 16, -1.4, 1.8), load = clamp(parts.length * 0.35 + area * 1.5 - 0.6, -0.8, 1.9);
  add('speed', long, long > 0 ? '車身長，速度快' : '車身短，起步快'); if (long < 0) add('accel', -long * 0.7);
  add('weight', clamp((2.2 - aspect) * 0.7, -1, 1.1));
  add('grip', big, big > 0 ? '輪胎大，抓地好' : '輪胎小，起步快'); add('accel', -big * 0.7);
  add('weight', load, load > 0 ? '零件多，車子重' : '零件少，車子輕'); add('accel', -load * 0.6);
  if (wing) add('grip', 0.9, '有尾翼，抓地好');
  if (rocket) add('accel', 1.1, '有火箭，起步快');
  const keys = Object.keys(raw);
  for (let i = 0; i < 6; i++) { const d = (BUDGET - keys.reduce((s, k) => s + raw[k], 0)) / 4; for (const k of keys) raw[k] = clamp(raw[k] + d, 1, 5); }
  const out = Object.fromEntries(keys.map((k) => [k, Math.floor(raw[k])]));
  let left = BUDGET - keys.reduce((s, k) => s + out[k], 0);
  for (const k of keys.slice().sort((a, b) => raw[b] % 1 - raw[a] % 1)) if (left > 0 && out[k] < 5) { out[k]++; left--; }
  why.sort((a, b) => b.v - a.v);
  return { stats: out, why: why.slice(0, 2).map((w) => w.text) };
}

/** First opaque pixel from the top and from the bottom for each of n columns, as fractions; empty columns copy a neighbour. */
export function profile({ data, width: W, height: H }, n = 60) {
  const top = [], bottom = [];
  for (let k = 0; k < n; k++) {
    const x = Math.min(W - 1, Math.floor((k + 0.5) / n * W)); let a = -1, b = -1;
    for (let y = 0; y < H; y++) if (data[(y * W + x) * 4 + 3] > 128) { if (a < 0) a = y; b = y + 1; }
    top.push(a < 0 ? null : a / H); bottom.push(a < 0 ? null : b / H);
  }
  const fill = (l) => { for (let i = 1; i < n; i++) l[i] ??= l[i - 1]; for (let i = n - 2; i >= 0; i--) l[i] ??= l[i + 1]; return l.map((v) => v ?? 1); };
  const t = fill(top), b = fill(bottom), at = (l) => (x) => l[clamp(Math.floor(x * n), 0, n - 1)];
  return { top: at(t), bottom: at(b) };
}

/** Wheel centres for a body: both wheels stand on one ground line. Sizes and result in body fractions. */
export function groundFor(prof, aspect, wheels) {
  // ground in units of body width, measured from the top of the body
  const g = wheels.map((w) => { let b = 0; for (let d = -0.4; d <= 0.4; d += 0.2) b = Math.max(b, prof.bottom(clamp(w.x + d * w.size, 0, 0.999))); return b / aspect + w.size * 0.36; });
  return Math.max((g[0] + g[1]) / 2, ...g.map((v) => v - 0.03));
}
export const wheelY = (ground, size, aspect) => clamp((ground - size / 2) * aspect, 0, 1.3);
