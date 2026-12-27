import test from 'node:test';
import assert from 'node:assert/strict';
import { STAKES, themeOf, targetOf } from '../public/shared/stakes.js';
import { cleanStake, DEFAULT_STAKE } from '../public/host/score.js';

test('every ready-made stake fits the field and finds its own theme', () => {
  for (const s of STAKES) { assert.ok(Array.from(s.stake).length <= 24); assert.equal(cleanStake(s.stake), s.stake); assert.equal(themeOf(s.stake), s); }
  assert.equal(themeOf(DEFAULT_STAKE).key, 'dishes');
});
test('stakes typed by hand: winner and loser themes do not mix', () => {
  assert.equal(themeOf('輸的去倒垃圾').key, 'trash'); assert.equal(themeOf('第一名不用洗碗').key, 'king'); assert.equal(themeOf('輸的買禮物'), null);
  for (const t of ['', null, undefined, 7, '最後一名伏地挺身']) assert.equal(themeOf(t), null);
});
test('a prize goes to the best player in the bet, a forfeit to the last', () => {
  const standings = [{ pid: 'a', late: true }, { pid: 'b' }, { pid: 'c' }], of = (stake, dishes = 'c') => targetOf({ stake, dishes, standings })?.pid;
  assert.equal(of('最後一名今天買單'), 'c'); assert.equal(of('第一名先選禮物'), 'b'); assert.equal(of('第一名先選禮物', null), undefined); assert.equal(targetOf(null), null);
});
