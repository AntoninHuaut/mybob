import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Ray } from '@babylonjs/core/Culling/ray';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { createModelGround } from '../src/scene/modelGround';
import { starField } from '../src/scene/stars';
import type { Point2 } from '../src/model/types';

test('the meadow surrounds the plot, never covers it, and fades out', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const plot: Point2[] = [
      [0, 0],
      [20, 0],
      [20, 10],
      [0, 10],
    ];
    const ground = createModelGround(scene, plot, 1, new PBRMaterial('lawn', scene));
    assert.equal(ground.isEnabled(false), false, 'only Vue 3D turns it on');
    assert.ok(ground.position.y < 1, 'under the lawn');
    const covers = (x: number, z: number) =>
      new Ray(new Vector3(x, 5, z), Vector3.Down(), 20).intersectsMesh(ground).hit;
    assert.equal(covers(10, 5), false);
    assert.equal(covers(-2, 5), true);
    assert.equal(covers(10, 14), true);
    assert.ok((ground.material as PBRMaterial).needAlphaBlending());
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('the stars are the same on every load, all around, and never black', () => {
  const { positions, brightness } = starField(400);
  assert.deepEqual(starField(400).positions, positions);
  assert.ok(brightness.every((b) => b > 0 && b <= 1));
  for (let i = 0; i < positions.length; i += 3)
    assert.ok(Math.abs(Math.hypot(...positions.slice(i, i + 3)) - 1) < 1e-9);
  const above = positions.filter((_, i) => i % 3 === 1).filter((y) => y > 0).length;
  assert.ok(above > 150 && above < 250);
});
