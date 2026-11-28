import assert from 'node:assert/strict';
import test from 'node:test';
import { addLevelOnTop } from '../src/model/levelEdit';
import {
  STAIR_GOING,
  deleteStair,
  placeStair,
  stairAt,
  stairFootprint,
  updateStair,
  withStairVoids,
} from '../src/model/stairEdit';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject, Level } from '../src/model/types';

function twoLevels(): HouseProject {
  const project = emptyHouse('test');
  const ground = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
    ],
    true,
    0.2,
  );
  return addLevelOnTop({ ...project, levels: [ground] }).project;
}
const ground = (p: HouseProject) => p.levels[0];
const withGround = (p: HouseProject, level: Level) => ({
  ...p,
  levels: [level, ...p.levels.slice(1)],
});

test('a placed flight climbs to the level above in 18 cm risers and 25 cm goings', () => {
  const project = twoLevels();
  const rise = project.levels[1].elevation;
  const level = placeStair(ground(project), [1, 1], rise, 's');
  const [stair] = level.stairs!;
  assert.equal(stair.steps, Math.ceil(rise / 0.18));
  assert.deepEqual(stair.end, [1 + stair.steps * STAIR_GOING, 1]);
  assert.equal(stairAt(level, [2, 1])?.id, 's');
  assert.throws(() => placeStair(ground(project), [7.5, 1], rise, 'x'), /contour/);
});

test('the stairwell follows its flight on the level above, and validates', () => {
  const project = twoLevels();
  const placed = withGround(project, placeStair(ground(project), [1, 1], 3, 's'));
  const voided = withStairVoids(project, placed);
  assert.deepEqual(voided.levels[1].floorVoids, [stairFootprint(voided.levels[0].stairs![0])]);
  assert.doesNotThrow(() => validateProject(voided));
  const turned = withGround(voided, updateStair(ground(voided), 's', { turn: 'quarter' }));
  const followed = withStairVoids(voided, turned);
  assert.deepEqual(followed.levels[1].floorVoids, [stairFootprint(followed.levels[0].stairs![0])]);
  const gone = withStairVoids(followed, withGround(followed, deleteStair(ground(followed), 's')));
  assert.deepEqual(gone.levels[1].floorVoids, []);
});

test('steps keep the going, a reverse swaps the ends, and a move shifts both', () => {
  const project = twoLevels();
  const level = placeStair(ground(project), [1, 1], 3, 's');
  const longer = updateStair(level, 's', { steps: 18 }).stairs![0];
  assert.deepEqual(longer.end, [1 + 18 * STAIR_GOING, 1]);
  const reversed = updateStair(level, 's', { turn: 'reverse' }).stairs![0];
  assert.deepEqual(reversed.start, level.stairs![0].end);
  const moved = updateStair(level, 's', { by: [0.5, 2] }).stairs![0];
  assert.deepEqual(moved.start, [1.5, 3]);
  assert.throws(() => updateStair(level, 's', { steps: 11 }), /trop hautes/);
});
