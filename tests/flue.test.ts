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
  assert.deepEqual(unpackShareDocument(packShareDocument(placed)).flues, placed.flues);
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
