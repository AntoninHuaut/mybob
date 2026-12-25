import { twilight } from '../src/scene/solar';
import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Level } from '../src/model/types';
import { buildHouse, FIXTURE_LIGHT_INTENSITY } from '../src/scene/buildHouse';
import type { Materials } from '../src/scene/materials';
import {
  INTERIOR_FIXTURE_INTENSITY,
  NIGHT_FIXTURE_INTENSITY,
  NIGHT_OVERVIEW_FIXTURE_INTENSITY,
} from '../src/scene/interiorAmbience';
import {
  applyFixtureLights,
  applyShadowTier,
  createSceneLighting,
  SceneLighting,
} from '../src/scene/sceneLighting';
import { EFFECT_TIERS, SHADOW_TIER } from '../src/scene/adaptiveResolution';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { SolarPosition } from '../src/scene/solar';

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
  walls: [],
};

function fixture() {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const sky = new HemisphericLight('sky', Vector3.Up(), scene);
  sky.diffuse = Color3.FromHexString('#fff4df');
  sky.groundColor = Color3.FromHexString('#b6b4a2');
  const sun = new DirectionalLight('sun', new Vector3(0.5, -1, -0.45), scene);
  sun.position.set(-7, 18, 14);
  sun.diffuse = Color3.FromHexString('#fff5df');
  const lighting = new SceneLighting(scene, sky, sun);
  const done = () => {
    scene.dispose();
    engine.dispose();
  };
  return { scene, sky, sun, lighting, done };
}

test('plan lighting is neutral, then the 3D view and the visit get their own fill back', () => {
  const { sky, sun, lighting, done } = fixture();
  const diffuse = sky.diffuse.asArray(),
    ground = sky.groundColor.asArray();
  lighting.apply('overview', level);
  assert.equal(sun.intensity, 1.35);
  assert.equal(sky.intensity, 0.58, 'overview uses reduced hemispheric fill alongside sky IBL');
  lighting.apply('plan', level);
  assert.equal(sun.intensity, 0);
  assert.equal(sky.intensity, 0.9);
  assert.deepEqual(sky.diffuse.asArray(), [1, 1, 1]);
  assert.deepEqual(sky.groundColor.asArray(), [1, 1, 1]);
  lighting.apply('overview', level);
  assert.equal(sun.intensity, 1.35);
  assert.deepEqual(sky.diffuse.asArray(), diffuse);
  assert.deepEqual(sky.groundColor.asArray(), ground);
  lighting.apply('walk', level);
  assert.equal(sky.intensity, 0.55);
  assert.equal(sun.intensity, 1.5, 'the visit gets a franker sun than the 3D view');
  assert.ok(
    sky.groundColor.r < sky.diffuse.r,
    'the visit bounce stays under the sky fill so the interior reads top-to-bottom',
  );
  lighting.apply('overview', level);
  assert.deepEqual(sky.groundColor.asArray(), ground, 'the editor keeps its original bounce');
  done();
});

test('going from the visit to the plan and back restores the editor bounce, not the interior one', () => {
  const { sky, lighting, done } = fixture();
  const ground = sky.groundColor.asArray();
  lighting.apply('walk', level);
  lighting.apply('plan', level);
  lighting.apply('overview', level);
  assert.deepEqual(sky.groundColor.asArray(), ground);
  done();
});

test('solar previews drive the sun, keep the plan neutral and restore the initial preset', () => {
  const { sky, sun, lighting, done } = fixture();
  const initialDirection = sun.direction.clone(),
    initialColor = sun.diffuse.asArray();
  const solar: SolarPosition = {
    altitudeDeg: 30,
    geometricAltitudeDeg: 30,
    azimuthDeg: 180,
    daylight: true,
    directionToSun: { x: 0, y: 0.5, z: Math.sqrt(0.75) },
    lightDirection: { x: 0, y: -0.5, z: -Math.sqrt(0.75) },
  };
  lighting.apply('overview', level, solar);
  assert.ok(Math.abs(sun.intensity - 0.8 * Math.sqrt(0.5)) < 1e-8);
  assert.equal(sky.intensity, 0.35);
  assert.ok(Vector3.Distance(sun.direction, new Vector3(0, -0.5, -Math.sqrt(0.75))) < 1e-8);
  const centre = new Vector3(2, level.elevation + level.ceilingHeight / 2, 2);
  assert.ok(Vector3.Distance(sun.position, centre.subtract(sun.direction.scale(30))) < 1e-8);
  lighting.apply('plan', level, solar);
  assert.equal(sun.intensity, 0);
  assert.equal(sky.intensity, 0.9);
  lighting.apply('overview', level, { ...solar, altitudeDeg: -12, daylight: false });
  assert.equal(sun.intensity, 0.8, 'the moon lights Vue 3D');
  assert.equal(sky.intensity, 0.24);
  lighting.apply('overview', level, { ...solar, altitudeDeg: -3, daylight: false });
  assert.equal(sun.intensity, 0, 'dusk does not brighten again once the sun is down');
  lighting.apply('overview', level, { ...solar, altitudeDeg: -12, daylight: false });
  assert.ok(sun.diffuse.b > sun.diffuse.r && sky.diffuse.b > sky.diffuse.r, 'both are cold');
  lighting.apply('walk', level, { ...solar, altitudeDeg: -12, daylight: false });
  assert.equal(sun.intensity, 0, 'the visit keeps its dark night');
  lighting.apply('overview', level, {
    ...solar,
    sunlight: { intensity: 3.2, color: '#ff8000' },
  });
  assert.equal(sun.intensity, 3.2, 'an ambience sets its own sunlight');
  assert.equal(sun.diffuse.toHexString(), '#FF8000');
  assert.ok(sky.diffuse.b > sky.diffuse.r, 'against a cool fill');
  lighting.apply('walk', level, { ...solar, sunlight: { intensity: 3.2, color: '#ff8000' } });
  assert.equal(sun.intensity, 1.5, 'the visit keeps the strength of its own sun');
  assert.ok(sky.diffuse.r > sky.diffuse.b, 'and its rooms fill with a warm light');
  assert.ok(sky.groundColor.r > sky.groundColor.b);
  const evening = sky.diffuse.r / sky.diffuse.b;
  lighting.apply('walk', level, solar);
  assert.ok(sky.diffuse.r / sky.diffuse.b < evening, 'which leaves with the evening');
  lighting.apply('overview', level);
  assert.equal(sun.intensity, 1.35);
  assert.equal(sky.intensity, 0.58);
  assert.ok(Vector3.Distance(sun.direction, initialDirection) < 1e-8);
  assert.ok(Vector3.Distance(sun.position, new Vector3(-7, level.elevation + 16, 14)) < 1e-8);
  lighting.apply('overview', { ...level, elevation: level.elevation + 3 });
  assert.equal(sun.position.y, level.elevation + 19, 'the sun rises with the displayed level');
  assert.deepEqual(sun.diffuse.asArray(), initialColor);
  done();
});

