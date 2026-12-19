import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Window } from 'happy-dom';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { Effect } from '@babylonjs/core/Materials/effect';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { validateProject } from '../src/model/validate';
import {
  applyOrbitPose,
  CameraTransition,
  captureOrbitPose,
  easeInOutCubic,
  easeOutCubic,
  easeOutQuart,
  interpolateOrbitPose,
  OVERVIEW_FOV,
  planOverheadPose,
  posesClose,
  shortestAngleDelta,
  SLOW_PREPARE_OVERLAY_MS,
  walkPoseAsOrbit,
  type OrbitPose,
} from '../src/scene/cameraTransition';

const near = (a: number, b: number, eps = 1e-6) =>
  assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('easeOutCubic, easeOutQuart and easeInOutCubic ease cleanly and clamp bounds', () => {
  near(easeOutCubic(-1), 0);
  near(easeOutCubic(0), 0);
  assert.ok(easeOutCubic(0.5) > 0.5);
  near(easeOutCubic(0.5), 0.875);
  near(easeOutCubic(1), 1);
  near(easeOutCubic(2), 1);

  near(easeOutQuart(-1), 0);
  near(easeOutQuart(0), 0);
  near(easeOutQuart(0.5), 0.9375);
  near(easeOutQuart(1), 1);
  near(easeOutQuart(2), 1);
  assert.equal(SLOW_PREPARE_OVERLAY_MS, 1200);

  near(easeInOutCubic(-1), 0);
  near(easeInOutCubic(0), 0);
  near(easeInOutCubic(0.5), 0.5);
  assert.ok(easeInOutCubic(0.25) < 0.25);
  assert.ok(easeInOutCubic(0.75) > 0.75);
  near(easeInOutCubic(1), 1);
  near(easeInOutCubic(2), 1);
});

test('shortestAngleDelta wraps across the +/-pi seam', () => {
  near(shortestAngleDelta(Math.PI * 0.9, -Math.PI * 0.9), Math.PI * 0.2);
  near(shortestAngleDelta(-Math.PI * 0.9, Math.PI * 0.9), -Math.PI * 0.2);
});

test('interpolateOrbitPose blends angle, target, fov and orthographic zoom smoothly', () => {
  const from: OrbitPose = {
    alpha: Math.PI * 0.95,
    beta: 0.2,
    radius: 10,
    target: [0, 0, 0],
    orthoHalfHeight: 8,
    fov: 0.66,
  };
  const to: OrbitPose = {
    alpha: -Math.PI * 0.95,
    beta: 0.8,
    radius: 20,
    target: [4, 2, -6],
    orthoHalfHeight: 12,
    fov: 1.06,
  };
  const mid = interpolateOrbitPose(from, to, 0.5);
  near(Math.abs(mid.alpha), Math.PI);
  near(mid.beta, 0.5);
  near(mid.radius, 15);
  near(mid.target[0], 2);
  near(mid.target[1], 1);
  near(mid.target[2], -3);
  near(mid.orthoHalfHeight!, 10);
  near(mid.fov!, 0.86);
});

test('posesClose distinguishes close and distinct poses including ortho bounds and fov', () => {
  const base: OrbitPose = { alpha: 1, beta: 0.6, radius: 12, target: [2, 1, 3], fov: 0.66 };
  assert.equal(posesClose(base, { ...base, alpha: 1 + 1e-5 }), true);
  assert.equal(posesClose(base, { ...base, radius: 12.1 }), false);
  assert.equal(posesClose(base, { ...base, orthoHalfHeight: 6 }), false);
  assert.equal(posesClose(base, { ...base, fov: 0.9 }), false);
});

test('planOverheadPose matches the vertical span of the orthographic plan view', () => {
  const pose = planOverheadPose([3, 0, 5], 6, OVERVIEW_FOV);
  near(pose.alpha, Math.PI / 2);
  assert.ok(pose.beta > 0 && pose.beta < 0.05);
  near(pose.radius * Math.tan(OVERVIEW_FOV / 2), 6, 1e-5);
  assert.deepEqual(pose.target, [3, 0, 5]);
});

