import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import '@babylonjs/core/Shaders/pbr.fragment';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { OUTSIDE_ZONE } from '../src/model/roomZones';
import type { Level, Point2 } from '../src/model/types';
import { RoomLights, updateRoomLights } from '../src/scene/roomLights';

const rect = (x0: number, z0: number, x1: number, z1: number): Point2[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
const level: Level = {
  id: 'l',
  name: 'L',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: rect(0, 0, 6, 4),
  walls: [{ id: 'partition', start: [3, 0], end: [3, 4], thickness: 0.1 }],
  rooms: [
    { id: 'a', name: 'A', kind: 'living', polygon: rect(0, 0, 2.95, 4), label: [1, 2] },
    { id: 'b', name: 'B', kind: 'living', polygon: rect(3.05, 0, 6, 4), label: [5, 2] },
  ],
  lights: [],
  spawn: { position: [1, 1], yaw: 0 },
};

test('the lamps lit are written with the zone of their room, those off are left out', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const lamp = (id: string, x: number) => ({
      id,
      position: new Vector3(x, 2.1, 2),
      intensity: 0.5,
      setGlow() {},
    });
    const lamps = [lamp('west', 1), lamp('wall', 3), lamp('east', 5)];
    const lights = new RoomLights(scene, level);
    let written: Float32Array = new Float32Array();
    updateRoomLights(scene, lamps);
    lights.table.update = (data) => void (written = data as Float32Array);
    updateRoomLights(scene, lamps);
    assert.equal(lights.count, 3);
    const zone = (index: number) => written[index * 4 + 3];
    assert.notEqual(zone(0), zone(2), 'each lamp fills its own room');
    assert.equal(zone(1), OUTSIDE_ZONE, 'a lamp inside a wall lights no room');
    lamps[0].intensity = 0;
    updateRoomLights(scene, lamps);
    assert.equal(lights.count, 2);
    assert.equal(written[4], 5, 'the lamps still lit move up');
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

// A Babylon update that renames it would leave every room dark without an error.
test('the shader of Babylon still has the place where the lamps are added', () => {
  assert.match(ShaderStore.ShadersStore.pbrPixelShader, /#include<lightFragment>/);
  assert.match(ShaderStore.IncludesShadersStore.lightFragment, /#define CUSTOM_LIGHT\{X\}_COLOR/);
});
