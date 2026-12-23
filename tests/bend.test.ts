import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ceilingHeightAt } from '../src/model/ceiling';
import { EYE_CLEARANCE, visitBend } from '../src/model/bend';
import type { HouseProject, Level, Point2 } from '../src/model/types';
import { EYE_HEIGHT } from '../src/scene/walkCamera';

const near = (actual: number, expected: number, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);

/** A floor under an attic whose slope rises from 0.5 m at z = 0, a stairwell under the slope. */
function house(windows = false): HouseProject {
  const project = JSON.parse(
    readFileSync('public/projects/studio-demo.json', 'utf8'),
  ) as HouseProject;
  const ground = project.levels[0];
  const outline: Point2[] = [
    [0, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ];
  const attic: Level = {
    ...structuredClone(ground),
    id: 'attic',
    elevation: 3,
    ceilingHeight: 2.5,
    outline,
    walls: [],
    rooms: [],
    ceilingSlopes: [{ id: 's', start: [8, 0], end: [0, 0], height: 0.5, rise: 1 }],
    floorVoids: [
      [
        [3, 0.4],
        [5, 0.4],
        [5, 1.4],
        [3, 1.4],
      ],
    ],
  };
  delete attic.stairs;
  delete project.site;
  project.levels = [{ ...ground, elevation: 0, ceilingHeight: 2.5, outline }, attic];
  if (windows)
    project.site = {
      boundary: outline,
      elevation: 0,
      notes: [],
      roofs: [
        {
          id: 'toit',
          vertices: [
            [0, 3.9, 0],
            [8, 3.9, 0],
            [8, 7.9, 4],
            [0, 7.9, 4],
          ],
          faces: [[0, 1, 2, 3]],
          windows: [{ id: 'w', center: [4, 0.9], width: 1, height: 1.2 }],
        },
      ],
    };
  return project;
}

test('a visitor bends under a slope lower than their eyes, and not elsewhere', () => {
  const project = house();
  const [ground, attic] = project.levels;
  const bend = visitBend(project, attic);
  const eye = attic.elevation + EYE_HEIGHT;
  assert.equal(bend([1, 3], eye), 0);
  const low = eye - bend([1, 0.9], eye);
  assert.ok(low <= attic.elevation + ceilingHeightAt(attic, [1, 0.9]) - EYE_CLEARANCE + 1e-9);
  assert.equal(visitBend(project, ground)([1, 0.9], EYE_HEIGHT), 0);
});

test('climbing to the attic, the head answers to its slope in the stairwell', () => {
  const project = house();
  const [ground, attic] = project.levels;
  const bend = visitBend(project, ground);
  const well: Point2 = [4, 0.9];
  assert.equal(bend(well, attic.elevation - 0.2), 0);
  near(bend(well, attic.elevation + EYE_HEIGHT), visitBend(project, attic)(well, 4.65));
  assert.ok(bend(well, attic.elevation + EYE_HEIGHT) > 0.3);
});

test('the well of a roof window gives the head its room back', () => {
  const closed = visitBend(house(), house().levels[1]);
  const project = house(true);
  const open = visitBend(project, project.levels[1]);
  const eye = 3 + 1.45;
  assert.ok(closed([4, 0.9], eye) > 0.1);
  assert.equal(open([4, 0.9], eye), 0);
  // Beside the window, the slope is back.
  near(open([5.5, 0.9], eye), closed([5.5, 0.9], eye));
});

test('nothing bends where the headroom rule lets a visitor walk', () => {
  const project = house();
  const attic = project.levels[1];
  // A dormer opens the slope between x = 1 and x = 2.4.
  attic.ceilingSlopes![0].gaps = [[5.6, 7]];
  const bend = visitBend(project, attic);
  const eye = attic.elevation + EYE_HEIGHT;
  assert.equal(ceilingHeightAt(attic, [1.2, 0.9]), attic.ceilingHeight);
  assert.equal(bend([1.2, 0.9], eye), 0, 'beside the dormer’s cheek');
  assert.equal(bend([7, EYE_HEIGHT - 0.5 + 0.05], eye), 0, 'along the eave');
  assert.equal(bend([7, -0.2], eye), 0, 'outside, along the façade');
});

test('above the next floor beside its stairwell, the ceiling is still that level’s', () => {
  const project = house();
  const [ground, attic] = project.levels;
  ground.ceilingSlopes = [{ id: 'g', start: [8, 0], end: [0, 0], height: 1, rise: 1 }];
  const bend = visitBend(project, ground);
  assert.equal(bend([1, 3], attic.elevation + EYE_HEIGHT), 0);
  assert.ok(bend([1, 0.9], attic.elevation + EYE_HEIGHT) > 0.3);
});
