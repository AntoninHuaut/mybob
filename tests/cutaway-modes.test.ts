import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Window } from 'happy-dom';
import { FurnitureLayer } from '../src/furniture/layer';
import { createFurniture } from '../src/furniture/model';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { LightSwitches } from '../src/model/lightSwitches';
import type { Level } from '../src/model/types';
import { buildHouse } from '../src/scene/buildHouse';
import { createMaterials, type Materials } from '../src/scene/materials';
import { buildPlanOpenings } from '../src/scene/planOpenings';
import { buildWallCutaway } from '../src/scene/wallCutaway';
import { HouseViewer } from '../src/scene/viewer';
import { HeldKeys, WalkAim, WalkRest } from '../src/scene/frameMotion';
import { SceneLighting } from '../src/scene/sceneLighting';

const level: Level = {
  id: 'level',
  name: 'Test',
  elevation: 2.8,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ],
  rooms: [],
  lights: [],
  spawn: { position: [1, 1], yaw: 0 },
  walls: [
    {
      id: 'north',
      start: [0, 0],
      end: [4, 0],
      thickness: 0.3,
      exterior: true,
      openings: [{ id: 'bay', kind: 'sliding', offset: 1, width: 2, height: 2.15 }],
    },
    { id: 'east', start: [4, 0], end: [4, 4], thickness: 0.3, exterior: true },
    { id: 'south', start: [4, 4], end: [0, 4], thickness: 0.3, exterior: true },
    { id: 'west', start: [0, 4], end: [0, 0], thickness: 0.3, exterior: true },
    { id: 'partition', start: [2, 1], end: [2, 3], thickness: 0.1 },
  ],
};

function fixture() {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const material = new StandardMaterial('shared-plaster', scene);
  const materials = Object.fromEntries(
    ['plaster', 'wood', 'concrete', 'frame', 'glass', 'metal', 'slab', 'glow', 'selection'].map(
      (key) => [key, material],
    ),
  ) as unknown as Materials;
  const house = buildHouse(level, scene, materials);
  const facade = MeshBuilder.CreateBox('facade', { width: 4, height: 2.5, depth: 0.02 }, scene);
  facade.material = material;
  facade.metadata = { kind: 'exterior', exteriorKind: 'facade', wallId: 'north' };
  const furniture = MeshBuilder.CreateBox('furniture', { height: 2 }, scene);
  furniture.material = material;
  const floor = scene.getMeshByName('finished-floor')!;
  const markers = buildPlanOpenings(scene, level),
    cutaway = buildWallCutaway(scene, level);
  const orbit = new ArcRotateCamera('orbit', 0, 0.7, 8, Vector3.Zero(), scene);
  orbit.position.set(2, 8, -5);
  const viewer = Object.assign(Object.create(HouseViewer.prototype), {
    scene,
    level,
    orbit,
    currentMode: 'overview',
    currentExteriorView: false,
    sectionHeight: undefined,
    planOpenings: markers,
    wallCutaway: cutaway,
  }) as HouseViewer;
  return { engine, scene, material, markers, cutaway, viewer, floor, furniture, facade, house };
}

