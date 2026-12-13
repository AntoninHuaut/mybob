import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parsePlanColors,
  PLAN_COLORS_STORAGE,
  serializePlanColors,
} from '../src/ui/planStyleState';

test('parsePlanColors defaults to architectural blueprint mode unless explicitly enabled', () => {
  assert.equal(PLAN_COLORS_STORAGE, 'maison-atelier:plan-colors:v1');
  assert.equal(parsePlanColors(null), false);
  assert.equal(parsePlanColors(''), false);
  assert.equal(parsePlanColors('0'), false);
  assert.equal(parsePlanColors('false'), false);
  assert.equal(parsePlanColors('1'), true);
  assert.equal(parsePlanColors('true'), true);
});

test('serializePlanColors round-trips through parsePlanColors', () => {
  assert.equal(serializePlanColors(false), '0');
  assert.equal(serializePlanColors(true), '1');
  assert.equal(parsePlanColors(serializePlanColors(false)), false);
  assert.equal(parsePlanColors(serializePlanColors(true)), true);
});
