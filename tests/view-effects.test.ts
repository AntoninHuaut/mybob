import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { OCCLUSION_FADE_MS, ViewEffects } from '../src/scene/viewEffects';
import { BLOOM_TIER, SHADOW_TIER } from '../src/scene/adaptiveResolution';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { createOrbitBloom } from '../src/scene/interiorAmbience';
import { TAAMaterialManager } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/taaMaterialManager';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';

test('ten Plan round trips keep the orbit post-processes without rebuilding bloom', (t) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new UniversalCamera('orbit', Vector3.Zero(), scene);
  const build = t.mock.method(
    DefaultRenderingPipeline.prototype as unknown as { _buildPipeline(): void },
    '_buildPipeline',
  );
  const effects = new ViewEffects(scene, {
    environment: () => undefined,
    taa: () => undefined,
    occlusion: () => undefined,
    bloom: () => undefined,
    orbitBloom: createOrbitBloom,
  });
  try {
    effects.updateOrbit(true, camera);
    const processes = camera._postProcesses.filter(Boolean);
    const builds = build.mock.callCount();
    assert.ok(processes.length > 0);
    for (let i = 0; i < 10; i++) {
      effects.updateOrbit(false, camera);
      effects.updateOrbit(false, camera);
      assert.equal(camera._postProcesses.filter(Boolean).length, 0, 'Plan has no bloom passes');
      effects.updateOrbit(true, camera);
      effects.updateOrbit(true, camera);
      assert.deepEqual(camera._postProcesses.filter(Boolean), processes);
    }
    assert.equal(build.mock.callCount(), builds, 'no rebuild after initial configuration');
    assert.ok(
      processes.every((process) => process?.getEffect()),
      'shaders remain owned',
    );
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

function setup() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const screen = new UniversalCamera('screen', Vector3.Zero(), scene);
  const headset = new UniversalCamera('headset', Vector3.Zero(), scene);
  const environment = new Texture(null, scene);
  const calls: string[] = [];
  const resources: {
    name: string;
    samples: number;
    expensiveBlur: boolean;
    totalStrength: number;
    bloomEnabled: boolean;
    disposals: number;
    dispose(): void;
  }[] = [];
  const create = (name: string, camera: Camera) => {
    calls.push(`${name}:${camera.name}`);
    const resource = {
      name,
      samples: 16,
      expensiveBlur: true,
      totalStrength: 0.6,
      bloomEnabled: true,
      disposals: 0,
      dispose() {
        this.disposals++;
        calls.push(`dispose:${name}:${camera.name}`);
      },
    };
    resources.push(resource);
    return resource;
  };
  const effects = new ViewEffects(scene, {
    environment() {
      calls.push('environment');
      return environment;
    },
    taa: (_, camera) => create('taa', camera),
    occlusion: (_, camera) => create('occlusion', camera),
    bloom: (_, camera) => create('bloom', camera),
    orbitBloom: (_, camera) => create('orbit', camera),
  });
  const state = {
    active: true,
    camera: screen,
    headset: false,
    effectTier: 0,
  };
  return { engine, scene, screen, headset, effects, state, environment, calls, resources };
}

test('walk effects release their environment on exit and preserve a later owner', () => {
  const { engine, scene, effects, state, environment, calls } = setup();
  const original = new Texture(null, scene);
  scene.environmentTexture = original;
  scene.environmentIntensity = 0.4;
  try {
    effects.updateWalk(state);
    effects.updateWalk(state);
    assert.equal(scene.environmentTexture, environment);
    const daylight = scene.environmentIntensity;
    effects.updateEnvironment('walk', Vector3.Up(), -12);
    assert.ok(scene.environmentIntensity < daylight / 4, 'an unlit room is dark at night');
    effects.updateEnvironment('walk', Vector3.Down(), 35);
    assert.equal(scene.environmentIntensity, daylight);
    effects.updateEnvironment('walk', Vector3.Up(), -12);
    effects.updateEnvironment('walk', Vector3.Down());
    assert.equal(scene.environmentIntensity, daylight);
    assert.deepEqual(calls, ['environment', 'taa:screen', 'occlusion:screen', 'bloom:screen']);
    effects.updateWalk({ ...state, active: false });
    assert.equal(scene.environmentTexture, null);
    assert.equal(scene.environmentIntensity, 1);
    effects.updateWalk(state);
    effects.updateWalk({ ...state, active: false });
    assert.equal(scene.environmentTexture, null);
    assert.equal(scene.environmentIntensity, 1);
    assert.equal(calls.filter((call) => call === 'environment').length, 1);
    assert.deepEqual(effects.status(false), { environment: false, occlusion: 'idle' });
    effects.updateWalk(state);
    const replacement = new Texture(null, scene);
    scene.environmentTexture = replacement;
    scene.environmentIntensity = 0.7;
    effects.updateWalk({ ...state, active: false });
    assert.equal(scene.environmentTexture, replacement, 'preserve a later environment owner');
    assert.equal(scene.environmentIntensity, 0.7);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('the headset drops the screen chain and builds no post-processing of its own', () => {
  const { engine, scene, effects, state, headset, calls, resources } = setup();
  try {
    effects.updateWalk(state);
    calls.length = 0;
    effects.updateWalk({ ...state, camera: headset, headset: true });
    assert.deepEqual(calls, [
      'dispose:occlusion:screen',
      'dispose:taa:screen',
      'dispose:bloom:screen',
    ]);
    effects.updateWalk({ ...state, camera: headset, headset: true });
    assert.equal(calls.length, 3, 'staying in the headset builds nothing');
    assert.ok(resources.every((resource) => resource.disposals === 1));
    effects.updateWalk(state);
    assert.deepEqual(calls.slice(-3), ['taa:screen', 'occlusion:screen', 'bloom:screen']);
    effects.updateOrbit(true, state.camera);
    effects.updateOrbit(false, state.camera);
    assert.equal(resources.at(-1)!.bloomEnabled, true, 'detaching does not rebuild bloom');
    effects.dispose();
    effects.dispose();
    assert.ok(resources.every((resource) => resource.disposals === 1));
    const count = calls.length;
    scene.dispose();
    assert.equal(calls.length, count, 'scene disposal does not repeat explicit cleanup');
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('the effect tier fades the occlusion out and never recreates it', () => {
  const { engine, scene, effects, state, resources, calls } = setup();
  try {
    effects.updateWalk({ ...state, effectTier: 0 });
    assert.equal(
      resources[0].samples,
      16,
      'the sample count costs nothing per image: no tier lowers it',
    );
    assert.equal(resources[1].samples, 16, 'the occlusion is never degraded');
    assert.equal(resources[1].expensiveBlur, true);
    assert.equal(resources[1].totalStrength, 0.6);
    const fade = OCCLUSION_FADE_MS;
    assert.equal(effects.applyEffectTier(1, 1000), true);
    assert.equal(resources[1].totalStrength, 0.6, 'the fade starts from the full strength');
    assert.equal(effects.applyEffectTier(1, 1000 + fade / 2), true);
    assert.ok(Math.abs(resources[1].totalStrength - 0.3) < 1e-9, 'half way, half the strength');
    assert.equal(resources[1].disposals, 0, 'still there while it fades');
    assert.equal(effects.applyEffectTier(1, 1000 + fade), true);
    assert.equal(resources[1].disposals, 1);
    assert.equal(effects.applyEffectTier(1, 1000 + fade * 2), false);
    effects.updateWalk({ ...state, effectTier: 1 });
    assert.equal(calls.filter((call) => call === 'occlusion:screen').length, 1);
    scene.dispose();
    assert.ok(resources.every((resource) => resource.disposals === 1));
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('the bloom tier removes the walk and orbit blooms, and only a lower tier builds them again', (t) => {
  const { engine, scene, effects, state, calls } = setup();
  t.mock.method(scene, 'getFrameId', () => 0);
  const manager = scene.postProcessRenderPipelineManager;
  t.mock.method(manager, 'detachCamerasFromRenderPipeline', (name: string) =>
    calls.push(`detach:${name}`),
  );
  try {
    effects.updateWalk({ ...state, effectTier: SHADOW_TIER });
    assert.ok(calls.includes('bloom:screen'), 'the shadow tier keeps the bloom');
    calls.length = 0;
    effects.applyEffectTier(BLOOM_TIER, 0);
    assert.ok(calls.includes('dispose:bloom:screen'));
    effects.updateWalk({ ...state, effectTier: BLOOM_TIER });
    assert.ok(!calls.includes('bloom:screen'), 'not rebuilt while the tier holds');
    effects.releaseWalkPipelines();
    effects.updateWalk({ ...state, effectTier: 0 });
    assert.ok(calls.includes('bloom:screen'), '« Haute » chosen again brings it back');

    calls.length = 0;
    effects.updateOrbit(true, state.camera, { effectTier: BLOOM_TIER });
    assert.ok(!calls.some((call) => call.startsWith('orbit:')), 'no orbit bloom at the tier');
    effects.updateOrbit(true, state.camera, { effectTier: 0 });
    assert.ok(calls.includes('orbit:screen'));
    calls.length = 0;
    effects.applyEffectTier(BLOOM_TIER, 0);
    assert.ok(calls.includes('detach:orbit-bloom') && calls.includes('dispose:orbit:screen'));
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('unavailable environment and occlusion are remembered only for their scene', () => {
  const engine = new NullEngine();
  let environments = 0;
  let occlusions = 0;
  try {
    for (let i = 0; i < 2; i++) {
      const scene = new Scene(engine);
      const camera = new UniversalCamera('walk', Vector3.Zero(), scene);
      const effects = new ViewEffects(scene, {
        environment() {
          environments++;
          return undefined;
        },
        occlusion() {
          occlusions++;
          return undefined;
        },
        taa: () => undefined,
        bloom: () => undefined,
        orbitBloom: () => undefined,
      });
      const state = { active: true, camera, headset: false, effectTier: 0 };
      for (let entry = 0; entry < 3; entry++) {
        effects.updateWalk(state);
        assert.deepEqual(effects.status(true), { environment: false, occlusion: 'unavailable' });
        effects.updateWalk({ ...state, active: false });
      }
      scene.dispose();
    }
    assert.equal(environments, 2);
    assert.equal(occlusions, 2);
  } finally {
    engine.dispose();
  }
});

test('mode environment selection reuses sky, removes it in Plan and disposes once', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  let builds = 0;
  const sky = new Texture(null, scene);
  const effects = new ViewEffects(
    scene,
    {
      environment: () => undefined,
      taa: () => undefined,
      occlusion: () => undefined,
      bloom: () => undefined,
      orbitBloom: () => undefined,
    },
    () => {
      builds++;
      return sky;
    },
  );
  try {
    const direction = new Vector3(-1, -1, 0);
    effects.updateEnvironment('overview', direction);
    assert.equal(scene.environmentTexture, sky);
    effects.updateEnvironment('plan', direction);
    assert.equal(scene.environmentTexture, null);
    effects.updateEnvironment('overview', direction);
    assert.equal(scene.environmentTexture, sky);
    assert.equal(builds, 1);
    effects.dispose();
    assert.equal(scene.environmentTexture, null);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('solar rebuilds coalesce snapshots, invalidate rendering and dispose replaced textures once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const directions: number[][] = [];
  const textures: Texture[] = [];
  const disposals: ReturnType<typeof t.mock.method>[] = [];
  let invalidations = 0;
  const effects = new ViewEffects(
    scene,
    undefined,
    (_scene, direction) => {
      directions.push(direction.asArray());
      const texture = new Texture(null, scene);
      textures.push(texture);
      disposals.push(t.mock.method(texture, 'dispose'));
      return texture;
    },
    () => invalidations++,
  );
  try {
    effects.updateEnvironment('overview', new Vector3(0, -1, 0));
    assert.equal(effects.status(false).environment, true);
    const latest = new Vector3(1, -1, 0);
    effects.updateEnvironment('overview', new Vector3(-1, -1, 0));
    t.mock.timers.tick(100);
    effects.updateEnvironment('overview', latest);
    latest.set(99, 99, 99);
    t.mock.timers.tick(149);
    assert.equal(textures.length, 1);
    t.mock.timers.tick(1);
    assert.deepEqual(directions, [
      [0, -1, 0],
      [1, -1, 0],
    ]);
    assert.equal(invalidations, 2, 'async replacement requests a frame');
    assert.equal(disposals[0].mock.callCount(), 1);
    effects.updateEnvironment('overview', new Vector3(1, -1, 0));
    t.mock.timers.tick(1000);
    assert.equal(textures.length, 2, 'snapshot key agrees with generated texture');
    effects.dispose();
    effects.dispose();
    assert.equal(disposals[0].mock.callCount(), 1);
    assert.equal(disposals[1].mock.callCount(), 1);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('the garden seen from the visit follows a change of sun', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const engine = new NullEngine();
  const scene = new Scene(engine);
  let builds = 0;
  const effects = new ViewEffects(scene, undefined, () => {
    builds++;
    return new Texture(null, scene);
  });
  try {
    const hedge = new PBRMaterial('hedge', scene);
    effects.setExteriorMaterials([hedge]);
    effects.updateEnvironment('overview', new Vector3(0, -1, 0));
    const day = hedge.reflectionTexture;
    const rooms = new Texture(null, scene);
    scene.environmentTexture = rooms;
    scene.environmentIntensity = 0.7;
    effects.updateEnvironment('walk', new Vector3(0, -1, 0));
    t.mock.timers.tick(1000);
    assert.equal(builds, 1, 'entering the visit builds nothing');
    effects.updateEnvironment('walk', new Vector3(1, 1, 0), -12);
    t.mock.timers.tick(1000);
    assert.equal(builds, 2);
    assert.ok(hedge.reflectionTexture && hedge.reflectionTexture !== day);
    assert.equal(scene.environmentTexture, rooms, 'the rooms keep their own light');
    assert.equal(scene.environmentIntensity, 0.7);
    scene.environmentTexture = hedge.reflectionTexture;
    effects.updateEnvironment('walk', new Vector3(0, -1, 0));
    t.mock.timers.tick(1000);
    assert.equal(scene.environmentTexture, hedge.reflectionTexture, 'never a disposed sky');
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('Plan, walk and scene disposal cancel pending solar work', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const engine = new NullEngine();
  for (const exit of ['plan', 'walk', 'dispose'] as const) {
    const scene = new Scene(engine);
    let builds = 0,
      invalidations = 0;
    const effects = new ViewEffects(
      scene,
      undefined,
      () => {
        builds++;
        return new Texture(null, scene);
      },
      () => invalidations++,
    );
    effects.updateEnvironment('overview', new Vector3(0, -1, 0));
    effects.updateEnvironment('overview', new Vector3(1, -1, 0));
    if (exit === 'dispose') scene.dispose();
    else effects.updateEnvironment(exit, new Vector3(1, -1, 0));
    const selected = scene.environmentTexture;
    t.mock.timers.tick(1000);
    assert.equal(builds, 1, exit);
    assert.equal(invalidations, 1, exit);
    assert.equal(scene.environmentTexture, selected, exit);
    if (exit === 'plan') assert.equal(effects.status(false).environment, false);
    effects.dispose();
    scene.dispose();
  }
  engine.dispose();
});

test('orbit temporal refinement waits for a rendered frame and precedes reused bloom', (t) => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    camera = new UniversalCamera('orbit', Vector3.Zero(), scene);
  let frame = 0;
  t.mock.method(scene, 'getFrameId', () => frame);
  const calls: string[] = [];
  const temporal = {
    samples: 16,
    isEnabled: true,
    factor: 0.05,
    disableOnCameraMove: true,
    dispose: () => calls.push('dispose:taa'),
  };
  const bloom = { bloomEnabled: true, dispose: () => calls.push('dispose:bloom') };
  const factories = {
    environment: () => undefined,
    taa: () => undefined,
    occlusion: () => undefined,
    bloom: () => undefined,
    orbitBloom: () => {
      calls.push('bloom');
      return bloom;
    },
    orbitTaa: () => {
      calls.push('taa');
      return temporal;
    },
  };
  const effects = new ViewEffects(scene, factories);
  try {
    effects.updateOrbit(true, camera);
    assert.deepEqual(
      calls,
      ['bloom'],
      'initial frame can render without unsupported temporal setup',
    );
    frame = 1;
    effects.updateOrbit(true, camera);
    assert.deepEqual(
      calls,
      ['bloom', 'dispose:bloom', 'taa', 'bloom'],
      'first supported temporal chain precedes bloom',
    );
    effects.updateOrbit(false, camera);
    assert.equal(temporal.isEnabled, false, 'Plan detaches temporal refinement');
    effects.updateOrbit(true, camera);
    assert.equal(temporal.isEnabled, true);
    effects.applyEffectTier(1);
    assert.equal(temporal.samples, 16, 'orbit refinement is outside walk tiers');
    effects.dispose();
    effects.dispose();
    assert.equal(calls.filter((c) => c === 'dispose:taa').length, 1);
    assert.equal(
      calls.filter((c) => c === 'bloom').length,
      2,
      'only the initial order correction rebuilds bloom',
    );
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

import { createOrbitFxaa, createOrbitTaa } from '../src/scene/interiorAmbience';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';

test('real orbit temporal chain keeps motion MSAA and precedes bloom across Plan round trips', (t) => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    camera = new UniversalCamera('orbit', Vector3.Zero(), scene);
  engine.getCaps().texelFetch = true;
  t.mock.method(scene, 'getFrameId', () => 1);
  let temporal: ReturnType<typeof createOrbitTaa>;
  const effects = new ViewEffects(scene, {
    environment: () => undefined,
    taa: () => undefined,
    occlusion: () => undefined,
    bloom: () => undefined,
    orbitTaa: (s, c) => (temporal = createOrbitTaa(s, c)),
    orbitBloom: createOrbitBloom,
  });
  try {
    effects.updateOrbit(true, camera);
    assert.ok(temporal, 'capable engine creates temporal pipeline');
    assert.equal(temporal.samples, 16);
    assert.equal(temporal.msaaSamples, 4);
    assert.equal(temporal.disableOnCameraMove, true);
    assert.equal(temporal.reprojectHistory, false, 'orbit has no velocity pre-pass cost');
    const chain = camera._postProcesses.filter(Boolean);
    assert.deepEqual(
      chain.slice(0, 2).map((p) => p!.name),
      ['TAA', 'TAAPass'],
    );
    assert.ok(chain.length > 2);
    for (let i = 0; i < 3; i++) {
      effects.updateOrbit(false, camera);
      assert.equal(camera._postProcesses.filter(Boolean).length, 0);
      effects.updateOrbit(true, camera);
      assert.deepEqual(camera._postProcesses.filter(Boolean), chain);
    }
    let count = 0;
    const dispose = t.mock.method(temporal, 'dispose');
    effects.renderCapture(() => {
      count++;
      assert.equal(temporal!.factor, 1 / count);
      assert.equal(temporal!.disableOnCameraMove, false);
    });
    assert.equal(count, 16);
    assert.equal(temporal.disableOnCameraMove, true);
    const originalFactor = temporal.factor;
    assert.throws(
      () =>
        effects.renderCapture(() => {
          throw new Error('capture aborted');
        }),
      /capture aborted/,
    );
    assert.equal(temporal.factor, originalFactor);
    assert.equal(temporal.disableOnCameraMove, true);
    effects.dispose();
    effects.dispose();
    assert.equal(dispose.mock.callCount(), 1);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

import { RenderScheduler } from '../src/scene/renderScheduler';
test('orbit setup invalidates once and still reaches the scheduler idle state', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    camera = new UniversalCamera('orbit', Vector3.Zero(), scene);
  const scheduler = new RenderScheduler();
  let invalidations = 0;
  scene.getFrameId = () => 1;
  const effects = new ViewEffects(
    scene,
    {
      environment: () => undefined,
      taa: () => undefined,
      occlusion: () => undefined,
      bloom: () => undefined,
      orbitBloom: () => undefined,
      orbitTaa: () => ({
        samples: 16,
        isEnabled: true,
        factor: 0.05,
        disableOnCameraMove: true,
        dispose() {},
      }),
    },
    undefined,
    () => {
      invalidations++;
      scheduler.request();
    },
  );
  try {
    effects.updateOrbit(true, camera);
    let rendered = 0;
    for (let frame = 0; frame < 100; frame++) {
      if (scheduler.shouldRender(frame * 8, [1], () => false)) {
        rendered++;
        effects.updateOrbit(true, camera);
      }
    }
    assert.equal(invalidations, 1);
    assert.equal(rendered, 32);
    assert.equal(scheduler.idle, true);
  } finally {
    effects.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('temporal effects are reported while the visit chain or the orbit refinement is on screen', () => {
  const { engine, scene, screen, effects, state } = setup();
  try {
    assert.equal(effects.temporalActive, false, 'nothing before the visit');
    effects.updateWalk({ ...state, effectTier: 0 });
    assert.equal(effects.temporalActive, true, 'the visit TAA and occlusion');
    effects.updateWalk({ ...state, active: false });
    assert.equal(effects.temporalActive, false, 'released with the visit');
    void screen;
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('the orbit refinement counts only while enabled, so Plan keeps its idle redraw', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new UniversalCamera('orbit', new Vector3(), scene);
  const temporal = {
    samples: 16,
    isEnabled: true,
    factor: 0.1,
    disableOnCameraMove: true,
    dispose() {},
  };
  const effects = new ViewEffects(scene, {
    environment: () => undefined,
    taa: () => undefined,
    occlusion: () => undefined,
    bloom: () => undefined,
    orbitBloom: () => undefined,
    orbitTaa: () => temporal,
  });
  try {
    scene.render();
    effects.updateOrbit(true, camera);
    assert.equal(effects.temporalActive, true);
    effects.updateOrbit(false, camera);
    assert.equal(effects.temporalActive, false);
  } finally {
    effects.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('leaving the walk switches the temporal jitter plugin off before the pipeline is disposed', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new UniversalCamera('walk', Vector3.Zero(), scene);
  const order: string[] = [];
  const fake = {
    samples: 16,
    reprojectHistory: true,
    dispose() {
      order.push(`dispose:${this.reprojectHistory}`);
    },
  };
  const effects = new ViewEffects(scene, {
    environment: () => undefined,
    taa: () => fake,
    occlusion: () => undefined,
    bloom: () => undefined,
    orbitBloom: () => undefined,
  });
  try {
    effects.updateWalk({
      active: true,
      camera,
      headset: false,
      effectTier: 0,
    });
    effects.releaseWalkPipelines();
    assert.deepEqual(order, ['dispose:false']);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('the temporal jitter plugin only changes the materials while its manager is enabled', () => {
  // NullEngine has no prepass, so the walk pipeline never builds its manager here:
  // this pins the Babylon behaviour `reprojectHistory = false` relies on, in `releaseWalkPipelines`.
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const material = new PBRMaterial('wall', scene);
  const manager = new TAAMaterialManager(scene);
  const plugin = () => material.pluginManager?.getPlugin('TAAJitter') as { isEnabled: boolean };
  try {
    assert.equal(plugin().isEnabled, true, 'the walk jitters its materials');
    manager.isEnabled = false;
    assert.equal(plugin().isEnabled, false, 'switched off, the materials have their usual defines');
  } finally {
    manager.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('Vue 3D occlusion sits between the orbit refinement and the bloom, leaves with Vue 3D and fades at the last tier', (t) => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    camera = new UniversalCamera('orbit', Vector3.Zero(), scene);
  t.mock.method(scene, 'getFrameId', () => 1);
  const calls: string[] = [];
  const manager = scene.postProcessRenderPipelineManager;
  t.mock.method(manager, 'attachCamerasToRenderPipeline', (name: string) =>
    calls.push(`attach:${name}`),
  );
  t.mock.method(manager, 'detachCamerasFromRenderPipeline', (name: string) =>
    calls.push(`detach:${name}`),
  );
  t.mock.method(scene, 'disablePrePassRenderer', () => calls.push('prepass:off'));
  const temporal = {
    samples: 16,
    isEnabled: true,
    factor: 0.05,
    disableOnCameraMove: true,
    dispose: () => calls.push('dispose:taa'),
  };
  let occlusions = 0;
  const effects = new ViewEffects(scene, {
    environment: () => undefined,
    taa: () => undefined,
    occlusion: () => undefined,
    bloom: () => undefined,
    orbitTaa: () => {
      calls.push('taa');
      return temporal;
    },
    orbitBloom: () => {
      calls.push('bloom');
      return { bloomEnabled: true, dispose: () => calls.push('dispose:bloom') };
    },
    orbitOcclusion: () => {
      calls.push('occlusion');
      occlusions++;
      return { totalStrength: 0.6, dispose: () => calls.push('dispose:occlusion') };
    },
  });
  const vue3d = { occlusion: true, effectTier: 0 };
  try {
    effects.updateOrbit(true, camera, vue3d);
    assert.deepEqual(calls, ['taa', 'occlusion', 'bloom'], 'refinement, occlusion, then bloom');
    assert.equal(effects.status(false).occlusion, 'active', 'reported outside the visit');
    calls.length = 0;
    effects.updateOrbit(true, camera, vue3d);
    assert.equal(calls.length, 0, 'every frame calls it: nothing is rebuilt');

    effects.updateOrbit(true, camera, { occlusion: false, effectTier: 0 });
    assert.deepEqual(
      calls,
      ['dispose:occlusion', 'prepass:off'],
      'the highest effect tier has none',
    );
    calls.length = 0;
    effects.updateOrbit(true, camera, vue3d);
    assert.deepEqual(
      calls,
      ['detach:orbit-bloom', 'occlusion', 'attach:orbit-bloom'],
      'back in Vue 3D, the bloom is attached again after the occlusion',
    );

    calls.length = 0;
    effects.releaseWalkPipelines();
    assert.ok(!calls.includes('prepass:off'), 'leaving the walk keeps the prepass Vue 3D reads');

    calls.length = 0;
    effects.updateOrbit(false, camera, vue3d);
    assert.ok(calls.includes('dispose:occlusion'), 'the plan has none');
    assert.equal(effects.status(false).occlusion, 'idle');

    effects.updateOrbit(true, camera, vue3d);
    assert.equal(occlusions, 3);
    assert.ok(effects.applyEffectTier(1, 0), 'the last tier starts a fade');
    effects.applyEffectTier(1, OCCLUSION_FADE_MS / 2);
    calls.length = 0;
    assert.ok(effects.applyEffectTier(1, OCCLUSION_FADE_MS));
    assert.ok(calls.includes('dispose:occlusion'), 'gone at the end of the fade');
    effects.updateOrbit(true, camera, { occlusion: true, effectTier: 1 });
    assert.equal(occlusions, 3, 'never rebuilt once the tier removed it');
    assert.equal(effects.applyEffectTier(1, OCCLUSION_FADE_MS * 2), false);

    // « Haute » chosen while a fade is under way: the occlusion comes back whole, not faded.
    effects.updateOrbit(true, camera, vue3d);
    assert.equal(occlusions, 4);
    effects.applyEffectTier(1, 0);
    effects.applyEffectTier(1, OCCLUSION_FADE_MS / 2);
    calls.length = 0;
    assert.equal(effects.applyEffectTier(0, OCCLUSION_FADE_MS / 2), true);
    assert.ok(calls.includes('dispose:occlusion'), 'the half-faded occlusion is released');
    effects.updateOrbit(true, camera, vue3d);
    assert.equal(occlusions, 5, 'built again at full strength');
  } finally {
    effects.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('a discrete GPU multisamples Vue 3D, and the visit that shares its prepass does not inherit it', (t) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const orbit = new UniversalCamera('orbit', Vector3.Zero(), scene);
  const walk = new UniversalCamera('walk', Vector3.Zero(), scene);
  const prePass = { samples: 1 };
  t.mock.getter(scene, 'prePassRenderer', () => prePass as unknown as typeof scene.prePassRenderer);
  t.mock.method(scene, 'disablePrePassRenderer', () => {});
  const effects = new ViewEffects(scene, {
    environment: () => undefined,
    taa: () => ({ samples: 16, dispose() {} }),
    occlusion: () => undefined,
    bloom: () => undefined,
    orbitBloom: () => undefined,
    orbitOcclusion: (_scene, _camera, multisampled) => {
      prePass.samples = multisampled ? 4 : 1;
      return { totalStrength: 0.6, dispose() {} };
    },
  });
  try {
    effects.updateOrbit(true, orbit, { occlusion: true });
    assert.equal(prePass.samples, 1, 'any other GPU keeps a single sample');
    effects.updateOrbit(false, orbit);
    effects.updateOrbit(true, orbit, { occlusion: true, multisampled: true });
    assert.equal(prePass.samples, 4);
    // The mode change prepares the visit before it releases Vue 3D.
    effects.updateWalk({ active: true, camera: walk, headset: false, effectTier: 2 });
    effects.updateOrbit(false, orbit, { multisampled: true });
    assert.equal(prePass.samples, 1);
  } finally {
    effects.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('orbit FXAA sits at the tail after TAA and occlusion, survives Plan and Exterior round trips, and disposes once', (t) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new UniversalCamera('orbit', Vector3.Zero(), scene);
  engine.getCaps().texelFetch = true;
  t.mock.method(scene, 'getFrameId', () => 1);
  let fxaaBuilds = 0;
  let fxaa: ReturnType<typeof createOrbitFxaa>;
  let occlusionProcess: PostProcess | undefined;
  const effects = new ViewEffects(scene, {
    environment: () => undefined,
    taa: () => undefined,
    occlusion: () => undefined,
    bloom: () => undefined,
    orbitBloom: () => undefined,
    orbitTaa: createOrbitTaa,
    orbitOcclusion: (_s, c) => {
      occlusionProcess = new PostProcess('mock-ssao', 'pass', null, null, 1, c);
      return {
        totalStrength: 0.6,
        dispose() {
          occlusionProcess?.dispose(c);
          occlusionProcess = undefined;
        },
      };
    },
    orbitFxaa: (s, c) => {
      fxaaBuilds++;
      fxaa = createOrbitFxaa(s, c);
      return fxaa;
    },
  });
  const activeNames = () =>
    camera._postProcesses.filter((p): p is PostProcess => p !== null).map((p) => p.name);
  const vue3d = { occlusion: true, hardwareRenderer: true, effectTier: 0 };
  const exterior = { occlusion: false, hardwareRenderer: true, effectTier: 0 };
  try {
    effects.updateOrbit(true, camera, vue3d);
    assert.ok(fxaa, 'capable engine creates orbit FXAA');
    assert.deepEqual(activeNames(), ['TAA', 'TAAPass', 'mock-ssao', 'orbit-fxaa']);
    const fxaaInstance = fxaa;

    // Plan detaches all orbit passes without disposing FXAA.
    effects.updateOrbit(false, camera, vue3d);
    assert.deepEqual(activeNames(), []);

    // Re-entering Vue 3D restores the exact order without rebuilding FXAA.
    effects.updateOrbit(true, camera, vue3d);
    assert.deepEqual(activeNames(), ['TAA', 'TAAPass', 'mock-ssao', 'orbit-fxaa']);
    assert.equal(fxaaBuilds, 1, 'FXAA is preserved across Plan switches');
    assert.equal(camera._postProcesses.filter(Boolean).at(-1), fxaaInstance);

    // Extérieur drops occlusion while keeping TAA -> FXAA, and resets view history on the cut.
    let historyResets = 0;
    t.mock.method(camera, 'resetViewHistory', () => {
      historyResets++;
    });
    effects.updateOrbit(true, camera, exterior);
    assert.deepEqual(activeNames(), ['TAA', 'TAAPass', 'orbit-fxaa']);
    assert.equal(historyResets, 1, 'switching from Vue 3D to Extérieur drops stale TAA history');
    effects.updateOrbit(true, camera, exterior);
    assert.equal(historyResets, 1, 'steady frames in Extérieur do not keep resetting TAA history');

    // Returning to Vue 3D detaches FXAA before adding occlusion, then reattaches FXAA last.
    effects.updateOrbit(true, camera, vue3d);
    assert.deepEqual(activeNames(), ['TAA', 'TAAPass', 'mock-ssao', 'orbit-fxaa']);
    assert.equal(historyResets, 2, 'switching from Extérieur to Vue 3D drops stale TAA history');
    assert.equal(fxaaBuilds, 1);

    const disposeFxaa = t.mock.method(fxaaInstance, 'dispose');
    effects.dispose();
    effects.dispose();
    assert.equal(disposeFxaa.mock.callCount(), 1, 'FXAA is disposed once');
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('software renderers gate off orbit TAA, occlusion and FXAA so canvas MSAA runs with zero post-process cost', (t) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new UniversalCamera('orbit', Vector3.Zero(), scene);
  engine.getCaps().texelFetch = true;
  t.mock.method(scene, 'getFrameId', () => 1);
  const created: string[] = [];
  const effects = new ViewEffects(scene, {
    environment: () => undefined,
    taa: () => undefined,
    occlusion: () => undefined,
    bloom: () => undefined,
    orbitBloom: () => undefined,
    orbitTaa: (s, c) => {
      created.push('taa');
      return createOrbitTaa(s, c);
    },
    orbitOcclusion: () => {
      created.push('occlusion');
      return { totalStrength: 0.6, dispose() {} };
    },
    orbitFxaa: (s, c) => {
      created.push('fxaa');
      return createOrbitFxaa(s, c);
    },
  });
  try {
    effects.updateOrbit(true, camera, {
      occlusion: true,
      hardwareRenderer: false,
      effectTier: 0,
    });
    assert.deepEqual(created, [], 'software renderer builds zero orbit post-processes');
    assert.equal(camera._postProcesses.filter(Boolean).length, 0);
    assert.equal(effects.temporalActive, false);

    // If hardware effects were active first, switching to software gating turns all three off.
    effects.updateOrbit(true, camera, {
      occlusion: true,
      hardwareRenderer: true,
      effectTier: 0,
    });
    assert.deepEqual(created, ['taa', 'occlusion', 'fxaa']);
    assert.ok(camera._postProcesses.filter(Boolean).length > 0);
    assert.equal(effects.temporalActive, true);

    effects.updateOrbit(true, camera, {
      occlusion: true,
      hardwareRenderer: false,
      effectTier: 0,
    });
    assert.equal(camera._postProcesses.filter(Boolean).length, 0);
    assert.equal(effects.temporalActive, false);
  } finally {
    effects.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('a Vue 3D <-> maison fermée switch resets the TAA history even when occlusion stays on', () => {
  const { engine, scene, effects, screen } = setup();
  const resets: number[] = [];
  (screen as unknown as { resetViewHistory(): void }).resetViewHistory = () => void resets.push(1);
  try {
    effects.updateOrbit(true, screen, { occlusion: true });
    assert.equal(resets.length, 0, 'a first view owns no history to drop');
    effects.updateOrbit(true, screen, { occlusion: true, viewSwitched: true });
    assert.equal(resets.length, 1, 'the switched view drops the stale history');
    effects.updateOrbit(true, screen, { occlusion: true, viewSwitched: false });
    assert.equal(resets.length, 1, 'a stable view keeps its history');
    // The occlusion flip alone still resets: entering a view with the effect off and back.
    effects.updateOrbit(true, screen, { occlusion: false });
    assert.equal(resets.length, 2, 'the occlusion flip still resets the history');
  } finally {
    effects.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('a material created later joins the jitter manager in use, even when it replaces another', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.activeCamera = new UniversalCamera('walk', Vector3.Zero(), scene);
  const old = new PBRMaterial('old level', scene);
  const effects = new ViewEffects(scene);
  const manager = (material: PBRMaterial) =>
    (material.pluginManager?.getPlugin('TAAJitter') as { manager?: unknown } | null)?.manager;
  let walk: TAAMaterialManager | undefined;
  try {
    scene.render();
    old.dispose();
    const next = new PBRMaterial('new level', scene);
    scene.render();
    assert.ok(manager(next), 'as many materials as before, and still armed');
    walk = new TAAMaterialManager(scene);
    const furniture = new PBRMaterial('furniture', scene);
    scene.render();
    assert.equal(manager(furniture), walk, 'the visit smooths what was built during it');
  } finally {
    effects.dispose();
    walk?.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('leaving Vue 3D frees the images its refinement accumulated', (t) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new UniversalCamera('orbit', Vector3.Zero(), scene);
  t.mock.method(scene, 'getFrameId', () => 1);
  const freed: Camera[] = [];
  const orbitTaa = {
    samples: 16,
    factor: 0.05,
    isEnabled: true,
    disableOnCameraMove: true,
    dispose() {},
    _disposeHistoriesOf: (owner: Camera) => freed.push(owner),
  };
  const effects = new ViewEffects(scene, {
    environment: () => undefined,
    taa: () => undefined,
    occlusion: () => undefined,
    bloom: () => undefined,
    orbitBloom: () => undefined,
    orbitTaa: () => orbitTaa,
  });
  try {
    effects.updateOrbit(true, camera);
    assert.deepEqual(freed, []);
    effects.updateOrbit(false, camera);
    assert.deepEqual(freed, [camera]);
  } finally {
    effects.dispose();
    scene.dispose();
    engine.dispose();
  }
});
