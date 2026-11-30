import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { HouseViewer } from '../src/scene/viewer';
import type { Level, Point2 } from '../src/model/types';
import { setPlanView } from '../src/scene/coordinates';

const level = (outline: Point2[]): Level => ({
  id: 'level',
  name: 'Plan',
  elevation: 0,
  ceilingHeight: 2.5,
  outline,
  walls: [],
  rooms: [],
  lights: [],
  spawn: { position: [1, 1], yaw: 0 },
});

function fixture(outline: Point2[]) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new ArcRotateCamera('plan', Math.PI / 2, 0.001, 20, Vector3.Zero(), scene);
  const viewer = Object.assign(Object.create(HouseViewer.prototype), {
    engine,
    scene,
    orbit: camera,
    currentMode: 'plan',
    planZoom: 1,
    level: level(outline),
    canvas: { clientWidth: 800, clientHeight: 600 },
  }) as HouseViewer;
  const inner = viewer as unknown as {
    level: Level;
    planZoom: number;
    zoomPlan(f: number): void;
    framePlan(): void;
  };
  setPlanView(camera, inner.level);
  inner.zoomPlan(1);
  return { engine, camera, viewer, inner };
}

const ground: Point2[] = [
  [0, 0],
  [12, 0],
  [12, 8],
  [0, 8],
];
const room: Point2[] = [
  [3, 2],
  [7.2, 2],
  [7.2, 5.2],
  [3, 5.2],
];

test('a plan edit keeps the framing the visitor chose, even when the outline changes', () => {
  const { engine, camera, viewer, inner } = fixture(ground);
  inner.zoomPlan(0.5);
  camera.setTarget(new Vector3(4, 0, 3), false, true, true);
  const kept = viewer.planView()!;
  const span = camera.orthoTop! - camera.orthoBottom!;

  // What a reload does: a new outline, the plan framed again around it.
  inner.level = level(room);
  setPlanView(camera, inner.level);
  inner.planZoom = 1;
  inner.zoomPlan(1);
  assert.notEqual(camera.orthoTop! - camera.orthoBottom!, span);

  viewer.restorePlanView(kept);
  assert.deepEqual(camera.target.asArray(), [4, 0, 3]);
  assert.ok(Math.abs(camera.orthoTop! - camera.orthoBottom! - span) < 1e-9);
  // The next wheel step zooms from the kept framing, without a jump.
  inner.zoomPlan(1);
  assert.ok(Math.abs(camera.orthoTop! - camera.orthoBottom! - span) < 1e-9);
  engine.dispose();
});

test('there is no plan framing to keep outside Plan', () => {
  const { engine, viewer } = fixture(ground);
  (viewer as unknown as { currentMode: string }).currentMode = 'overview';
  assert.equal(viewer.planView(), undefined);
  engine.dispose();
});

test('opening an edit bar reframes the default plan view into the free area, once', () => {
  const { engine, camera, viewer, inner } = fixture(ground);
  inner.framePlan();
  const centred = camera.target.clone();
  viewer.setPlanReserve({ top: 200, right: 360 });
  // Room on the left and below the band: the outline centre moves right and up on screen,
  // so the target moves the other way, left (−x) and down the plan (+z).
  assert.ok(camera.target.x > centred.x, 'the level slides left of the panel column');
  assert.ok(camera.target.z < centred.z, 'the level slides below the hint band');
  const framed = { target: camera.target.clone(), span: camera.orthoTop! - camera.orthoBottom! };
  // The same reservation again (a panel opening, a selection) changes nothing.
  viewer.setPlanReserve({ top: 200, right: 360 });
  assert.ok(camera.target.equals(framed.target));
  viewer.setPlanReserve(undefined);
  assert.ok(camera.target.equalsWithEpsilon(centred, 1e-9), 'closing the bar centres it again');
  // « Recentrer » (`reset`) while editing uses the free area too.
  viewer.setPlanReserve({ top: 200, right: 360 });
  camera.setTarget(new Vector3(0, 0, 0), false, true, true);
  inner.framePlan();
  assert.ok(camera.target.equalsWithEpsilon(framed.target, 1e-9));
  assert.ok(Math.abs(camera.orthoTop! - camera.orthoBottom! - framed.span) < 1e-9);
  engine.dispose();
});

test('a zoomed or panned plan view stays where the visitor left it when a bar opens or closes', () => {
  const { engine, camera, viewer, inner } = fixture(ground);
  inner.framePlan();
  inner.zoomPlan(0.5);
  const zoomed = { target: camera.target.clone(), top: camera.orthoTop! };
  viewer.setPlanReserve({ top: 200, right: 360 });
  assert.ok(camera.target.equals(zoomed.target));
  assert.ok(Math.abs(camera.orthoTop! - zoomed.top) < 1e-9);
  viewer.setPlanReserve(undefined);
  inner.framePlan();
  camera.setTarget(new Vector3(2, 0, 1), false, true, true);
  const panned = { top: camera.orthoTop! };
  viewer.setPlanReserve({ top: 200, right: 360 });
  assert.deepEqual(camera.target.asArray(), [2, 0, 1]);
  assert.ok(Math.abs(camera.orthoTop! - panned.top) < 1e-9);
  engine.dispose();
});
