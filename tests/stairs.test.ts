import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { buildHouse } from '../src/scene/buildHouse';
import type { Materials } from '../src/scene/materials';
import type { HouseProject, Level } from '../src/model/types';
import { pointInPolygon } from '../src/model/geometry';
import { stairFootprint } from '../src/model/stairGeometry';
import {
  levelAbove,
  levelBelow,
  STAIR_CLEARANCE,
  stairPassage,
  stairsDown,
} from '../src/model/stairs';

const base: HouseProject = JSON.parse(
  await readFile(new URL('../public/projects/maison-atelier.json', import.meta.url), 'utf8'),
);

/** The demonstration house with an attic: a flight from 1,1 to 1,4 rising 2.7 m into its void. */
function twoLevels(): HouseProject {
  const project = structuredClone(base);
  const ground = project.levels[0];
  ground.stairs = [{ id: 'flight', start: [1, 1], end: [1, 4], width: 0.9, steps: 15, rise: 2.7 }];
  const attic: Level = {
    ...structuredClone(ground),
    id: 'attic',
    name: 'Combles',
    elevation: ground.elevation + 2.7,
    stairs: [],
    floorVoids: [
      [
        [0.5, 1],
        [1.5, 1],
        [1.5, 4.6],
        [0.5, 4.6],
      ],
    ],
  };
  project.levels.push(attic);
  return project;
}

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('the levels around a level are the nearest ones by elevation', () => {
  const project = twoLevels();
  const [ground, attic] = project.levels;
  assert.equal(levelAbove(project, ground)?.id, 'attic');
  assert.equal(levelBelow(project, attic)?.id, ground.id);
  assert.equal(levelAbove(project, attic), undefined);
  assert.equal(levelBelow(project, ground), undefined);
});

test('going up lands past the flight, out of the floor void, facing the way it climbed', () => {
  const project = twoLevels();
  const passage = stairPassage(project, project.levels[0], 'flight', 'up');
  assert.ok(passage);
  assert.equal(passage.levelId, 'attic');
  assert.deepEqual(passage.heading, [0, 1]);
  // The void reaches 4.6: 4 + 0.5 is still over it, 4 + 0.75 is not.
  near(passage.arrival[0], 1);
  near(passage.arrival[1], 4.75);
  assert.ok(!pointInPolygon(passage.arrival, project.levels[1].floorVoids![0]));
});

test('going down lands before the first riser, facing away from the flight', () => {
  const project = twoLevels();
  const attic = project.levels[1];
  assert.deepEqual(
    stairsDown(project, attic).map(({ stair, base }) => [stair.id, base.id]),
    [['flight', project.levels[0].id]],
  );
  const passage = stairPassage(project, attic, 'flight', 'down');
  assert.ok(passage);
  assert.equal(passage.levelId, project.levels[0].id);
  assert.deepEqual(passage.heading, [-0, -1]);
  near(passage.arrival[1], 1 - STAIR_CLEARANCE);
});

test('a quarter turn lands past its second flight, facing the way it leaves', () => {
  const project = twoLevels();
  // 15 goings of 20 cm: 11 treads south, three winders, one tread east, out at x 1.65.
  project.levels[0].stairs![0].quarterTurn = { kind: 'winders', side: 'left', at: 'top' };
  const passage = stairPassage(project, project.levels[0], 'flight', 'up');
  assert.ok(passage);
  assert.deepEqual(passage.heading, [1, 0]);
  near(passage.arrival[0], 1.65 + STAIR_CLEARANCE);
  near(passage.arrival[1], 3.65);
  const down = stairPassage(project, project.levels[1], 'flight', 'down');
  assert.deepEqual(down?.heading, [-0, -1]);
});

