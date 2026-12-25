import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Window } from 'happy-dom';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Scene } from '@babylonjs/core/scene';
import {
  BACKDROP_STOPS,
  createSkyLayer,
  createWalkHorizon,
  horizonPixels,
  cutTint,
  nightTint,
  SKY_STOPS,
  skyPixels,
  skyStops,
  WALK_SKY_GAIN,
} from '../src/scene/sky';
import type { Point2 } from '../src/model/types';
import { validateProject } from '../src/model/validate';

function meshCoversXZ(mesh: AbstractMesh, point: Point2): boolean {
  const positions = mesh.getVerticesData('position');
  const indices = mesh.getIndices();
  if (!positions || !indices) return false;
  const px = point[0] - mesh.position.x;
  const pz = point[1] - mesh.position.z;
  const cross = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) =>
    (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3;
    const ax = positions[a],
      az = positions[a + 2];
    const bx = positions[b],
      bz = positions[b + 2];
    const cx = positions[c],
      cz = positions[c + 2];
    const d1 = cross(ax, az, bx, bz, px, pz);
    const d2 = cross(bx, bz, cx, cz, px, pz);
    const d3 = cross(cx, cz, ax, az, px, pz);
    const hasNeg = d1 < -1e-6 || d2 < -1e-6 || d3 < -1e-6;
    const hasPos = d1 > 1e-6 || d2 > 1e-6 || d3 > 1e-6;
    if (!(hasNeg && hasPos)) return true;
  }
  return false;
}

const hex = (data: Uint8Array, row: number) =>
  `#${[0, 1, 2].map((c) => data[row * 4 + c].toString(16).padStart(2, '0')).join('')}`;

test('the sky texture runs from the horizon at the bottom to the zenith at the top, below 0.9', () => {
  assert.deepEqual(SKY_STOPS, [
    [0, '#b9cddd'],
    [0.55, '#dbe3e5'],
    [1, '#e5e5dc'],
  ]);
  const data = skyPixels(64);
  assert.equal(hex(data, 0), SKY_STOPS.at(-1)![1], 'row 0 is the bottom of the screen: horizon');
  assert.equal(hex(data, 63), SKY_STOPS[0][1], 'the last row is the top of the screen: zenith');
  for (let row = 0; row < 64; row++) {
    assert.equal(data[row * 4 + 3], 255, 'opaque: the sky hides the clear colour');
    for (let c = 0; c < 3; c++)
      assert.ok(data[row * 4 + c] / 255 <= 0.9, 'below the orbit bloom threshold');
  }
  // Blue falls steadily from the zenith to the horizon: no band, no jump at a stop.
  for (let row = 1; row < 64; row++)
    assert.ok(data[row * 4 + 2] <= data[(row - 1) * 4 + 2] + 1, `blue at row ${row}`);
});

