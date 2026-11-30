import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { addLevelOnTop } from '../src/model/levelEdit';
import { placeStair, withStairVoids } from '../src/model/stairEdit';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject, Point2 } from '../src/model/types';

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

/** The real viewer walking the real collision meshes, one image at a time. */
async function visit(t: test.TestContext, levelIndex: number) {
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
  const project = house();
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
  return { viewer, resets, stand, walkTo, draw, where };
}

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
      const { resets, stand, walkTo, where } = await visit(t, level);
      stand(from);
      walkTo(to, 6);
      assert.deepEqual(resets, []);
      // Never below the floor walked: nothing is there to land on.
      assert.ok(where()[1] > 1.5, `eyes at ${where()[1]} m`);
    });

for (const [level, name] of [
  [0, 'ground floor'],
  [1, 'upper floor'],
] as const)
  test(`${name}: a minute of walking around and onto the flight never goes back to the start`, async (t) => {
    const { resets, walkTo, where } = await visit(t, level);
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
      lowest.push(where()[1]);
    }
    assert.deepEqual(resets.slice(0, 3), []);
    // Never below the floor of the level walked: nothing is there to land on.
    assert.ok(Math.min(...lowest) > 1.5, `eyes went down to ${Math.min(...lowest)} m`);
  });

test('the flight climbs to its top and back down, past the room’s ceiling', async (t) => {
  const { resets, stand, walkTo, where } = await visit(t, 0);
  stand([0.8, 3]);
  walkTo([7.5, 3], 6);
  const [top, height] = where();
  assert.ok(top > 5.8 && top < 6.25, `held at the top end, at x = ${top}`);
  assert.ok(height > 4.4, `eyes at ${height} m`);
  walkTo([0.8, 3], 8);
  assert.deepEqual(resets, []);
  assert.ok(where()[0] < 1 && where()[1] < 1.75, `back on the floor, at ${where()}`);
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
