import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFurniture,
  paramsFor,
  sameShape,
  validateFurnitureList,
  type FurnitureItem,
  visualSignature,
} from '../src/furniture/model';
import { upgradeVariantBookV1 } from '../src/furniture/upgradeV1';
import { readFurnishing } from '../src/furniture/layouts';

const base = {
  id: 'a',
  name: 'A',
  width: 1,
  depth: 1,
  height: 1,
  position: [1, 1],
  rotation: 0,
  locked: false,
  color: '#aabbcc',
};
const v1Book = (items: Record<string, unknown>[]) => ({
  version: 1,
  activeId: 'v',
  variants: [{ id: 'v', name: 'V', levels: { ground: items } }],
});
const load = (items: Record<string, unknown>[]) =>
  readFurnishing({ version: 1, variants: v1Book(items) }, ['ground']).levels.ground;

test('a v1 book upgrades every parametric category into params', () => {
  const [sofa, dressing, kitchen, shower, tv] = load([
    {
      ...base,
      id: 's',
      kind: 'sofa',
      width: 2,
      depth: 0.9,
      sofa: { shape: 'corner', side: 'left', seatDepth: 0.6, returnWidth: 0.6 },
    },
    {
      ...base,
      id: 'd',
      kind: 'dressing',
      depth: 0.6,
      dressing: { runDepth: 0.6, runs: [{ length: 1 }] },
    },
    (() => {
      const { params, ...rest } = createFurniture({ kind: 'kitchen', id: 'k' });
      return { ...rest, kitchen: params };
    })(),
    { ...base, id: 'h', kind: 'shower', showerTray: 0, showerPanels: ['front'] },
    { ...base, id: 't', kind: 'tv', width: 1.5, depth: 0.1, height: 0.9, tvDiagonalInches: 55 },
  ]);
  assert.equal(paramsFor(sofa, 'sofa')?.shape, 'corner');
  assert.equal(paramsFor(dressing, 'dressing')?.runDepth, 0.6);
  assert.ok(paramsFor(kitchen, 'kitchen'));
  assert.deepEqual(paramsFor(shower, 'shower'), { tray: 0, panels: ['front'] });
  assert.equal(paramsFor(tv, 'tv')?.diagonalInches, 55);
});

test('a v1 shower without legacy fields gets the default tray and panels', () => {
  const [shower] = load([{ ...base, kind: 'shower' }]);
  assert.deepEqual(paramsFor(shower, 'shower'), { tray: 0.06, panels: ['left'] });
});

test('a v1 field owned by another category rejects the whole book', () => {
  assert.throws(() => load([{ ...base, kind: 'table', tvDiagonalInches: 55 }]), /catégorie/);
  assert.throws(() => load([{ ...base, kind: 'tv', sofa: { shape: 'straight' } }]), /catégorie/);
});

test('upgrade leaves v2 books and non-books untouched', () => {
  const v2 = { version: 2, variants: [] };
  assert.equal(upgradeVariantBookV1(v2), v2);
  assert.equal(upgradeVariantBookV1(null), null);
});

test('v2 validation refuses legacy flat fields', () => {
  const tv = createFurniture({ kind: 'tv' });
  assert.throws(() => validateFurnitureList([{ ...tv, tvDiagonalInches: 55 }]), /ancienne version/);
});

test('sameShape ignores position and rotation but sees size and params', () => {
  const tv = createFurniture({ kind: 'tv', params: { diagonalInches: 55 } });
  assert.ok(sameShape(tv, { ...tv, position: [9, 9], rotation: 1 }));
  assert.ok(!sameShape(tv, { ...tv, width: tv.width + 0.1 }));
  assert.ok(!sameShape(tv, { ...tv, params: { diagonalInches: 65 } } as FurnitureItem));
});

test('visualSignature changes with colour and params, not with position', () => {
  const tv = createFurniture({ kind: 'tv', params: { diagonalInches: 55 } });
  assert.equal(visualSignature(tv), visualSignature({ ...tv, position: [9, 9] }));
  assert.notEqual(visualSignature(tv), visualSignature({ ...tv, color: '#000000' }));
  assert.notEqual(
    visualSignature(tv),
    visualSignature({ ...tv, params: { diagonalInches: 65 } } as FurnitureItem),
  );
});
