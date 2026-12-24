import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Window } from 'happy-dom';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { addLevelBelow } from '../src/model/levelEdit';
import { validateProject } from '../src/model/validate';
import type { HouseProject } from '../src/model/types';
import type { MeasureTool } from '../src/scene/measureTool';
import type { ModeTransitionCoordinator } from '../src/scene/modeTransitionCoordinator';

/** maison-atelier (it has a plot) stacked three times: a fictitious house with a level below and above. */
async function stackedHouse(): Promise<HouseProject> {
  const house = JSON.parse(
    await readFile(new URL('../public/projects/maison-atelier.json', import.meta.url), 'utf8'),
  );
  const [ground] = house.levels;
  // Every identifier in a project is unique: each copy prefixes its walls, rooms and openings.
  const prefixed = (value: unknown, prefix: string): unknown =>
    Array.isArray(value)
      ? value.map((item) => prefixed(item, prefix))
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value).map(([key, item]) => [
              key,
              key === 'id' && typeof item === 'string'
                ? `${prefix}${item}`
                : prefixed(item, prefix),
            ]),
          )
        : value;
  house.levels = ['rdc', 'etage', 'combles'].map((id, index) => ({
    ...(prefixed(ground, `${id}-`) as object),
    id,
    name: id,
    elevation: index * 3,
  }));
  return validateProject(house);
}

