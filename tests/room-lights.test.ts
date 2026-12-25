import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import '@babylonjs/core/Shaders/pbr.fragment';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { zoneAt } from '../src/model/roomZones';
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

/** Runs with the x of the lamps that can light a point, as the shader reads them. */
function withLights(
  shown: Level,
  run: (lights: RoomLights, scene: Scene, lampsAt: (point: Point2) => number[]) => void,
) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const lights = new RoomLights(scene, shown);
    let [table, grid]: Float32Array[] = [new Float32Array(), new Float32Array()];
    lights.table.update = (data) => void (table = data as Float32Array);
    lights.grid.update = (data) => void (grid = data as Float32Array);
    run(lights, scene, (point) => {
      const zone = zoneAt(lights.zones, point);
      const { origin, size } = lights.cells;
      const [column, row] = ([0, 1] as const).map((axis) =>
        Math.max(0, Math.min(31, Math.floor((point[axis] - origin[axis]) / size[axis]))),
      );
      const at = ((zone >> 4) * 32 + row) * 512 + (zone % 16) * 32 + column;
      const [first, count] = grid.slice(at * 4);
      return Array.from({ length: count }, (_, index) => table[(first + index) * 4]);
    });
  } finally {
    scene.dispose();
    engine.dispose();
  }
}

const [WEST, EAST, OUTSIDE]: Point2[] = [
  [1, 2],
  [5, 2],
  [3, -1],
];

test('each room is given the lit lamps of its own, a wall none', () => {
  withLights(level, (_, scene, lampsAt) => {
    const lamps = [lamp('west', 1), lamp('wall', 3), lamp('east', 5)];
    updateRoomLights(scene, lamps);
    assert.deepEqual([WEST, EAST].map(lampsAt), [[1], [5]]);
    assert.deepEqual(lampsAt(OUTSIDE), [3], 'a lamp inside a wall lights no room');
    assert.deepEqual(lampsAt([3, 2]), []);
    lamps[0].intensity = 0;
    updateRoomLights(scene, lamps);
    assert.deepEqual([WEST, EAST].map(lampsAt), [[], [5]]);
  });
});

test('an open door gives each room the lamps of the other, only where their light goes', () => {
  const [partition] = level.walls;
  const door = { id: 'd', kind: 'door' as const, offset: 1.55, width: 0.9, height: 2 };
  withLights({ ...level, walls: [{ ...partition, openings: [door] }] }, (_, scene, lampsAt) => {
    const lamps = [lamp('west', 1), lamp('east', 5)];
    updateRoomLights(scene, lamps, () => ({ door: 1, shutter: 0 }));
    assert.deepEqual(
      [WEST, EAST].map((point) => lampsAt(point).sort()),
      [
        [1, 5],
        [1, 5],
      ],
    );
    assert.deepEqual(lampsAt([3.3, 0.2]), [5], 'beside the door, out of its beam');
    updateRoomLights(scene, lamps, () => ({ door: 0, shutter: 0 }));
    assert.deepEqual([WEST, EAST].map(lampsAt), [[1], [5]]);
  });
});

test('a lamp outside is left out where it adds nothing visible', () => {
  withLights(level, (_, scene, lampsAt) => {
    updateRoomLights(scene, [{ ...lamp('garden', 0), position: new Vector3(-1, 2, 2) }]);
    assert.deepEqual(lampsAt([-2, 2]), [-1]);
    assert.deepEqual(lampsAt([60, 2]), []);
  });
});

// A Babylon update that renames it would leave every room dark without an error.
test('the shader of Babylon still has the place where the lamps are added', () => {
  assert.match(ShaderStore.ShadersStore.pbrPixelShader, /#include<lightFragment>/);
  assert.match(ShaderStore.IncludesShadersStore.lightFragment, /#define CUSTOM_LIGHT\{X\}_COLOR/);
});