test('walkPoseAsOrbit positions ArcRotateCamera at the walk eye looking along forward', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const pose = walkPoseAsOrbit([2, 1.65, 4], [0, 0, -1], 1.1, 1.5);
  const camera = new ArcRotateCamera(
    'walk-orbit',
    pose.alpha,
    pose.beta,
    pose.radius,
    new Vector3(...pose.target),
    scene,
  );
  camera.computeWorldMatrix();
  near(camera.position.x, 2, 1e-4);
  near(camera.position.y, 1.65, 1e-4);
  near(camera.position.z, 4, 1e-4);
  const fwd = camera.getDirection(Vector3.Forward(true));
  near(fwd.x, 0, 1e-4);
  near(fwd.y, 0, 1e-4);
  near(fwd.z, -1, 1e-4);
  scene.dispose();
  engine.dispose();
});

test('CameraTransition glides orbit camera, fires callbacks and respects silent cancel', () => {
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

  let completed = 0;
  let cancelled = 0;
  assert.equal(
    transition.start(camera, from, to, 1.5, {
      duration: 200,
      now: 1000,
      reducedMotion: false,
      onComplete: () => completed++,
      onCancel: () => cancelled++,
    }),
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
  assert.equal(completed, 1);
  assert.equal(cancelled, 0);
  const captured = captureOrbitPose(camera);
  near(captured.alpha, Math.PI / 2);
  near(captured.radius, 18);
  near(captured.target[2], -2);
  near(captured.orthoHalfHeight!, 6);

  // Start again and snap with finish().
  transition.start(camera, from, to, 2, {
    duration: 200,
    now: 2000,
    reducedMotion: false,
    onComplete: () => completed++,
  });
  assert.equal(transition.finish(camera, 2), true);
  assert.equal(transition.active, false);
  assert.equal(completed, 2);
  near(camera.radius, 18);
  near(camera.orthoRight!, 12);

  // Cancel invokes onCancel unless suppressed.
  transition.start(camera, from, to, 1, {
    duration: 200,
    now: 3000,
    reducedMotion: false,
    onCancel: () => cancelled++,
  });
  transition.step(camera, 1, 3100);
  transition.cancel();
  assert.equal(transition.active, false);
  assert.equal(cancelled, 1);
  assert.ok(camera.radius > 10 && camera.radius < 18);

  transition.start(camera, from, to, 1, {
    duration: 200,
    now: 4000,
    reducedMotion: false,
    onCancel: () => cancelled++,
  });
  transition.cancel(false);
  assert.equal(transition.active, false);
  assert.equal(cancelled, 1);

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

  let completed = 0;
  assert.equal(
    transition.start(camera, from, to, 1, {
      reducedMotion: true,
      onComplete: () => completed++,
    }),
    false,
  );
  assert.equal(transition.active, false);
  assert.equal(completed, 1);
  near(camera.alpha, 1);

  assert.equal(
    transition.start(camera, from, to, 1, {
      reducedMotion: false,
      immersive: true,
      onComplete: () => completed++,
    }),
    false,
  );
  assert.equal(transition.active, false);
  assert.equal(completed, 2);
  near(camera.alpha, 1);

  scene.dispose();
  engine.dispose();
});

test('applyOrbitPose leaves camera._cache dirty for TAA motion detection and resets view history', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new ArcRotateCamera('cam', 0.4, 0.7, 14, new Vector3(1, 0, 2), scene);
  camera.update();
  camera.update();
  assert.equal(camera.hasMoved, false);

  const history = camera as unknown as { _viewHistoryResetId: number };
  const initialResetId = history._viewHistoryResetId;

  applyOrbitPose(
    camera,
    { alpha: 1.1, beta: 0.6, radius: 16, target: [3, 0, 4], fov: OVERVIEW_FOV },
    1.5,
  );
  assert.ok(
    history._viewHistoryResetId > initialResetId,
    'applyOrbitPose resets view history so stale TAA frames never smear',
  );

  // Babylon clears _hasMoved then calls getViewMatrix(); because _cache stayed dirty, hasMoved becomes true.
  camera.update();
  assert.equal(
    camera.hasMoved,
    true,
    'leaving _cache dirty lets camera.update() flag movement so TAA skips accumulation',
  );

  scene.dispose();
  engine.dispose();
});

