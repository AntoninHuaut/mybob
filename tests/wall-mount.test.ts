import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogueEntry, placeable } from '../src/furniture/catalogueEntries';
import type { FurnitureItem } from '../src/furniture/model';
import { hangOnWall } from '../src/furniture/wallMount';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { Level, Point2 } from '../src/model/types';

const square: Point2[] = [
  [0, 0],
  [6, 0],
  [6, 6],
  [0, 6],
];
const built = addWallChain(emptyHouse('Pose').levels[0], square, true, 0.2);
/** The ground floor reaches the plot. */
const level: Level = { ...built, outline: square.map(([x, z]) => [x * 3 - 6, z * 3 - 6]) };
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} instead of ${expected}`);
const socket = () => placeable(catalogueEntry('socket')).item!;
/** The direction a piece faces. */
const front = ({ rotation }: FurnitureItem) => [Math.sin(rotation), Math.cos(rotation)];

test('a socket goes flat on the nearest wall, facing the side it was dropped from', () => {
  for (const [at, expected] of [
    [
      [3, 1],
      [0, 1],
    ],
    [
      [1, 3],
      [1, 0],
    ],
    [
      [5, 3],
      [-1, 0],
    ],
    [
      [3, -0.5],
      [0, -1],
    ],
  ] as [Point2, Point2][]) {
    const hung = hangOnWall(socket(), level, [], at)!;
    front(hung).forEach((value, axis) => near(value, expected[axis]));
  }
  const hung = hangOnWall(socket(), level, [], [3, 1])!;
  near(hung.position[0], 3);
  near(hung.position[1], 0.1 + 0.005);
  assert.equal(hangOnWall(socket(), level, [], [3, -5]), undefined, 'too far from the façade');
});

test('a door, a corner or another plate slides it along the wall, a wall of glass sends it to the next one', () => {
  const [south] = level.walls;
  const withOpening = (width: number): Level => ({
    ...level,
    walls: level.walls.map((wall) =>
      wall === south
        ? {
            ...wall,
            openings: [{ id: 'd', kind: 'door' as const, offset: 3 - width / 2, width, height: 2 }],
          }
        : wall,
    ),
  });
  const beside = hangOnWall(socket(), withOpening(0.6), [], [3, 0.3])!;
  assert.ok(Math.abs(beside.position[0] - 3) >= 0.3 + 0.04 - 0.003);
  const elsewhere = hangOnWall(socket(), withOpening(5.7), [], [3, 0.3])!;
  assert.equal(Math.abs(Math.round(front(elsewhere)[0])), 1);
  const corner = hangOnWall(socket(), level, [], [0.12, 0.11])!;
  assert.ok(corner.position.every((value) => value > 0.1));
  const first = hangOnWall(socket(), level, [], [3, 1])!;
  const second = hangOnWall(socket(), level, [first], [3, 1])!;
  assert.ok(Math.abs(second.position[0] - first.position[0]) >= 0.078);
});

test('from outside the chosen room, a socket still goes inside it', () => {
  const [room] = level.rooms;
  const hung = hangOnWall(socket(), level, [], [-1, 3], room)!;
  near(front(hung)[0], 1);
});
