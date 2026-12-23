import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PointerEventTypes, PointerInfo } from '@babylonjs/core/Events/pointerEvents';
import { Scene } from '@babylonjs/core/scene';
import { FurnitureLayer } from '../src/furniture/layer';
import { createFurniture, type WallPlateParams } from '../src/furniture/model';
import type { Level } from '../src/model/types';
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
  lights: [],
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
  const viewer = Object.assign(Object.create(HouseViewer.prototype), {
    currentMode: 'walk',
    scene,
    walk,
    level,
    site: { shutterColor: '#ffffff' },
    exterior: { shutters },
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
