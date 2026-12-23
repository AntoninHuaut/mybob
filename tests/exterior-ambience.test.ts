import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { exteriorRadiance, skyData } from '../src/scene/exteriorAmbience';

test('rebuilding a scene reuses the sky pixels until the light changes', () => {
  const direction = new Vector3(0, -1, 0);
  const first = skyData(direction);
  assert.equal(skyData(direction.clone()).half, first.half);
  direction.y = 1;
  assert.notDeepEqual(skyData(direction).half.up.subarray(0, 4), first.half.up.subarray(0, 4));
});

test('sky has an HDR sun, darker zenith and night without a sun lobe', () => {
  const sun = { x: 0, y: 1, z: 0 };
  assert.ok(exteriorRadiance(0, 1, 0, sun)[0] > 1);
  const offAxis = { x: 1, y: 0.3, z: 0 };
  assert.ok(exteriorRadiance(0, 1, 0, offAxis)[0] < exteriorRadiance(0, 0, 1, offAxis)[0]);
  assert.ok(exteriorRadiance(0, 1, 0, { x: 0, y: -1, z: 0 })[0] < 0.1);
});
