import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Ray } from '@babylonjs/core/Culling/ray';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { createModelGround, groundLight, lightModelGround } from '../src/scene/modelGround';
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

test('the meadow, unlit for speed, follows the light its lawn receives', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const plot: Point2[] = [
      [0, 0],
      [20, 0],
      [20, 10],
    ];
    const lawn = new PBRMaterial('lawn', scene);
    lawn.albedoColor = new Color3(0.5, 1, 0.5);
    const ground = createModelGround(scene, plot, 0, lawn);
    const material = ground.material as PBRMaterial;
    assert.ok(material.unlit);
    const sky = new HemisphericLight('sky', Vector3.Up(), scene);
    const sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
    sky.intensity = 0.5;
    sun.intensity = Math.PI;
    const up = Vector3.Up();
    const noon = groundLight(sky, sun, up, 0);
    assert.ok(Math.abs(noon.r - 1.5) < 1e-6, 'half from the sky, one from a sun overhead');
    sun.direction = new Vector3(1, -0.2, 0);
    const evening = groundLight(sky, sun, up, 0);
    assert.ok(evening.r < noon.r && evening.r > 0.5, 'a low sun gives less');
    assert.ok(groundLight(sky, sun, up, 0.3).b > evening.b, 'the surroundings add theirs');
    const under = (x: number) => groundLight(sky, sun, new Vector3(x, -1, 0), 1).r;
    assert.ok(Math.abs(under(0) - under(0.001)) < 0.01, 'no jump with the sun at the zenith');
    lightModelGround(ground, lawn, evening);
    const dim = material.albedoColor.clone();
    assert.ok(Math.abs(dim.g - 2 * dim.r) < 1e-6, 'the lawn keeps its hue');
    lightModelGround(ground, lawn, noon);
    assert.ok(material.albedoColor.g > dim.g);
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
