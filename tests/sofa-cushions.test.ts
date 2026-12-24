import assert from 'node:assert/strict';
import test from 'node:test';
import { windsWithNormal } from '../src/scene/beveledBox';
import { cushionData } from '../src/furniture/categories/sofa/cushion';
import { BACK_CUSHION, SEAT_CUSHION } from '../src/furniture/categories/sofa/cushionMeshes';
import type { Point3 } from '../src/furniture/categories/shapes';

const points = (values: ArrayLike<number>) =>
  Array.from({ length: values.length / 3 }, (_, i): Point3 => [
    values[3 * i],
    values[3 * i + 1],
    values[3 * i + 2],
  ]);

for (const [name, mesh, facing] of [
  ['seat', SEAT_CUSHION, 'up'],
  ['back', BACK_CUSHION, 'front'],
] as const)
  test(`the ${name} cushion fills its box exactly at any size, wound with its normals`, () => {
    for (const size of [
      [0.8, 0.16, 0.7],
      [1.3, 0.4, 0.13],
      [0.3, 0.1, 0.1],
    ] as Point3[]) {
      const data = cushionData(mesh, facing, ...size);
      const vertices = points(data.positions!);
      const normals = points(data.normals!);
      size.forEach((length, axis) => {
        const along = vertices.map((point) => point[axis]);
        assert.ok(Math.abs(Math.min(...along) + length / 2) < 1e-6);
        assert.ok(Math.abs(Math.max(...along) - length / 2) < 1e-6);
      });
      for (const normal of normals) assert.ok(Math.abs(Math.hypot(...normal) - 1) < 1e-6);
      const indices = Array.from(data.indices!);
      for (let i = 0; i < indices.length; i += 3) {
        const corners = indices.slice(i, i + 3);
        const sum = [0, 1, 2].map((axis) =>
          corners.reduce((total, k) => total + normals[k][axis], 0),
        ) as Point3;
        assert.equal(
          windsWithNormal(
            corners.map((k) => vertices[k]),
            sum,
          ),
          false,
        );
      }
    }
  });

test('a wider cushion keeps the width of its seams and only stretches its middle', () => {
  // Vertices are emitted in an order that depends on the size: compare the distances themselves.
  const nearEdge = (width: number) => {
    const { positions } = cushionData(SEAT_CUSHION, 'up', width, 0.16, 0.7);
    const distances = points(positions!).map(([x]) => (width / 2 - Math.abs(x)).toFixed(4));
    return [...new Set(distances)].filter((distance) => Number(distance) < 0.1).sort();
  };
  assert.ok(nearEdge(0.8).length > 50);
  assert.deepEqual(nearEdge(1.2), nearEdge(0.8));
});
