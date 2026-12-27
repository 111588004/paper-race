// Cut-paper drawings for the stakes in stakes.js: token (one per player in the bet), scene (bottom of the finale card), floater (drifts over the screen).
const NS = 'http://www.w3.org/2000/svg';
export const INK = '#2e2622', PAPER = '#fffaf0';
export const s = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
export const art = (cls, viewBox, ...kids) => s('svg', { viewBox, class: cls, 'aria-hidden': 'true' }, ...kids);
export const p = (d, fill = 'none', more = {}) => s('path', { d, fill, ...more });
export const line = (d, w = 4, stroke = INK, more = {}) => p(d, 'none', { stroke, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...more });
export const dot = (cx, cy, r, fill, more = {}) => s('circle', { cx, cy, r, fill, ...more });

// A paper plate seen from above: rim cut with zigzag scissors.
export function plate() {
  const at = (deg, r) => `${(100 + Math.cos(deg * Math.PI / 180) * r).toFixed(1)} ${(100 + Math.sin(deg * Math.PI / 180) * r).toFixed(1)}`;
  const rim = `M${Array.from({ length: 72 }, (_, n) => at(n * 5, n % 2 ? 95 : 99)).join('L')}z`;
  const flutes = Array.from({ length: 36 }, (_, n) => `M${at(n * 10, 74)}L${at(n * 10, 91)}`).join('');
  return art('sv-plate', '0 0 200 200', p(rim, '#d9e6ea'), p(rim, '#fff', { transform: 'translate(3 2) scale(.97)' }), line(flutes, 2.5, '#c9dbe1'), dot(100, 100, 70, '#e6f0f2'), dot(100, 103, 66, '#fff'));
}
const bubble = (x, y, r) => s('g', { transform: `translate(${x} ${y})` }, dot(0, 0, r, '#bfe3ee', { stroke: '#fff', 'stroke-width': r * 0.16 }), dot(r * 0.12, r * 0.14, r * 0.66, '#d8f0f6'), line(`M${-r * 0.55} ${-r * 0.1}a${r * 0.56} ${r * 0.56} 0 0 1 ${r * 0.45} ${-r * 0.46}`, r * 0.2, '#fff'));
// Cut-paper washing-up basin: foam, a leaning stack of plates, a sponge.
function sink() {
  const side = (x, y, a) => s('g', { transform: `translate(${x} ${y}) rotate(${a})` }, p('M-88 0C-62 26 62 26 88 0z', '#b9cfd6'), p('M-88 -6C-62 17 62 17 88 -6z', '#fff'), line('M-53 4C-26 9 26 9 53 4', 3, '#e8452c'));
  return art('fi-sink', '0 0 640 230',
    ...[-2, 3, -3, 2, -1].map((a, n) => side(170 + a * 2, 112 - n * 19, a)),
    s('g', { transform: 'translate(455 78) rotate(-9)' }, p('M-62 -20q-3 -9 8 -9h108q9 0 9 9v36h-125z', '#ffd24a'), p('M-62 14h125v13q0 9 -9 9h-108q-9 0 -8 -9z', '#1fa971'), dot(-30, -8, 6, '#e0ad1f'), dot(8, 2, 8, '#e0ad1f'), dot(38, -12, 5, '#e0ad1f'), dot(-8, -17, 4, '#e0ad1f')),
    ...[[80, 104, 34], [132, 118, 28], [260, 112, 38], [318, 96, 30], [372, 116, 40], [540, 108, 36], [590, 124, 24], [436, 126, 26], [205, 126, 24], [488, 122, 27]].map((b) => bubble(...b)),
    p('M36 118L604 118L574 214Q571 226 558 226L82 226Q69 226 66 214z', '#2f7de1'), p('M36 118h568l-6 22H42z', '#5b9bea'), p('M22 104h596q8 0 8 8t-8 12H22q-8 -4 -8 -12t8 -8z', '#8db9f0'));
}

