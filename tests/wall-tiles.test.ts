import assert from 'node:assert/strict';

import { unpackPlan } from './planLinks';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { buildHouse } from '../src/scene/buildHouse';
import type { Materials } from '../src/scene/materials';
import { packShareDocument } from '../src/model/linkPacker';
import { validateProject } from '../src/model/validate';
import type { Level, WallTiles } from '../src/model/types';
import { emptyHouse } from '../src/model/wallDraft';
import { addWallTiles, removeWallTiles, updateWallTiles } from '../src/model/wallTiles';

const faience: Omit<WallTiles, 'wallId' | 'side'> = {
  from: 0.5,
  to: 2.5,
  bottom: 0,
  top: 2.5,
  color: '#55595c',
  length: 0.2,
  width: 0.6,
};

function room(): Level {
  return {
    id: 'rdc',
    name: 'Rez-de-chaussée',
    elevation: 0,
    ceilingHeight: 2.5,
    outline: [
      [-0.1, -0.1],
      [4.1, -0.1],
      [4.1, 3.1],
      [-0.1, 3.1],
    ],
    walls: [
      {
        id: 'bas',
        start: [0, 0],
        end: [4, 0],
        thickness: 0.2,
        exterior: true,
        openings: [{ id: 'fenetre', kind: 'window', offset: 1, width: 1, height: 1, sill: 1 }],
      },
      { id: 'droite', start: [4, 0], end: [4, 3], thickness: 0.2, exterior: true },
      { id: 'haut', start: [4, 3], end: [0, 3], thickness: 0.2, exterior: true },
      { id: 'gauche', start: [0, 3], end: [0, 0], thickness: 0.2, exterior: true },
    ],
    rooms: [
      {
        id: 'sdb',
        name: 'Salle de bains',
        kind: 'bathroom',
        polygon: [
          [0.1, 0.1],
          [3.9, 0.1],
          [3.9, 2.9],
          [0.1, 2.9],
        ],
        label: [2, 1.5],
        viewpoint: [2, 1.5],
        // The room is on the +z side of `bas`: the left of start → end.
        wallTiles: [{ wallId: 'bas', side: 1, ...faience }],
      },
    ],
    lights: [],
    spawn: { position: [2, 1.5], yaw: 0 },
  };
}

test('wall tiles are validated, and travel in the share link', () => {
  const project = emptyHouse('faience');
  project.levels = [{ ...room(), id: project.levels[0].id }];
  const imported = validateProject(structuredClone(project));
  assert.deepEqual(imported.levels[0].rooms[0].wallTiles, room().rooms[0].wallTiles);
  const shared = unpackPlan(packShareDocument(imported));
  assert.deepEqual(
    shared.levels[0].rooms[0].wallTiles?.map(({ wallId: _, ...zone }) => zone),
    [{ side: 1, ...faience }],
  );
  const mineral = { ...faience, surface: 'mineral', groutColor: '#4b4d50' } as const;
  project.levels[0].rooms[0].wallTiles = [{ wallId: 'bas', side: 1, ...mineral }];
  const sharedMineral = unpackPlan(packShareDocument(validateProject(structuredClone(project))));
  assert.deepEqual(
    sharedMineral.levels[0].rooms[0].wallTiles?.map(({ wallId: _, ...zone }) => zone),
    [{ side: 1, ...mineral }],
  );
  for (const bad of [
    { wallId: 'bas', side: 1, ...faience, surface: 'polished' },
    { wallId: 'nulle-part', side: 1, ...faience },
    { wallId: 'bas', side: 1, ...faience, to: 0.4 },
    { wallId: 'bas', side: 1, ...faience, top: 0 },
    { wallId: 'bas', side: 1, ...faience, color: 'gris' },
  ]) {
    project.levels[0].rooms[0].wallTiles = [bad as WallTiles];
    assert.throws(() => validateProject(structuredClone(project)), /Faïence/);
  }
});

