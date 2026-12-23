import assert from 'node:assert/strict';
import test from 'node:test';
import { lightGap, lightPortals } from '../src/model/lightPortals';
import { roomZones, zoneAt } from '../src/model/roomZones';
import type { Level, Opening, Point2 } from '../src/model/types';

const rect = (x0: number, z0: number, x1: number, z1: number): Point2[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

/** Two rooms parted by a wall that runs along z, with the opening from z = 1 to z = 2. */
function portalOf(opening: Partial<Opening>, floorOffset?: number) {
  const level: Level = {
    id: 'l',
    name: 'L',
    elevation: 3,
    ceilingHeight: 2.5,
    outline: rect(0, 0, 6, 4),
    walls: [
      {
        id: 'partition',
        start: [3, 0],
        end: [3, 4],
        thickness: 0.1,
        openings: [{ id: 'o', kind: 'door', offset: 1, width: 1, height: 2, ...opening }],
      },
    ],
    rooms: [
      { id: 'a', name: 'A', kind: 'living', polygon: rect(0, 0, 2.95, 4), label: [1, 2] },
      {
        id: 'b',
        name: 'B',
        kind: 'living',
        polygon: rect(3.05, 0, 6, 4),
        label: [5, 2],
        floorOffset,
      },
    ],
    lights: [],
    spawn: { position: [1, 1], yaw: 0 },
  };
  const [portal] = lightPortals(level, roomZones(level));
  /** What is uncovered, along the opening then in height, both from its own corner. */
  return (door: number, shutter = 0) => {
    const gap = lightGap(portal, { door, shutter });
    return (
      gap &&
      [gap.a[1] - 1, gap.b[1] - 1, gap.bottom - 3, gap.top - 3].map((v) => Math.round(v * 100))
    );
  };
}

test('a solid door lets light through on the side its leaf leaves, as far as it is open', () => {
  const door = portalOf({ hinge: 'start' });
  assert.equal(door(0), undefined);
  assert.deepEqual(door(2 / 3), [50, 96, 0, 200], 'at 60° the leaf hides half the way');
  assert.deepEqual(door(1), [4, 96, 0, 200]);
  assert.deepEqual(portalOf({ hinge: 'end' })(2 / 3), [4, 50, 0, 200]);
  assert.deepEqual(portalOf({ leaves: 2 })(2 / 3), [25, 75, 0, 200], 'two leaves part');
});

test('a garage door uncovers from the floor, a solid sliding door half its width', () => {
  assert.equal(portalOf({ kind: 'garage' })(0), undefined);
  assert.deepEqual(portalOf({ kind: 'garage' })(0.5), [4, 96, 0, 100]);
  assert.equal(portalOf({ kind: 'sliding' })(0), undefined);
  assert.deepEqual(portalOf({ kind: 'sliding' })(1), [4, 50, 0, 200]);
  assert.deepEqual(portalOf({ kind: 'sliding', hinge: 'end' })(1), [50, 96, 0, 200]);
});

test('a passage and closed glass let light through, down to the height of a shutter', () => {
  assert.deepEqual(portalOf({ kind: 'passage' })(0), [4, 96, 0, 200]);
  assert.deepEqual(portalOf({ glazed: true, frosted: true })(0), [4, 96, 0, 200]);
  const window = portalOf({ kind: 'window', height: 1, sill: 1 });
  assert.deepEqual(window(0), [4, 96, 100, 200]);
  assert.deepEqual(window(0, 0.5), [4, 96, 100, 150]);
  assert.equal(window(1, 1), undefined);
});

test('an opening stands on the higher of the two floors, as it is built', () => {
  assert.deepEqual(portalOf({ kind: 'passage' }, 0.2)(0), [4, 96, 20, 220]);
});

test('a window shared by two rooms serves each on its own part', () => {
  const room = (id: string, polygon: Point2[]): Level['rooms'][number] => ({
    id,
    name: id,
    kind: 'living',
    polygon,
    label: [1, 1],
  });
  const level: Level = {
    id: 'l',
    name: 'L',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: rect(0, 0, 6, 4),
    walls: [
      {
        id: 'front',
        start: [0, 0],
        end: [6, 0],
        thickness: 0.2,
        openings: [{ id: 'o', kind: 'window', offset: 2, width: 2, height: 1, sill: 1 }],
      },
      { id: 'partition', start: [3, 0], end: [3, 4], thickness: 0.1 },
    ],
    rooms: [room('a', rect(0.1, 0.1, 2.95, 4)), room('b', rect(3.05, 0.1, 5.9, 4))],
    lights: [],
    spawn: { position: [1, 1], yaw: 0 },
  };
  const zones = roomZones(level);
  const parts = lightPortals(level, zones).map((portal) => {
    const gap = lightGap(portal, { door: 0, shutter: 0 })!;
    return { zones: portal.zones, from: gap.a[0], to: gap.b[0] };
  });
  assert.equal(parts.length, 2);
  for (const [index, x] of [1, 5].entries())
    assert.ok(parts[index].zones.includes(zoneAt(zones, [x, 2])));
  const [left, right] = parts;
  assert.ok(Math.abs(left.from - 2.04) < 1e-6 && Math.abs(left.to - 2.95) < 0.05);
  assert.ok(Math.abs(right.from - 3.05) < 0.05 && Math.abs(right.to - 3.96) < 1e-6);
});
