import assert from 'node:assert/strict';
import test from 'node:test';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import type { Level, Wall } from '../src/model/types';
import { RoomSight } from '../src/scene/roomSight';

/** A room west and one east of a partition at x = 3, whose door stands at z = 1.6 to 2.4. */
const walls: Wall[] = [
  { id: 'north', start: [0, 0.1], end: [6, 0.1], thickness: 0.2 },
  { id: 'south', start: [0, 3.9], end: [6, 3.9], thickness: 0.2 },
  { id: 'west', start: [0.1, 0], end: [0.1, 4], thickness: 0.2 },
  { id: 'east', start: [5.9, 0], end: [5.9, 4], thickness: 0.2 },
  {
    id: 'partition',
    start: [3, 0.2],
    end: [3, 3.8],
    thickness: 0.3,
    openings: [{ id: 'door', kind: 'door', offset: 1.4, width: 0.8, height: 2 }],
  },
];
const level: Level = {
  id: 'l',
  name: 'L',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 4],
  ],
  walls,
  rooms: [],
  lights: [],
  spawn: { position: [1, 2], yaw: 0 },
};

async function visit(run: (set: Visit) => Promise<void>) {
  const engine = new NullEngine({
    renderWidth: 800,
    renderHeight: 600,
    textureSize: 256,
    deterministicLockstep: false,
    lockstepMaxSteps: 1,
  });
  const scene = new Scene(engine);
  try {
    const camera = new FreeCamera('eye', new Vector3(1, 1.6, 2), scene);
    camera.minZ = 0.05;
    camera.setTarget(new Vector3(5, 1.6, 2));
    const root = new TransformNode('house', scene);
    const state = { shut: false, visiting: true };
    new RoomSight(scene, () =>
      state.visiting ? { level, root, isShut: () => state.shut, preparing: false } : undefined,
    );
    const piece = (name: string, x: number, z: number, y = 1.4) => {
      const mesh = CreateBox(name, { size: 0.4 }, scene);
      mesh.position.set(x, y, z);
      mesh.material = new StandardMaterial(name, scene);
      mesh.metadata = { kind: 'furniture', id: name };
      return mesh;
    };
    const drawn = async () => {
      await scene.whenReadyAsync();
      // The first image links what a wall hides, the second leaves it out.
      scene.render();
      scene.render();
      return scene
        .getActiveMeshes()
        .data.slice(0, scene.getActiveMeshes().length)
        .map((mesh) => mesh.name)
        .sort();
    };
    await run({ scene, camera, state, piece, drawn });
  } finally {
    scene.dispose();
    engine.dispose();
  }
}
interface Visit {
  scene: Scene;
  camera: FreeCamera;
  state: { shut: boolean; visiting: boolean };
  piece(name: string, x: number, z: number, y?: number): ReturnType<typeof CreateBox>;
  drawn(): Promise<string[]>;
}

test('a shut door hides the next room, an open one shows what stands behind it', async () => {
  await visit(async ({ state, piece, drawn }) => {
    piece('here', 2.4, 1.6);
    piece('facing', 5, 2);
    piece('beside', 3.6, 3.4);
    assert.deepEqual(await drawn(), ['facing', 'here']);
    state.shut = true;
    assert.deepEqual(await drawn(), ['here']);
  });
});

test('outside the visit, everything in the field of view is drawn', async () => {
  await visit(async ({ state, piece, drawn }) => {
    piece('beside', 3.6, 3);
    state.visiting = false;
    assert.deepEqual(await drawn(), ['beside']);
  });
});

test('a piece moved into sight is drawn again', async () => {
  await visit(async ({ state, piece, drawn }) => {
    state.shut = true;
    const mesh = piece('moved', 5, 2);
    assert.deepEqual(await drawn(), []);
    mesh.position.x = 2;
    assert.deepEqual(await drawn(), ['moved']);
  });
});

test('a doorway, a shut door the eye nearly touches and a place over the ceiling hide nothing', async () => {
  await visit(async ({ camera, state, piece, drawn }) => {
    state.shut = true;
    piece('beyond', 5, 2);
    for (const [x, y] of [
      [3, 1.6],
      [2.7, 1.6],
      [1, 2.6],
    ]) {
      camera.position.set(x, y, 2);
      camera.setTarget(new Vector3(5, 1.4, 2));
      assert.deepEqual(await drawn(), ['beyond']);
    }
  });
});

test('a frame deep inside a thick wall is drawn from both sides of its shut door', async () => {
  await visit(async ({ scene, camera, state, piece, drawn }) => {
    state.shut = true;
    const trim = piece('trim', 3.1, 2);
    trim.scaling.x = 0.02;
    trim.metadata = null;
    trim.parent = scene.getTransformNodeByName('house');
    assert.deepEqual(await drawn(), ['trim']);
    camera.position.x = 5;
    camera.setTarget(new Vector3(1, 1.6, 2));
    assert.deepEqual(await drawn(), ['trim']);
  });
});

test('what stands taller than the storey stays drawn', async () => {
  await visit(async ({ state, piece, drawn }) => {
    state.shut = true;
    piece('through-the-ceiling', 5, 2, 2.4);
    assert.deepEqual(await drawn(), ['through-the-ceiling']);
  });
});