test('a tiled zone covers its own side of the wall, around the window, at the tiles’ face', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const plain = new StandardMaterial('plain', scene);
  const tiled = new StandardMaterial('tiled', scene);
  const materials = {
    ...Object.fromEntries(
      ['plaster', 'wood', 'concrete', 'frame', 'glass', 'metal', 'slab', 'glow', 'selection'].map(
        (name) => [name, plain],
      ),
    ),
    wallTiles: (finish: unknown) => {
      assert.deepEqual(finish, { color: faience.color, length: 0.2, width: 0.6 });
      return tiled;
    },
  } as unknown as Materials;
  const house = buildHouse(room(), scene, materials);
  const mesh = house.paint.find((m) => m.name === 'wall:bas:tiles:sdb')!;
  assert.ok(mesh, 'the zone is one mesh, clipped with its wall by the cutaway');
  assert.equal(mesh.material, tiled);
  assert.equal(mesh.isPickable, false);
  const matrix = mesh.computeWorldMatrix(true);
  const positions = mesh.getVerticesData('position')!;
  for (let i = 0; i < positions.length; i += 3) {
    const local = [positions[i], positions[i + 1]];
    const world = Vector3.TransformCoordinates(
      new Vector3(positions[i], positions[i + 1], positions[i + 2]),
      matrix,
    );
    assert.ok(local[0] >= 0.5 - 1e-6 && local[0] <= 2.5 + 1e-6, `x ${local[0]}`);
    assert.ok(!(local[0] > 1.01 && local[0] < 1.99 && local[1] > 1.01 && local[1] < 1.99));
    assert.ok(Math.abs(world.z - 0.108) < 1e-6, `tiles stand 8 mm proud: z ${world.z}`);
  }
  // UVs in metres: the texture repeats at the tiles' real size.
  const uvs = mesh.getVerticesData('uv')!;
  assert.ok(Math.max(...uvs.filter((_, i) => i % 2 === 0)) > 2);
  engine.dispose();
});

test('zones are added above one another, changed, moved to another room and removed', () => {
  const bare = room();
  delete bare.rooms[0].wallTiles;
  const zones = (level: Level, i = 0) => level.rooms[i].wallTiles ?? [];
  const once = addWallTiles(bare, 'bas');
  const [first] = zones(once);
  assert.deepEqual([first.wallId, first.side, first.bottom, first.top], ['bas', 1, 0, 2.5]);
  assert.ok(Math.abs(first.from - 0.1) < 1e-6 && Math.abs(first.to - 3.9) < 1e-6);
  const at = { roomId: 'sdb', index: 0 };
  const low = updateWallTiles(once, at, { ...first, top: 1 });
  assert.equal(zones(addWallTiles(low, 'bas'))[1].bottom, 1);
  assert.throws(() => updateWallTiles(low, at, { ...first, top: 0 }), /2 à 300 cm/);
  assert.throws(() => updateWallTiles(low, at, { ...first, from: 5 }), /dépasser/);
  assert.throws(() => updateWallTiles(low, at, { ...first, width: 0.01 }), /2 à 300 cm/);
  const two = { ...low, rooms: [...low.rooms, { ...bare.rooms[0], id: 'wc' }] };
  const moved = updateWallTiles(two, at, first, 'wc');
  assert.deepEqual([zones(moved), zones(moved, 1)], [[], [first]]);
  assert.deepEqual(removeWallTiles(once, at), bare);
});

test('two zones of one tile but different joints keep their own', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const plain = new StandardMaterial('plain', scene);
  const joints: unknown[] = [];
  const materials = new Proxy({} as Record<string, unknown>, {
    get: (_, name) =>
      name === 'wallTiles'
        ? ({ groutColor }: { groutColor?: string }) => {
            joints.push(groutColor);
            return plain;
          }
        : plain,
  }) as unknown as Materials;
  const level = room();
  const zone: WallTiles = { wallId: 'bas', side: 1, ...faience };
  level.rooms[0].wallTiles = [
    { ...zone, top: 1 },
    { ...zone, bottom: 1, groutColor: '#202122' },
  ];
  buildHouse(level, scene, materials);
  assert.deepEqual(joints, [undefined, '#202122']);
  engine.dispose();
});
