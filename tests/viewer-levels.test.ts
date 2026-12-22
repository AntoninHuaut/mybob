import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Window } from 'happy-dom';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { addLevelBelow } from '../src/model/levelEdit';
import { validateProject } from '../src/model/validate';
import type { HouseProject } from '../src/model/types';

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
