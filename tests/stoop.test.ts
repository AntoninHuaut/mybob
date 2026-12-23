import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import '@babylonjs/core/Collisions/collisionCoordinator';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Scene } from '@babylonjs/core/scene';
import { ceilingHeightAt } from '../src/model/ceiling';
import { EYE_CLEARANCE, visitStoop } from '../src/model/stoop';
import type { HouseProject, Level, Point2 } from '../src/model/types';
import { createWalkCamera, EYE_HEIGHT, stoopWalk } from '../src/scene/walkCamera';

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
  const stoop = visitStoop(project, attic);
  const eye = attic.elevation + EYE_HEIGHT;
  assert.equal(stoop([1, 3], eye), 0);
  const low = eye - stoop([1, 0.9], eye);
  assert.ok(low <= attic.elevation + ceilingHeightAt(attic, [1, 0.9]) - EYE_CLEARANCE + 1e-9);
  assert.equal(visitStoop(project, ground)([1, 0.9], EYE_HEIGHT), 0);
});

test('climbing to the attic, the head answers to its slope in the stairwell', () => {
  const project = house();
  const [ground, attic] = project.levels;
  const stoop = visitStoop(project, ground);
  const well: Point2 = [4, 0.9];
  assert.equal(stoop(well, attic.elevation - 0.2), 0);
  near(stoop(well, attic.elevation + EYE_HEIGHT), visitStoop(project, attic)(well, 4.65));
  assert.ok(stoop(well, attic.elevation + EYE_HEIGHT) > 0.3);
  assert.equal(stoop([1, 0.9], attic.elevation + EYE_HEIGHT), 0, 'outside the stairwell');
});

test('the well of a roof window gives the head its room back', () => {
  const closed = visitStoop(house(), house().levels[1]);
  const project = house(true);
  const open = visitStoop(project, project.levels[1]);
  const eye = 3 + 1.4;
  assert.ok(closed([4, 0.9], eye) > 0.1);
  assert.equal(open([4, 0.9], eye), 0);
  // Beside the window, the slope is back.
  near(open([5.5, 0.9], eye), closed([5.5, 0.9], eye));
});

test('bending lowers the view alone: feet, collisions and place stay', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    scene.useRightHandedSystem = true;
    scene.collisionsEnabled = true;
    const floor = CreateGround('floor', { width: 10, height: 10 }, scene);
    floor.checkCollisions = true;
    floor.computeWorldMatrix(true);
    scene.gravity = new Vector3(0, -0.1, 0);
    const camera = createWalkCamera(scene, house().levels[0]);
    const collider = camera as unknown as { _collideWithWorld(displacement: Vector3): void };
    camera.position.set(0, EYE_HEIGHT, 0);
    const settle = () => {
      for (let i = 0; i < 30; i++) collider._collideWithWorld(new Vector3(0.01, 0, 0));
      camera.computeWorldMatrix();
    };
    settle();
    const standing = camera.position.y;
    stoopWalk(camera, 0.5, 0.05);
    camera.computeWorldMatrix();
    settle();
    near(camera.position.y, standing, 0.01);
    near(camera.globalPosition.y, standing - 0.5, 0.01);
    near(camera.position.x, 0.6, 0.01);
    stoopWalk(camera, 0, 0.05);
    camera.computeWorldMatrix();
    near(camera.globalPosition.y, camera.position.y - 0.4);
    for (let i = 0; i < 5; i++) stoopWalk(camera, 0, 0.05);
    settle();
    near(camera.globalPosition.y, standing, 0.01);
    // Never below a crouch, however low the ceiling.
    stoopWalk(camera, 5, 0.05);
    camera.computeWorldMatrix();
    near(camera.globalPosition.y, camera.position.y - EYE_HEIGHT + 0.6);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
