import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fitPad } from '../public/pad/fit.js';

const read = (f) => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');

test('a turned remote never turns the lobby, shop, garage or results', () => {
  for (const sc of ['join', 'lobby', 'shop', 'guide', 'garage', 'results', 'notice', undefined]) {
    assert.deepEqual(fitPad(390, 664, sc, true), { portrait: true, turned: false, wide: false, short: false }, sc);
  }
  for (const sc of ['drive', 'practice']) assert.equal(fitPad(390, 664, sc, true).turned, true);
});

test('a phone held sideways is wide on every screen, and short under browser bars', () => {
  assert.deepEqual(fitPad(734, 331, 'lobby', true), { portrait: false, turned: false, wide: true, short: true });
  assert.equal(fitPad(1024, 700, 'drive', false).short, false);
  assert.equal(fitPad(360, 640, 'drive', false).short, false); // upright
  assert.equal(fitPad(360, 640, 'drive', true).short, true);
});

test('the page loads the whole garage up front', () => {
  const html = read('index.html'), files = ['garage/garage.js'];
  for (const [, f] of read('garage/garage.js').matchAll(/from '\.\/(.+?)'/g)) files.push('garage/' + f);
  assert.ok(files.length > 1);
  for (const f of files) assert.ok(html.includes(`<link rel="modulepreload" href="/${f}">`), f);
  assert.match(html, /garage\.css" data-garage/);
});
