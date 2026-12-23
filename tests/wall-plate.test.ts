import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFurniture,
  validateFurnitureList,
  type FurnitureItem,
  type WallPlatePost,
} from '../src/furniture/model';
import { planSymbolLines } from '../src/furniture/planSymbols';
import { plateDrawing } from '../src/furniture/categories/wall-plate/geometry';

const plate = (posts: WallPlatePost[]) =>
  createFurniture({ kind: 'wall-plate', params: { posts } });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('a wall plate is as wide as its row of 71 mm posts', () => {
  const single = createFurniture({ kind: 'wall-plate' });
  assert.deepEqual(single.params, { posts: ['socket'] });
  near(single.width, 0.08);
  near(plate(['socket', 'rj45', 'tv']).width, 0.222);
  near(createFurniture({ kind: 'wall-plate', width: 0.3, params: { posts: ['tv'] } }).width, 0.3);
});

test('a wall plate refuses an empty, overlong or unknown row', () => {
  for (const posts of [[], Array(6).fill('socket'), ['usb'], undefined]) {
    const item = { ...plate(['socket']), params: { posts } } as unknown as FurnitureItem;
    assert.throws(() => validateFurnitureList([item]), /plaque/);
  }
});

test('each post has its own front and its own plan symbol', () => {
  const kinds: WallPlatePost[] = ['socket', 'rj45', 'tv', 'cable', 'switch', 'shutter'];
  const fronts = kinds.map((kind) => JSON.stringify(plateDrawing([kind], 0.08, 0.08, '#ffffff')));
  const symbols = kinds.map((kind) => JSON.stringify(planSymbolLines(plate([kind]))));
  assert.equal(new Set(fronts).size, kinds.length);
  assert.equal(new Set(symbols).size, kinds.length);
});

test('a level holds up to 400 pieces', () => {
  const items = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ ...plate(['socket']), id: `p${i}` }));
  assert.equal(validateFurnitureList(items(400)).length, 400);
  assert.throws(() => validateFurnitureList(items(401)), /400 meubles/);
});
