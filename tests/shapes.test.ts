import assert from 'node:assert/strict';
import test from 'node:test';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import {
  bolsterData,
  closingRing,
  loftData,
  ringAt,
  softBoxData,
  superellipse,
  tubeData,
  type Point3,
} from '../src/furniture/categories/shapes';
import { windsWithNormal } from '../src/scene/beveledBox';

const point = (values: ArrayLike<number>, i: number) =>
  Array.from({ length: 3 }, (_, k) => values[i * 3 + k]) as Point3;

/** Visible from outside, shaded outwards, and closed: volume by the divergence theorem. */
function solidVolume(data: VertexData) {
  const positions = data.positions!,
    normals = data.normals!,
    indices = data.indices!;
  let volume = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [0, 1, 2].map((k) => point(positions, indices[t + k])) as [
      Point3,
      Point3,
      Point3,
    ];
    const shading = [0, 1, 2]
      .map((k) => point(normals, indices[t + k]))
      .reduce((sum, n) => sum.map((v, k) => v + n[k]) as Point3);
    assert.equal(windsWithNormal(corners, shading), false, `triangle ${t / 3} faces inwards`);
    const [a, b, c] = corners;
    volume -=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) +
        a[1] * (b[2] * c[0] - b[0] * c[2]) +
        a[2] * (b[0] * c[1] - b[1] * c[0])) /
      6;
  }
  for (let i = 0; i < normals.length / 3; i++)
    assert.ok(Math.abs(Math.hypot(...point(normals, i)) - 1) < 1e-6);
  assert.equal(data.uvs!.length / 2, positions.length / 3);
  return volume;
}

test('a loft closes into a solid whose faces and shading point outwards', () => {
  const disc = superellipse(0.5, 0.5, 2, 48);
  const [bottom, top] = [ringAt(disc, 0), ringAt(disc, 2)];
  const cylinder = loftData([closingRing(bottom), bottom, top, closingRing(top)], [1, 2]);
  assert.ok(Math.abs(solidVolume(cylinder) - Math.PI / 2) < 0.02);
  // An open bowl: up the outside, over the rim, down the inside.
  const inner = (y: number) => ringAt(superellipse(0.4, 0.4, 2, 48), y);
  const bowl = loftData(
    [closingRing(bottom), bottom, top, inner(2), inner(0.1), closingRing(inner(0.1))],
    [1, 2, 3, 4],
  );
  const expected = Math.PI * (0.25 * 2 - 0.16 * 1.9);
  assert.ok(Math.abs(solidVolume(bowl) - expected) < 0.02);
});

test('a fabric keeps its scale where one side of a shell is deeper than the other', () => {
  // A quarter turn of a wide band: the outer column travels much further than the inner one.
  const rings = [0, 0.4, 0.8, 1.2].map((angle) =>
    (
      [
        [1, -0.1],
        [2, -0.1],
        [2, 0.1],
        [1, 0.1],
      ] as const
    ).map(([r, z]) => [r * Math.cos(angle), r * Math.sin(angle), z] as Point3),
  );
  const { positions, uvs } = loftData(rings);
  const columns = new Map<string, number[]>();
  for (let i = 0; i < uvs!.length / 2; i++) {
    const [x, y] = point(positions!, i);
    const radius = Math.hypot(x, y).toFixed(3);
    columns.set(radius, [...(columns.get(radius) ?? []), uvs![i * 2 + 1]]);
  }
  for (const [radius, travelled] of columns) {
    const chord = 3 * 2 * Number(radius) * Math.sin(0.2);
    assert.ok(Math.abs(Math.max(...travelled) - chord) < 1e-6, `${radius}: ${travelled}`);
  }
});

test('tubes follow any direction and soft boxes keep their outer size', () => {
  for (const end of [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, 1],
    [-0.6, 0, -0.8],
  ] as Point3[])
    assert.ok(
      Math.abs(solidVolume(tubeData([[0, 0, 0], end], 0.1, 32)) - Math.PI * 0.01) < 0.001,
      String(end),
    );
  for (const steps of [1, 2]) {
    const box = softBoxData(0.6, 0.2, 0.5, { radius: 0.04, crown: 0.01, steps });
    const volume = solidVolume(box);
    assert.ok(volume > 0.053 && volume < 0.06, `${volume}`);
    for (const [axis, size] of [0.6, 0.2, 0.5].entries()) {
      const values = Array.from(box.positions!).filter((_, i) => i % 3 === axis);
      assert.ok(Math.abs(Math.max(...values) - Math.min(...values) - size) < 1e-6);
    }
  }
});

test('a bolster keeps its side view and width, whichever way the outline turns', () => {
  const side: [number, number][] = [
    [0, 0],
    [0.4, 0],
    [0.3, 0.3],
    [0, 0.3],
  ];
  for (const outline of [side, [...side].reverse()]) {
    const volume = solidVolume(bolsterData(outline, 0.8, 0.03));
    assert.ok(volume > 0.075 && volume < 0.084, `${volume}`);
  }
});
