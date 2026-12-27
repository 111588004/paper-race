// Segmentation is measured on synthetic photos (see garage-synth.js), not on real ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sheet, photo, score } from './garage-synth.js';
import { CASES } from './garage-cases.js';
import { segment, extractPiece, classify, mergePieces, cutPiece, findWheels } from '../public/garage/segment.js';

for (const [name, [items, o]] of Object.entries(CASES)) test('segment: ' + name, () => {
  const img = photo(items, o), t = performance.now(), res = segment(img), ms = performance.now() - t, s = score(img, res.pieces);
  console.log(`${name}: ${res.pieces.length}/${items.length} pieces, overlap ${s.iou.map((v) => v.toFixed(2)).join(' ')}, extra ${s.spurious}, ${ms.toFixed(0)} ms, thr ${res.info.threshold.toFixed(0)}`);
  assert.equal(res.pieces.length, items.length); assert.equal(s.spurious, 0);
  s.iou.forEach((v) => assert.ok(v > 0.85, 'overlap ' + v));
  const kinds = classify(res.pieces);
  items.forEach((it, i) => assert.equal(kinds[s.who[i]], it.name));
});

test('blank paper and a photo without paper give no pieces', () => {
  for (const o of [{ angle: 5 }, { zoom: 1.3 }, { zoom: 0.8, table: 'dark', noise: 9 }]) assert.equal(segment(photo([], o)).pieces.length, 0);
  const noise = { width: 640, height: 480, data: new Uint8ClampedArray(640 * 480 * 4).fill(30) };
  assert.equal(segment(noise).pieces.length, 0);
});

test('an outline without a bottom line is still filled', () => {
  const img = photo(sheet({ fill: null, open: true, extras: false, wheels: false }), { angle: 3 }), r = segment(img), s = score(img, r.pieces);
  console.log('open outline', s.iou, r.pieces.length); assert.equal(r.pieces.length, 1); assert.ok(s.iou[0] > 0.9);
});

test('cut-outs: opaque white interior, transparent outside, paper margin', () => {
  const img = photo(sheet({ fill: null }), { angle: 4 }), r = segment(img), c = extractPiece(r, r.pieces[0], r.pieces);
  const at = (x, y) => [...c.data.subarray((y * c.width + x) * 4, (y * c.width + x) * 4 + 4)];
  assert.equal(at(0, 0)[3], 0); let sum = 0; for (let j = 0; j < 20; j++) for (let i = 0; i < 20; i++) { const p = at(Math.round(c.width * 0.18) + i, Math.round(c.height * 0.55) + j); assert.equal(p[3], 255); sum += Math.min(p[0], p[1], p[2]); }
  assert.ok(sum / 400 > 252, 'interior ' + sum / 400);
  let edge = 0, white = 0; for (let y = 0; y < c.height; y++) for (let x = 1; x < c.width; x++) if (at(x, y)[3] > 200 && at(x - 1, y)[3] < 120) { edge++; if (Math.min(...at(x, y)) > 190) white++; }
  assert.ok(white / edge > 0.9, `${white}/${edge}`);
});

test('merge joins, scissors separate', () => {
  const img = photo(sheet(), { angle: 4 }), r = segment(img), m = mergePieces([r.pieces[0], r.pieces[1]]);
  assert.ok(m.area >= r.pieces[0].area + r.pieces[1].area); assert.equal(cutPiece(m, 0, 0, 5, 5).length, 1);
  const b = r.pieces[0], cut = cutPiece(b, b.x + b.w / 2, b.y - 5, b.x + b.w / 2, b.y + b.h + 5);
  assert.equal(cut.length, 2); assert.ok(Math.abs(cut[0].area - cut[1].area) < b.area * 0.25);
});

test('finds wheels drawn on the car, and none on a bare body', () => {
  for (const fill of ['#1fa971', null, '#e23b2e']) {
    const img = photo(sheet({ attached: true, fill }), { angle: 0 }), r = segment(img), w = findWheels(extractPiece(r, r.pieces[0]));
    console.log('wheels', JSON.stringify(w)); assert.ok(w); assert.ok(Math.abs(w[0].x - 0.215) < 0.04 && Math.abs(w[1].x - 0.785) < 0.04 && Math.abs(w[0].size - 0.195) < 0.04, JSON.stringify(w));
    const p = segment(photo(sheet({ fill }), { angle: 0 })); assert.equal(findWheels(extractPiece(p, p.pieces[0])), null);
  }
});
