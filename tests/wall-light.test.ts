import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { plateTargets } from '../src/furniture/categories/wall-plate/controls';
import { wallLamps } from '../src/furniture/categories/wall-light/model';
import { FurnitureLayer } from '../src/furniture/layer';
import { createFurniture, validateFurnitureList } from '../src/furniture/model';
import type { Level, Point2 } from '../src/model/types';
import type { RoomLight } from '../src/scene/roomLights';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

const square: Point2[] = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4],
];
const level: Level = {
  id: 'l',
  name: 'L',
  elevation: 3,
  ceilingHeight: 2.5,
  outline: square,
  walls: [],
  rooms: [{ id: 'bath', name: 'Salle de bains', kind: 'bathroom', polygon: square, label: [2, 2] }],
  lights: [{ id: 'ceiling', position: [2, 2] }],
  spawn: { position: [1, 1], yaw: 0 },
};
/** One light each side of the west wall, the outdoor one facing west. */
const lights = () => [
  createFurniture({ kind: 'wall-light', id: 'in', position: [0.05, 1], rotation: Math.PI / 2 }),
  createFurniture({ kind: 'wall-light', id: 'out', position: [-0.25, 1], rotation: -Math.PI / 2 }),
];

test('a wall light belongs to the room it faces', () => {
  assert.deepEqual(
    plateTargets(level, undefined, wallLamps(lights())).map(({ id, room, label }) => [
      id,
      room,
      label,
    ]),
    [
      ['ceiling', 'Salle de bains', 'Lampe'],
      ['in', 'Salle de bains', 'Applique'],
      ['out', 'Extérieur', 'Applique'],
    ],
  );
});

test('a wall light may be a thin LED bar', () => {
  const bar = createFurniture({ kind: 'wall-light', width: 0.4, depth: 0.05, height: 0.04 });
  assert.equal(validateFurnitureList([bar])[0].height, 0.04);
});

test('the layer tells where its wall lights shine, and their glass glows only when lit', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const layer = new FurnitureLayer(scene, level);
  try {
    let lamps: readonly RoomLight[] = [];
    layer.onLamps = (next) => (lamps = next);
    const [inside, outside] = lights();
    layer.setItems([inside, outside, createFurniture({ kind: 'table', position: [2, 2] })]);
    assert.deepEqual(
      lamps.map(({ id }) => id),
      ['in', 'out'],
    );
    const { x, y, z } = lamps[0].position;
    assert.ok(x > 0.1 && x < 0.5, 'in front of the wall');
    near(z, 1);
    near(y, 3 + inside.elevation! + inside.height / 2);
    assert.ok(lamps[1].position.x < -0.3, 'the other side for the one outside');
    const glass = () =>
      scene.meshes.find((mesh) => mesh.metadata?.id === 'in' && /lamp/.test(mesh.material!.name))!
        .material as unknown as { emissiveColor: { r: number } };
    lamps[0].setGlow(true);
    assert.ok(glass().emissiveColor.r > 0);
    lamps[0].setGlow(false);
    assert.equal(glass().emissiveColor.r, 0);
    layer.dispose();
    assert.deepEqual(lamps, [], 'a layer gone leaves no light behind');
  } finally {
    layer.dispose();
    scene.dispose();
    engine.dispose();
  }
});
