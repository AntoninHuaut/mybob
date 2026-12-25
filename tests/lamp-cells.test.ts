import assert from 'node:assert/strict';
import test from 'node:test';
import * as fc from 'fast-check';
import {
  beamReaches,
  cellCorners,
  LAMP_CELLS,
  LAMP_RADIUS,
  type LampCells,
  withinReach,
} from '../src/model/lampCells';
import type { Point2 } from '../src/model/types';

const cells: LampCells = { origin: [-8, -8], size: [0.75, 0.75], spans: new Map() };
const cellOf = (point: Point2) =>
  ([0, 1] as const).map((axis) =>
    Math.max(
      0,
      Math.min(LAMP_CELLS - 1, Math.floor((point[axis] - cells.origin[axis]) / cells.size[axis])),
    ),
  );

/** The shader's own test, on the plan: the line to the lamp crosses the gap or its soft edge. */
function lit(point: Point2, lamp: Point2, a: Point2, b: Point2) {
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const along = [(b[0] - a[0]) / width, (b[1] - a[1]) / width];
  const off = ([x, z]: Point2) => (z - a[1]) * along[0] - (x - a[0]) * along[1];
  const [toPoint, toLamp] = [off(point), off(lamp)];
  if (toPoint * toLamp >= 0) return false;
  const at = toPoint / (toPoint - toLamp);
  const hit = [0, 1].map((axis) => point[axis] + (lamp[axis] - point[axis]) * at - a[axis]);
  const place = hit[0] * along[0] + hit[1] * along[1];
  const soft = Math.max(0.01, LAMP_RADIUS * at);
  return place > -soft && place < width + soft;
}

const place = fc.double({ min: -20, max: 20, noNaN: true });
const point = fc.tuple(place, place);

test('no cell a beam lights is left out', () => {
  fc.assert(
    fc.property(point, point, point, point, (at, lamp, a, b) => {
      fc.pre(Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.01);
      if (!lit(at, lamp, a, b)) return;
      const [column, row] = cellOf(at);
      const corners = cellCorners(cells, column, row);
      assert.ok(beamReaches(lamp, { a, b, bottom: 0, top: 2 })(corners));
    }),
    { numRuns: 5000 },
  );
});

test('a cell behind the lamp or beside its beam is left out', () => {
  const reaches = beamReaches([2, 0], { a: [1.5, 2], b: [2.5, 2], bottom: 0, top: 2 });
  const at = (p: Point2) => {
    const [column, row] = cellOf(p);
    return reaches(cellCorners(cells, column, row));
  };
  assert.ok(at([2, 6]));
  assert.ok(!at([2, -4]));
  assert.ok(!at([12, 4]));
});

test('a cell counts as within reach from its nearest side', () => {
  const [column, row] = cellOf([4, 0]);
  const corners = cellCorners(cells, column, row);
  assert.ok(withinReach([0, 0], 4, corners));
  assert.ok(!withinReach([0, 0], 3, corners));
});
