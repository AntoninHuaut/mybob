import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OPENING_CATALOGUE,
  OPENING_TYPES,
  openingType,
  retypeOpening,
} from '../src/model/openingCatalogue';
import type { Opening } from '../src/model/types';

test('every catalogue type reads back as itself', () => {
  for (const type of OPENING_TYPES) {
    const opening: Opening = { id: 'o', offset: 0, ...OPENING_CATALOGUE[type].template };
    assert.equal(openingType(opening), type);
  }
});

test('a glazed two-leaf door is a French window, not a double door', () => {
  const door: Opening = { id: 'o', kind: 'door', offset: 0, width: 1.4, height: 2.15 };
  assert.equal(openingType({ ...door, glazed: true, leaves: 2 }), 'french-window');
  assert.equal(openingType({ ...door, leaves: 2 }), 'double-door');
});

test('retyping keeps id, place, width and side, and takes the new type’s other values', () => {
  const window: Opening = {
    id: 'w',
    kind: 'window',
    offset: 1.2,
    width: 1.6,
    height: 1.25,
    sill: 0.95,
    exterior: true,
  };
  assert.deepEqual(retypeOpening(window, 'bay'), {
    id: 'w',
    offset: 1.2,
    kind: 'sliding',
    width: 1.6,
    height: 2.15,
    sill: 0,
    exterior: true,
  });
  const door: Opening = {
    id: 'd',
    kind: 'door',
    offset: 0.5,
    width: 0.8,
    height: 2.1,
    hinge: 'end',
    swing: -1,
  };
  assert.deepEqual(retypeOpening(door, 'french-window'), {
    id: 'd',
    offset: 0.5,
    kind: 'door',
    width: 0.8,
    height: 2.1,
    hinge: 'end',
    swing: -1,
    glazed: true,
  });
  assert.deepEqual(retypeOpening(door, 'passage'), {
    id: 'd',
    offset: 0.5,
    kind: 'passage',
    width: 0.8,
    height: 2.05,
  });
});
