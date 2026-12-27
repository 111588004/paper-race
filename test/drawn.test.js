// Drawn on the phone: the whole canvas is paper, so a big box is a car (a bus) and must not be taken for the sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { segment, classify } from '../public/garage/segment.js';
const W = 1000, H = 1120;
function drawing(...boxes) {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (x < x0 + 12 || x >= x1 - 12 || y < y0 + 12 || y >= y1 - 12) data.set([46, 38, 34], (y * W + x) * 4);
  return { data, width: W, height: H };
}
test('a boxy car of any size is cut out of a phone drawing', () => {
  for (const body of [[200, 200, 700, 448], [100, 112, 900, 448], [40, 40, 960, 600]]) {
    const r = segment(drawing(body, [100, 700, 300, 900]), { drawn: true });
    assert.deepEqual(classify(r.pieces).sort(), ['body', 'part'], String(body));
  }
  assert.equal(segment(drawing(), { drawn: true }).pieces.length, 0);
});
