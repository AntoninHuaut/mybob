import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { crownData } from '../src/furniture/categories/plants/foliage';
import { checkFurniture } from '../src/furniture/checks';
import { createFurniture } from '../src/furniture/model';
import {
  buildingChecker,
  findFurniturePlacement,
  placementLevel,
} from '../src/furniture/placement';
import { validateProject } from '../src/model/validate';

const project = validateProject(
  JSON.parse(readFileSync('public/projects/studio-demo.json', 'utf8')),
);
const house = project.levels[0];
const level = placementLevel(project, house);
const [minX, minZ] = [0, 1].map((axis) => Math.min(...house.outline.map((point) => point[axis])));
const [maxX, maxZ] = [0, 1].map((axis) => Math.max(...house.outline.map((point) => point[axis])));

test('a tree stands taller than the ceiling in the garden, but not in the house', () => {
  const messages = (position: [number, number]) =>
    [
      ...checkFurniture([createFurniture({ id: 'tree', kind: 'tree', position })], level),
      ...buildingChecker(level)(createFurniture({ id: 'tree', kind: 'tree', position })),
    ].map(({ message }) => message);
  const ceiling = 'Dépasse la hauteur du plafond.';
  assert.ok(!messages([maxX + 2, maxZ + 2]).includes(ceiling));
  assert.ok(messages([(minX + maxX) / 2, (minZ + maxZ) / 2]).includes(ceiling));
});

test('a crown may hang over a shrub, a trunk may not stand in it', () => {
  const overlaps = (x: number) =>
    checkFurniture(
      [
        createFurniture({ id: 'tree', kind: 'tree', position: [maxX + 2, maxZ + 2] }),
        createFurniture({ id: 'shrub', kind: 'shrub', position: [maxX + 2 + x, maxZ + 2] }),
      ],
      level,
    ).some(({ message }) => message.startsWith('Chevauche «'));
  assert.equal(overlaps(1.2), false);
  assert.equal(overlaps(0.2), true);
});

test('the catalogue places a shrub under a crown, not in the trunk', () => {
  const tree = createFurniture({ id: 'tree', kind: 'tree', position: [maxX + 2, maxZ + 2] });
  const landing = (x: number) =>
    findFurniturePlacement(
      createFurniture({ id: 'shrub', kind: 'shrub', position: [maxX + 2 + x, maxZ + 2] }),
      level,
      [tree],
    )?.position;
  assert.deepEqual(landing(1.2), [maxX + 3.2, maxZ + 2]);
  assert.notDeepEqual(landing(0.2), [maxX + 2.2, maxZ + 2]);
});

test('a crown fills its box exactly, darker underneath than on top', () => {
  const { positions, normals, colors } = crownData(
    [
      { at: [0, 0, 0], radii: [1, 1, 1] },
      { at: [0.7, 0.2, 0.3], radii: [0.6, 0.5, 0.6] },
    ],
    3,
    2,
    1,
    4,
  );
  const axis = (k: number) => Array.from(positions!).filter((_, i) => i % 3 === k);
  const extents = [0, 1, 2].map((k) =>
    [Math.min(...axis(k)), Math.max(...axis(k))].map((value) => Math.round(value * 1e6) / 1e6),
  );
  assert.deepEqual(extents, [
    [-1.5, 1.5],
    [1, 4],
    [-1, 1],
  ]);
  const heights = axis(1);
  const top = heights.indexOf(Math.max(...heights));
  const bottom = heights.indexOf(Math.min(...heights));
  assert.ok(normals![top * 3 + 1] > 0.8, 'its faces look outwards');
  assert.ok(colors![top * 4] > colors![bottom * 4] + 0.3);
});
