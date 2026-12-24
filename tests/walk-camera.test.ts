import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
import '@babylonjs/core/Collisions/collisionCoordinator';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Scene } from '@babylonjs/core/scene';
import { addLevelOnTop } from '../src/model/levelEdit';
import { placeStair, withStairVoids } from '../src/model/stairEdit';
import { stairLayout } from '../src/model/stairGeometry';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject, Point2 } from '../src/model/types';
import type { HouseScene } from '../src/scene/buildHouse';
import { FurnitureLayer } from '../src/furniture/layer';
import type { HouseViewer } from '../src/scene/viewer';
import { bendWalk, createWalkCamera, EYE_HEIGHT } from '../src/scene/walkCamera';

/** Two storeys, 8 × 6 m, and a straight flight from [2, 3] climbing towards +x. */
function house(): HouseProject {
  const empty = emptyHouse('escaliers');
  const ground = addWallChain(
    empty.levels[0],
    [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
    ],
    true,
    0.2,
  );
  const two = addLevelOnTop({ ...empty, levels: [ground] }).project;
  const [lower, upper] = two.levels;
  const stair = placeStair(lower, [2, 3], upper.elevation - lower.elevation, 'escalier');
  return validateProject(withStairVoids(two, { ...two, levels: [stair, upper] }));
}

/** Under the 45 ms the viewer caps a frame at, and half the images of a 60 Hz screen. */
const FRAME_MS = 32;

/** Three storeys, one flight directly above the other: each upper foot stands over a hole. */
function stackedHouse(): HouseProject {
  const two = house();
  const three = addLevelOnTop(two).project;
  const [ground, middle, top] = three.levels;
  const stair = placeStair(middle, [2, 3], top.elevation - middle.elevation, 'escalier-2');
  return validateProject(withStairVoids(three, { ...three, levels: [ground, stair, top] }));
}