test('suppressed shadows come back exactly as they were, even when already off', () => {
  const { scene, lighting, done } = fixture();
  scene.shadowsEnabled = true;
  lighting.suppressShadows(true);
  lighting.suppressShadows(true);
  assert.equal(scene.shadowsEnabled, false);
  lighting.suppressShadows(false);
  assert.equal(scene.shadowsEnabled, true);
  scene.shadowsEnabled = false;
  lighting.suppressShadows(true);
  lighting.suppressShadows(false);
  assert.equal(scene.shadowsEnabled, false, 'a previously disabled shadow setting is restored');
  done();
});

test('ceiling fixtures are dark in the plan, off when switched off, brighter in the visit', () => {
  const { scene, done } = fixture();
  const lamp = { id: 'lamp', position: new Vector3(2, 2.5, 2), intensity: 1, setGlow() {} };
  applyFixtureLights(scene, [lamp], 'plan', () => true);
  assert.equal(lamp.intensity, 0, 'plan keeps point-light hotspots dark');
  applyFixtureLights(scene, [lamp], 'overview', () => true);
  assert.equal(lamp.intensity, FIXTURE_LIGHT_INTENSITY);
  applyFixtureLights(scene, [lamp], 'walk', () => true);
  assert.equal(lamp.intensity, INTERIOR_FIXTURE_INTENSITY);
  applyFixtureLights(scene, [lamp], 'walk', () => true, 30);
  assert.equal(lamp.intensity, INTERIOR_FIXTURE_INTENSITY, 'daylight leaves the fixtures alone');
  applyFixtureLights(scene, [lamp], 'walk', () => true, -12);
  assert.equal(lamp.intensity, NIGHT_FIXTURE_INTENSITY, 'at night they light the room');
  applyFixtureLights(scene, [lamp], 'overview', () => true, -12);
  assert.equal(lamp.intensity, NIGHT_OVERVIEW_FIXTURE_INTENSITY);
  applyFixtureLights(scene, [lamp], 'walk', () => false);
  assert.equal(lamp.intensity, 0);
  done();
});

test('the built sun starts off the level corner and casts shadows', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const { lighting, shadow } = createSceneLighting(scene, level);
  assert.equal(shadow.getLight(), lighting.sun);
  assert.ok(
    Vector3.Distance(lighting.sun.position, new Vector3(-7, level.elevation + 16, 14)) < 1e-8,
  );
  scene.dispose();
  engine.dispose();
});

test('the shadow tier lowers the sun shadow filtering, and a lower tier restores it', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const { shadow } = createSceneLighting(scene, level);
    const full = shadow.filteringQuality;
    assert.equal(applyShadowTier(shadow, SHADOW_TIER - 1), false, 'nothing changes below it');
    assert.equal(applyShadowTier(shadow, SHADOW_TIER), true);
    assert.equal(shadow.filteringQuality, ShadowGenerator.QUALITY_LOW);
    assert.equal(applyShadowTier(shadow, EFFECT_TIERS), false, 'already lowered');
    assert.equal(applyShadowTier(shadow, 0), true);
    assert.equal(shadow.filteringQuality, full);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('ceiling point lights sit well below the ceiling plane to prevent hotspots', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const material = new StandardMaterial('test', scene);
    const materials = Object.fromEntries(
      ['plaster', 'wood', 'concrete', 'frame', 'glass', 'metal', 'slab', 'glow', 'selection'].map(
        (key) => [key, material],
      ),
    ) as unknown as Materials;
    const roomLevel: Level = {
      ...level,
      elevation: 0,
      ceilingHeight: 2.5,
      lights: [{ id: 'ceiling-1', position: [2, 2] }],
    };
    const house = buildHouse(roomLevel, scene, materials);
    assert.equal(house.roomLights.length, 1);
    const clearance =
      roomLevel.elevation + roomLevel.ceilingHeight - house.roomLights[0].position.y;
    assert.ok(clearance >= 0.35, `expected >= 0.35 m ceiling clearance, got ${clearance}`);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('twilight is continuous across the horizon and bounded at civil twilight', () => {
  assert.equal(twilight(-12), 0);
  assert.equal(twilight(6), 1);
  assert.equal(twilight(0), 0.5);
  assert.ok(twilight(0.01) - twilight(-0.01) < 0.01);
});
