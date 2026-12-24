import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Ray } from '@babylonjs/core/Culling/ray';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { createModelShadow, shadowOpacity } from '../src/scene/modelShadow';
import type { Point2 } from '../src/model/types';

const rectangle = (x0: number, z0: number, x1: number, z1: number): Point2[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

test('the shadow is full under the base and fades to nothing at its spread', () => {
  const base = rectangle(0, 0, 10, 10);
  assert.equal(shadowOpacity([5, 5], base, 2), 1);
  assert.ok(shadowOpacity([10.5, 5], base, 2) > shadowOpacity([11.5, 5], base, 2));
  assert.equal(shadowOpacity([12, 5], base, 2), 0);
  assert.equal(shadowOpacity([12, 12], base, 2), 0, 'corners are rounded');
});

test('the shadow surrounds the plot but never covers the house, even over the plot edge', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const plot = rectangle(0, 0, 20, 20);
    for (const house of [rectangle(5, 5, 12, 12), rectangle(15, 5, 26, 12)]) {
      const shadow = createModelShadow(scene, plot, house, -0.08);
      assert.equal(shadow.isEnabled(false), false, 'only Vue 3D turns it on');
      assert.equal(shadow.isPickable, false);
      const covers = (x: number, z: number) =>
        new Ray(new Vector3(x, 5, z), Vector3.Down(), 20).intersectsMesh(shadow).hit;
      const middle = (house[0][0] + house[2][0]) / 2;
      assert.equal(covers(middle, 8), false);
      assert.equal(covers(2, 2), true);
      assert.equal(covers(-1, 10), true, 'it reaches past the plot');
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