const edge = { stroke: INK, 'stroke-width': 4, 'stroke-linejoin': 'round' };
const at = (x, y, a, ...kids) => s('g', { transform: `translate(${x} ${y}) rotate(${a})` }, ...kids);
const move = (cls, ...kids) => s('g', { class: cls }, ...kids);
const box = (x, y, w, h, fill, r = 6, more = {}) => s('rect', { x, y, width: w, height: h, rx: r, fill, ...more });
const note = (x, y, k = 1, c = INK) => s('g', { transform: `translate(${x} ${y}) scale(${k})` }, dot(-9, 14, 8, c), dot(15, 9, 8, c), p('M-5 14V-16L23 -21V9H18V-11L0 -8V14z', c));
const star = (x, y, r, c) => p(`M${Array.from({ length: 10 }, (_, n) => { const q = n % 2 ? r * 0.45 : r, a = (n * 36 - 90) * Math.PI / 180; return `${(x + Math.cos(a) * q).toFixed(1)} ${(y + Math.sin(a) * q).toFixed(1)}`; }).join('L')}z`, c);
const coin = (x, y, r) => s('g', {}, dot(x, y, r, '#e0ad1f'), dot(x, y, r * 0.76, '#ffd24a'), line(`M${x} ${y - r * 0.36}v${r * 0.72}`, r * 0.2, '#b98a12'));

// ---- tokens, 200 x 200, pale in the middle: a number or a car goes on top
const TOKENS = {
  drink: () => [line('M128 78L168 8', 17, '#e8452c'), dot(100, 104, 92, '#b9794a'), dot(100, 104, 80, '#e9c79b'), dot(100, 104, 64, '#f7e6cd')],
  bill: () => [p('M30 10L44 20L58 10L72 20L86 10L100 20L114 10L128 20L142 10L156 20L170 10V190L156 180L142 190L128 180L114 190L100 180L86 190L72 180L58 190L44 180L30 190z', '#fff', { stroke: '#cdbfae', 'stroke-width': 3 }), line('M50 44h62M50 160h38M132 160h18', 7, '#cdbfae')],
  song: () => [dot(100, 100, 97, INK), dot(100, 100, 84, 'none', { stroke: '#5a4d46', 'stroke-width': 3 }), dot(100, 100, 73, 'none', { stroke: '#5a4d46', 'stroke-width': 3 }), dot(100, 100, 62, '#ffd24a'), dot(100, 100, 52, PAPER)],
  trash: () => [p('M78 46Q58 14 82 10Q100 22 118 10Q142 14 122 46z', '#4f8fdc'), p('M78 44Q14 78 14 134Q14 192 100 192Q186 192 186 134Q186 78 122 44z', '#6fa9ea'), line('M76 46h48', 9, '#e8452c'), s('ellipse', { cx: 100, cy: 124, rx: 60, ry: 50, fill: '#e4f0fc' })],
  drive: () => [dot(100, 100, 96, INK), dot(100, 100, 76, '#f3d8a6'), p('M22 88H178V110H122L112 180H88L78 110H22z', INK), dot(100, 100, 50, PAPER, { stroke: INK, 'stroke-width': 6 })],
  gift: () => [p('M100 44C64 -6 34 26 60 44zM100 44C136 -6 166 26 140 44z', '#1fa971', edge), box(20, 44, 160, 146, '#e8452c', 8), box(12, 40, 176, 34, '#f0644c', 6), box(88, 40, 24, 150, '#1fa971', 0), dot(100, 124, 48, PAPER)],
  king: () => [p('M62 120L38 196L70 180L92 198L104 130zM138 120L162 196L130 180L108 198L96 130z', '#e8452c'), dot(100, 92, 86, '#e0ad1f'), dot(100, 92, 74, '#ffd24a'), dot(100, 92, 56, PAPER)],
};
export const token = (key) => (TOKENS[key] ? art('sv-plate', '0 0 200 200', ...TOKENS[key]()) : plate());

// ---- scenes, 640 x 230, standing on the lower edge of the card. Classes sc-*: motion in host/score.css
const cup = (x, k, tea, straw) => s('g', { transform: `translate(${x} 224) scale(${k})` }, line('M12 -150L34 -218', 13, straw), p('M-52 -146H52L40 0H-40z', tea), p('M-49 -112H49L52 -146H-52z', '#f7ecdc'),
  ...[[-24, -12], [-6, -14], [14, -11], [28, -16], [-16, -28], [4, -30], [22, -32]].map(([a, b]) => dot(a, b, 8, INK)), box(-60, -158, 120, 16, PAPER, 8, edge),
  dot(-15, -84, 5, INK), dot(15, -84, 5, INK), line('M-9 -70q9 9 18 0', 4), dot(-27, -74, 6, '#f2a08c'), dot(27, -74, 6, '#f2a08c'));
