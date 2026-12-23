import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PointerEventTypes, PointerInfo } from '@babylonjs/core/Events/pointerEvents';
import { Scene } from '@babylonjs/core/scene';
import { plateTargets } from '../src/furniture/categories/wall-plate/controls';
import { FurnitureLayer } from '../src/furniture/layer';
import { createFurniture, type WallPlateParams } from '../src/furniture/model';
import type { Level } from '../src/model/types';
import type { RoomLight } from '../src/scene/roomLights';
import { aimedPost } from '../src/scene/plateAim';
import { HouseViewer } from '../src/scene/viewer';

const level: Level = {
  id: 'rdc',
  name: 'Rez-de-chaussée',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 4],
  ],
  walls: [
    {
      id: 'south',
      start: [0, 0],
      end: [6, 0],
      thickness: 0.2,
      exterior: true,
      openings: [
        { id: 'w1', kind: 'window', offset: 1, width: 1, height: 1.2, sill: 0.9 },
        { id: 'w2', kind: 'window', offset: 3, width: 1, height: 1.2, sill: 0.9 },
      ],
    },
  ],
  rooms: [
    {
      id: 'living',
      name: 'Séjour',
      kind: 'living',
      polygon: [
        [0, 0],
        [6, 0],
        [6, 4],
        [0, 4],
      ],
      label: [3, 2],
    },
  ],
  lights: [
    { id: 'west', position: [1, 2] },
    { id: 'east', position: [5, 2] },
    { id: 'middle', position: [3, 3] },
  ],
  spawn: { position: [3, 2], yaw: 0 },
};

/** A plate on the west wall facing east, seen by a visitor one metre in front of it. */
function setup(params: WallPlateParams) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const layer = new FurnitureLayer(scene, level);
  const plate = createFurniture({
    kind: 'wall-plate',
    id: 'plate',
    params,
    position: [0.105, 2],
    rotation: Math.PI / 2,
    elevation: 1.61,
  });
  layer.setItems([plate]);
  const walk = new UniversalCamera('walk', new Vector3(1.1, 1.65, 2), scene);
  scene.activeCamera = walk;
  const shutters = ['w1', 'w2'].map((id) => ({ id: `shutter:${id}`, target: 0 }));
  const roomLights: RoomLight[] = level.lights.map(({ id }) => ({
    id,
    position: Vector3.Zero(),
    intensity: 1,
  }));
  const fixtures = level.lights.map(({ id }) => CreateBox(`fixture:${id}`, {}, scene));
  const glow = new StandardMaterial('glow', scene);
  const viewer = Object.assign(Object.create(HouseViewer.prototype), {
    currentMode: 'walk',
    scene,
    walk,
    level,
    site: { shutterColor: '#ffffff' },
    exterior: { shutters },
    lightOn: true,
    switched: new Set(),
    materials: { glow, plaster: new StandardMaterial('plaster', scene) },
    house: { roomLights, fixtures },
    requestRender() {},
  }) as HouseViewer;
  /** Looks `offset` metres to the right of the plate's centre. */
  const look = (offset: number) => {
    // Facing west, the visitor's right is north (−z).
    walk.setTarget(new Vector3(0.11, 1.65, 2 - offset));
    walk.computeWorldMatrix();
    return scene.pickWithRay(walk.getForwardRay(2.4));
  };
  return {
    layer,
    scene,
    viewer,
    look,
    lit: () => roomLights.filter(({ intensity }) => intensity > 0).map(({ id }) => id),
    glowing: () => fixtures.filter(({ material }) => material === glow).map(({ name }) => name),
    lowered: () => shutters.map(({ target }) => target === 1),
    done() {
      layer.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}

test('the visitor aims at one post of a plate, from left to right', () => {
  const { look, done } = setup({
    posts: ['shutter', 'socket', 'switch'],
    targets: [['w1'], [], []],
  });
  assert.deepEqual(aimedPost(look(-0.071)), { post: 'shutter', targets: ['w1'] });
  assert.equal(aimedPost(look(0)), undefined);
  assert.deepEqual(aimedPost(look(0.071)), { post: 'switch', targets: [] });
  done();
});

test('a shutter control moves its shutters together, and ignores those gone from the level', () => {
  const { viewer, look, lowered, done } = setup({
    posts: ['shutter', 'shutter'],
    targets: [['w1'], ['w1', 'w2', 'gone']],
  });
  look(-0.0355);
  viewer.useAhead();
  assert.deepEqual(lowered(), [true, false]);
  look(0.0355);
  viewer.useAhead();
  assert.deepEqual(lowered(), [true, true], 'one was still raised: all go down');
  viewer.useAhead();
  assert.deepEqual(lowered(), [false, false]);
  done();
});

test('each switch puts its own lights on or off, two switches share one', () => {
  const { viewer, look, lit, glowing, done } = setup({
    posts: ['switch', 'switch', 'switch'],
    targets: [['west'], ['west', 'east'], ['gone']],
  });
  viewer.setLights(true);
  assert.deepEqual(lit(), ['west', 'east', 'middle']);
  look(-0.071);
  viewer.useAhead();
  assert.deepEqual(lit(), ['east', 'middle']);
  assert.deepEqual(glowing(), ['fixture:east', 'fixture:middle'], 'an off lamp does not glow');
  look(0);
  viewer.useAhead();
  assert.deepEqual(lit(), ['middle'], 'one was still on: both go off');
  viewer.useAhead();
  assert.deepEqual(lit(), ['west', 'east', 'middle']);
  look(-0.071);
  viewer.useAhead();
  assert.deepEqual(lit(), ['east', 'middle'], 'the other switch works the same light');
  look(0.071);
  viewer.useAhead();
  assert.deepEqual(lit(), ['east', 'middle'], 'a link to a deleted light does nothing');
  done();
});

test('« Éclairages » sets every light, then each switch stays free', () => {
  const { viewer, look, lit, done } = setup({ posts: ['switch'], targets: [['west']] });
  look(0);
  viewer.useAhead();
  viewer.setLights(false);
  assert.deepEqual(lit(), []);
  viewer.useAhead();
  assert.deepEqual(lit(), ['west']);
  viewer.setLights(true);
  assert.deepEqual(lit(), ['west', 'east', 'middle']);
  done();
});

test('the lights of a room are named in their order, those outside come last', () => {
  const lights = [{ id: 'porch', position: [9, 9] as [number, number] }, ...level.lights];
  assert.deepEqual(
    plateTargets({ ...level, lights }, undefined).map(({ id, room, label }) => [id, room, label]),
    [
      ['west', 'Séjour', 'Lampe 1'],
      ['east', 'Séjour', 'Lampe 2'],
      ['middle', 'Séjour', 'Lampe 3'],
      ['porch', 'Extérieur', 'Lampe'],
    ],
  );
});

test('in Vue 3D a linked control answers the click and an unlinked one is selected', () => {
  const { layer, scene, viewer, look, done } = setup({
    posts: ['shutter', 'shutter'],
    targets: [['w1'], ['gone']],
  });
  Object.assign(viewer, { currentMode: 'overview' });
  layer.claims = (hit) => viewer.answersPost(hit);
  const selected: (string | undefined)[] = [];
  layer.onSelect = (id) => selected.push(id);
  const press = (offset: number) =>
    scene.onPointerObservable.notifyObservers(
      new PointerInfo(
        PointerEventTypes.POINTERDOWN,
        { button: 0 } as never,
        look(offset),
      ) as PointerInfo,
    );
  press(-0.0355);
  assert.deepEqual(selected, []);
  press(0.0355);
  assert.deepEqual(selected, ['plate']);
  done();
});
