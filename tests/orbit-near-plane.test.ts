import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { fitOrbitNearPlane } from '../src/scene/orbitNavigation';

/** Steps of a 24-bit depth buffer between two surfaces a millimetre apart, at the orbit target. */
function depthSteps(camera: ArcRotateCamera): number {
  camera.getViewMatrix();
  const { m } = camera.getProjectionMatrix();
  const depth = (distance: number) => m[10] * m[11] + m[14] / distance;
  return Math.abs(depth(camera.radius) - depth(camera.radius - 0.001)) * 2 ** 23;
}

test('surfaces a millimetre apart stay distinct at every zoom of the 3D view', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new ArcRotateCamera('overview', 2, 0.66, 30, Vector3.Zero(), scene);
  camera.maxZ = 1000;
  fitOrbitNearPlane(camera);
  for (const radius of [2, 10, 30, 90, 30]) {
    camera.radius = radius;
    const steps = depthSteps(camera);
    assert.ok(steps > 3, `${radius} m: ${steps.toFixed(2)} steps`);
    assert.ok(camera.minZ < radius * 0.05, `${radius} m: near plane at ${camera.minZ} m`);
  }
  scene.dispose();
  engine.dispose();
});
