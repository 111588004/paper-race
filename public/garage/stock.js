// Ready-made parts in the same paper cut-out look: flat colour, thick marker line, white paper margin.
const INK = '#2b2723', M = 6;
const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
// c = the player's colour. Each layer: d path, f fill, s stroke width (default 7, 0 = none)
const L = (d, f, s = 7) => ({ d, f, s });
const GLASS = '#cfeaf5';

export const STOCK = {
  body: [
    { id: 'race', name: '賽車', w: 360, h: 112, art: (c) => [L('M8 98L14 48L64 46L112 42Q146 8 196 9Q228 12 240 42L318 58Q350 66 352 98Z', c), L('M128 42Q152 20 180 20L182 44Z', GLASS, 5), L('M194 20Q218 22 226 44L195 46Z', GLASS, 5), L('M12 72L350 78', null, 5), L(circle(278, 74, 15), '#fff', 5)] },
    { id: 'pickup', name: '卡車', w: 360, h: 134, art: (c) => [L('M10 122L10 62L150 60L168 18Q172 9 184 9L244 9Q256 9 262 20L284 62L338 70Q350 74 350 90L350 122Z', c), L('M176 60L188 24L240 24L262 60Z', GLASS, 5), L('M150 62L150 120M212 26L212 120', null, 5), L('M326 80L348 82L348 98L328 96Z', '#ffd24a', 5), L('M14 84L146 84', null, 5)] },
    { id: 'bus', name: '巴士', w: 360, h: 154, art: (c) => [L('M18 144L10 32Q12 10 34 9L318 9Q340 10 344 34L350 92L350 144Z', c), L('M32 32L84 31L84 72L36 73ZM100 31L152 31L152 72L100 72ZM168 31L220 31L220 72L168 72ZM238 31L322 31L332 74L238 73Z', GLASS, 5), L('M16 94L348 94', null, 5), L('M330 108L349 108L349 124L331 124Z', '#ffd24a', 5)] },
    { id: 'round', name: '圓圓車', w: 330, h: 132, art: (c) => [L('M10 122Q6 72 58 62Q88 10 162 9Q232 10 252 58Q314 62 320 122Z', c), L('M82 62Q104 26 150 25L150 62Z', GLASS, 5), L('M166 25Q214 28 230 60L166 62Z', GLASS, 5), L('M158 66L158 120', null, 5), L(circle(296, 86, 11), '#ffd24a', 5), L('M176 80L198 80', null, 6)] },
    { id: 'box', name: '紙箱車', w: 350, h: 130, art: () => [L('M12 120L8 48L116 45L124 9L250 11L260 47L338 52L342 120Z', '#cf9f66'), L('M136 45L142 23L236 24L242 46Z', '#fff', 5), L('M10 72L340 76L341 92L11 88Z', '#e8d3a4', 4), L('M190 24L190 46', null, 5), L('M300 58L320 60M298 104L322 106', null, 5)] },
  ],
  wheel: [
    { id: 'plain', name: '橡膠胎', w: 112, h: 112, art: () => [L(circle(56, 56, 50), '#4a4541'), L(circle(56, 56, 25), '#d9d4cc', 5), L(circle(56, 56, 6), INK, 0), L('M56 34L56 44M56 68L56 78M34 56L44 56M68 56L78 56', null, 5)] },
    { id: 'knobby', name: '越野胎', w: 120, h: 120, art: (c) => { let d = ''; for (let i = 0; i < 12; i++) for (const [t, r] of [[-0.17, 46], [-0.13, 56], [0.13, 56], [0.17, 46]]) { const a = i / 12 * Math.PI * 2 + t; d += `${d ? 'L' : 'M'}${(60 + Math.cos(a) * r).toFixed(1)} ${(60 + Math.sin(a) * r).toFixed(1)}`; } return [L(d + 'Z', '#4a4541', 6), L(circle(60, 60, 27), c, 5), L(circle(60, 60, 8), '#fff', 5)]; } },
    { id: 'star', name: '星星胎', w: 112, h: 112, art: () => { let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 15 : 34; d += `${i ? 'L' : 'M'}${(56 + Math.cos(a) * r).toFixed(1)} ${(56 + Math.sin(a) * r).toFixed(1)}`; } return [L(circle(56, 56, 50), '#4a4541'), L(d + 'Z', '#ffd24a', 5)]; } },
    { id: 'donut', name: '甜甜圈', w: 112, h: 112, art: () => [L(circle(56, 56, 50), '#d08b4c'), L('M56 16Q90 14 95 48Q100 80 74 92Q58 100 38 92Q10 78 16 46Q22 18 56 16Z', '#ff9fc2', 5), L(circle(56, 56, 15), '#fff', 5), L('M36 34L42 40M72 30L68 38M84 58L76 60M64 82L60 76M32 66L38 62', null, 5)] },
  ],
  part: [
    { id: 'spoiler', name: '尾翼', tag: 'spoiler', at: 'back', size: 0.3, w: 130, h: 74, art: (c) => [L('M34 30L30 66L46 66L52 32M84 30L84 66L100 66L102 32', '#8d867d', 6), L('M8 12L122 8L122 30L10 34Z', c)] },
    { id: 'flag', name: '天線旗', at: 'roof', size: 0.18, w: 84, h: 150, art: (c) => [L('M14 142L14 8', null, 8), L('M16 10L76 24L18 50Z', c, 6), L(circle(14, 140, 6), INK, 0)] },
    { id: 'rocket', name: '火箭', tag: 'rocket', at: 'tail', size: 0.32, w: 150, h: 70, art: () => [L('M38 20L8 12L20 26L6 35L20 44L8 58L38 50Z', '#ffb020', 6), L('M36 14L104 14Q134 18 144 35Q134 52 104 56L36 56Z', '#e9e4db'), L('M36 14L52 14L52 56L36 56Z', '#8d867d', 5), L(circle(92, 35, 10), GLASS, 5)] },
    { id: 'lights', name: '車頂燈', at: 'roof', size: 0.26, w: 122, h: 54, art: () => [L('M12 48L110 48', null, 8), L(circle(28, 26, 17) + circle(61, 26, 17) + circle(94, 26, 17), '#ffe27a', 6)] },
    { id: 'bumper', name: '保險桿', at: 'nose', size: 0.16, w: 74, h: 92, art: () => [L('M8 20L40 16L40 34L10 36ZM8 58L40 56L40 74L10 74Z', '#8d867d', 6), L('M40 8Q66 10 66 46Q66 82 40 84Z', '#6f8fa6')] },
    { id: 'bear', name: '小熊', at: 'roof', size: 0.24, w: 104, h: 100, art: () => [L(circle(24, 24, 15) + circle(80, 24, 15), '#b9794a', 6), L(circle(52, 54, 40), '#c98a58'), L('M34 68Q52 52 70 68Q66 86 52 86Q38 86 34 68Z', '#f3dcbc', 5), L(circle(38, 48, 5) + circle(66, 48, 5) + circle(52, 68, 6), INK, 0)] },
    { id: 'fin', name: '鯊魚鰭', at: 'roof', size: 0.24, w: 112, h: 84, art: () => [L('M8 76Q40 66 60 8Q74 44 104 76Z', '#6f9fc0'), L('M44 58L52 68M58 50L66 62', null, 5)] },
    { id: 'bolt', name: '閃電貼', at: 'side', size: 0.2, w: 80, h: 92, art: () => [L('M44 8L10 52L34 52L26 84L70 36L46 36L56 8Z', '#ffd24a')] },
  ],
};

export const findStock = (kind, id) => STOCK[kind].find((s) => s.id === id);

export function drawStock(item, color, k = 1.25) {
  const c = document.createElement('canvas'); c.width = Math.round((item.w + M * 2) * k); c.height = Math.round((item.h + M * 2) * k);
  const g = c.getContext('2d'); g.scale(k, k); g.translate(M, M); g.lineJoin = g.lineCap = 'round';
  const layers = item.art(color).map((l) => ({ ...l, p: new Path2D(l.d) }));
  for (const l of layers) { g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = l.s + 10; g.stroke(l.p); if (l.f) g.fill(l.p); }
  for (const l of layers) { if (l.f) { g.fillStyle = l.f; g.fill(l.p); } if (l.s) { g.strokeStyle = INK; g.lineWidth = l.s; g.stroke(l.p); } }
  return c;
}