const parcel = (x, y, w, h, c, r) => s('g', { transform: `translate(${x} ${y})` }, p(`M${w / 2} ${-h}c-26 -34 -46 -8 -22 0zM${w / 2} ${-h}c26 -34 46 -8 22 0z`, r), box(0, -h, w, h, c, 4), box(w / 2 - 8, -h, 16, h, r, 0), box(-4, -h, w + 8, 18, c, 4), box(w / 2 - 8, -h, 16, 18, r, 0));
const sleeper = (x, c) => s('g', { transform: `translate(${x} 92)` }, move('sc-nod', dot(0, 0, 25, '#f6cfa6'), p('M-26 -4A26 26 0 0 1 26 -4Q0 -18 -26 -4z', c), line('M-14 4q5 5 10 0M5 4q5 5 10 0', 3.5), dot(1, 15, 4, INK)));
const SCENES = {
  drink: () => [cup(330, 0.98, '#d9a066', '#e8452c'), cup(205, 0.8, '#a9c77e', '#2f7de1'), cup(455, 0.8, '#c9824a', '#1fa971'), cup(96, 0.66, '#e9b7a1', '#f5b700'), cup(556, 0.66, '#b7905f', '#e85a9b')].map((c, n) => move(`sc-hop d${n % 3}`, c)),
  // The receipt keeps coming; nothing but a moth is left in the purse.
  bill: () => [p('M30 224Q24 128 110 132H250Q300 132 300 176V224z', '#8a5a30'), p('M30 224Q24 152 110 152H250Q300 152 300 190V224z', '#a8703d'), box(262, 168, 52, 30, '#ffd24a', 8, edge),
    move('sc-moth', at(166, 84, -8, p('M0 0C-44 -40 -58 4 -4 10zM0 0C44 -40 58 4 4 10z', '#c9b7a4', edge), line('M0 -6V16', 7), line('M-1 -8L-10 -22M1 -8L10 -22', 3))),
    s('g', { class: 'sc-roll' }, p('M372 -10H568V224L554 214L540 224L526 214L512 224L498 214L484 224L470 214L456 224L442 214L428 224L414 214L400 224L386 214L372 224z', '#fff', { stroke: '#cdbfae', 'stroke-width': 3 }),
      ...[20, 48, 76, 104, 132].map((y, n) => line(`M394 ${y}h${[74, 96, 60, 88, 70][n]}M520 ${y}h28`, 7, '#cdbfae')), line('M394 158h154', 4, INK, { 'stroke-dasharray': '2 11' }), line('M394 182h52M494 182h54', 11, '#e8452c'))],
  song: () => [move('sc-beam', p('M150 -300L20 224H290z', '#ffe07f', { opacity: 0.42 })), move('sc-beam d1', p('M490 -300L350 224H620z', '#ffe07f', { opacity: 0.42 })), p('M10 196H630L610 230H30z', '#c0432f'),
    ...[62, 498].map((x) => s('g', {}, box(x, 78, 84, 122, INK, 8), move('sc-hop', dot(x + 42, 160, 28, '#6b5b50'), dot(x + 42, 160, 12, PAPER)), dot(x + 42, 106, 14, '#6b5b50'))),
    line('M320 196V66', 9), line('M282 198h76', 11), move('sc-hop d1', at(320, 40, 0, box(-13, 8, 26, 52, '#6b5b50', 8), dot(0, 0, 27, '#c9dbe1', edge), line('M-20 -8h40M-22 6h44M-8 -22v44M9 -22v44', 3, '#8fa6ae'))), note(224, 92, 1.5, '#2f7de1'), note(408, 70, 1.7, '#e8452c')],
  trash: () => [move('sc-truck', p('M70 44H400V190H70z', '#ffd24a', edge), p('M70 44H132V190H70Q42 160 42 116T70 44z', '#e0ad1f', edge), p('M400 84H484Q520 90 534 138L548 146V190H400z', '#ffd24a', edge), p('M418 100H476Q500 104 510 138H418z', '#cdeaf2', edge), dot(452, 122, 14, '#f6cfa6'),
      box(150, 78, 226, 62, PAPER, 6), note(196, 108, 1.2, '#e8452c'), note(262, 112, 1.2, '#2f7de1'), note(328, 108, 1.2, '#1fa971'), p('M420 84V64Q420 56 428 56H446Q454 56 454 64V84z', '#e8452c', edge),
      at(86, 172, -8, p('M-12 -52Q-24 -70 -4 -70Q0 -64 4 -70Q24 -70 12 -52Q44 -36 44 -6Q44 22 0 22Q-44 22 -44 -6Q-44 -36 -12 -52z', '#6fa9ea', edge)),
      ...[158, 330, 478].map((x) => s('g', {}, dot(x, 194, 32, INK), dot(x, 194, 15, PAPER))))],
  drive: () => [move('sc-truck', p('M40 190V62Q40 22 82 22H430Q470 22 500 78L590 104Q612 110 612 138V190z', '#2f7de1', edge), p('M66 122V66Q66 46 88 46H398V122z', '#e6f4f8', edge), p('M414 46Q452 46 478 122H414z', '#e6f4f8', edge), line('M178 46V122M290 46V122', 6),
      sleeper(122, '#8a5a30'), sleeper(234, INK), sleeper(344, '#c0432f'), dot(438, 92, 22, '#f6cfa6'), p('M415 88A23 23 0 0 1 461 88Q438 74 415 88z', INK), dot(436, 92, 6, '#fff', { stroke: INK, 'stroke-width': 3 }), dot(451, 92, 6, '#fff', { stroke: INK, 'stroke-width': 3 }), line('M438 107h12', 4),
      line('M44 150H608', 5, '#1c5fb8'), dot(596, 146, 10, '#ffd24a'), ...[142, 498].map((x) => s('g', {}, dot(x, 192, 36, INK), dot(x, 192, 17, PAPER))))],
  gift: () => [s('g', { transform: 'translate(70 50) scale(.78)' }, box(302, 190, 28, 34, '#8a5a30', 2), p('M316 -34L226 98H262L196 196H436L370 98H406z', '#1fa971'), star(316, -36, 26, '#ffd24a'), ...[[290, 66, '#e8452c'], [342, 84, '#ffd24a'], [264, 158, '#2f7de1'], [322, 146, '#e85a9b'], [380, 166, '#e8452c']].map(([x, y, c]) => dot(x, y, 11, c))),
    ...[[36, 224, 120, 84, '#e8452c', '#ffd24a'], [70, 140, 70, 52, '#2f7de1', PAPER], [160, 224, 82, 64, '#ffd24a', '#e8452c'], [400, 224, 92, 72, '#e85a9b', PAPER], [500, 224, 112, 104, '#1fa971', '#ffd24a'], [520, 120, 66, 48, '#e8452c', PAPER]].map((g, n) => move(`sc-hop d${n % 3}`, parcel(...g)))],
  king: () => [s('g', { transform: 'translate(61 43) scale(.81)' }, p('M232 224V20Q232 -36 320 -44Q408 -36 408 20V224z', '#e0ad1f', edge), p('M254 150V28Q254 -14 320 -20Q386 -14 386 28V150z', '#c0432f', edge), box(214, 140, 212, 36, '#ffd24a', 12, edge), box(236, 176, 168, 48, '#e0ad1f', 4, edge), star(320, 64, 34, '#ffd24a'), dot(232, 14, 13, '#2f7de1', edge), dot(408, 14, 13, '#2f7de1', edge)),
    ...[[96, 1], [544, -1]].map(([x, k]) => s('g', { transform: `translate(${x} 224) scale(${k} 1)` }, move('sc-fan', line('M0 0V-104', 9, '#8a5a30'), p('M0 -84C-66 -104 -66 -196 0 -226C66 -196 66 -104 0 -84z', '#1fa971', edge), line('M0 -92V-206M0 -120L-34 -152M0 -120L34 -152M0 -150L-28 -180M0 -150L28 -180', 4, '#17683f'))))],
};
export function scene(key) {
  if (!SCENES[key]) return sink();
  return art(`fi-sink ${key}`, '0 0 640 230', ...SCENES[key]());
}

const FLOATERS = {
  drink: () => [dot(20, 20, 15, INK), line('M12 14q4 -5 9 -5', 3.5, '#8a7a70')],
  bill: () => [p('M14 20C2 4 -4 18 2 26zM26 20C38 4 44 18 38 26z', '#fff', { stroke: '#cdbfae', 'stroke-width': 2 }), coin(20, 22, 12)],
  song: (i) => [note(17, 19, 0.8, ['#e8452c', '#2f7de1', '#1fa971', '#f5b700'][i % 4])],
  trash: (i) => [note(17, 19, 0.8, ['#e8452c', '#2f7de1', '#1fa971'][i % 3])],
  drive: () => [line('M10 9H30L10 31H30', 6, '#2f7de1')],
  gift: () => [line('M20 4V36M6 12L34 28M34 12L6 28', 4, '#fff')],
  king: () => [star(20, 21, 18, '#ffd24a')],
};
export const floater = (key, i = 0) => art('', '0 0 40 40', ...(FLOATERS[key] ? FLOATERS[key](i) : [bubble(20, 20, 17)]));
