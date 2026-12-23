import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import '@babylonjs/core/Shaders/pbr.fragment';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { OUTSIDE_ZONE, WALL_ZONE, zoneAt } from '../src/model/roomZones';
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

const lamp = (id: string, x: number) => ({
  id,
  position: new Vector3(x, 2.1, 2),
  intensity: 0.5,
  setGlow() {},
});

/** Runs with the x of the lamps each zone is given, as the shader reads them. */
function withLights(
  shown: Level,
  run: (lights: RoomLights, scene: Scene, lampsOf: (zone: number) => number[]) => void,
) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const lights = new RoomLights(scene, shown);
    let written: Float32Array = new Float32Array();
    lights.table.update = (data) => void (written = data as Float32Array);
    run(lights, scene, (zone) => {
      const row = written.length / 5;
      const [first, count] = written.slice(4 * row + zone * 4);
      return Array.from({ length: count }, (_, index) => written[(first + index) * 4]);
    });
  } finally {
    scene.dispose();
    engine.dispose();
  }
}

test('each zone is given the lit lamps of its room, a wall is given them all', () => {
  withLights(level, (lights, scene, lampsOf) => {
    const lamps = [lamp('west', 1), lamp('wall', 3), lamp('east', 5)];
    const [west, east] = [1, 5].map((x) => zoneAt(lights.zones, [x, 2]));
    updateRoomLights(scene, lamps);
    assert.deepEqual([west, east].map(lampsOf), [[1], [5]]);
    assert.deepEqual(lampsOf(OUTSIDE_ZONE), [3], 'a lamp inside a wall lights no room');
    assert.deepEqual(lampsOf(WALL_ZONE), [1, 3, 5]);
    lamps[0].intensity = 0;
    updateRoomLights(scene, lamps);
    assert.deepEqual([west, east].map(lampsOf), [[], [5]]);
  });
});

test('an open door gives each room the lamps of the other, once', () => {
  const [partition] = level.walls;
  const door = { id: 'd', kind: 'door' as const, offset: 1, width: 0.9, height: 2 };
  withLights(
    { ...level, walls: [{ ...partition, openings: [door] }] },
    (lights, scene, lampsOf) => {
      const lamps = [lamp('west', 1), lamp('east', 5)];
      const zones = [1, 5].map((x) => zoneAt(lights.zones, [x, 2]));
      updateRoomLights(scene, lamps, () => ({ door: 1, shutter: 0 }));
      assert.deepEqual(
        zones.map((zone) => lampsOf(zone).sort()),
        [
          [1, 5],
          [1, 5],
        ],
      );
      assert.deepEqual(lampsOf(WALL_ZONE), [1, 5]);
      updateRoomLights(scene, lamps, () => ({ door: 0, shutter: 0 }));
      assert.deepEqual(zones.map(lampsOf), [[1], [5]]);
    },
  );
});

// A Babylon update that renames it would leave every room dark without an error.
test('the shader of Babylon still has the place where the lamps are added', () => {
  assert.match(ShaderStore.ShadersStore.pbrPixelShader, /#include<lightFragment>/);
  assert.match(ShaderStore.IncludesShadersStore.lightFragment, /#define CUSTOM_LIGHT\{X\}_COLOR/);
});
