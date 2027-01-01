import test from 'node:test';
import assert from 'node:assert/strict';
import type { HouseProject, Level } from '../src/model/types';
import { shouldSuppressShadows, showsOtherLevel } from '../src/scene/cutawayController';

const makeLevel = (id: string, elevation: number): Level =>
  ({
    id,
    name: id,
    elevation,
    ceilingHeight: 2.5,
    outline: [],
    walls: [],
    rooms: [],
    lights: [],
    spawn: { x: 0, z: 0, yaw: 0 },
  }) as unknown as Level;

const ground = makeLevel('ground', 0);
const upper = makeLevel('upper', 2.8);
const attic = makeLevel('attic', 5.6);
const project = {
  id: 'house',
  schemaVersion: 1,
  levels: [ground, upper, attic],
} as unknown as HouseProject;

test('showsOtherLevel stacks lower levels in cutaway overview and all levels in exterior overview', () => {
  assert.equal(showsOtherLevel('overview', false, project, upper, ground), true);
  assert.equal(showsOtherLevel('overview', false, project, upper, attic), false);
  assert.equal(showsOtherLevel('overview', true, project, ground, upper), true);
  assert.equal(showsOtherLevel('overview', true, project, ground, attic), true);
  assert.equal(showsOtherLevel('plan', false, project, upper, ground), false);
});

test('showsOtherLevel keeps only adjacent levels in walk mode', () => {
  assert.equal(showsOtherLevel('walk', false, project, ground, upper), true);
  assert.equal(showsOtherLevel('walk', false, project, ground, attic), false);
  assert.equal(showsOtherLevel('walk', false, project, upper, ground), true);
  assert.equal(showsOtherLevel('walk', false, project, upper, attic), true);
});

test('shouldSuppressShadows suppresses shadows in headset, plan, and auto/low cutaway overview', () => {
  assert.equal(shouldSuppressShadows('walk', false, true, 'full', undefined), true);
  assert.equal(shouldSuppressShadows('plan', false, false, 'full', undefined), true);
  assert.equal(shouldSuppressShadows('overview', false, false, 'auto', undefined), true);
  assert.equal(shouldSuppressShadows('overview', false, false, 'full', undefined), false);
  assert.equal(shouldSuppressShadows('overview', true, false, 'auto', undefined), false);
  assert.equal(shouldSuppressShadows('overview', false, false, 'auto', 1.5), false);
});