/** The real viewer walking the real collision meshes, one image at a time. */
async function visit(t: test.TestContext, levelIndex: number, project = house()) {
  const window = new Window({ url: 'http://localhost' });
  const globals = {
    window,
    document: window.document,
    PointerEvent: window.PointerEvent,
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
  const engine = new NullEngine();
  const context = new Proxy(
    {},
    { get: (_target, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => {}) },
  );
  t.mock.method(engine, 'createCanvas', (width: number, height: number) => ({
    width,
    height,
    getContext: () => context,
  }));
  t.mock.method(engine, 'runRenderLoop', () => {});
  t.mock.method(engine, 'getDeltaTime', () => FRAME_MS);
  const { HouseViewer } = await import('../src/scene/viewer');
  const canvas = window.document.createElement('canvas');
  canvas.tabIndex = 0;
  window.document.body.append(canvas);
  const viewer = new HouseViewer(canvas as unknown as HTMLCanvasElement, engine);
  t.after(() => {
    viewer.dispose();
    window.close();
    for (const name of Object.keys(globals)) {
      const descriptor = previous[name];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  viewer.load(project, project.levels[levelIndex].id);
  assert.ok(viewer.setMode('walk'));
  canvas.focus();
  const resets: string[] = [];
  const reset = viewer.reset.bind(viewer);
  viewer.reset = () => {
    const p = viewer.walk.position;
    resets.push(
      `${p.x.toFixed(2)}, ${(p.y - viewer.level.elevation).toFixed(2)}, ${p.z.toFixed(2)}`,
    );
    reset();
  };
  const keys = (viewer as unknown as { keys: { press(c: string): void; release(c: string): void } })
    .keys;
  const draw = (frames: number) => {
    for (let i = 0; i < frames; i++) viewer.scene.render();
  };
  const stand = ([x, z]: Point2) => {
    viewer.walk.position.set(x, viewer.level.elevation + 1.66, z);
    viewer.walk.cameraDirection.setAll(0);
    draw(20);
  };
  /** Walks from where the visitor stands towards a plan point, for `seconds`. */
  const walkTo = ([x, z]: Point2, seconds: number) => {
    keys.press('KeyW');
    for (let i = 0; i < (seconds * 1000) / FRAME_MS; i++) {
      const p = viewer.walk.position;
      if (Math.hypot(x - p.x, z - p.z) < 0.1) break;
      viewer.walk.setTarget(
        new (p.constructor as typeof import('@babylonjs/core/Maths/math.vector').Vector3)(
          x,
          p.y,
          z,
        ),
      );
      draw(1);
    }
    keys.release('KeyW');
    draw(10);
  };
  const where = () => {
    const p = viewer.walk.position;
    return [p.x, p.y - viewer.level.elevation, p.z].map((v) => Math.round(v * 100) / 100);
  };
  /** Eye height above the ground floor: upstairs, the flight from below can be walked down. */
  const aboveGround = () =>
    Math.round((viewer.walk.position.y - project.levels[0].elevation) * 100) / 100;
  /** Lets the stair taken on foot run: it waits for the end of the image. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  return { viewer, resets, stand, walkTo, draw, where, aboveGround, settle };
}

test('the touch stick walks without the canvas holding the focus, at the speed of its tilt', async (t) => {
  const { viewer, stand, draw } = await visit(t, 0);
  const travel = (forward: number) => {
    stand([1, 1]);
    viewer.walk.setTarget(viewer.walk.position.add(new Vector3(1, 0, 0)));
    const from = viewer.walk.position.x;
    viewer.setWalkStick({ forward, side: 0 });
    draw(20);
    viewer.setWalkStick(undefined);
    return viewer.walk.position.x - from;
  };
  viewer.canvas.blur();
  const full = travel(1);
  assert.ok(Math.abs(full - 2 * 20 * (FRAME_MS / 1000)) < 0.15, `${full} m`);
  const half = travel(0.5);
  assert.ok(Math.abs(half / full - 0.5) < 0.05, `${half} m for ${full} m`);
});

/** A press and release of one finger at a point of the canvas, through Babylon's own input. */
function tap(viewer: HouseViewer, x: number, y: number) {
  const { scene } = viewer;
  scene.pointerX = x;
  scene.pointerY = y;
  const finger = { pointerId: 1, pointerType: 'touch', button: 0, clientX: x, clientY: y };
  scene.simulatePointerDown(scene.pick(x, y), finger);
  scene.simulatePointerUp(scene.pick(x, y), finger);
}

test('a finger opens the door it taps within reach, even off centre', async (t) => {
  const project = validateProject(
    JSON.parse(
      await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
    ),
  );
  const { viewer, draw } = await visit(t, 0, project);
  const doors = (viewer as unknown as { house: HouseScene }).house.doors;
  const leafAhead = () => {
    const { scene, engine } = viewer;
    const [w, h] = [engine.getRenderWidth(), engine.getRenderHeight()];
    for (let i = 1; i < 20; i++)
      for (let j = 1; j < 12; j++) {
        const [x, y] = [(w * i) / 20, (h * j) / 12];
        const hit = scene.pick(x, y);
        if (hit.pickedMesh?.metadata?.kind === 'door' && Math.abs(i - 10) > 1)
          return { x, y, distance: hit.distance, id: hit.pickedMesh.metadata.id as string };
      }
    return undefined;
  };
  const face = (distance: number) => {
    for (const door of doors)
      for (let turn = 0; turn < 16; turn++) {
        const angle = (turn * Math.PI) / 8;
        const leaf = door.pivot.getAbsolutePosition();
        viewer.walk.position.set(
          leaf.x + distance * Math.cos(angle),
          viewer.level.elevation + 1.66,
          leaf.z + distance * Math.sin(angle),
        );
        viewer.walk.setTarget(new Vector3(leaf.x, viewer.level.elevation + 1.2, leaf.z));
        viewer.walk.getViewMatrix(true);
        viewer.scene.updateTransformMatrix(true);
        const seen = leafAhead();
        if (seen && Math.abs(seen.distance - distance) < 0.8)
          return { ...seen, door: doors.find((d) => d.id === seen.id)! };
      }
    throw new Error(`no door seen from ${distance} m`);
  };
  draw(1);
  const near = face(1.5);
  const before = near.door.target;
  tap(viewer, near.x, near.y);
  assert.notEqual(near.door.target, before);
  const far = face(3.4);
  const closed = far.door.target;
  tap(viewer, far.x, far.y);
  assert.equal(far.door.target, closed, 'out of reach');
});

const ROUTES: Record<string, [Point2, Point2]> = {
  'into the foot': [
    [0.8, 3],
    [7.5, 3],
  ],
  'into one side': [
    [4, 5],
    [4, 1],
  ],
  'into the other side': [
    [4, 1],
    [4, 5],
  ],
  'into the top end': [
    [7.5, 3],
    [2.5, 3],
  ],
  'across the foot at a slant': [
    [1.2, 4.2],
    [5, 2.4],
  ],
};

for (const [level, name] of [
  [0, 'ground floor'],
  [1, 'upper floor'],
] as const)
  for (const [route, [from, to]] of Object.entries(ROUTES))
    test(`${name}: walking ${route} never sends the visitor to the start`, async (t) => {
      const { resets, stand, walkTo, aboveGround } = await visit(t, level);
      stand(from);
      walkTo(to, 6);
      assert.deepEqual(resets, []);
      // Never below the ground floor: nothing is there to land on.
      assert.ok(aboveGround() > 1.5, `eyes at ${aboveGround()} m`);
    });

for (const [level, name] of [
  [0, 'ground floor'],
  [1, 'upper floor'],
] as const)
  test(`${name}: a minute of walking around and onto the flight never goes back to the start`, async (t) => {
    const { resets, walkTo, aboveGround } = await visit(t, level);
    // A fixed pseudo-random tour of points in and around the flight.
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let walked = 0;
    const lowest: number[] = [];
    while (walked < 60) {
      const target: Point2 =
        random() < 0.5
          ? [2 + random() * 4.25, 2.6 + random() * 0.8]
          : [0.5 + random() * 7, 0.5 + random() * 5];
      walkTo(target, 2.5);
      walked += 2.5;
      lowest.push(aboveGround());
    }
    assert.deepEqual(resets.slice(0, 3), []);
    // Never below the ground floor: nothing is there to land on.
    assert.ok(Math.min(...lowest) > 1.5, `eyes went down to ${Math.min(...lowest)} m`);
  });

test('a visitor standing still costs no collision until something moves', async (t) => {
  const { viewer, stand, where } = await visit(t, 0);
  stand([6, 1]);
  const collide = t.mock.method(
    viewer.walk as unknown as { _collideWithWorld(step: Vector3): void },
    '_collideWithWorld',
  );
  const images = (count: number) => {
    for (let image = 0; image < count; image++) viewer.scene.render();
    const calls = collide.mock.callCount();
    collide.mock.resetCalls();
    return calls;
  };
  images(5);
  const eyes = where()[1];
  assert.equal(images(20), 0, 'at rest, nothing is tested');
  viewer.walk.position.y += 0.5;
  images(60);
  assert.ok(Math.abs(where()[1] - eyes) < 0.01, 'moved by something else, gravity acts again');
  assert.equal(images(20), 0);
  new FurnitureLayer(viewer.scene, viewer.level).setItems([]);
  assert.ok(images(5) > 0, 'furniture changed: what holds the visitor is tested again');
});

test('walking up to the top of the flight changes floor with no key and no reset', async (t) => {
  const { viewer, resets, stand, walkTo, where, settle } = await visit(t, 0);
  stand([0.8, 3]);
  walkTo([7.5, 3], 8);
  // The rebuild never runs inside an image: in a browser, one begun there stopped half way.
  assert.equal(viewer.level.id, house().levels[0].id, 'changed inside a frame');
  await settle();
  assert.equal(viewer.level.id, house().levels[1].id);
  assert.ok(where()[1] < 1.75, `standing on the upper floor, eyes at ${where()[1]}`);
  // Where the climb stopped, on the top tread: no jump past the flight.
  const top = house().levels[0].stairs![0].end[0];
  assert.ok(where()[0] <= top + 0.05, `at x ${where()[0]}, the top edge is at ${top}`);
  assert.deepEqual(resets, []);
});

test('walking down the flight upstairs changes floor half way down, in place', async (t) => {
  const { viewer, resets, stand, walkTo, where, settle } = await visit(t, 1);
  const flight = house().levels[0].stairs![0];
  stand([flight.end[0] + 1, 3]);
  walkTo([flight.end[0], 3], 6);
  await settle();
  assert.equal(viewer.level.id, house().levels[1].id, 'still upstairs at the top edge');
  const below = flight.start[0] + (flight.end[0] - flight.start[0]) * 0.3;
  walkTo([below, 3], 8);
  await settle();
  assert.equal(viewer.level.id, house().levels[0].id);
  // Down the treads where the walk stopped: no jump to the foot or the floor.
  assert.ok(Math.abs(where()[0] - below) < 0.3, `at x ${where()[0]}`);
  assert.ok(where()[1] > 2, `eyes ${where()[1]} m above the ground floor`);
  assert.deepEqual(resets, []);
});

test('stopping anywhere on the first treads, the visitor walks straight back down', async (t) => {
  const { resets, stand, walkTo, where } = await visit(t, 0);
  const stuck: string[] = [];
  for (let stop = 2.1; stop < 3.4; stop += 0.09) {
    stand([0.8, 3]);
    walkTo([stop, 3], 6);
    walkTo([0.8, 3], 6);
    if (where()[0] > 1) stuck.push(`stopped at ${stop.toFixed(2)}, held at ${where()}`);
  }
  assert.deepEqual(stuck, []);
  assert.deepEqual(resets, []);
});

test('a flight standing over the stairwell of the one below is climbed like any other', async (t) => {
  const { viewer, resets, stand, walkTo, settle } = await visit(t, 1, stackedHouse());
  stand([0.8, 3]);
  walkTo([7.5, 3], 8);
  await settle();
  assert.equal(viewer.level.id, stackedHouse().levels[2].id);
  assert.deepEqual(resets, []);
});

for (const kind of ['winders', 'landing'] as const)
  for (const at of ['bottom', 'middle', 'top', 'both'] as const)
    test(`a quarter turn with ${kind} at the ${at} is climbed along its line to the upper floor`, async (t) => {
      const base = house();
      const [ground, upper] = base.levels;
      // Turning right off an eastward flight climbs south: start it high enough to fit.
      const stair = {
        ...ground.stairs![0],
        start: [2, 1] as Point2,
        end: [2 + ground.stairs![0].steps * 0.25, 1] as Point2,
        quarterTurn: { kind, at, side: 'right' as const },
      };
      const turned = { ...base, levels: [{ ...ground, stairs: [stair] }, upper] };
      const project = validateProject(withStairVoids(base, turned));
      const { viewer, resets, stand, walkTo, settle } = await visit(t, 0, project);
      stand([0.8, 1]);
      for (const corner of stairLayout(stair).line.slice(1)) walkTo(corner, 6);
      await settle();
      assert.equal(viewer.level.id, upper.id);
      assert.deepEqual(resets, []);
    });

/** Aims from the foot of the flight at its treads, in reach of E and of a click. */
function aimAtTread(viewer: Awaited<ReturnType<typeof visit>>['viewer']) {
  const p = viewer.walk.position;
  const Vector = p.constructor as typeof import('@babylonjs/core/Maths/math.vector').Vector3;
  viewer.walk.setTarget(new Vector(2.9, viewer.level.elevation + 0.5, 3));
  viewer.scene.render();
}

async function click(viewer: Awaited<ReturnType<typeof visit>>['viewer']) {
  const { PointerEventTypes, PointerInfo } = await import('@babylonjs/core/Events/pointerEvents');
  viewer.canvas.dispatchEvent(new window.PointerEvent('pointerdown', { button: 0 }));
  viewer.scene.onPointerObservable.notifyObservers(
    new PointerInfo(PointerEventTypes.POINTERTAP, { button: 0 } as PointerEvent, null),
    PointerEventTypes.POINTERTAP,
  );
}

test('the click that captures the mouse never changes floor; E and a captured click do', async (t) => {
  const { viewer, stand } = await visit(t, 0);
  let locked = false;
  Object.defineProperty(document, 'pointerLockElement', {
    configurable: true,
    get: () => (locked ? viewer.canvas : null),
  });
  let captures = 0;
  Object.defineProperty(document, 'exitPointerLock', {
    configurable: true,
    value: () => (locked = false),
  });
  Object.assign(viewer.canvas, {
    // As in a browser, the lock arrives after the press, even before the click is delivered.
    requestPointerLock: () => {
      captures++;
      locked = true;
    },
  });
  const ground = viewer.level.id;
  stand([1.2, 3]);
  aimAtTread(viewer);
  await click(viewer);
  assert.equal(captures, 1);
  assert.equal(viewer.level.id, ground);
  stand([1.2, 3]);
  aimAtTread(viewer);
  locked = true;
  await click(viewer);
  assert.notEqual(viewer.level.id, ground, 'once captured, a click takes the stair');
  const upper = viewer.level.id;
  assert.ok(viewer.takeStair('escalier', 'down'));
  assert.notEqual(viewer.level.id, upper);
  locked = false;
  stand([1.2, 3]);
  aimAtTread(viewer);
  viewer.canvas.focus();
  globalThis.window.dispatchEvent(new globalThis.window.KeyboardEvent('keydown', { code: 'KeyE' }));
  assert.notEqual(viewer.level.id, ground, 'E takes it without the mouse');
});

test('where the mouse cannot be captured, the view follows it and turns on near an edge', async (t) => {
  const { viewer, stand, draw } = await visit(t, 0);
  const { canvas, walk } = viewer;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 1000, height: 800 }) as unknown as DOMRect;
  const move = (clientX: number, clientY: number, buttons = 0) => {
    const init = { clientX, clientY, buttons, pointerType: 'mouse' };
    canvas.dispatchEvent(new window.PointerEvent('pointermove', init));
    draw(1);
  };
  const press = (code: string) =>
    globalThis.window.dispatchEvent(new globalThis.window.KeyboardEvent('keydown', { code }));
  const look = () => walk.getDirection(new Vector3(0, 0, -1));
  stand([1, 1]);
  const faceEast = () => {
    walk.setTarget(walk.position.add(new Vector3(1, 0, 0)));
    draw(1);
  };

  faceEast();
  move(400, 400);
  move(500, 400);
  assert.ok(Math.abs(look().z) < 0.01, 'not before the visit takes the mouse');
  viewer.captureMouse();
  assert.equal(viewer.mouseCaptured, true);
  move(500, 400);
  move(700, 300);
  assert.ok(look().z > 0.1, 'facing plan-east, the right is plan-south');
  assert.ok(look().y > 0.05, 'a mouse going up looks up');
  const still = look().z;
  draw(20);
  assert.ok(Math.abs(look().z - still) < 1e-3, 'away from the edges, a still mouse rests');

  faceEast();
  move(999, 400);
  const reached = look().z;
  draw(10);
  assert.ok(look().z > reached + 0.1, 'against the right edge, it keeps turning');
  canvas.dispatchEvent(new window.PointerEvent('pointerleave'));
  const left = look().z;
  draw(10);
  move(300, 400);
  assert.ok(Math.abs(look().z - left) < 1e-3, 'over a button it stops, and comes back in place');

  press('Space');
  assert.equal(viewer.mouseCaptured, false);
  press('Space');
  assert.equal(viewer.mouseCaptured, true);
  canvas.blur();
  assert.equal(viewer.mouseCaptured, false, 'a panel taking the focus releases it');
  viewer.captureMouse();
  viewer.setMode('overview');
  assert.equal(viewer.mouseCaptured, false);
});

test('taking a stair keeps the mouse captured; only leaving the visit releases it', async (t) => {
  const { viewer, stand } = await visit(t, 0);
  let locked = false;
  Object.defineProperty(document, 'pointerLockElement', {
    configurable: true,
    get: () => (locked ? viewer.canvas : null),
  });
  let releases = 0;
  Object.defineProperty(document, 'exitPointerLock', {
    configurable: true,
    value: () => {
      releases++;
      locked = false;
    },
  });
  const pressE = () =>
    globalThis.window.dispatchEvent(
      new globalThis.window.KeyboardEvent('keydown', { code: 'KeyE' }),
    );
  const ground = viewer.level.id;
  stand([1.2, 3]);
  aimAtTread(viewer);
  locked = true;
  pressE();
  assert.notEqual(viewer.level.id, ground, 'E took the stair up');
  assert.deepEqual([locked, releases], [true, 0], 'still captured upstairs');
  assert.ok(viewer.takeStair('escalier', 'down'));
  assert.equal(viewer.level.id, ground);
  assert.deepEqual([locked, releases], [true, 0], 'still captured back downstairs');
  viewer.setMode('overview');
  assert.deepEqual([locked, releases], [false, 1]);
});

test('the visit draws the floors above and below, so a climb never meets an empty storey', async (t) => {
  const project = stackedHouse();
  const [ground, middle, top] = project.levels;
  const { viewer, draw, stand, walkTo, settle } = await visit(t, 1, project);
  const drawn = (id: string) => viewer.scene.getTransformNodeByName(`level:${id}`)?.isEnabled();
  draw(2);
  assert.ok(drawn(ground.id) && drawn(top.id), 'both neighbours are drawn from the start');
  assert.equal(drawn(middle.id), true);
  const ceiling = viewer.scene
    .getTransformNodeByName(`level:${top.id}`)!
    .getChildMeshes()
    .find((mesh) => mesh.name === 'ceiling')!;
  assert.ok(ceiling.isEnabled(), 'the floor above has its ceiling');
  // Climbing to the top floor: its neighbour below stays drawn, nothing is left out.
  stand([0.8, 3]);
  walkTo([7.5, 3], 8);
  await settle();
  draw(2);
  assert.equal(viewer.level.id, top.id);
  assert.ok(drawn(middle.id), 'the floor just left is still drawn');
});

test('level photography restores the walk camera even when capture fails', async (t) => {
  const { viewer } = await visit(t, 0);
  const { withLevelPhoto } = await import('../src/scene/walkCamera');
  const camera = viewer.walk;
  camera.rotation.set(0.31, 0.9, 0.03);
  const rotation = camera.rotation.clone(),
    position = camera.position.clone(),
    fov = camera.fov;
  assert.throws(
    () =>
      withLevelPhoto(camera, () => {
        assert.equal(camera.rotation.x, 0);
        assert.equal(camera.rotation.z, 0);
        assert.equal(camera.rotation.y, rotation.y);
        assert.deepEqual(camera.position, position);
        assert.equal(camera.fov, (50 * Math.PI) / 180);
        throw Error('capture failed');
      }),
    /capture failed/,
  );
  assert.deepEqual(camera.rotation.asArray(), rotation.asArray());
  assert.equal(camera.fov, fov);
});

const nearly = (actual: number, expected: number, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);

test('bending lowers the view alone: feet, collisions and place stay', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    scene.useRightHandedSystem = true;
    scene.collisionsEnabled = true;
    const floor = CreateGround('floor', { width: 10, height: 10 }, scene);
    floor.checkCollisions = true;
    floor.computeWorldMatrix(true);
    scene.gravity = new Vector3(0, -0.1, 0);
    const camera = createWalkCamera(scene, house().levels[0]);
    const collider = camera as unknown as { _collideWithWorld(displacement: Vector3): void };
    camera.position.set(0, EYE_HEIGHT, 0);
    const settle = () => {
      for (let i = 0; i < 30; i++) collider._collideWithWorld(new Vector3(0.01, 0, 0));
      camera.computeWorldMatrix();
    };
    settle();
    const standing = camera.position.y;
    bendWalk(camera, 0.5, 0.05);
    camera.computeWorldMatrix();
    settle();
    nearly(camera.position.y, standing, 0.01);
    nearly(camera.globalPosition.y, standing - 0.5, 0.01);
    nearly(camera.position.x, 0.6, 0.01);
    bendWalk(camera, 0, 0.05);
    camera.computeWorldMatrix();
    nearly(camera.globalPosition.y, camera.position.y - 0.4);
    for (let i = 0; i < 5; i++) bendWalk(camera, 0, 0.05);
    settle();
    nearly(camera.globalPosition.y, standing, 0.01);
    // Never below a crouch, however low the ceiling.
    bendWalk(camera, 5, 0.05);
    camera.computeWorldMatrix();
    nearly(camera.globalPosition.y, camera.position.y - EYE_HEIGHT + 0.6);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
