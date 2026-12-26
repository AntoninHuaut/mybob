import assert from 'node:assert/strict';
import test from 'node:test';
import { LightSwitches } from '../src/model/lightSwitches';

test('a light added after « Éclairages » was set follows it, whatever the switches did', () => {
  const switches = new LightSwitches();
  assert.equal(switches.isLit('lamp'), true, 'the house starts lit');
  switches.setAll(false);
  switches.set('lamp', true);
  assert.equal(switches.isLit('lamp'), true);
  assert.equal(switches.isLit('added later'), false);
  switches.set('lamp', false);
  switches.set('lamp', false);
  assert.equal(switches.isLit('lamp'), false, 'the same command twice changes nothing');
});