test('automatic display lowers only near exterior walls and preserves shared floor/furniture materials', () => {
  const { engine, scene, material, markers, cutaway, viewer, floor, furniture, facade } = fixture();
  viewer.setSectionHeight(undefined);
  const north = scene.getMeshByName('wall:north:0')!,
    south = scene.getMeshByName('wall:south:0')!,
    partition = scene.getMeshByName('wall:partition:0')!;
  assert.notEqual(north.material, material, 'auto is the default display');
  assert.equal(south.material, material);
  assert.equal(partition.material, material);
  assert.equal(facade.material, north.material, 'exterior render follows the same cut');
  assert.equal(floor.material, material);
  assert.equal(furniture.material, material);
  assert.ok(material.clipPlane == null);
  assert.equal(scene.clipPlane, null, 'automatic mode never globally clips furniture');
  assert.ok(Math.abs(north.material!.clipPlane!.d + 3.65) < 1e-8);
  assert.ok(north.material!.clipPlane!.dotCoordinate(new Vector3(0, 3.6, 0)) < 0);
  assert.ok(north.material!.clipPlane!.dotCoordinate(new Vector3(0, 3.7, 0)) > 0);
  const jamb = scene.meshes.find((mesh) => mesh.name.startsWith('trim:wall:north:'))!;
  assert.notEqual(jamb.material, material, 'joinery follows the cut');
  assert.ok(
    jamb.material!.clipPlane!.d > north.material!.clipPlane!.d,
    'joinery stops under the cut face instead of poking through it',
  );
  assert.ok(
    markers.wallCaps.find((mesh) => mesh.name === 'plan-wall-cap-full:north')!.isEnabled(),
    'the cut face stays continuous over the bay',
  );
  assert.equal(north.checkCollisions, true);
  assert.equal(north.visibility, 1);
  assert.equal(north.isPickable, false);
  assert.ok(markers.wallCaps.some((mesh) => mesh.isEnabled()));
  assert.ok(
    markers.wallCaps
      .filter((mesh) => mesh.isEnabled())
      .every((mesh) => mesh.metadata.wallId === 'north'),
  );
  assert.ok(markers.meshes.every((mesh) => !mesh.isEnabled()));
  const count = scene.materials.length;
  for (let frame = 0; frame < 100; frame++) cutaway.apply('auto', [2, -5]);
  assert.equal(scene.materials.length, count, 'materials are cached, never cloned every frame');
  cutaway.dispose();
  markers.dispose();
  scene.dispose();
  engine.dispose();
});

test('full, low and automatic modes restore originals and adapt to orbit direction', () => {
  const { engine, scene, material, cutaway, markers, viewer } = fixture();
  const north = scene.getMeshByName('wall:north:0')!,
    south = scene.getMeshByName('wall:south:0')!,
    partition = scene.getMeshByName('wall:partition:0')!;
  viewer.setWallDisplay('low');
  assert.notEqual(north.material, material);
  assert.notEqual(south.material, material);
  assert.notEqual(partition.material, material);
  assert.ok(
    markers.wallCaps.some((mesh) => mesh.isEnabled() && mesh.metadata.wallId === 'partition'),
  );
  viewer.setWallDisplay('full');
  for (const mesh of [north, south, partition]) {
    assert.equal(mesh.material, material);
    assert.equal(mesh.isPickable, true);
  }
  assert.ok(markers.wallCaps.every((mesh) => !mesh.isEnabled()));
  viewer.orbit.position.set(2, 8, 9);
  viewer.setCutaway(true);
  assert.equal(north.material, material);
  assert.notEqual(south.material, material);
  assert.equal(partition.material, material);
  viewer.setCutaway(false);
  assert.equal(south.material, material);
  cutaway.dispose();
  markers.dispose();
  scene.dispose();
  engine.dispose();
});

test('plan, first person, exterior and explicit height cuts take priority over automatic wall display', () => {
  const { engine, scene, material, cutaway, markers, viewer } = fixture();
  const north = scene.getMeshByName('wall:north:0')!;
  const jamb = scene.meshes.find((mesh) => mesh.name.startsWith('trim:wall:north:'))!;
  viewer.setWallDisplay('auto');
  const clone = north.material;
  assert.notEqual(clone, material);
  Object.assign(viewer, { currentMode: 'plan' });
  viewer.setSectionHeight(undefined);
  assert.ok(Math.abs(scene.clipPlane!.d + 4) < 1e-8);
  // A cut wall keeps its clone, cut exactly at the section: no material swap on each switch.
  assert.ok(north.material === clone, 'the cut wall swapped back to its original');
  for (const mesh of [north, jamb]) {
    assert.ok(Math.abs(mesh.material!.clipPlane!.d - scene.clipPlane!.d) < 1e-12);
    assert.deepEqual(mesh.material!.clipPlane!.normal.asArray(), scene.clipPlane!.normal.asArray());
  }
  assert.equal(north.isPickable, true);
  assert.ok(markers.meshes.every((mesh) => mesh.isEnabled()));
  Object.assign(viewer, { currentMode: 'walk' });
  viewer.setSectionHeight(undefined);
  assert.equal(scene.clipPlane, null);
  assert.equal(north.material, material);
  assert.equal(north.isPickable, true);
  assert.ok(markers.wallCaps.every((mesh) => !mesh.isEnabled()));
  Object.assign(viewer, { currentMode: 'overview' });
  Object.assign(viewer, { currentExteriorView: true });
  viewer.setSectionHeight(undefined);
  assert.equal(north.material, material);
  assert.equal(scene.clipPlane, null);
  Object.assign(viewer, { currentExteriorView: false });
  viewer.setSectionHeight(0.8);
  assert.ok(Math.abs(scene.clipPlane!.d + 3.6) < 1e-8);
  assert.ok(
    Math.abs((north.material!.clipPlane ?? scene.clipPlane)!.d - scene.clipPlane!.d) < 1e-12,
    'explicit global cut takes priority',
  );
  assert.ok(
    markers.wallCaps.some((mesh) => mesh.isEnabled() && mesh.metadata.wallId === 'partition'),
  );
  viewer.setSectionHeight(undefined);
  assert.notEqual(north.material, material);
  cutaway.dispose();
  markers.dispose();
  scene.dispose();
  engine.dispose();
});

