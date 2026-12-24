import assert from 'node:assert/strict';
import test from 'node:test';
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
  test(`the ${name} cushion fills its box exactly at any size, closed on every side`, () => {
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
      // Closed and wound one way: every edge is walked once in each direction.
      const place = (k: number) => vertices[k].map((v) => v.toFixed(7)).join();
      const edges = new Set<string>();
      const indices = Array.from(data.indices!);
      let volume = 0;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = indices.slice(i, i + 3);
        for (const [from, to] of [
          [a, b],
          [b, c],
          [c, a],
        ])
          edges.add(`${place(from)}>${place(to)}`);
        const [p, q, r] = [a, b, c].map((k) => vertices[k]);
        volume +=
          (p[0] * (q[1] * r[2] - q[2] * r[1]) +
            p[1] * (q[2] * r[0] - q[0] * r[2]) +
            p[2] * (q[0] * r[1] - q[1] * r[0])) /
          6;
      }
      assert.equal(edges.size, indices.length);
      for (const edge of edges) assert.ok(edges.has(edge.split('>').reverse().join('>')));
      const box = size[0] * size[1] * size[2];
      assert.ok(-volume > 0.6 * box && -volume < box, 'solid, its faces turned outwards');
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
