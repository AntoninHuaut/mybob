import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  createFurniture,
  paramsFor,
  validateFurnitureList,
  type FurnitureItem,
  type ShowerParams,
} from '../src/furniture/model';
import { measurementsFromForm } from '../src/furniture/measurements';
import { showerForm } from '../src/furniture/categories/shower/form';
import { validateVariantBook } from '../src/furniture/variants';
import { decodeShareLinkHash, encodeShareLinkHash } from '../src/model/shareLink';
import { validateProject } from '../src/model/validate';

const mosaic = {
  color: '#5b5d60',
  length: 0.05,
  width: 0.05,
  surface: 'mineral',
  groutColor: '#45474a',
} as const;

const walkIn = (floorFinish: unknown, tray = 0.005) =>
  createFurniture({
    kind: 'shower',
    width: 1.4,
    depth: 0.9,
    params: { tray, panels: ['left'], floorFinish: floorFinish as never },
  });

test('a shower floor states a tile size, colour, glaze and grout', () => {
  assert.deepEqual(paramsFor(walkIn(mosaic), 'shower')?.floorFinish, mosaic);
  assert.equal(paramsFor(walkIn(undefined), 'shower')?.floorFinish, undefined);
});

test('a malformed shower floor is refused', () => {
  for (const bad of [
    { ...mosaic, color: 'gris' },
    { ...mosaic, length: 0.01 },
    { ...mosaic, width: 4 },
    { ...mosaic, surface: 'polished' },
    { ...mosaic, groutColor: '#zzzzzz' },
  ])
    assert.throws(() => walkIn(bad), /sol de la douche/i);
});

test('a tiled shower floor survives the share link', async () => {
  const project = validateProject(
    JSON.parse(readFileSync('public/projects/maison-atelier.json', 'utf8')),
  );
  const levelId = project.levels[0].id;
  const book = validateVariantBook(
    {
      version: 2,
      activeId: 'initial',
      variants: [{ id: 'initial', name: 'Initial', levels: { [levelId]: [walkIn(mosaic)] } }],
    },
    project.levels.map((level) => level.id),
  );
  const hash = await encodeShareLinkHash({
    ...project,
    furnishing: { version: 2, variants: book },
  });
  const decoded = await decodeShareLinkHash(hash);
  const [packed] = Object.values(
    decoded.document.furnishing!.variants.variants[0].levels,
  )[0] as FurnitureItem[];
  assert.deepEqual(paramsFor(packed, 'shower')?.floorFinish, mosaic);
  assert.doesNotThrow(() => validateFurnitureList([packed]));
});

test('the shower form reads a tiled floor, its glaze and an optional grout colour', () => {
  const data = new FormData();
  data.set('showerTray', '0.5');
  data.set('showerPanelLeft', 'on');
  data.set('showerFloorTiles', 'on');
  data.set('showerTileLength', '5');
  data.set('showerTileWidth', '5');
  data.set('showerTileColor', '#5b5d60');
  data.set('showerTileSurface', 'mineral');
  const read = () => (measurementsFromForm(data, 'shower').params as ShowerParams).floorFinish;
  assert.deepEqual(read(), { color: '#5b5d60', length: 0.05, width: 0.05, surface: 'mineral' });
  data.set('showerGroutCustom', 'on');
  data.set('showerGroutColor', '#45474a');
  assert.deepEqual(read(), { ...mosaic });
  data.delete('showerFloorTiles');
  assert.equal(read(), undefined);
});

test('re-saving a shower keeps the exact tile size behind its rounded fields', () => {
  const shower = walkIn({ ...mosaic, length: 0.03333 });
  const next = structuredClone(shower);
  (next.params as ShowerParams).floorFinish = { ...mosaic, length: 0.0333 };
  showerForm.keepExact!(next, shower, () => true, { elements: { namedItem: () => null } } as never);
  assert.equal((next.params as ShowerParams).floorFinish?.length, 0.03333);
});