test('the viewer suppresses sun shadows in the plan and behind lowered walls only', () => {
  const { engine, scene, viewer, cutaway, markers } = fixture();
  const sky = new HemisphericLight('sky', Vector3.Up(), scene);
  const sun = new DirectionalLight('sun', new Vector3(0.5, -1, -0.45), scene);
  const lamp = { id: 'lamp', position: new Vector3(2, 2.5, 2), intensity: 1, setGlow() {} };
  const plaster = { needDepthPrePass: false };
  const ceiling = MeshBuilder.CreateBox('ceiling', {}, scene);
  Object.assign(viewer, {
    lighting: new SceneLighting(scene, sky, sun),
    ambienceChoice: 'day',
    lightSwitches: new LightSwitches(),
    wallLamps: [],
    materials: { plaster },
    house: { ceiling, fixtures: [], doors: [], roomLights: [lamp], highlights: new Map() },
  });
  const update = () => (viewer as unknown as { updateLighting(): void }).updateLighting();
  viewer.setWallDisplay('full');
  update();
  assert.equal(scene.shadowsEnabled, true);
  assert.equal(sun.intensity, 1.35, 'the viewer drives its lighting with the current mode');
  Object.assign(viewer, { currentMode: 'walk' });
  update();
  assert.equal(plaster.needDepthPrePass, true, 'in a room, walls hide walls');
  Object.assign(viewer, { currentMode: 'plan' });
  update();
  assert.equal(plaster.needDepthPrePass, false);
  assert.equal(scene.shadowsEnabled, false);
  viewer.setLights(true);
  assert.equal(lamp.intensity, 0, 'plan keeps point-light hotspots dark');
  Object.assign(viewer, { currentMode: 'overview' });
  update();
  assert.ok(lamp.intensity > 0);
  assert.equal(scene.shadowsEnabled, true);
  viewer.setWallDisplay('auto');
  assert.equal(
    scene.shadowsEnabled,
    false,
    'lowered-wall editing remains readable without shadow artifacts',
  );
  viewer.setSectionHeight(1.2);
  assert.equal(scene.shadowsEnabled, true, 'an explicit cut shows real shadows');
  viewer.setSectionHeight(undefined);
  Object.assign(viewer, { currentExteriorView: true });
  viewer.setWallDisplay('auto');
  assert.equal(scene.shadowsEnabled, true, 'complete exterior restores real shadows');
  cutaway.dispose();
  markers.dispose();
  scene.dispose();
  engine.dispose();
});

