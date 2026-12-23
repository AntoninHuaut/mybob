import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { Ray } from '@babylonjs/core/Culling/ray';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { alongWall } from '../src/model/geometry';
import type { HouseProject } from '../src/model/types';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import { buildExterior } from '../src/scene/buildExterior';
import { mergeStillExterior } from '../src/scene/exteriorDetails';
import { anySwinging, stepSwings } from '../src/scene/frameMotion';

const near = (actual: number, expected: number, tolerance = 0.002) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);
const extent = (mesh: Mesh) => mesh.getBoundingInfo().boundingBox;

function house(): HouseProject {
  const project = emptyHouse('test');
  project.levels[0] = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [10, 0],
      [10, 6],
      [0, 6],
    ],
    true,
    0.3,
  );
  project.site = {
    boundary: [
      [-10, -10],
      [20, -10],
      [20, 16],
      [-10, 16],
    ],
    elevation: -0.1,
    notes: [],
  };
  return project;
}

const build = (project: HouseProject) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  return { engine, scene, built: buildExterior(project, project.levels[0], scene) };
};

test('the wall above a window lowers and raises its roller shutter, from both sides', () => {
  const project = house();
  // The lowest level need not stand at 0: the curtain's bounds must follow it.
  project.levels[0].elevation = 3;
  const wall = project.levels[0].walls[0];
  wall.openings = [
    { id: 'fenetre', kind: 'window', offset: 2, width: 1, sill: 1, height: 1.2, exterior: true },
    { id: 'porte', kind: 'door', offset: 4, width: 0.9, height: 2.1, exterior: true },
  ];
  assert.equal(build(project).built.shutters.length, 0, 'no shutter colour, no shutter');
  project.site!.shutterColor = '#ffffff';
  const { engine, scene, built } = build(project);
  assert.deepEqual(
    built.shutters.map((shutter) => shutter.id),
    ['shutter:fenetre'],
    'glazed openings only',
  );
  const [shutter] = built.shutters;
  const { curtain } = shutter;
  const pickAt = (y: number, side: 1 | -1) => {
    const [x, z] = alongWall(wall, 2.5, side);
    const [tx, tz] = alongWall(wall, 2.5, 0);
    const direction = new Vector3(tx - x, 0, tz - z).normalize();
    return scene.pickWithRay(new Ray(new Vector3(x, 3 + y, z), direction, 2))?.pickedMesh?.metadata
      ?.id;
  };
  const sides = [1, -1] as const;
  for (const side of sides) {
    assert.equal(pickAt(2.35, side), 'shutter:fenetre', 'above the window');
    assert.equal(pickAt(1.6, side), undefined, 'a raised curtain is not in the way');
  }
  assert.equal(shutter.zone!.layerMask, 0, 'the zone is never drawn');
  assert.ok(!curtain.isVisible && !curtain.checkCollisions);

  shutter.target = 1;
  assert.equal(anySwinging([], [], built.shutters), true);
  stepSwings(1, [], [], built.shutters);
  assert.ok(curtain.isVisible && !curtain.checkCollisions);
  near(extent(curtain).minimumWorld.y, 5.2 - 1.19 / 2);
  near(extent(curtain).maximumWorld.y, 5.2);
  stepSwings(1, [], [], built.shutters);
  near(extent(curtain).minimumWorld.y, 4.01);
  assert.equal(curtain.checkCollisions, true, 'lowered, it bars the way');
  assert.equal(anySwinging([], [], built.shutters), false);
  assert.ok(sides.some((side) => pickAt(1.6, side) === 'shutter:fenetre'));

  shutter.target = 0;
  stepSwings(2, [], [], built.shutters);
  assert.ok(!curtain.isVisible && !curtain.checkCollisions);
  scene.dispose();
  engine.dispose();
});

test('a window without a shutter keeps its sill, with no rail nor zone', () => {
  const project = house();
  project.site!.shutterColor = '#ffffff';
  const window = { kind: 'window', width: 1, sill: 1, height: 1.2, exterior: true } as const;
  project.levels[0].walls[0].openings = [
    { ...window, id: 'chambre', offset: 2 },
    { ...window, id: 'sdb', offset: 5, noShutter: true },
  ];
  const trims = () => {
    const { engine, scene, built } = build(project);
    const ids = built.shutters.map((shutter) => shutter.id);
    const [trim] = built.facadeMeshes.filter((mesh) => mesh.name.startsWith('facade-trim:'));
    const vertices = trim.getTotalVertices();
    scene.dispose();
    engine.dispose();
    return { ids, vertices };
  };
  const one = trims();
  assert.deepEqual(one.ids, ['shutter:chambre']);
  delete project.site!.shutterColor;
  const none = trims().vertices;
  project.site!.shutterColor = '#ffffff';
  delete project.levels[0].walls[0].openings[1].noShutter;
  const both = trims().vertices;
  assert.ok(none > 0, 'the sills stay');
  assert.equal(one.vertices - none, (both - none) / 2, 'only one window has its rails');
});

test('a french window has a shutter only once it asks for one', () => {
  const project = house();
  project.site!.shutterColor = '#ffffff';
  const door = { kind: 'door', width: 0.9, height: 2.15, exterior: true, glazed: true } as const;
  project.levels[0].walls[0].openings = [
    { ...door, id: 'plain', offset: 2 },
    { ...door, id: 'rolled', offset: 5, shutter: true },
  ];
  const { engine, scene, built } = build(project);
  assert.deepEqual(
    built.shutters.map(({ id }) => id),
    ['shutter:rolled'],
  );
  scene.dispose();
  engine.dispose();
});

test('the windows of the upper levels have their shutters too, shown with the roof', async () => {
  const project: HouseProject = JSON.parse(
    await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
  );
  project.site!.shutterColor = '#ffffff';
  const upstairs = project.levels[1].walls.flatMap((wall) =>
    wall.exterior ? (wall.openings ?? []).filter((o) => o.kind === 'window') : [],
  );
  assert.ok(upstairs.length > 0);
  const { engine, scene, built } = build(project);
  mergeStillExterior(built);
  const shutters = built.shutters.filter((s) => upstairs.some((o) => s.id === `shutter:${o.id}`));
  assert.equal(shutters.length, upstairs.length);
  const rise = project.levels[1].elevation - project.levels[0].elevation;
  for (const shutter of shutters) {
    const { sill = 0, height } = upstairs.find((o) => shutter.id === `shutter:${o.id}`)!;
    near(shutter.top, rise + sill + height);
    for (const mesh of [shutter.curtain, shutter.zone!]) {
      assert.equal(mesh.isDisposed(), false, 'kept apart from the merged roof');
      assert.ok(built.roofMeshes.includes(mesh) && !mesh.isEnabled());
    }
  }
  scene.dispose();
  engine.dispose();
});
