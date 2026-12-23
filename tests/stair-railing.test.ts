import assert from 'node:assert/strict';
import test from 'node:test';
import { pointInPolygon } from '../src/model/geometry';
import { stairFootprint, stairLayout } from '../src/model/stairGeometry';
import { stairRailing, stairwellGuard } from '../src/model/stairRailing';
import type { Level, Point2, Stair, Wall } from '../src/model/types';

const stair: Stair = {
  id: 's',
  start: [1, 1],
  end: [5, 1],
  width: 0.8,
  steps: 15,
  rise: 3,
  open: true,
  quarterTurn: { kind: 'winders', side: 'right', at: 'middle' },
};
const wall = (id: string, start: Point2, end: Point2): Wall => ({
  id,
  start,
  end,
  thickness: 0.2,
  exterior: true,
  openings: [],
});
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test('a straight flight in the open has a railing on both sides, 90 cm over its nosings', () => {
  const { newels, rails } = stairRailing({ ...stair, quarterTurn: undefined }, []);
  assert.equal(rails.length, 2);
  assert.equal(newels.length, 4);
  near(rails[0].top[0], 0.2 + 0.9);
  near(rails[0].top[1], 3 + 0.2 + 0.9);
  // The two at the top hang from the floor above.
  assert.equal(newels.filter((n) => n.bottom === 0).length, 2);
});

test('a flight in a corner is railed on its inner side only, around one newel at the turn', () => {
  // The flight turns right, down the plan: its outer sides are at z 0.6 and x 3.6.
  const walls = [wall('north', [0, 0.5], [6, 0.5]), wall('east', [3.5, 0], [3.5, 6])];
  const square = stairRailing(stair, []);
  const outer = Math.max(...square.newels.map((n) => n.at[0]));
  walls[1].start[0] = walls[1].end[0] = outer + 0.12;
  const { newels, rails } = stairRailing(stair, walls);
  assert.equal(rails.length, 2);
  assert.equal(newels.length, 3);
  const turn = newels.reduce((a, b) => (b.top - b.bottom > a.top - a.bottom ? b : a));
  assert.equal(turn.bottom, 0);
  // Every rail starts or ends at it.
  for (const { from, to } of rails)
    assert.ok([from, to].some((p) => Math.hypot(p[0] - turn.at[0], p[1] - turn.at[1]) < 0.06));
});

test('the stairwell is guarded but where the flight arrives, along a wall and under the eaves', () => {
  const straight: Stair = { ...stair, quarterTurn: undefined };
  const well: Point2[] = [
    [2, 0.6],
    [5, 0.6],
    [5, 1.8],
    [2, 1.8],
  ];
  const level = {
    ceilingHeight: 2.5,
    walls: [wall('north', [0, 0.5], [6, 0.5])],
    floorVoids: [well],
  } as unknown as Level;
  const guarded = ({ rails }: ReturnType<typeof stairwellGuard>) =>
    rails.map(({ from, to }) => Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) * 10) / 10);
  // East, from the flight's side to the corner, then south and west.
  assert.deepEqual(guarded(stairwellGuard(level, [straight], [])), [0.5, 3.1, 1.1]);
  assert.deepEqual(stairwellGuard(level, [{ ...straight, open: undefined }], []).rails, []);
  const low = {
    ...level,
    ceilingSlopes: [{ id: 'eave', start: [2.5, 9], end: [2.5, 0], height: 1, rise: 1 }],
  } as unknown as Level;
  const eaves = guarded(stairwellGuard(low, [straight], []));
  assert.ok(eaves.length < 3, `${eaves}`);
});

test('no guard bars another flight of the same stairwell, going up or coming down', () => {
  const straight: Stair = { ...stair, quarterTurn: undefined };
  const beside: Stair = { ...straight, id: 'b', start: [1, 3], end: [5, 3], open: undefined };
  const above: Stair = { ...straight, id: 'c', start: [2, 2], end: [6, 2] };
  const level = {
    ceilingHeight: 2.5,
    walls: [],
    stairs: [above],
    floorVoids: [
      [
        [2, 0.6],
        [5, 0.6],
        [5, 3.4],
        [2, 3.4],
      ],
    ],
  } as unknown as Level;
  const { rails } = stairwellGuard(level, [straight, beside], []);
  const barred = (x: number, z: number) =>
    rails.some(({ from, to }) => {
      const low = [Math.min(from[0], to[0]) - 0.1, Math.min(from[1], to[1])];
      const high = [Math.max(from[0], to[0]) + 0.1, Math.max(from[1], to[1])];
      return x > low[0] && x < high[0] && z > low[1] && z < high[1];
    });
  assert.deepEqual([barred(5, 1), barred(5, 3), barred(2, 2)], [false, false, false]);
  assert.ok(barred(2, 1));
});

test('the guard of a turned stairwell stands off the void, whichever way it turns', () => {
  for (const side of ['left', 'right'] as const)
    for (const reverse of [false, true]) {
      const turned: Stair = { ...stair, quarterTurn: { kind: 'winders', side, at: 'middle' } };
      const well = stairFootprint(turned);
      if (reverse) well.reverse();
      const level = { ceilingHeight: 2.5, walls: [], floorVoids: [well] } as unknown as Level;
      const { newels, rails } = stairwellGuard(level, [turned], []);
      assert.ok(rails.length > 3);
      for (const { at } of newels) assert.ok(!pointInPolygon(at, well), `${side} ${at}`);
      const top = stairLayout(turned).line.at(-1)!;
      for (const { from, to } of rails) {
        const middle: Point2 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
        assert.ok(Math.hypot(middle[0] - top[0], middle[1] - top[1]) > 0.3);
      }
    }
});
