import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import {
  activeRenderProfile,
  ARCHITECTURAL_RENDER_PROFILE,
  isArchitecturalActive,
  STANDARD_RENDER_PROFILE,
} from '../src/scene/architecturalMode';
import {
  ARCHITECTURAL_MODE_STORAGE,
  parseArchitecturalMode,
  serializeArchitecturalMode,
} from '../src/ui/architecturalModeState';
import { SceneLighting } from '../src/scene/sceneLighting';
import { ViewEffects } from '../src/scene/viewEffects';
import { OCCLUSION_TIER } from '../src/scene/adaptiveResolution';
import { appTemplate } from '../src/ui/appTemplate';
import type { Level } from '../src/model/types';
import type { SolarPosition } from '../src/scene/solar';

const level: Level = {
  id: 'rdc',
  name: 'Rez-de-chaussée',
  elevation: 0,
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
  walls: [],
};

test('parseArchitecturalMode defaults to false and round-trips through serializeArchitecturalMode', () => {
  assert.equal(ARCHITECTURAL_MODE_STORAGE, 'maison-atelier:architectural-mode:v1');
  assert.equal(parseArchitecturalMode(null), false);
  assert.equal(parseArchitecturalMode(''), false);
  assert.equal(parseArchitecturalMode('0'), false);
  assert.equal(parseArchitecturalMode('false'), false);
  assert.equal(parseArchitecturalMode('1'), true);
  assert.equal(parseArchitecturalMode('true'), true);
  assert.equal(serializeArchitecturalMode(false), '0');
  assert.equal(serializeArchitecturalMode(true), '1');
  assert.equal(parseArchitecturalMode(serializeArchitecturalMode(false)), false);
  assert.equal(parseArchitecturalMode(serializeArchitecturalMode(true)), true);
});

test('architectural profile activates only for desktop 3D views, never Plan or VR', () => {
  assert.equal(isArchitecturalActive(true, 'overview', false), true);
  assert.equal(isArchitecturalActive(true, 'walk', false), true);
  assert.equal(isArchitecturalActive(true, 'plan', false), false);
  assert.equal(isArchitecturalActive(true, 'walk', true), false);
  assert.equal(isArchitecturalActive(false, 'overview', false), false);
  assert.equal(activeRenderProfile(true, 'overview', false), ARCHITECTURAL_RENDER_PROFILE);
  assert.equal(activeRenderProfile(true, 'plan', false), STANDARD_RENDER_PROFILE);
  assert.equal(activeRenderProfile(true, 'walk', true), STANDARD_RENDER_PROFILE);
  assert.equal(activeRenderProfile(false, 'walk', false), STANDARD_RENDER_PROFILE);
});

test('SceneLighting sharpens standard 3D lighting in architectural mode while preserving Plan and Solar', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const sky = new HemisphericLight('sky', new Vector3(0.3, 1, -0.1), scene);
  const sun = new DirectionalLight('sun', new Vector3(0.5, -1, -0.45), scene);
  const lighting = new SceneLighting(scene, sky, sun);
  const nightSolar: SolarPosition = {
    altitudeDeg: -12,
    geometricAltitudeDeg: -12,
    azimuthDeg: 0,
    daylight: false,
    directionToSun: { x: 0, y: -0.2, z: 0.98 },
    lightDirection: { x: 0, y: 0.2, z: -0.98 },
  };
  try {
    lighting.apply('overview', level, undefined, true);
    assert.equal(sun.intensity, ARCHITECTURAL_RENDER_PROFILE.sunIntensity);
    assert.equal(sky.intensity, ARCHITECTURAL_RENDER_PROFILE.overviewHemisphericIntensity);

    lighting.apply('walk', level, undefined, true);
    assert.equal(sun.intensity, ARCHITECTURAL_RENDER_PROFILE.sunIntensity);
    assert.equal(sky.intensity, ARCHITECTURAL_RENDER_PROFILE.walkHemisphericIntensity);

    lighting.apply('plan', level, undefined, true);
    assert.equal(sun.intensity, 0);
    assert.equal(sky.intensity, 0.9);

    lighting.apply('walk', level, nightSolar, true);
    assert.equal(sun.intensity, 0);
    assert.equal(sky.intensity, 0.1);

    lighting.apply('overview', level, undefined, false);
    assert.equal(sun.intensity, STANDARD_RENDER_PROFILE.sunIntensity);
    assert.equal(sky.intensity, STANDARD_RENDER_PROFILE.overviewHemisphericIntensity);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('ViewEffects updates existing SSAO strength without adding extra pipelines or overriding VR/tier guards', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const screen = new UniversalCamera('screen', Vector3.Zero(), scene);
  const headset = new UniversalCamera('headset', Vector3.Zero(), scene);
  const occlusions: { name: string; totalStrength: number; dispose(): void }[] = [];
  const createOcclusion = (name: string, _camera: Camera) => {
    const pipeline = {
      name,
      totalStrength: STANDARD_RENDER_PROFILE.occlusionStrength,
      dispose() {},
    };
    occlusions.push(pipeline);
    return pipeline;
  };
  const effects = new ViewEffects(scene, {
    environment: () => undefined,
    taa: () => undefined,
    occlusion: (_, camera) => createOcclusion('walk', camera),
    bloom: () => undefined,
    orbitBloom: () => undefined,
    orbitOcclusion: (_, camera) => createOcclusion('orbit', camera),
  });
  try {
    effects.setOcclusionStrength(ARCHITECTURAL_RENDER_PROFILE.occlusionStrength);
    assert.equal(occlusions.length, 0, 'setting strength never spawns a pipeline on its own');

    effects.updateWalk({ active: true, camera: headset, headset: true, effectTier: 0 });
    assert.equal(occlusions.length, 0, 'VR headset never spawns SSAO');

    effects.updateWalk({
      active: true,
      camera: screen,
      headset: false,
      effectTier: OCCLUSION_TIER,
    });
    assert.equal(occlusions.length, 0, 'degraded quality tier never spawns SSAO');

    effects.updateWalk({ active: true, camera: screen, headset: false, effectTier: 0 });
    assert.equal(occlusions.length, 1);
    assert.equal(occlusions[0].totalStrength, ARCHITECTURAL_RENDER_PROFILE.occlusionStrength);

    effects.setOcclusionStrength(STANDARD_RENDER_PROFILE.occlusionStrength);
    assert.equal(occlusions.length, 1, 'toggling off reuses the existing pipeline');
    assert.equal(occlusions[0].totalStrength, STANDARD_RENDER_PROFILE.occlusionStrength);

    effects.updateWalk({ active: false, camera: screen, headset: false, effectTier: 0 });
    effects.setOcclusionStrength(ARCHITECTURAL_RENDER_PROFILE.occlusionStrength);
    effects.updateOrbit(true, screen, { occlusion: true, hardwareRenderer: true, effectTier: 0 });
    assert.equal(occlusions.length, 2);
    assert.equal(occlusions[1].totalStrength, ARCHITECTURAL_RENDER_PROFILE.occlusionStrength);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('appTemplate exposes the Mode architecture toggle inside Affichage et réglages', () => {
  const html = appTemplate();
  assert.match(html, /id="architectural-mode"/);
  assert.match(html, /Mode architecture/);
});
