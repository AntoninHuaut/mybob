import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import {
  CameraTransition,
  captureOrbitPose,
  easeOutCubic,
  interpolateOrbitPose,
  posesClose,
  shortestAngleDelta,
  type OrbitPose,
} from '../src/scene/cameraTransition';

const near = (a: number, b: number, eps = 1e-6) =>
  assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('easeOutCubic starts at 0, slows toward 1, and clamps bounds', () => {
  near(easeOutCubic(-1), 0);
  near(easeOutCubic(0), 0);
  assert.ok(easeOutCubic(0.5) > 0.5);
  near(easeOutCubic(0.5), 0.875);
  near(easeOutCubic(1), 1);
  near(easeOutCubic(2), 1);
});

test('shortestAngleDelta wraps across the +/-pi seam', () => {
  near(shortestAngleDelta(Math.PI * 0.9, -Math.PI * 0.9), Math.PI * 0.2);
  near(shortestAngleDelta(-Math.PI * 0.9, Math.PI * 0.9), -Math.PI * 0.2);
});

test('interpolateOrbitPose blends angle, target and orthographic zoom smoothly', () => {
  const from: OrbitPose = {
    alpha: Math.PI * 0.95,
    beta: 0.2,
    radius: 10,
    target: [0, 0, 0],
    orthoHalfHeight: 8,
  };
  const to: OrbitPose = {
    alpha: -Math.PI * 0.95,
    beta: 0.8,
    radius: 20,
    target: [4, 2, -6],
    orthoHalfHeight: 12,
  };
  const mid = interpolateOrbitPose(from, to, 0.5);
  near(Math.abs(mid.alpha), Math.PI);
  near(mid.beta, 0.5);
  near(mid.radius, 15);
  near(mid.target[0], 2);
  near(mid.target[1], 1);
  near(mid.target[2], -3);
  near(mid.orthoHalfHeight!, 10);
});

test('posesClose distinguishes close and distinct poses including ortho bounds', () => {
  const base: OrbitPose = { alpha: 1, beta: 0.6, radius: 12, target: [2, 1, 3] };
  assert.equal(posesClose(base, { ...base, alpha: 1 + 1e-5 }), true);
  assert.equal(posesClose(base, { ...base, radius: 12.1 }), false);
  assert.equal(posesClose(base, { ...base, orthoHalfHeight: 6 }), false);
});

test('CameraTransition glides orbit camera, finishes cleanly and cancels on input', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new ArcRotateCamera('cam', 0, 0.7, 15, new Vector3(1, 0, 2), scene);
  camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
  camera.orthoTop = 10;
  const transition = new CameraTransition();
  const from: OrbitPose = {
    alpha: 0,
    beta: 0.2,
    radius: 10,
    target: [0, 0, 0],
    orthoHalfHeight: 8,
  };
  const to: OrbitPose = {
    alpha: Math.PI / 2,
    beta: 0.8,
    radius: 18,
    target: [4, 2, -2],
    orthoHalfHeight: 6,
  };

  assert.equal(
    transition.start(camera, from, to, 1.5, { duration: 200, now: 1000, reducedMotion: false }),
    true,
  );
  assert.equal(transition.active, true);
  near(camera.radius, 10);
  near(camera.orthoLeft!, -12);

  assert.equal(transition.step(camera, 1.5, 1100), true);
  assert.equal(transition.active, true);
  near(camera.radius, 10 + 8 * 0.875);
  near(camera.target.x, 4 * 0.875);
  near(camera.orthoTop!, 8 - 2 * 0.875);

  assert.equal(transition.step(camera, 1.5, 1250), true);
  assert.equal(transition.active, false);
  const captured = captureOrbitPose(camera);
  near(captured.alpha, Math.PI / 2);
  near(captured.radius, 18);
  near(captured.target[2], -2);
  near(captured.orthoHalfHeight!, 6);

  // Start again and snap with finish().
  transition.start(camera, from, to, 2, { duration: 200, now: 2000, reducedMotion: false });
  assert.equal(transition.finish(camera, 2), true);
  assert.equal(transition.active, false);
  near(camera.radius, 18);
  near(camera.orthoRight!, 12);

  // Cancel leaves camera mid-flight.
  transition.start(camera, from, to, 1, { duration: 200, now: 3000, reducedMotion: false });
  transition.step(camera, 1, 3100);
  transition.cancel();
  assert.equal(transition.active, false);
  assert.ok(camera.radius > 10 && camera.radius < 18);

  scene.dispose();
  engine.dispose();
});

test('CameraTransition bypasses interpolation for reduced motion or immersive XR', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new ArcRotateCamera('cam', 1, 0.7, 15, new Vector3(4, 1, 5), scene);
  const transition = new CameraTransition();
  const from: OrbitPose = { alpha: 0, beta: 0.2, radius: 10, target: [0, 0, 0] };
  const to: OrbitPose = { alpha: 1, beta: 0.7, radius: 15, target: [4, 1, 5] };

  assert.equal(transition.start(camera, from, to, 1, { reducedMotion: true }), false);
  assert.equal(transition.active, false);
  near(camera.alpha, 1);

  assert.equal(
    transition.start(camera, from, to, 1, { reducedMotion: false, immersive: true }),
    false,
  );
  assert.equal(transition.active, false);
  near(camera.alpha, 1);

  scene.dispose();
  engine.dispose();
});
