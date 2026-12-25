import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TREE_CROWN } from '../src/furniture/categories/plants/crownMesh';
import { crownData, leafyCrownData } from '../src/furniture/categories/plants/foliage';
import { flowerBedData } from '../src/furniture/categories/plants/flowers';
import { checkFurniture } from '../src/furniture/checks';
import { createFurniture } from '../src/furniture/model';
import {
  buildingChecker,
  findFurniturePlacement,
  placementLevel,
} from '../src/furniture/placement';
import { pointInPolygon } from '../src/model/geometry';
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

test('a copy of a garden piece lands in the garden, never in the house', () => {
  for (const kind of ['tree', 'conifer', 'shrub', 'flower-bed', 'vegetable-bed'] as const) {
    const source = createFurniture({ id: kind, kind, position: [maxX + 2.2, maxZ + 2.6] });
    const [x, z] = source.position;
    const copy = findFurniturePlacement(
      { ...source, id: 'copy', position: [x + 0.2, z + 0.2] },
      level,
      [source],
    );
    assert.ok(copy, `${kind}: no place found`);
    assert.ok(!pointInPolygon(copy.position, house.outline), `${kind} in the house`);
  }
});

test('a crown may not go through a wall', () => {
  const tree = createFurniture({ id: 'tree', kind: 'tree', position: [maxX + 0.5, maxZ - 3] });
  assert.ok(
    checkFurniture([tree], level).some(({ message }) => message.startsWith('Chevauche un mur')),
  );
});

test('a tall piece lying across the house without a corner in it goes through its ceiling', () => {
  const beam = createFurniture({
    id: 'beam',
    kind: 'custom',
    width: maxX - minX + 2,
    depth: 1,
    height: 5,
    position: [(minX + maxX) / 2, (minZ + maxZ) / 2],
  });
  assert.ok(
    checkFurniture([beam], level).some(({ message }) => message.includes('hauteur du plafond')),
  );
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

test('a leafy crown fills its box and every leaf faces out of it', () => {
  const { positions, normals, indices } = leafyCrownData(TREE_CROWN, 3, 2, 2, 5);
  const p = Array.from(positions!);
  for (const [axis, low, high] of [
    [0, -1.5, 1.5],
    [1, 2, 5],
    [2, -1, 1],
  ]) {
    const along = p.filter((_, i) => i % 3 === axis);
    assert.ok(Math.abs(Math.min(...along) - low) < 1e-6);
    assert.ok(Math.abs(Math.max(...along) - high) < 1e-6);
  }
  const at = (list: ArrayLike<number>, k: number) => [0, 1, 2].map((axis) => list[k * 3 + axis]);
  let outwards = 0;
  for (let i = 0; i < indices!.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(p, indices![i + k]));
    const n = at(normals!, indices![i]);
    const [u, v] = [b, c].map((q) => q.map((value, axis) => value - a[axis]));
    const cross = [0, 1, 2].map(
      (k) => u[(k + 1) % 3] * v[(k + 2) % 3] - u[(k + 2) % 3] * v[(k + 1) % 3],
    );
    // Babylon's front faces wind against their normal here.
    if (cross.reduce((sum, value, k) => sum + value * n[k], 0) < 0) outwards++;
  }
  assert.ok(outwards / (indices!.length / 3) > 0.97, `${outwards} of ${indices!.length / 3}`);
});

test('a flower bed is deterministic, stays within its vertex budget and winds every face outwards', () => {
  const first = flowerBedData(2.2, 1.2, 0.55);
  const second = flowerBedData(2.2, 1.2, 0.55);
  assert.deepEqual(first.foliage.positions, second.foliage.positions);
  assert.deepEqual(first.petals.positions, second.petals.positions);

  const countVertices = (meshes: ReturnType<typeof flowerBedData>) =>
    Object.values(meshes).reduce((sum, part) => sum + part.positions!.length / 3, 0);
  const defaultVerts = countVertices(first);
  const largeVerts = countVertices(flowerBedData(6, 4, 3));
  assert.ok(defaultVerts <= 5000, `default vertices ${defaultVerts} > 5000`);
  assert.ok(largeVerts <= 8000, `6x4x3 vertices ${largeVerts} > 8000`);

  const at = (list: ArrayLike<number>, k: number) => [0, 1, 2].map((axis) => list[k * 3 + axis]);
  for (const [name, part] of Object.entries(first)) {
    const p = part.positions!;
    const n = part.normals!;
    const idx = part.indices!;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => at(p, idx[i + k]));
      const normal = at(n, idx[i]);
      const [u, v] = [b, c].map((q) => q.map((value, axis) => value - a[axis]));
      const cross = [0, 1, 2].map(
        (k) => u[(k + 1) % 3] * v[(k + 2) % 3] - u[(k + 2) % 3] * v[(k + 1) % 3],
      );
      assert.ok(
        cross.reduce((sum, value, k) => sum + value * normal[k], 0) <= 1e-9,
        `${name} triangle ${i / 3} wound against Babylon front-face rule`,
      );
    }
  }
});
