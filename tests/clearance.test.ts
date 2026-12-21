import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPassageClearance } from '../src/model/clearance';
import type { Level, Point2, Wall } from '../src/model/types';

function makeLevel(walls: Wall[]): Level {
  return {
    id: 'rdc',
    name: 'Rez-de-chaussée',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: [
      [-1, -1],
      [11, -1],
      [11, 11],
      [-1, 11],
    ],
    walls,
    rooms: [],
    spawn: { position: [0, 0], yaw: 0 },
    lights: [],
  };
}

test('straight corridor: narrower disk passes, exact width passes (grazing convention), wider is blocked', () => {
  // Two parallel 0.2 m walls at z = 0 and z = 1.2 -> clear corridor width is 1.0 m (z in [0.1, 1.1]).
  const level = makeLevel([
    { id: 'north', start: [0, 0], end: [6, 0], thickness: 0.2 },
    { id: 'south', start: [0, 1.2], end: [6, 1.2], thickness: 0.2 },
  ]);
  const path: Point2[] = [
    [0.5, 0.6],
    [5.5, 0.6],
  ];

  const narrow = checkPassageClearance(level, path, 0.9);
  assert.equal(narrow.fits, true);
  assert.equal(narrow.firstObstacle, undefined);
  assert.ok(Math.abs(narrow.totalLength - 5) < 1e-9);

  // Exact equality (1.0 m disk in 1.0 m clear corridor) passes under the grazing convention.
  const exact = checkPassageClearance(level, path, 1.0);
  assert.equal(exact.fits, true);

  // Slightly wider (1.02 m) is blocked immediately at start.
  const wide = checkPassageClearance(level, path, 1.02);
  assert.equal(wide.fits, false);
  assert.equal(wide.firstObstacle?.distanceAlongPath, 0);
});

test('narrow doorway blocks wider disk at exact analytical contact and passes narrower disk', () => {
  // Vertical partition at x = 3 (thickness 0.2 -> faces at x = 2.9 and x = 3.1)
  // with a 0.8 m door centred at z = 2 (offset 1.6..2.4).
  const level = makeLevel([
    {
      id: 'partition',
      start: [3, 0],
      end: [3, 4],
      thickness: 0.2,
      openings: [{ id: 'd1', kind: 'door', offset: 1.6, width: 0.8, height: 2.1, sill: 0 }],
    },
  ]);
  const path: Point2[] = [
    [0, 2],
    [6, 2],
  ];

  // 0.75 m disk passes through the 0.8 m door.
  assert.equal(checkPassageClearance(level, path, 0.75).fits, true);

  // 1.0 m disk (radius 0.5) hits the jamb corners at (2.9, 1.6) and (2.9, 2.4):
  // |z - 1.6| = 0.4, so dx = sqrt(0.5^2 - 0.4^2) = 0.3 -> disk centre hits at x = 2.9 - 0.3 = 2.6.
  const blocked = checkPassageClearance(level, path, 1.0);
  assert.equal(blocked.fits, false);
  assert.ok(blocked.firstObstacle);
  assert.ok(Math.abs(blocked.firstObstacle.diskCenter[0] - 2.6) < 1e-5);
  assert.ok(Math.abs(blocked.firstObstacle.diskCenter[1] - 2.0) < 1e-5);
  assert.ok(Math.abs(blocked.firstObstacle.distanceAlongPath - 2.6) < 1e-5);
  assert.equal(blocked.firstObstacle.wallId, 'partition');
});

test('detects an obstacle between two distant polyline vertices and stays invariant under subdivision', () => {
  // Wall stub protruding at x = 5, z in [0, 1.5] (thickness 0.2 -> faces x in [4.9, 5.1]).
  const level = makeLevel([{ id: 'stub', start: [5, 0], end: [5, 1.5], thickness: 0.2 }]);
  const coarse: Point2[] = [
    [0, 1.0],
    [10, 1.0],
  ];
  const subdivided: Point2[] = [
    [0, 1.0],
    [1.3, 1.0],
    [3.7, 1.0],
    [6.2, 1.0],
    [10, 1.0],
  ];

  const a = checkPassageClearance(level, coarse, 0.8);
  const b = checkPassageClearance(level, subdivided, 0.8);
  assert.equal(a.fits, false);
  assert.equal(b.fits, false);
  // Disk radius 0.4 hits west face x = 4.9 at x = 4.5.
  assert.ok(Math.abs(a.firstObstacle!.diskCenter[0] - 4.5) < 1e-5);
  assert.ok(Math.abs(a.firstObstacle!.diskCenter[0] - b.firstObstacle!.diskCenter[0]) < 1e-5);
  assert.ok(Math.abs(a.firstObstacle!.diskCenter[1] - b.firstObstacle!.diskCenter[1]) < 1e-5);
  assert.ok(
    Math.abs(a.firstObstacle!.distanceAlongPath - b.firstObstacle!.distanceAlongPath) < 1e-5,
  );
});

test('a window with sill > 0 blocks 2D passage while a floor-level opening lets it through', () => {
  const level = makeLevel([
    {
      id: 'facade',
      start: [3, 0],
      end: [3, 4],
      thickness: 0.2,
      openings: [{ id: 'w1', kind: 'window', offset: 1.5, width: 1.2, height: 1.2, sill: 0.9 }],
    },
  ]);
  const res = checkPassageClearance(
    level,
    [
      [1, 2],
      [5, 2],
    ],
    0.6,
  );
  assert.equal(res.fits, false);
  assert.ok(Math.abs(res.firstObstacle!.diskCenter[0] - 2.6) < 1e-5);
});
