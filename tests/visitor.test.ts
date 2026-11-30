import assert from 'node:assert/strict';
import test from 'node:test';
import { HEAD_CLEARANCE, headroomAt, headroomStep, VISITOR_RADIUS } from '../src/model/visitor';
import type { Level } from '../src/model/types';

const EYE = 1.65;

/** 8 m square level, 2.5 m ceiling, a slope rising from 1 m at x = 0. */
function atticLevel(): Level {
  return {
    id: 'attic',
    name: 'Combles',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: [
      [0, 0],
      [8, 0],
      [8, 8],
      [0, 8],
    ],
    rooms: [],
    walls: [],
    openings: [],
    spawn: { position: [4, 4], yaw: 0 },
    ceilingSlopes: [{ id: 'slope', start: [0, 0], end: [0, 8], height: 1, rise: 0.5 }],
  } as unknown as Level;
}

/** x where the headroom reaches the eyes plus the clearance. */
const limitX = (EYE + HEAD_CLEARANCE - 1) / 0.5;

test('headroom follows the slope', () => {
  assert.ok(Math.abs(headroomAt(atticLevel(), undefined, [1, 4]) - 1.5) < 1e-9);
});

test('a step whose leading edge enters low headroom is refused, retreat passes', () => {
  const level = atticLevel();
  const from: [number, number] = [limitX + VISITOR_RADIUS + 0.01, 4];
  assert.deepEqual(headroomStep(level, undefined, from, [-0.05, 0], EYE), [0, 0]);
  assert.deepEqual(headroomStep(level, undefined, from, [0.05, 0], EYE), [0.05, 0]);
});

test('a diagonal step into the slope slides along the eave', () => {
  const level = atticLevel();
  const from: [number, number] = [limitX + 0.13, 4];
  assert.deepEqual(headroomStep(level, undefined, from, [-0.05, 0.05], EYE), [0, 0.05]);
});

test('a visitor already under the slope can move along the eave and out', () => {
  const level = atticLevel();
  const from: [number, number] = [1, 4];
  assert.deepEqual(headroomStep(level, undefined, from, [0, 0.05], EYE), [0, 0.05]);
  assert.deepEqual(headroomStep(level, undefined, from, [0.05, 0], EYE), [0.05, 0]);
  assert.deepEqual(headroomStep(level, undefined, from, [-0.05, 0], EYE), [0, 0]);
});

test('steps outside the outline or without slopes are untouched', () => {
  const level = atticLevel();
  assert.deepEqual(headroomStep(level, undefined, [0.1, 4], [-0.5, 0], EYE), [-0.5, 0]);
  delete level.ceilingSlopes;
  assert.deepEqual(headroomStep(level, undefined, [1, 4], [-0.05, 0], EYE), [-0.05, 0]);
});
