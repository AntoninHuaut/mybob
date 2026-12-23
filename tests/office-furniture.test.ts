import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createFurniture, type FurnitureInput } from '../src/furniture/model';
import {
  packShareDocument,
  unpackShareDocument,
  type ShareDocument,
} from '../src/model/linkPacker';
import { validateProject } from '../src/model/validate';

const desk: FurnitureInput = {
  id: 'desk',
  kind: 'desk',
  width: 1.6,
  depth: 0.8,
  height: 0.75,
  position: [3, 3],
  params: { base: 'lift', drawers: false },
};
test('unknown desk settings are refused', () => {
  assert.throws(() => createFurniture({ ...desk, params: { base: 'wall' as never } }), /bureau/i);
});

test('the new pieces and desk settings survive a share link, and an old desk stays without settings', () => {
  const project = validateProject(
    JSON.parse(readFileSync('public/projects/maison-atelier.json', 'utf8')),
  );
  const pieces = [createFurniture({ kind: 'desk' }), createFurniture({ ...desk, id: undefined })];
  const levels = Object.fromEntries(project.levels.map(({ id }) => [id, []]));
  const packed = packShareDocument({
    ...project,
    furnishing: { version: 3, levels: { ...levels, [project.levels[0].id]: pieces } },
  });
  const [level] = Object.values((unpackShareDocument(packed) as ShareDocument).furnishing!.levels);
  assert.deepEqual(
    level.map(({ kind, params }) => [kind, params]),
    [
      ['desk', undefined],
      ['desk', { base: 'lift', drawers: false }],
    ],
  );
});
