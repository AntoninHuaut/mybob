import assert from 'node:assert/strict';
import test from 'node:test';
import { CarBody, skinData, type CarShape } from '../src/furniture/categories/car/body';

const shape: CarShape = {
  length: 4,
  width: 1.7,
  height: 1.5,
  squareness: 4,
  top: [
    [-2, 0.95],
    [2, 0.65],
  ],
  bottom: [
    [-2, 0.3],
    [2, 0.25],
  ],
  cabin: { base: 0.8, eaves: 1.4, foot: [-1.7, 1], head: [-1.3, 0.3], halfWidth: [0.75, 0.6] },
};
const body = new CarBody(shape);

test('a car body fills its length, width and height, and no more', () => {
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  for (const { positions } of [body.lower(), body.upper()])
    Array.from(positions!).forEach((value, i) => [xs, ys, zs][i % 3].push(value));
  const extent = (values: number[]) => Math.max(...values) - Math.min(...values);
  assert.ok(Math.abs(extent(xs) - shape.width) < 0.02);
  assert.ok(Math.abs(extent(zs) - shape.length) < 0.02);
  assert.ok(Math.abs(Math.max(...ys) - shape.height) < 1e-6);
});

test('a lamp on the nose or the tail stays on the body, even wider than it', () => {
  for (const end of [1, -1] as const)
    for (const x of [0, 0.5, 0.8, 1.2]) {
      const [px, y, z] = body.end(x, 0.6, end);
      assert.ok(px <= body.side(y, z) + 1e-6);
      assert.ok(Math.sign(z) === end && Math.abs(z) > 1.5, 'it does not run along the flank');
    }
});

test('a skin is lifted to the side asked for, whichever way its outline turns', () => {
  for (const turn of [1, -1])
    for (const side of [1, -1]) {
      const { positions, normals } = skinData(
        (u, v) => [0, v, turn * u],
        () => [side, 0, 0],
        { lift: 0.01 },
      );
      assert.ok(Math.abs(positions![0] - side * 0.01) < 1e-9);
      assert.ok(Math.abs(normals![0] - side) < 1e-9);
    }
});
