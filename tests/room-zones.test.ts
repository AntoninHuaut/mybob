import assert from 'node:assert/strict';
import test from 'node:test';
import { litZones, OUTSIDE_ZONE, roomZones, WALL_ZONE, zoneAt } from '../src/model/roomZones';
import type { Level, Point2, Room, Wall } from '../src/model/types';

const rect = (x0: number, z0: number, x1: number, z1: number): Point2[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
const room = (id: string, polygon: Point2[]): Room => ({
  id,
  name: id,
  kind: 'living',
  polygon,
  label: polygon[0],
});
/** Three rooms in a row, west to east; the third ends on a porch cut into the outline. */
function level(partition: Partial<Wall> = {}): Level {
  return {
    id: 'l',
    name: 'L',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: rect(0, 0, 10, 4),
    walls: [
      { id: 'partition', start: [3, 0.2], end: [3, 3.8], thickness: 0.1, ...partition },
      { id: 'south', start: [0, 0.1], end: [10, 0.1], thickness: 0.2, exterior: true },
      { id: 'east', start: [8, 0.2], end: [8, 3.8], thickness: 0.2, exterior: true },
    ],
    rooms: [
      room('a', rect(0.2, 0.2, 2.95, 3.8)),
      room('b', rect(3.05, 0.2, 5, 3.8)),
      room('c', rect(5, 0.2, 7.9, 3.8)),
    ],
    lights: [],
    spawn: { position: [1, 1], yaw: 0 },
  };
}

test('a wall separates two rooms, a room boundary does not', () => {
  const zones = roomZones(level());
  const [a, b, c] = (
    [
      [1, 2],
      [4, 2],
      [6, 2],
    ] as Point2[]
  ).map((point) => zoneAt(zones, point));
  assert.notEqual(a, b);
  assert.equal(b, c);
  assert.equal(zoneAt(zones, [3, 2]), WALL_ZONE);
});

test('each half of a wall takes the light of the space on its side', () => {
  const zones = roomZones(level());
  const lit = { ...zones, data: litZones(zones) };
  const at = (x: number) => zoneAt(lit, [x, 2]);
  assert.equal(at(2.96), at(1));
  assert.equal(at(3.04), at(4));
  assert.equal(at(7.94), at(6));
  assert.equal(at(8.06), OUTSIDE_ZONE);
  assert.ok(!lit.data.includes(WALL_ZONE));
});

test('the garden and an unroomed recess of the outline are outside', () => {
  const zones = roomZones(level());
  assert.equal(zoneAt(zones, [-0.2, 2]), OUTSIDE_ZONE);
  assert.equal(zoneAt(zones, [500, 500]), OUTSIDE_ZONE);
  assert.equal(zoneAt(zones, [9.5, 2]), OUTSIDE_ZONE);
});

test('light passes over a low wall', () => {
  const zones = roomZones(level({ height: 1.1 }));
  assert.equal(zoneAt(zones, [1, 2]), zoneAt(zones, [4, 2]));
});
