import assert from 'node:assert/strict';
import test from 'node:test';
import { placeFlue, removeFlue, flueFloorVoids, flueRoofSpan } from '../src/model/flue';
import { packShareDocument, unpackShareDocument } from '../src/model/linkPacker';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import { buildRoof } from '../src/model/roofGenerate';
import { validateProject } from '../src/model/validate';

test('a flue opens only the floors above its start and removal closes them', () => {
  const project = emptyHouse('Flue example');
  const ground = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [12, 0],
      [12, 8],
      [0, 8],
    ],
    true,
    0.2,
  );
  const upper = { ...project.levels[0], id: 'upper', elevation: 3 };
  const roofed = buildRoof(
    { ...project, levels: [ground, upper] },
    { type: 'gable', pitch: 45, eave: 5.5, ridge: 'x' },
  ).project;
  const placed = placeFlue(roofed, ground.id, ground.spawn.position, 'flue');
  assert.equal(flueFloorVoids(placed, ground).length, 0);
  assert.equal(flueFloorVoids(placed, upper).length, 1);
  assert.equal(flueFloorVoids(removeFlue(placed, 'flue'), upper).length, 0);
  const unpacked = validateProject(unpackShareDocument(packShareDocument(placed)));
  assert.deepEqual(unpacked.flues, [{ ...placed.flues![0], id: 'conduit-0', levelId: 'niveau-0' }]);
  assert.deepEqual(validateProject(placed).flues, placed.flues);
  const flue = placed.flues![0];
  const ridge = Math.max(...roofed.site!.roofs![0].vertices.map((vertex) => vertex[1]));
  assert.equal(flueRoofSpan(placed, flue)?.top, ridge + 0.4);
  assert.throws(
    () => validateProject({ ...placed, flues: [{ ...flue, casing: -1 }] }),
    /dimensions/,
  );
  assert.throws(() => placeFlue(project, ground.id, [100, 100], 'outside'), /contour/);
});

test('a flue clears the walls by its square casing, not by the circle around it', () => {
  const project = emptyHouse('Flue clearance');
  const outline: [number, number][] = [
    [0, 0],
    [12, 0],
    [12, 8],
    [0, 8],
  ];
  const ground = addWallChain(project.levels[0], outline, true, 0.2);
  const placed = placeFlue({ ...project, levels: [ground] }, ground.id, [6, 4], 'flue');
  const withPartition = (y: number) => {
    const upper = addWallChain(
      ground,
      [
        [0, y],
        [12, y],
      ],
      false,
      0.05,
    );
    const walls = upper.walls.map((wall) => ({ ...wall, id: `upper-${wall.id}` }));
    return {
      ...placed,
      flues: [{ ...placed.flues![0], casing: 0.4 }],
      levels: [ground, { ...upper, walls, rooms: [], id: 'upper', elevation: 3 }],
    };
  };
  // 5 cm between the casing and the partition's face: inside the casing's circumscribed circle.
  assert.doesNotThrow(() => validateProject(withPartition(4 + 0.2 + 0.05 + 0.025)));
  assert.throws(() => validateProject(withPartition(4 + 0.2)), /à côté des murs/);
});
