import assert from 'node:assert/strict';
import test from 'node:test';
import { lightAt, moveLight, placeLight, removeLight } from '../src/model/light';
import { addLevelOnTop } from '../src/model/levelEdit';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import { validateProject } from '../src/model/validate';
import type { HouseProject } from '../src/model/types';

function house(): HouseProject {
  const project = emptyHouse('Éclairée');
  const ground = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [6, 0],
      [6, 4],
      [0, 4],
    ],
    true,
    0.2,
  );
  return { ...project, levels: [ground] };
}

test('a light is placed in a room, moved and removed', () => {
  const project = house();
  const { id } = project.levels[0];
  const lit = placeLight(project, id, [2, 2], 'plafonnier');
  assert.doesNotThrow(() => validateProject(lit));
  assert.equal(lightAt(lit.levels[0], [2.1, 2])?.id, 'plafonnier');
  assert.equal(lightAt(lit.levels[0], [2.3, 2]), undefined);
  assert.deepEqual(moveLight(lit, 'plafonnier', [4, 2]).levels[0].lights, [
    { id: 'plafonnier', position: [4, 2] },
  ]);
  assert.deepEqual(removeLight(lit, 'plafonnier').levels[0].lights, []);
  assert.deepEqual(project.levels[0].lights, []);
});

test('a light needs a room and a ceiling', () => {
  const { project } = addLevelOnTop(house());
  const [ground, above] = project.levels;
  above.floorVoids = [
    [
      [1, 1],
      [2, 1],
      [2, 3],
      [1, 3],
    ],
  ];
  assert.throws(() => placeLight(project, ground.id, [9, 2], 'dehors'), /dans une pièce/);
  assert.throws(() => placeLight(project, ground.id, [1.5, 2], 'vide'), /Pas de plafond/);
  const lit = placeLight(project, ground.id, [4, 2], 'plafonnier');
  assert.throws(() => moveLight(lit, 'plafonnier', [1.5, 2]), /Pas de plafond/);
});
