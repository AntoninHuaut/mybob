import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkFurniture } from '../src/furniture/checks';
import { createFurniture, type FurnitureInput } from '../src/furniture/model';
import {
  packShareDocument,
  unpackShareDocument,
  type ShareDocument,
} from '../src/model/linkPacker';
import type { Level } from '../src/model/types';
import { validateProject } from '../src/model/validate';

const level: Level = {
  id: 'office',
  name: 'Bureau',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [6, 0],
    [6, 6],
    [0, 6],
  ],
  walls: [],
  rooms: [],
  lights: [],
  spawn: { position: [3, 5], yaw: 0 },
};
const overlaps = (...pieces: FurnitureInput[]) =>
  checkFurniture(pieces.map(createFurniture), level).filter(({ severity }) => severity === 'error')
    .length > 0;

const desk: FurnitureInput = {
  id: 'desk',
  kind: 'desk',
  width: 1.6,
  depth: 0.8,
  height: 0.75,
  position: [3, 3],
  params: { base: 'lift', drawers: false },
};
/** Faces the desk from the south, its seat's front edge `under` the top. */
const chairUnder = (under: number, params: Partial<FurnitureInput> = {}): FurnitureInput => ({
  id: 'chair',
  kind: 'office-chair',
  width: 0.7,
  depth: 0.7,
  height: 1.15,
  rotation: Math.PI,
  position: [3, 3.4 + 0.35 - under],
  ...params,
});

test('an office chair rolls its seat and armrests under a desk, but not its back', () => {
  assert.equal(overlaps(desk, chairUnder(0.4)), false);
  assert.equal(overlaps(desk, chairUnder(0.68)), true);
});

test('a drawer unit keeps the chair away, and a desk without one frees the whole width', () => {
  const aside = chairUnder(0.4, { position: [3.3, 3.35] });
  assert.equal(overlaps({ ...desk, params: { base: 'legs', drawers: false } }, aside), false);
  assert.equal(overlaps({ ...desk, params: { base: 'legs', drawers: true } }, aside), true);
  assert.equal(overlaps({ ...desk, params: undefined }, aside), true, 'the desk of earlier houses');
});

test('unknown desk settings are refused', () => {
  assert.throws(() => createFurniture({ ...desk, params: { base: 'wall' as never } }), /bureau/i);
});

test('the new pieces and desk settings survive a share link, and an old desk stays without settings', () => {
  const project = validateProject(
    JSON.parse(readFileSync('public/projects/maison-atelier.json', 'utf8')),
  );
  const pieces = [
    createFurniture({ kind: 'desk' }),
    createFurniture({ ...desk, id: undefined }),
    createFurniture({ kind: 'office-chair' }),
    createFurniture({ kind: 'cube-shelf', params: { columns: 2, rows: 3, filling: 'records' } }),
    createFurniture({ kind: 'turntable' }),
    createFurniture({ kind: 'hood' }),
    createFurniture({ kind: 'fiat-500e' }),
    createFurniture({ kind: 'ford-fiesta' }),
    createFurniture({ kind: 'tree' }),
    createFurniture({ kind: 'conifer' }),
    createFurniture({ kind: 'shrub' }),
    createFurniture({ kind: 'vegetable-bed' }),
    createFurniture({ kind: 'garden-shed' }),
    createFurniture({ kind: 'flower-bed' }),
  ];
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
      ['office-chair', undefined],
      ['cube-shelf', { columns: 2, rows: 3, filling: 'records' }],
      ['turntable', undefined],
      ['hood', undefined],
      ['fiat-500e', undefined],
      ['ford-fiesta', undefined],
      ['tree', undefined],
      ['conifer', undefined],
      ['shrub', undefined],
      ['vegetable-bed', undefined],
      ['garden-shed', undefined],
      ['flower-bed', undefined],
    ],
  );
});
