// CarSpec numbers from the garage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { statsFor, slotFor, groundFor, wheelY, profile } from '../public/garage/logic.js';
import { restAngle } from '../public/garage/segment.js';

test('stats stay in 1..5 and always add up to 12', () => {
  for (const aspect of [0.5, 1.5, 2.2, 3, 5]) for (const size of [0.12, 0.24, 0.46]) for (let n = 0; n <= 6; n++) {
    const parts = Array.from({ length: n }, (_, i) => ({ x: i / 6, y: 0, size: 0.1 + i * 0.1, aspect: 1.4, tag: i === 2 ? 'rocket' : undefined })), { stats, why } = statsFor({ aspect, wheels: [{ size }, { size }], parts }), v = Object.values(stats);
    assert.ok(v.every((x) => Number.isInteger(x) && x >= 1 && x <= 5), JSON.stringify(stats)); assert.equal(v.reduce((a, b) => a + b), 12); assert.ok(why.length <= 2);
  }
  const at = (size, parts = []) => statsFor({ aspect: 2.2, wheels: [{ size }, { size }], parts }).stats;
  assert.ok(at(0.4).grip > at(0.14).grip);
});
test('slots and a level ground line', () => {
  assert.deepEqual([{ x: 0, y: 0 }, { x: 1, y: 0.5 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.6 }].map(slotFor), ['back', 'front', 'top', 'side']);
  const W = 40, H = 20, data = new Uint8ClampedArray(W * H * 4).fill(255), prof = profile({ data, width: W, height: H }), wheels = [{ x: 0.2, size: 0.3 }, { x: 0.8, size: 0.2 }], g = groundFor(prof, 2, wheels), bottom = wheels.map((w) => wheelY(g, w.size, 2) / 2 + w.size / 2);
  assert.ok(Math.abs(bottom[0] - bottom[1]) < 1e-9);
});
test('restAngle finds the tilt of a tilted box', () => {
  const w = 200, h = 100, t = 0.12, mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = x - 100, dy = y - 50; if (Math.abs(dx * Math.cos(t) + dy * Math.sin(t)) < 80 && Math.abs(-dx * Math.sin(t) + dy * Math.cos(t)) < 20) mask[y * w + x] = 1; }
  assert.ok(Math.abs(restAngle({ w, h, mask }) - t) < 0.02);
});
