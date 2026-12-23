import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Window } from 'happy-dom';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { Scene } from '@babylonjs/core/scene';
import { validateProject } from '../src/model/validate';

async function setup(
  t: test.TestContext,
  {
    beforeLoad,
    afterLoad,
    wait = true,
  }: {
    beforeLoad?: (engine: NullEngine) => void;
    afterLoad?: (scene: Scene) => void;
    wait?: boolean;
  } = {},
) {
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
  // NullEngine leaves raw textures unready; real WebGL marks them ready on synchronous upload.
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
  beforeLoad?.(engine);
  viewer.load(project);
  afterLoad?.(viewer.scene);
  loop();
  if (wait) await viewer.whenReady();
  return { viewer, engine, loop };
}

test('a prepared overview rotates and zooms without requesting another shader', async (t) => {
  const { viewer, engine, loop } = await setup(t);
  const keys = () =>
    Object.keys((engine as unknown as { _compiledEffects: object })._compiledEffects).sort();
  const prepared = keys();
  const camera = viewer.scene.activeCamera as ArcRotateCamera;
  const initial = { alpha: camera.alpha, beta: camera.beta, radius: camera.radius };
  for (let turn = 0; turn < 4; turn++) {
    camera.alpha += Math.PI / 2;
    for (let frame = 0; frame < 12; frame++) {
      loop();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.deepEqual(
      keys(),
      prepared,
      'every cutaway variant was linked behind the preparation overlay',
    );
  }
  for (const radius of [initial.radius * 0.85, initial.radius * 1.15, initial.radius]) {
    camera.radius = radius;
    for (let frame = 0; frame < 12; frame++) {
      loop();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.deepEqual(keys(), prepared, 'zooming reuses the prepared programs');
  }
  assert.equal(camera.beta, initial.beta);
  assert.equal(camera.radius, initial.radius);
});

test('the frames drawn to build the effects show no mesh and leave no trace in the view', async (t) => {
  const masks: number[] = [];
  let resetAt = 0;
  const { viewer } = await setup(t, {
    afterLoad: (scene) => {
      const camera = scene.activeCamera!;
      scene.onBeforeRenderObservable.add(() => masks.push(camera.layerMask));
      const reset = camera.resetViewHistory.bind(camera);
      t.mock.method(camera, 'resetViewHistory', () => {
        resetAt = masks.length;
        reset();
      });
    },
  });
  assert.deepEqual(masks.slice(0, 2), [0, 0], 'no program is asked for by a half-ready view');
  assert.ok(masks.slice(2).every((mask) => mask !== 0));
  assert.notEqual(viewer.scene.activeCamera!.layerMask, 0);
  assert.equal(resetAt, masks.length, 'the history starts after the last preparation frame');
});

test('a cold overview gives input a turn between visible warm-up renders', async (t) => {
  let draws = 0;
  let peak = 0;
  const batches: number[] = [];
  await setup(t, {
    afterLoad: (scene) => {
      scene.onBeforeRenderObservable.add(() => {
        if (!scene.activeCamera?.layerMask) return;
        batches.push(scene.getActiveMeshCandidates().length);
        peak = Math.max(peak, ++draws);
        requestAnimationFrame(() => (draws = 0));
      });
    },
  });
  assert.equal(peak, 1);
  assert.ok(batches[0] < batches.at(-1)!, 'the first render only starts part of the materials');
});

test('late compilation cannot lower quality and restarts the measurement warm-up', async (t) => {
  const { viewer, engine, loop } = await setup(t);
  const { WARMUP_FRAMES, FRAME_SAMPLES } = await import('../src/scene/adaptiveResolution');
  let clock = performance.now();
  t.mock.method(performance, 'now', () => clock);
  const draw = (count: number, ms: number) => {
    for (let frame = 0; frame < count; frame++) {
      clock += ms;
      viewer.requestRender();
      loop();
    }
  };
  draw(WARMUP_FRAMES + FRAME_SAMPLES, 16);
  draw(FRAME_SAMPLES - 1, 40);
  t.mock.method(engine, 'areAllEffectsReady', () => false);
  draw(FRAME_SAMPLES * 2, 120);
  assert.equal(viewer.currentRenderScale, 1, 'compilation is not steady rendering cost');
  t.mock.method(engine, 'areAllEffectsReady', () => true);
  draw(WARMUP_FRAMES, 40);
  assert.equal(viewer.currentRenderScale, 1, 'the first images after compilation are ignored too');
  draw(FRAME_SAMPLES, 40);
  assert.equal(viewer.currentRenderScale, 0.9, 'a genuinely slow prepared view still adapts');
});

test('a frozen quality holds while the pass breakdown runs, then adapts again', async (t) => {
  const { viewer, loop } = await setup(t);
  const { WARMUP_FRAMES, FRAME_SAMPLES } = await import('../src/scene/adaptiveResolution');
  let clock = performance.now();
  t.mock.method(performance, 'now', () => clock);
  const draw = (count: number, ms: number) => {
    for (let frame = 0; frame < count; frame++) {
      clock += ms;
      viewer.requestRender();
      loop();
    }
  };
  const release = viewer.freezeQuality();
  draw(WARMUP_FRAMES + FRAME_SAMPLES * 3, 40);
  assert.equal(viewer.currentRenderScale, 1, 'a slow pass under measure does not resize');
  release();
  draw(WARMUP_FRAMES + FRAME_SAMPLES, 40);
  assert.equal(viewer.currentRenderScale, 0.9);
});

test('« Qualité » sets the scale, the effect tier and the shadow filtering, both ways', async (t) => {
  const { viewer, loop } = await setup(t);
  const { EFFECT_TIERS, SCALE_FLOOR } = await import('../src/scene/adaptiveResolution');
  const { ShadowGenerator } = await import('@babylonjs/core/Lights/Shadows/shadowGenerator');
  const shadow = (viewer as unknown as { shadow: InstanceType<typeof ShadowGenerator> }).shadow;
  const reported: { view: string; scale: number; tier: number }[] = [];
  viewer.onQualityChange = (view, start) => reported.push({ view, ...start });
  viewer.setQuality('low', {});
  viewer.requestRender();
  loop();
  assert.equal(viewer.currentRenderScale, SCALE_FLOOR);
  assert.equal(viewer.currentEffectTier, EFFECT_TIERS);
  assert.equal(shadow.filteringQuality, ShadowGenerator.QUALITY_LOW);
  assert.deepEqual(reported.at(-1), { view: 'overview', scale: SCALE_FLOOR, tier: EFFECT_TIERS });
  viewer.setQuality('high', {});
  viewer.requestRender();
  loop();
  assert.equal(viewer.currentRenderScale, 1);
  assert.equal(viewer.currentEffectTier, 0);
  assert.equal(shadow.filteringQuality, ShadowGenerator.QUALITY_MEDIUM);
});

test('materials carry the Visite jitter plugin, disabled, before and after a visit', async (t) => {
  const { viewer, loop } = await setup(t);
  const { TAAMaterialManager } =
    await import('@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/taaMaterialManager');
  const { PBRMaterial } = await import('@babylonjs/core/Materials/PBR/pbrMaterial');
  const scene = viewer.scene;
  const jitter = (material: { pluginManager?: { getPlugin(name: string): unknown } }) =>
    material.pluginManager?.getPlugin('TAAJitter') as { isEnabled: boolean } | undefined;
  const armed = () =>
    scene.materials.filter((m) => m.pluginManager).every((m) => jitter(m)?.isEnabled === false);
  assert.ok(armed(), 'the start-up programs already have the plugin marker');
  // A walk's temporal pass brings its own manager, and its disposal unregisters the plugin.
  new TAAMaterialManager(scene).dispose();
  (
    viewer as unknown as { viewEffects: { releaseWalkPipelines(): void } }
  ).viewEffects.releaseWalkPipelines();
  const later = new PBRMaterial('later', scene);
  viewer.requestRender();
  loop();
  assert.ok(jitter(later)?.isEnabled === false, 'a material made after the visit gets it too');
  assert.ok(armed());
});

test('the overview asks for every cutaway state’s programs before the first one is linked', async (t) => {
  let linked = false;
  const { viewer, engine } = await setup(t, {
    beforeLoad: (engine) => {
      const ready = engine.areAllEffectsReady.bind(engine);
      t.mock.method(engine, 'areAllEffectsReady', () => linked && ready());
    },
    wait: false,
  });
  for (let frame = 0; frame < 6; frame++) await new Promise((resolve) => setTimeout(resolve, 0));
  const requested = Object.keys(
    (engine as unknown as { _compiledEffects: object })._compiledEffects,
  );
  assert.ok(
    requested.some((key) => key.includes('CLIPPLANE')),
    'the lowered walls compile alongside the full ones',
  );
  linked = true;
  await viewer.whenReady();
});

test('a held picture survives a rebuild: no overlay, dropped once the new scene is drawn', async (t) => {
  const { viewer, loop } = await setup(t);
  const { validateProject } = await import('../src/model/validate');
  const project = validateProject(
    JSON.parse(
      await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
    ),
  );
  const overlay: boolean[] = [];
  viewer.onPreparing = (active) => overlay.push(active);
  const copies = () => document.querySelectorAll('.held-frame').length;
  let dropped = 0;
  viewer.holdImage(() => dropped++);
  viewer.load(project);
  const rebuilt = viewer.scene;
  let drawn = 0;
  rebuilt.onAfterRenderObservable.add(() => drawn++);
  // The first turn of the loop starts the preparation, whose images stay under the copy.
  loop();
  assert.deepEqual([copies(), dropped], [1, 0]);
  await viewer.whenReady();
  assert.deepEqual([copies(), dropped], [1, 0], 'warm-up images do not count');
  assert.ok(!overlay.includes(true), 'the opaque overlay would hide the held picture');
  const pending = {};
  rebuilt.addPendingData(pending);
  loop();
  loop();
  assert.equal(dropped, 0, 'pending texture uploads keep the old picture on screen');
  rebuilt.removePendingData(pending);
  const warmUp = drawn;
  loop();
  assert.deepEqual([copies(), dropped], [1, 0]);
  loop();
  assert.equal(drawn, warmUp + 2);
  assert.deepEqual([copies(), dropped], [0, 1]);
});
