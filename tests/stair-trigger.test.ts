import assert from 'node:assert/strict';
import test from 'node:test';
import { stairFootprint } from '../src/model/stairGeometry';
import { stairTrigger } from '../src/model/stairs';
import type { HouseProject, Level } from '../src/model/types';

const flight = { id: 'flight', start: [2, 1], end: [2, 4], width: 1, steps: 16, rise: 3 } as const;

function house() {
  const ground: Level = {
    id: 'ground',
    name: 'Rez-de-chaussée',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: [
      [0, 0],
      [6, 0],
      [6, 6],
      [0, 6],
    ],
    walls: [],
    rooms: [],
    lights: [],
    spawn: { position: [4, 3], yaw: 0 },
    stairs: [{ ...flight, start: [...flight.start], end: [...flight.end] }],
  };
  const upper: Level = {
    ...structuredClone(ground),
    id: 'upper',
    name: 'Étage',
    elevation: 3,
    stairs: [],
    floorVoids: [stairFootprint(ground.stairs![0])],
  };
  const project = { schemaVersion: 1, levels: [ground, upper] } as unknown as HouseProject;
  return { project, ground, upper };
}

test('walking up a flight changes floor once the feet reach its top', () => {
  const { project, ground } = house();
  assert.equal(stairTrigger(project, ground, [2, 2], 1.2), undefined, 'half way up');
  const passage = stairTrigger(project, ground, [2, 3.9], 2.95);
  assert.equal(passage?.direction, 'up');
  assert.equal(passage?.levelId, 'upper');
});

test('standing on the floor beside or under the flight never changes floor on screen', () => {
  const { project, ground } = house();
  assert.equal(stairTrigger(project, ground, [3.4, 3.9], 2.95), undefined, 'off the flight');
  assert.equal(stairTrigger(project, ground, [2, 1.05], 0), undefined, 'feet on the floor');
});

test('in a headset, stepping on the first tread cuts to the upper landing', () => {
  const { project, ground } = house();
  assert.equal(stairTrigger(project, ground, [2, 1.05])?.direction, 'up');
  assert.equal(
    stairTrigger(project, ground, [2, 2.5]),
    undefined,
    'mid-flight is not the first tread',
  );
  assert.equal(stairTrigger(project, ground, [3.2, 1.05]), undefined, 'beside the foot');
});

test('in a headset, reaching the top of the flight upstairs cuts down', () => {
  const { project, upper } = house();
  const passage = stairTrigger(project, upper, [2, 4.25]);
  assert.equal(passage?.direction, 'down');
  assert.equal(passage?.levelId, 'ground');
  assert.equal(stairTrigger(project, upper, [2, 4.9]), undefined, 'too far from the edge');
  assert.equal(stairTrigger(project, upper, [3.4, 4.25]), undefined, 'beside the flight');
});

test('on screen, walking down the flight upstairs changes floor half way down', () => {
  const { project, upper } = house();
  assert.equal(stairTrigger(project, upper, [2, 4.25], 0), undefined, 'at the top edge');
  assert.equal(stairTrigger(project, upper, [2, 3], -1), undefined, 'a third of the way down');
  const passage = stairTrigger(project, upper, [2, 2.4], -1.6);
  assert.equal(passage?.direction, 'down');
  assert.equal(passage?.levelId, 'ground');
  assert.equal(stairTrigger(project, upper, [3.4, 2.4], -1.6), undefined, 'beside the flight');
});
