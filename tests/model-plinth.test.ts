import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Ray } from '@babylonjs/core/Culling/ray';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { createModelPlinth, plinthThickness } from '../src/scene/modelPlinth';
import type { Point2 } from '../src/model/types';

const PLOT: Point2[] = [
  [0, 0],
  [30, 0],
  [30, 20],
  [0, 20],
];

test('the plinth grows with the plot, within limits', () => {
  const scaled = (k: number) => PLOT.map(([x, z]) => [x * k, z * k] as Point2);
  assert.ok(plinthThickness(scaled(1)) > plinthThickness(scaled(0.5)));
  assert.equal(plinthThickness(scaled(0.01)), 0.3);
  assert.equal(plinthThickness(scaled(100)), 2);
});

test('the plinth drops from the ground to its foot and faces outwards, whatever the winding', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    for (const plot of [PLOT, [...PLOT].reverse()]) {
      const plinth = createModelPlinth(scene, plot, -0.2);
      assert.equal(plinth.isEnabled(false), false, 'only Vue 3D turns it on');
      assert.equal(plinth.isPickable, false);
      const { minimumWorld, maximumWorld } = plinth.getBoundingInfo().boundingBox;
      assert.ok(Math.abs(maximumWorld.y + 0.2) < 1e-6);
      assert.ok(Math.abs(minimumWorld.y + 0.2 + plinthThickness(PLOT)) < 1e-6);
      // Culled rays only meet a side whose front faces them.
      const front = (x: number, z: number, direction: Vector3) => {
        const ray = new Ray(new Vector3(x, -0.5, z), direction, 5);
        const hit = ray.intersectsMesh(plinth, false);
        return hit.hit && Vector3.Dot(hit.getNormal(true, false)!, direction) < 0;
      };
      assert.equal(front(-2, 10, Vector3.Right()), true);
      assert.equal(front(32, 10, Vector3.Left()), true);
      assert.equal(front(15, -2, Vector3.Forward()), true);
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