test('a short return of a recessed entrance lowers with the facade it extends', () => {
  const recessed: Level = {
    id: 'level',
    name: 'Test',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: [
      [0, 0],
      [8, 0],
      [8, 6],
      [5, 6],
      [5, 5.6],
      [3, 5.6],
      [3, 6],
      [0, 6],
    ],
    rooms: [],
    lights: [],
    spawn: { position: [1, 1], yaw: 0 },
    walls: [
      { id: 'sud-ouest', start: [0, 5.83], end: [3, 5.83], thickness: 0.34, exterior: true },
      { id: 'sud-est', start: [5, 5.83], end: [8, 5.83], thickness: 0.34, exterior: true },
      { id: 'retour-g', start: [3, 5.77], end: [3, 6], thickness: 0.34, exterior: true },
      { id: 'retour-d', start: [5, 5.77], end: [5, 6], thickness: 0.34, exterior: true },
      { id: 'fond', start: [3, 5.77], end: [5, 5.77], thickness: 0.34, exterior: true },
      { id: 'nord', start: [0, 0.17], end: [8, 0.17], thickness: 0.34, exterior: true },
      { id: 'ouest', start: [0.17, 0], end: [0.17, 6], thickness: 0.34, exterior: true },
      { id: 'est', start: [7.83, 0], end: [7.83, 6], thickness: 0.34, exterior: true },
    ],
  };
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const material = new StandardMaterial('shared-plaster', scene);
  const materials = Object.fromEntries(
    ['plaster', 'wood', 'concrete', 'frame', 'glass', 'metal', 'slab', 'glow', 'selection'].map(
      (key) => [key, material],
    ),
  ) as unknown as Materials;
  buildHouse(recessed, scene, materials);
  const cutaway = buildWallCutaway(scene, recessed);
  // Seen from the front-left, the west return is edge-on: it must still lower.
  const side = cutaway.apply('auto', [-4, 14]);
  assert.ok(side.has('retour-g'), 'the edge-on return lowers with its facade');
  assert.ok(side.has('retour-d'));
  assert.ok(side.has('sud-ouest') && side.has('sud-est') && side.has('fond'));
  assert.ok(!side.has('nord'), 'the back wall stays up');
  // Seen from the front, the long side walls frame the view and stay up.
  const front = cutaway.apply('auto', [4, 14]);
  assert.ok(front.has('retour-g') && front.has('retour-d'));
  assert.ok(!front.has('ouest') && !front.has('est'), 'long side walls keep their height');
  // Camera low in front of the house, west of the recess: no facade the west return joins
  // is lowered, so the return stays up with them instead of leaving a hole in the wall run.
  const inside = cutaway.apply('auto', [2, 5.7]);
  assert.ok(!inside.has('sud-ouest') && !inside.has('fond'));
  assert.ok(!inside.has('retour-g'), 'a return never drops alone');
  cutaway.dispose();
  scene.dispose();
  engine.dispose();
});

test('settle frames skip cutaway application and movement applies it on that frame', (t) => {
  const { engine, scene, viewer, cutaway } = fixture();
  const scheduler = { cameraMoved: false, request() {} };
  Object.assign(viewer, {
    engine,
    renderScheduler: scheduler,
    house: { doors: [] },
    paused: true,
    walk: new UniversalCamera('walk', new Vector3(1, 4.45, 1), scene),
    bendAt: () => 0,
    furnitureRevision: 0,
    aim: new WalkAim(),
    walkRest: new WalkRest(),
  });
  const apply = t.mock.method(cutaway, 'apply');
  const hold = t.mock.method(cutaway, 'holdForSection');
  const draw = () => (viewer as unknown as { beforeFrame(): void }).beforeFrame();
  draw();
  draw();
  assert.equal(apply.mock.callCount(), 0);
  scheduler.cameraMoved = true;
  draw();
  assert.equal(apply.mock.callCount(), 1);
  scheduler.cameraMoved = false;
  draw();
  assert.equal(apply.mock.callCount(), 1);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: new Window().document,
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  Object.assign(viewer, {
    canvas: {},
    dimensions: [],
    eyeHeight: 1.65,
    ...Object.fromEntries(
      [
        'cancelOrbitTour',
        'clearKeys',
        'cancelCaptureRetry',
        'updateRoofVisibility',
        'setGoToMode',
        'setMeasureMode',
        'setOrthoSize',
        'fitOverview',
        'updateLighting',
        'updateInteriorAmbience',
        'updateOrbitBloom',
      ].map((name) => [name, () => {}]),
    ),
  });
  t.mock.method(viewer.orbit, 'attachControl', () => {});
  t.mock.method(viewer.walk, 'attachControl', () => {});
  assert.equal(viewer.setMode('plan'), true);
  assert.equal(apply.mock.callCount(), 1);
  assert.equal(hold.mock.callCount(), 1, 'mode change cuts the walls at the section immediately');
  scheduler.cameraMoved = true;
  draw();
  scheduler.cameraMoved = false;
  draw();
  draw();
  assert.equal(apply.mock.callCount(), 1, 'Plan frames never reapply cutaways');
  assert.equal(hold.mock.callCount(), 1);
  assert.equal(viewer.setMode('overview'), true);
  assert.equal(apply.mock.callCount(), 2, 'returning to overview restores cutaways immediately');
  draw();
  assert.equal(apply.mock.callCount(), 2);
  Object.assign(viewer, {
    level: {
      ...level,
      rooms: [
        {
          id: 'test-room',
          name: 'Test room',
          kind: 'living',
          polygon: level.outline,
          label: [1, 1],
          viewpoint: [1, 1],
        },
      ],
    },
  });
  assert.equal(viewer.setMode('walk', false, [1, 1]), true);
  assert.equal(apply.mock.callCount(), 3, 'entering walk restores full walls immediately');
  const ray = t.mock.method(scene, 'pickWithRay');
  draw();
  assert.equal(ray.mock.callCount(), 1, 'mode entry invalidates the walk aim with a still camera');
  draw();
  draw();
  assert.equal(ray.mock.callCount(), 1);
  assert.equal(apply.mock.callCount(), 3, 'stationary walk frames do not apply cutaways');
  scene.dispose();
  engine.dispose();
});