test('the sky layer is a disabled background layer until the viewer turns it on', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const layer = createSkyLayer(scene);
    assert.equal(layer.isBackground, true);
    assert.equal(layer.isEnabled, false);
    const size = layer.texture!.getSize();
    assert.deepEqual([size.width, size.height], [1, 64]);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('horizonPixels fades smoothly from opaque meadow center to transparent edges', () => {
  const size = 64;
  const data = horizonPixels(size);
  const at = (x: number, y: number) => {
    const idx = (y * size + x) * 4;
    return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
  };
  const center = at(32, 32);
  assert.deepEqual(center, [0x9a, 0xa8, 0x88, 255]);
  assert.equal(at(0, 0)[3], 0, 'corners are fully transparent');
  assert.equal(at(0, 32)[3], 0, 'outer rim fades to transparent');
  assert.ok(at(58, 32)[3] <= at(52, 32)[3], 'alpha decreases outward');
});

test('createWalkHorizon creates a disabled, unlit, non-colliding disc', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const disc = createWalkHorizon(scene, [4, 5], -0.08);
    assert.equal(disc.isPickable, false);
    assert.equal(disc.checkCollisions, false);
    assert.equal(disc.isEnabled(false), false);
    assert.deepEqual([disc.position.x, disc.position.y, disc.position.z], [4, -0.08, 5]);
    assert.ok(disc.material instanceof StandardMaterial);
    assert.equal(disc.material.disableLighting, true);

    const footprint: Point2[] = [
      [0, 0],
      [8, 0],
      [8, 10],
      [0, 10],
    ];
    const cutDisc = createWalkHorizon(scene, [4, 5], -0.08, footprint);
    assert.equal(meshCoversXZ(cutDisc, [4, 5]), false, 'interior house footprint is cut out');
    assert.equal(meshCoversXZ(cutDisc, [34, 5]), true, 'exterior surroundings stay covered');
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

/** The real viewer on a NullEngine, as in `canonical-defines.test.ts`. */
test('the sky shows everywhere but the plan, brighter in Visite, and a transparent export leaves it out', async () => {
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
  const host = window.document.createElement('div');
  const canvas = window.document.createElement('canvas');
  host.append(canvas);
  window.document.body.append(host);
  const viewer = new HouseViewer(canvas as unknown as HTMLCanvasElement, engine);
  try {
    viewer.load(
      validateProject(
        JSON.parse(
          await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
        ),
      ),
    );
    const sky = () => viewer.scene.layers.find((layer) => layer.name === 'sky')!;
    const horizon = () => viewer.scene.getMeshByName('walk-horizon')!;
    const surround = () => viewer.scene.getMeshByName('model-ground')!;
    const stars = () => viewer.scene.getMeshByName('stars')!;
    assert.equal(sky().isEnabled, true, 'the landing Vue 3D shows its backdrop');
    assert.equal(surround().isEnabled(false), true, 'the plot fades into a meadow');
    assert.equal(viewer.scene.getMeshByName('model-shadow'), null, 'which replaces the shadow');
    assert.equal(stars().isEnabled(false), false, 'no stars by day');
    viewer.setLightAmbience('night');
    assert.equal(stars().isEnabled(false), true, 'stars at night');
    assert.equal(horizon().isEnabled(false), false, 'overview stays floating without horizon');
    viewer.setMode('plan');
    assert.equal(sky().isEnabled, false, 'the plan keeps its flat background');
    assert.equal(horizon().isEnabled(false), false, 'plan keeps horizon hidden');
    assert.equal(surround().isEnabled(false), false, 'no meadow in the plan');
    assert.equal(stars().isEnabled(false), false, 'nor stars');
    assert.ok(viewer.setMode('walk'), 'the demo has a visit destination');
    assert.equal(sky().isEnabled, true, 'Visite shows the sky through the windows');
    assert.equal(surround().isEnabled(false), false, 'Visite has its own horizon');
    assert.equal(stars().isEnabled(false), false, 'and no stars');
    assert.equal(sky().color.r, WALK_SKY_GAIN, 'slightly brighter in Visite');
    assert.equal(horizon().isEnabled(false), true, 'Visite shows the distant ground horizon');

    // Transparent capture while in Visite hides both the sky layer and the horizon disc.
    const walkHorizonSeen: boolean[] = [];
    const baseRender = viewer.scene.render.bind(viewer.scene);
    viewer.scene.render = (...args: Parameters<typeof baseRender>) => {
      walkHorizonSeen.push(horizon().isEnabled(false));
      return baseRender(...args);
    };
    const drawImage = () => {};
    const create = window.document.createElement.bind(window.document);
    window.document.createElement = ((tag: string) =>
      tag === 'canvas'
        ? { width: 0, height: 0, getContext: () => ({ drawImage }) }
        : create(tag)) as typeof window.document.createElement;
    viewer.captureCanvas(false, false);
    assert.ok(walkHorizonSeen.length > 0 && walkHorizonSeen.every((on) => !on));
    assert.equal(horizon().isEnabled(false), true, 'horizon restored after Visite capture');
    viewer.scene.render = baseRender;
    window.document.createElement = create;

    viewer.setMode('overview', true);
    assert.equal(sky().isEnabled, true, 'the maison fermée state shows the backdrop');
    assert.equal(sky().color.r, 1, 'the overview shows the stops as they are');
    assert.equal(horizon().isEnabled(false), false, 'maison fermée hides the Visite horizon disc');

    // Watch the layer during the capture's render: hidden for a transparent export only.
    const seen: boolean[] = [];
    const render = viewer.scene.render.bind(viewer.scene);
    viewer.scene.render = (...args: Parameters<typeof render>) => {
      assert.equal(surround().isEnabled(false), sky().isEnabled, 'the meadow goes with it');
      assert.equal(stars().isEnabled(false), sky().isEnabled, 'and so do the stars');
      seen.push(sky().isEnabled);
      return render(...args);
    };
    const create2 = window.document.createElement.bind(window.document);
    window.document.createElement = ((tag: string) =>
      tag === 'canvas'
        ? { width: 0, height: 0, getContext: () => ({ drawImage }) }
        : create2(tag)) as typeof window.document.createElement;
    viewer.captureCanvas(false, false);
    assert.ok(
      seen.length > 0 && seen.every((on) => !on),
      'transparent: no background in the image',
    );
    assert.equal(sky().isEnabled, true, 'restored after the capture');
    seen.length = 0;
    viewer.captureCanvas(false, true);
    assert.ok(seen.length > 0 && seen.every((on) => on), 'opaque: the background is in the image');
    window.document.createElement = create2;

    // A lowered garage room stays clear of the horizon ground and pushes horizonY below it.
    const loweredProject = validateProject(
      JSON.parse(
        await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
      ),
    );
    const ground = loweredProject.levels[0];
    ground.rooms[0] = { ...ground.rooms[0], kind: 'garage', floorOffset: -0.2 };
    viewer.load(loweredProject);
    const loweredHorizon = horizon();
    assert.ok(loweredHorizon.position.y <= ground.elevation - 0.28 + 1e-6);
    const poly = ground.rooms[0].polygon;
    const centroid: Point2 = [
      poly.reduce((sum, [x]) => sum + x, 0) / poly.length,
      poly.reduce((sum, [, z]) => sum + z, 0) / poly.length,
    ];
    assert.equal(meshCoversXZ(loweredHorizon, centroid), false);
  } finally {
    viewer.dispose();
    names.forEach((name, index) => {
      const descriptor = previous[index];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
});

test('the sky follows the sun: standard high up, warm near the horizon, dark blue at night', () => {
  const channels = (altitude?: number) =>
    skyStops(altitude).map(([, color]) =>
      [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16)),
    );
  assert.deepEqual(skyStops(), SKY_STOPS);
  assert.deepEqual(skyStops(45), SKY_STOPS);
  assert.deepEqual(skyStops(45, BACKDROP_STOPS), BACKDROP_STOPS, 'Vue 3D has its own day');
  assert.deepEqual(skyStops(-12, BACKDROP_STOPS), skyStops(-12), 'and shares the night');
  assert.deepEqual(skyStops(17.7), SKY_STOPS, 'a winter noon is not golden');
  const [goldenRed, , goldenBlue] = channels(8).at(-1)!;
  assert.ok(goldenRed > goldenBlue + 40, 'the horizon glows');
  for (const [red, , blue] of channels(-12)) assert.ok(blue > red && blue < 128);
  assert.deepEqual(nightTint().asArray(), [1, 1, 1]);
  const night = nightTint(-12);
  assert.ok(night.r > 0 && night.r < night.b && night.b < 0.6);
  // The cut faces of lowered walls stand beside moonlit tops: as cold as the sky, but lighter.
  assert.deepEqual(cutTint().asArray(), [1, 1, 1]);
  const cut = cutTint(-12);
  assert.ok(cut.r < cut.b && cut.r > night.r + 0.3 && cut.b < 1);
});
