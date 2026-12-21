import assert from 'node:assert/strict';
import test from 'node:test';
import { centimetresLabel, shortLevelName } from '../src/ui/format';

test('plan lengths read in centimetres, to the millimetre', () => {
  assert.equal(centimetresLabel(4.2), '420 cm');
  assert.equal(centimetresLabel(0.125), '12,5 cm');
  assert.equal(centimetresLabel(1.65), '165 cm');
  assert.equal(centimetresLabel(0.1234), '12,3 cm');
});

test('a phone header shortens a level name only when it stays unambiguous', () => {
  assert.equal(shortLevelName('Rez-de-chaussée', ['Rez-de-chaussée']), 'RDC');
  assert.equal(shortLevelName('Étage 1', ['Étage 1', 'Étage 2']), 'Étage 1');
  assert.equal(shortLevelName('Combles aménagés', ['Étage', 'Combles aménagés']), 'Combles');
  const twins = ['Combles aménagés', 'Combles perdus'];
  assert.equal(shortLevelName(twins[0], twins), twins[0]);
});
