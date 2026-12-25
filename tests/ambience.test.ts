import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { AMBIENCES, ambienceSun, parseAmbience } from '../src/scene/ambience';
import { haloPixels, LampHalos } from '../src/scene/lampHalos';
import type { RoomLight } from '../src/scene/roomLights';
import type { SolarPosition } from '../src/scene/solar';
import { HouseViewer } from '../src/scene/viewer';
import { AMBIENCE_CHOICES } from '../src/ui/ambienceMenu';

test('a stored ambience is read back, anything else is the day', () => {
  for (const ambience of AMBIENCES) assert.equal(parseAmbience(ambience), ambience);
  assert.equal(parseAmbience(null), 'day');
  assert.equal(parseAmbience('noon'), 'day');
  assert.deepEqual(Object.keys(AMBIENCE_CHOICES), [...AMBIENCES]);
});

test('the golden hour has a low sun, the night none, the day leaves the standard light', () => {
  assert.equal(ambienceSun('day'), undefined);
  const golden = ambienceSun('golden')!;
  assert.ok(golden.daylight && golden.altitudeDeg > 0 && golden.altitudeDeg < 20);
  assert.ok(golden.lightDirection.y < 0, 'its light comes down');
  const night = ambienceSun('night')!;
  assert.equal(night.daylight, false);
  assert.equal(night.sunlight, undefined);
});

test('an ambience covers the solar preview, and the day gives it back', () => {
  const viewer = Object.assign(Object.create(HouseViewer.prototype), {
    ambienceChoice: 'day',
    currentMode: 'overview',
    requestRender() {},
  }) as HouseViewer;
  const noon = { ...ambienceSun('golden')!, altitudeDeg: 60 } as SolarPosition;
  viewer.setSolar(noon);
  assert.equal(viewer.darkSky, false);
  viewer.setLightAmbience('night');
  assert.equal(viewer.darkSky, true);
  viewer.setSolar({ ...noon, altitudeDeg: 50 });
  assert.equal(viewer.darkSky, true, 'a moving sun does not end the ambience');
  viewer.setLightAmbience('day');
  assert.equal(viewer.darkSky, false);
  viewer.setSolar({ ...noon, altitudeDeg: -30, daylight: false });
  assert.equal(viewer.darkSky, true, 'the previewed night is dark too');
  Object.assign(viewer, { currentMode: 'plan' });
  assert.equal(viewer.darkSky, false, 'the plan keeps its neutral light');
});

test('only lit lamps in sight glow, at night, and a halo fades out before the edge of its square', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const lamp = (id: string, intensity: number, seenAt?: Vector3): RoomLight => ({
    id,
    position: new Vector3(1, 2, 3),
    seenAt,
    intensity,
    setGlow() {},
  });
  const halos = () => scene.meshes.filter((mesh) => mesh.name === 'lamp-halo');
  try {
    const layer = new LampHalos(scene);
    const seen = new Vector3(1, 2, 2.8);
    const lamps = [lamp('a', 1, seen), lamp('b', 0, seen), lamp('c', 1, seen), lamp('ceiling', 1)];
    layer.update(lamps, 0);
    assert.equal(halos().length, 0, 'none by day');
    layer.update(lamps, 1);
    assert.equal(halos().length, 2, 'none in mid-air for a ceiling light');
    assert.ok(halos()[0].position.equals(seen));
    assert.ok(halos().every((mesh) => !mesh.isPickable));
    lamps[0].intensity = 0;
    layer.update(lamps, 1);
    assert.equal(halos().length, 1);
    layer.update(lamps, 0);
    assert.equal(halos().length, 0);
  } finally {
    scene.dispose();
    engine.dispose();
  }
  const pixels = haloPixels(8);
  assert.deepEqual([...pixels.slice(0, 3)], [0, 0, 0]);
  assert.ok(pixels[(3 * 8 + 3) * 4] > 100);
});