test('only the displayed level is built until Vue 3D or the maison fermée state shows the others', async () => {
  const window = new Window({ url: 'http://localhost' });
  const names = ['window', 'document', 'ResizeObserver'] as const;
  const previous = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const define = (name: string, value: unknown) =>
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  define('window', window);
  define('document', window.document);
  define(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const engine = new NullEngine();
  const context = new Proxy(
    {},
    { get: (_target, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => {}) },
  );
  (engine as unknown as { createCanvas: unknown }).createCanvas = (
    width: number,
    height: number,
  ) => ({ width, height, getContext: () => context });
  const { HouseViewer } = await import('../src/scene/viewer');
  const canvas = window.document.createElement('canvas');
  window.document.body.append(canvas);
  const viewer = new HouseViewer(canvas as unknown as HTMLCanvasElement, engine);
  try {
    const project = await stackedHouse();
    const built = () =>
      project.levels
        .filter((level) => viewer.scene.getTransformNodeByName(`level:${level.id}`))
        .map((level) => level.id);
    viewer.load(project, 'etage');
    viewer.setMode('plan');
    viewer.scene.render();
    assert.deepEqual(built(), ['etage'], 'Plan never shows another level');
    viewer.setMode('overview');
    viewer.scene.render();
    assert.deepEqual(built(), ['rdc', 'etage'], 'Vue 3D stacks the levels below');
    viewer.setMode('overview', true);
    viewer.scene.render();
    assert.deepEqual(
      built(),
      ['rdc', 'etage', 'combles'],
      'the maison fermée state shows every level',
    );
    // A basement goes under the plot, the façades and the horizon: they stay where they stood.
    const exterior = () =>
      viewer.scene.meshes
        .filter((mesh) => /^(parcel-lawn|facade:|walk-horizon)/.test(mesh.name))
        .map((mesh) => {
          mesh.computeWorldMatrix(true);
          const { minimumWorld, maximumWorld } = mesh.getBoundingInfo().boundingBox;
          return [mesh.name, minimumWorld.y.toFixed(3), maximumWorld.y.toFixed(3)];
        });
    const before = exterior();
    assert.ok(before.length > 2);
    viewer.load(addLevelBelow(project).project, 'etage');
    assert.deepEqual(exterior(), before);
  } finally {
    viewer.dispose();
    names.forEach((name, index) => {
      const descriptor = previous[index];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
});

test('eye height, wall display and section survive load() and a change of level', async () => {
  const window = new Window({ url: 'http://localhost' });
  const names = ['window', 'document', 'ResizeObserver'] as const;
  const previous = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const define = (name: string, value: unknown) =>
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  define('window', window);
  define('document', window.document);
  define(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const engine = new NullEngine();
  const context = new Proxy(
    {},
    { get: (_target, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => {}) },
  );
  (engine as unknown as { createCanvas: unknown }).createCanvas = (
    width: number,
    height: number,
  ) => ({ width, height, getContext: () => context });
  const { HouseViewer } = await import('../src/scene/viewer');
  const canvas = window.document.createElement('canvas');
  window.document.body.append(canvas);
  const viewer = new HouseViewer(canvas as unknown as HTMLCanvasElement, engine);
  try {
    const project = await stackedHouse();
    viewer.load(project, 'rdc');
    assert.deepEqual(viewer.displaySettings, {
      eyeHeight: 1.65,
      wallDisplay: 'auto',
      sectionHeight: undefined,
    });
    viewer.setEyeHeight(1.15);
    viewer.setWallDisplay('low');
    viewer.setSectionHeight(1.4);
    viewer.load(project, 'etage');
    assert.deepEqual(viewer.displaySettings, {
      eyeHeight: 1.15,
      wallDisplay: 'low',
      sectionHeight: 1.4,
    });
  } finally {
    viewer.dispose();
    names.forEach((name, index) => {
      const descriptor = previous[index];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
});

test('showing another level keeps the scene, the view and the exterior, and starts over on that level', async () => {
  const window = new Window({ url: 'http://localhost' });
  const names = ['window', 'document', 'ResizeObserver'] as const;
  const previous = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const define = (name: string, value: unknown) =>
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  define('window', window);
  define('document', window.document);
  define(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const engine = new NullEngine();
  const context = new Proxy(
    {},
    { get: (_target, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => {}) },
  );
  (engine as unknown as { createCanvas: unknown }).createCanvas = (
    width: number,
    height: number,
  ) => ({ width, height, getContext: () => context });
  const { HouseViewer } = await import('../src/scene/viewer');
  const canvas = window.document.createElement('canvas');
  window.document.body.append(canvas);
  const viewer = new HouseViewer(canvas as unknown as HTMLCanvasElement, engine);
  try {
    const project = await stackedHouse();
    viewer.load(project, 'rdc');
    const { scene } = viewer;
    const sameScene = scene.getMeshByName('parcel-lawn') ?? viewer.exterior;
    const arrivals: string[] = [];
    viewer.onLevelChange = (id) => arrivals.push(id);
    const drawn = (id: string) => scene.getTransformNodeByName(`level:${id}`);
    for (const [mode, exterior, from, to] of [
      ['overview', false, 'rdc', 'etage'],
      ['overview', true, 'etage', 'combles'],
      ['plan', false, 'combles', 'etage'],
      ['walk', false, 'etage', 'rdc'],
    ] as const) {
      assert.equal(viewer.level.id, from);
      assert.ok(viewer.setMode(mode, exterior));
      scene.render();
      assert.equal(viewer.showLevel(to), true);
      scene.render();
      assert.equal(viewer.scene, scene);
      assert.equal(scene.isDisposed, false);
      assert.equal(viewer.level.id, to);
      assert.deepEqual([viewer.mode, viewer.exteriorView], [mode, exterior]);
      assert.ok(drawn(to));
    }
    assert.deepEqual(arrivals, ['etage', 'combles', 'etage', 'rdc']);
    assert.equal(scene.getMeshByName('parcel-lawn') ?? viewer.exterior, sameScene);
    const { spawn, elevation } = viewer.level;
    assert.ok(Math.abs(viewer.walk.position.y - (elevation + 1.65)) < 0.1);
    assert.ok(
      Math.hypot(
        viewer.walk.position.x - spawn.position[0],
        viewer.walk.position.z - spawn.position[1],
      ) < 1,
      'the visit starts over from the level start',
    );
    viewer.setMode('overview');
    const { transitions } = viewer as unknown as { transitions: ModeTransitionCoordinator };
    const frame = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
    define('requestAnimationFrame', (run: () => void) => setTimeout(run, 1));
    try {
      const outdated = transitions.prepareView();
      viewer.showLevel('etage');
      await outdated;
      assert.ok(
        transitions.isCold('overview'),
        'the level that left does not vouch for the new one',
      );
      await transitions.prepareView();
      assert.equal(transitions.isCold('overview'), false);
    } finally {
      if (frame) Object.defineProperty(globalThis, 'requestAnimationFrame', frame);
      else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    }
    viewer.showLevel('rdc');
    const { measureTool } = viewer as unknown as { measureTool: MeasureTool };
    measureTool.add([1, 1]);
    measureTool.add([2, 1]);
    assert.equal(measureTool.hasPinned, true);
    viewer.setEyeHeight(1.8);
    project.levels[1].ceilingHeight = 1.8;
    viewer.showLevel('etage');
    assert.equal(
      measureTool.hasPinned,
      false,
      'measurements belong to the level they were taken on',
    );
    assert.equal(scene.getMeshByName('measure-point'), null);
    assert.ok(
      Math.abs(viewer.displaySettings.eyeHeight - 1.7) < 1e-9,
      'eyes stay under the ceiling',
    );
    viewer.showLevel('rdc');
    assert.equal(viewer.showLevel('missing'), false);
    assert.equal(viewer.level.id, 'rdc');
  } finally {
    viewer.dispose();
    names.forEach((name, index) => {
      const descriptor = previous[index];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
});