test('HouseViewer animates overview, plan and walk switches without flashing the cold-view loader immediately', async (t) => {
  const window = new Window({ url: 'http://localhost' });
  const globals = {
    window,
    document: window.document,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    requestAnimationFrame: (callback: FrameRequestCallback) =>
      setTimeout(() => callback(performance.now()), 0),
  };
  const previous = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
  );
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const persistent = Effect.PersistentMode;
  Effect.PersistentMode = true;
  const engine = new NullEngine();
  const rawCreate = engine.createRawTexture.bind(engine);
  t.mock.method(engine, 'createRawTexture', (...args: Parameters<typeof rawCreate>) => {
    const texture = rawCreate(...args);
    texture.isReady = true;
    return texture;
  });
  const context = new Proxy(
    {},
    { get: (_target, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => {}) },
  );
  t.mock.method(engine, 'createCanvas', (width: number, height: number) => ({
    width,
    height,
    getContext: () => context,
  }));
  let loop!: () => void;
  t.mock.method(engine, 'runRenderLoop', (callback: () => void) => {
    loop = callback;
  });
  const { HouseViewer } = await import('../src/scene/viewer');
  const canvas = window.document.createElement('canvas');
  window.document.body.append(canvas);
  const viewer = new HouseViewer(canvas as unknown as HTMLCanvasElement, engine);
  t.after(() => {
    viewer.dispose();
    window.close();
    Effect.PersistentMode = persistent;
    for (const name of Object.keys(globals)) {
      const descriptor = previous[name];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  const project = validateProject(
    JSON.parse(
      await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
    ),
  );
  const overlayEvents: Array<{ active: boolean; first: boolean }> = [];
  let settledEvents = 0;
  viewer.onPreparing = (active, first) => overlayEvents.push({ active, first });
  viewer.onViewSettled = () => {
    settledEvents += 1;
  };
  viewer.load(project);
  loop();
  await viewer.whenReady();
  // First rendered frame unlocks animated transitions.
  viewer.requestRender();
  loop();
  overlayEvents.length = 0;
  settledEvents = 0;

  // A held Plan frame gets a destination cue before the full overlay is needed.
  assert.equal(viewer.setMode('plan'), true);
  assert.ok(document.querySelector('.held-frame'), 'cold switch holds the current picture');
  const cues: Array<string | undefined> = [];
  viewer.onPreparationCue = (mode) => cues.push(mode);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  loop();
  t.mock.timers.tick(249);
  assert.deepEqual(cues, []);
  t.mock.timers.tick(1);
  assert.deepEqual(cues, ['plan']);
  t.mock.timers.tick(550);
  assert.deepEqual(cues, ['plan']);
  t.mock.timers.reset();
  await viewer.whenReady();
  assert.deepEqual(cues, ['plan', undefined]);
  assert.equal(
    overlayEvents.some((event) => event.active && !event.first),
    false,
    'fast shader warm-up must not flash the loading overlay',
  );
  assert.equal(
    document.querySelectorAll('.held-frame').length,
    0,
    'warm-up drops the held picture immediately without fading it over the moving camera',
  );
  const internals = viewer as unknown as {
    cameraTransition: CameraTransition;
    orbit: ArcRotateCamera;
    walk: Camera;
  };
  assert.equal(
    internals.cameraTransition.active,
    true,
    'plan switch runs perspective glide on frame 0',
  );
  assert.equal(viewer.scene.activeCamera?.mode, Camera.PERSPECTIVE_CAMERA);
  internals.cameraTransition.finish(internals.orbit, 1);
  assert.equal(viewer.scene.activeCamera?.mode, Camera.ORTHOGRAPHIC_CAMERA);
  assert.ok(settledEvents >= 1, 'plan arrival notifies settled listeners');

  // Plan -> walk: clean eye-level crossfade with walk camera active immediately (no roof plunge).
  cues.length = 0;
  const beforeWalkSettled = settledEvents;
  assert.equal(viewer.setMode('walk'), true);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  loop();
  t.mock.timers.tick(1199);
  assert.deepEqual(cues, ['walk']);
  assert.ok(!overlayEvents.some((event) => event.active));
  t.mock.timers.tick(1);
  assert.deepEqual(cues, ['walk', undefined]);
  assert.equal(overlayEvents.at(-1)?.active, true);
  t.mock.timers.reset();
  await viewer.whenReady();
  assert.equal(
    internals.cameraTransition.active,
    false,
    'walk entry avoids diving orbit camera through ceilings or walls',
  );
  assert.equal(viewer.scene.activeCamera, internals.walk);
  assert.equal(viewer.viewSettled, false, 'viewSettled stays false during walk crossfade');
  assert.ok(document.querySelector('.held-frame.held-frame-fading'));
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.equal(viewer.viewSettled, true, 'viewSettled becomes true once walk crossfade completes');
  assert.equal(document.querySelectorAll('.held-frame').length, 0);
  assert.ok(settledEvents > beforeWalkSettled, 'walk crossfade completion fires onViewSettled');

  // Walk -> overview: calm orbit glide out.
  const beforeOverviewSettled = settledEvents;
  assert.equal(viewer.setMode('overview'), true);
  assert.equal(
    internals.cameraTransition.active,
    true,
    'walk -> overview starts immediately since warm',
  );
  internals.cameraTransition.finish(internals.orbit, 1);
  assert.equal(viewer.mode, 'overview');
  assert.equal(viewer.viewSettled, true);
  assert.ok(settledEvents > beforeOverviewSettled, 'walk -> overview arrival fires onViewSettled');

  // Plan -> plan keeps orthographic mode without a perspective tilt wobble.
  assert.equal(viewer.setMode('plan'), true);
  internals.cameraTransition.finish(internals.orbit, 1);
  assert.equal(viewer.scene.activeCamera?.mode, Camera.ORTHOGRAPHIC_CAMERA);
  assert.equal(viewer.setMode('plan'), true);
  assert.equal(viewer.scene.activeCamera?.mode, Camera.ORTHOGRAPHIC_CAMERA);
  assert.equal(internals.cameraTransition.active, false);

  // Overview -> Maison fermée -> Maison ouverte preserves viewing angle without 180-deg flip or crossfade ghosting.
  assert.equal(viewer.setMode('overview'), true);
  internals.cameraTransition.finish(internals.orbit, 1);
  const userAlpha = Math.PI * 0.15;
  const userBeta = 0.82;
  internals.orbit.alpha = userAlpha;
  internals.orbit.beta = userBeta;
  assert.equal(viewer.setExteriorView(true), true);
  loop();
  await viewer.whenReady();
  assert.equal(
    document.querySelectorAll('.held-frame').length,
    0,
    'exterior toggle drops held-frame immediately without double-exposure blur',
  );
  internals.cameraTransition.finish(internals.orbit, 1);
  near(internals.orbit.alpha, userAlpha, 1e-4);
  near(internals.orbit.beta, userBeta, 1e-4);
  assert.ok(
    viewer.exterior?.roofMeshes.every((mesh) => mesh.isEnabled()),
    'roof meshes are shown in Maison fermée',
  );

  assert.equal(viewer.setExteriorView(false), true);
  loop();
  await viewer.whenReady();
  assert.equal(document.querySelectorAll('.held-frame').length, 0);
  internals.cameraTransition.finish(internals.orbit, 1);
  near(internals.orbit.alpha, userAlpha, 1e-4);
  near(internals.orbit.beta, userBeta, 1e-4);
  assert.ok(
    viewer.exterior?.roofMeshes.every((mesh) => !mesh.isEnabled()),
    'roof meshes hide again when returning to open Vue 3D',
  );
});