test('a quarter turn builds every tread, winders included, the top one at the floor above', () => {
  const project = twoLevels();
  project.levels[0].stairs![0].quarterTurn = { kind: 'winders', side: 'right', at: 'middle' };
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const material = new StandardMaterial('test', scene);
  const materials = new Proxy(
    {},
    { get: (_, key) => (key === 'outdoorJoinery' ? () => material : material) },
  ) as unknown as Materials;
  try {
    const ground = buildHouse(project.levels[0], scene, materials);
    const treads = ground.root.getChildMeshes().filter((mesh) => mesh.metadata?.kind === 'stair');
    assert.equal(treads.length, 15);
    assert.ok(treads.every((tread) => tread.checkCollisions));
    const tops = treads.map((tread) => {
      tread.computeWorldMatrix(true);
      return tread.getBoundingInfo().boundingBox.maximumWorld.y;
    });
    // Vertex positions are 32-bit floats.
    const top = Math.max(...tops) - project.levels[0].elevation;
    assert.ok(Math.abs(top - 2.7) < 1e-4, `top tread at ${top}`);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('a flight whose rise misses the level above leads nowhere', () => {
  const project = twoLevels();
  project.levels[0].stairs![0].rise = 2.2;
  assert.equal(stairPassage(project, project.levels[0], 'flight', 'up'), undefined);
  assert.deepEqual(stairsDown(project, project.levels[1]), []);
  assert.equal(stairPassage(project, project.levels[0], 'missing', 'up'), undefined);
});

test('an open flight hangs its boards between stringers, over a free floor', () => {
  const project = twoLevels();
  const stair = project.levels[0].stairs![0];
  Object.assign(stair, {
    open: true,
    quarterTurn: { kind: 'winders', side: 'right', at: 'middle' },
  });
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const material = new StandardMaterial('test', scene);
  const stairWood = new StandardMaterial('wood', scene);
  const materials = new Proxy({ stairWood } as Record<string | symbol, unknown>, {
    get: (own, key) => own[key] ?? (key === 'outdoorJoinery' ? () => material : material),
  }) as unknown as Materials;
  try {
    const { root, setPlanStyle } = buildHouse(project.levels[0], scene, materials);
    const parts = root.getChildMeshes().filter((mesh) => mesh.metadata?.kind === 'stair');
    const box = (mesh: (typeof parts)[number]) => {
      mesh.computeWorldMatrix(true);
      return mesh.getBoundingInfo().boundingBox;
    };
    const frame = parts.find((mesh) => mesh.name.endsWith(':frame'))!;
    const boards = parts.filter((mesh) => /:\d+$/.test(mesh.name));
    assert.equal(boards.length, stair.steps);
    boards.forEach((board, i) => {
      const { minimumWorld, maximumWorld } = box(board);
      const top = ((i + 1) * stair.rise) / stair.steps;
      assert.ok(Math.abs(maximumWorld.y - top) < 1e-6 && Math.abs(minimumWorld.y - top) < 0.05);
    });
    // The frame stands on the floor, beside the flight, and its handrail passes the floor above.
    const { minimumWorld: low, maximumWorld: high } = box(frame);
    assert.ok(Math.abs(low.y) < 1e-6 && high.y > stair.rise + 0.9 && high.y < stair.rise + 1.3);
    const xs = stairFootprint(stair).map((p) => p[0]);
    assert.ok(low.x > Math.min(...xs) - 0.03 && high.x < Math.max(...xs) + 0.03);
    assert.equal(frame.checkCollisions, false);
    // The technical plan tones it like any flight.
    setPlanStyle(true);
    assert.ok(parts.every((mesh) => mesh.material === material));
    setPlanStyle(false);
    assert.ok(parts.every((mesh) => mesh.material === stairWood));
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('treads name their stair; the flight going down hangs in the void, walked down', () => {
  const project = twoLevels();
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const material = new StandardMaterial('test', scene);
  const materials = new Proxy(
    {},
    { get: (_, key) => (key === 'outdoorJoinery' ? () => material : material) },
  ) as unknown as Materials;
  try {
    const ground = buildHouse(project.levels[0], scene, materials);
    const up = ground.root.getChildMeshes().filter((mesh) => mesh.metadata?.kind === 'stair');
    assert.equal(up.length, 15);
    assert.ok(up.every((mesh) => mesh.metadata.direction === 'up' && mesh.checkCollisions));
    assert.deepEqual(ground.stairsDown, []);

    const attic = project.levels[1];
    const house = buildHouse(attic, scene, materials, undefined, [], undefined, [
      ...stairsDown(project, attic),
    ]);
    assert.equal(house.stairsDown.length, 15);
    for (const step of house.stairsDown) {
      assert.deepEqual({ ...step.metadata }, { kind: 'stair', id: 'flight', direction: 'down' });
      assert.equal(step.checkCollisions, true);
      step.computeWorldMatrix(true);
      const top = step.getBoundingInfo().boundingBox.maximumWorld.y;
      assert.ok(top <= attic.elevation + 1e-6, `tread top ${top} above the attic floor`);
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