test('walk aim reuses still hits and furniture changes refresh aim and shadow casters', (t) => {
  const { engine, scene, viewer, house } = fixture();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: new Window().document,
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const scheduler = { cameraMoved: true, request() {} };
  const map = { renderList: [] as import('@babylonjs/core/Meshes/abstractMesh').AbstractMesh[] };
  let invalidations = 0;
  Object.assign(viewer, {
    engine,
    renderScheduler: scheduler,
    house: { doors: [], roomLights: [] },
    wallLamps: [],
    paused: true,
    currentMode: 'walk',
    canvas: {},
    keys: new HeldKeys(),
    aim: new WalkAim(),
    walkRest: new WalkRest(),
    planUpDegrees: () => 0,
    walk: new UniversalCamera('walk', new Vector3(1, 4.45, 1), scene),
    bendAt: () => 0,
    shadow: { getShadowMap: () => map },
    shadowRefresh: { invalidate: () => invalidations++, step() {} },
  });
  t.mock.method(engine, 'getDeltaTime', () => 16);
  let obstacleRevision = -1;
  viewer.onFrame = (frame) => {
    obstacleRevision = frame.furnitureObstaclesRevision ?? -1;
  };
  const pick = t.mock.method(scene, 'pickWithRay', () => null);
  const draw = () => (viewer as unknown as { beforeFrame(): void }).beforeFrame();
  draw();
  assert.equal(pick.mock.callCount(), 1);
  scheduler.cameraMoved = false;
  draw();
  draw();
  assert.equal(pick.mock.callCount(), 1);
  const layer = new FurnitureLayer(scene, level);
  const oldRevision = obstacleRevision;
  layer.setItems([createFurniture({ kind: 'table', position: [1, 1] })]);
  draw();
  assert.equal(pick.mock.callCount(), 2);
  assert.ok(obstacleRevision > oldRevision);
  assert.ok(invalidations >= 2);
  assert.equal(map.renderList.length, 2);
  assert.ok(map.renderList.every((mesh) => mesh.metadata.kind === 'furniture'));
  layer.setItems([]);
  draw();
  assert.equal(map.renderList.length, 0);
  scheduler.cameraMoved = true;
  draw();
  assert.equal(pick.mock.callCount(), 4);
  scheduler.cameraMoved = false;
  Object.assign(viewer, { house });
  const door = house.doors[0];
  door.progress = 0;
  door.target = 1;
  draw();
  draw();
  assert.equal(pick.mock.callCount(), 6, 'every animated door pose invalidates the aim');
  door.progress = door.target;
  draw();
  draw();
  assert.equal(pick.mock.callCount(), 6, 'settled door stops invalidating the aim');
  viewer.requestRender();
  draw();
  assert.equal(pick.mock.callCount(), 7, 'explicit mode/cutaway render invalidates the cached aim');
  layer.dispose();
  scene.dispose();
  engine.dispose();
});

test('the furniture of the next house casts shadows even after as many changes as the last one', () => {
  const { engine, scene, viewer } = fixture();
  const frame = viewer as unknown as { beforeFrame(): void; releaseScene(): void };
  const casters = (current: Scene) => {
    const map = { renderList: [] as import('@babylonjs/core/Meshes/abstractMesh').AbstractMesh[] };
    Object.assign(viewer, {
      scene: current,
      shadow: { getShadowMap: () => map },
      shadowRefresh: { invalidate() {}, step() {} },
    });
    const layer = new FurnitureLayer(current, level);
    layer.setItems([createFurniture({ kind: 'table', position: [1, 1] })]);
    frame.beforeFrame();
    layer.dispose();
    return map.renderList.length;
  };
  Object.assign(viewer, {
    engine,
    renderScheduler: { cameraMoved: false, request() {} },
    house: { doors: [], roomLights: [] },
    headset: { walk: { step() {} }, dispose() {} },
    paused: true,
    keys: new HeldKeys(),
    aim: new WalkAim(),
    walkRest: new WalkRest(),
  });
  const first = casters(scene);
  assert.ok(first > 0);
  frame.releaseScene();
  assert.equal(casters(new Scene(engine)), first);
  engine.dispose();
});

test('the plan orientation is measured only when the camera moved, and the headset emits no 2D frame', (t) => {
  const { engine, scene, viewer } = fixture();
  const scheduler = { cameraMoved: true, request() {} };
  Object.assign(viewer, {
    engine,
    renderScheduler: scheduler,
    house: { doors: [] },
    paused: true,
    currentMode: 'plan',
    keys: new HeldKeys(),
    aim: new WalkAim(),
    walkRest: new WalkRest(),
    walk: new UniversalCamera('walk', new Vector3(1, 1.65, 1), scene),
  });
  t.mock.method(engine, 'getDeltaTime', () => 16);
  const project = t.mock.method(viewer, 'project', (point: [number, number]) => ({
    x: point[0],
    y: point[1],
    visible: true,
  }));
  const frames: number[] = [];
  viewer.onFrame = (frame) => frames.push(frame.planUpDegrees);
  const draw = () => (viewer as unknown as { beforeFrame(): void }).beforeFrame();
  draw();
  const measured = project.mock.callCount();
  assert.ok(measured > 0);
  scheduler.cameraMoved = false;
  draw();
  draw();
  assert.equal(project.mock.callCount(), measured, 'a still camera keeps the last angle');
  assert.deepEqual(frames, [frames[0], frames[0], frames[0]]);
  scheduler.cameraMoved = true;
  draw();
  assert.ok(project.mock.callCount() > measured);

  let steps = 0;
  const immersive = {
    step: () => steps++,
    position: [1, 1],
    camera: viewer.walk,
  };
  Object.assign(viewer, { headset: { walk: immersive } });
  const before = frames.length;
  draw();
  assert.equal(steps, 1, 'the headset still steps');
  assert.equal(frames.length, before, 'no overlay frame while immersive');
  scene.dispose();
  engine.dispose();
});

test('cutaway clones keep the tiled relief and roughness maps of their originals', (t) => {
  const engine = new NullEngine();
  // The parquet albedo is drawn on a canvas, which Node lacks.
  t.mock.method(engine, 'createCanvas', (width: number, height: number) => ({
    width,
    height,
    getContext: () => ({
      fillRect() {},
      beginPath() {},
      moveTo() {},
      bezierCurveTo() {},
      stroke() {},
    }),
  }));
  const scene = new Scene(engine);
  try {
    const materials = createMaterials(scene);
    // A French window's handles are the steel a cut wall carries.
    const french: Level = {
      ...level,
      walls: level.walls.map((wall) =>
        wall.id === 'east'
          ? {
              ...wall,
              openings: [{ id: 'french', kind: 'window', offset: 1, width: 1, height: 2.1 }],
            }
          : wall,
      ),
    };
    buildHouse(french, scene, materials);
    const cutaway = buildWallCutaway(scene, french);
    cutaway.apply('low', [2, -5]);
    for (const original of [materials.plaster, materials.metal]) {
      const clone = scene.getMaterialByName(`wall-cutaway:${original.name}`) as PBRMaterial;
      assert.ok(clone, `${original.name} is cut somewhere in the fixture`);
      assert.equal(clone.bumpTexture, original.bumpTexture, `${original.name} relief`);
      assert.equal(
        clone.microSurfaceTexture,
        original.microSurfaceTexture,
        `${original.name} roughness`,
      );
    }
    const textures = scene.textures.length;
    cutaway.dispose();
    assert.equal(scene.textures.length, textures, 'disposing the clones keeps shared textures');
    assert.ok(materials.plaster.bumpTexture!.getInternalTexture(), 'the original stays usable');
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
