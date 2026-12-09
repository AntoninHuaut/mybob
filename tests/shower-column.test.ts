import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CATEGORY_MODELS } from '../src/furniture/categories/models';
import { showerForm } from '../src/furniture/categories/shower/form';
import { defaultShowerColumn } from '../src/furniture/categories/shower/model';
import {
  createFurniture,
  paramsFor,
  validateFurnitureList,
  type FurnitureItem,
  type ShowerParams,
} from '../src/furniture/model';
import { measurementsFromForm } from '../src/furniture/measurements';
import { validateVariantBook } from '../src/furniture/variants';
import { decodeShareLinkHash, encodeShareLinkHash } from '../src/model/shareLink';
import type { HouseProject } from '../src/model/types';
import { validateProject } from '../src/model/validate';

const readPlan = (path: string): HouseProject =>
  validateProject(JSON.parse(readFileSync(path, 'utf8')));

const column = {
  headShape: 'round',
  headSize: 0.26,
  height: 1.95,
  handShower: true,
  side: 'left',
} as const;

test('a column states its shape, size, height, side and hand shower', () => {
  const shower = createFurniture({
    kind: 'shower',
    width: 1.2,
    depth: 0.9,
    params: { panels: ['left'], column },
  });
  assert.deepEqual(paramsFor(shower, 'shower')?.column, column);
});

test('a column with an out-of-range value, side or shape is refused', () => {
  const item = (column: Record<string, unknown>) => ({
    id: 'x',
    name: 'Douche',
    kind: 'shower',
    width: 1.2,
    depth: 0.9,
    height: 2,
    position: [0, 0],
    rotation: 0,
    locked: false,
    color: '#ffffff',
    params: {
      tray: 0.06,
      panels: ['left'],
      column: {
        headShape: 'square',
        headSize: 0.2,
        height: 1.9,
        handShower: false,
        side: 'back',
        ...column,
      },
    },
  });
  assert.throws(() => validateFurnitureList([item({ headShape: 'circle' }) as never]), /colonne/i);
  assert.throws(() => validateFurnitureList([item({ headSize: 0 }) as never]), /colonne/i);
  assert.throws(() => validateFurnitureList([item({ headSize: 99 }) as never]), /colonne/i);
  assert.throws(() => validateFurnitureList([item({ height: 3 }) as never]), /colonne/i);
  assert.throws(() => validateFurnitureList([item({ side: 'front' }) as never]), /colonne/i);
  assert.doesNotThrow(() => validateFurnitureList([item({}) as never]));
});

test('a shower column survives the share link', async () => {
  const project = readPlan('public/projects/maison-atelier.json');
  const levelId = project.levels[0].id;
  const items = [
    createFurniture({
      kind: 'shower',
      width: 1.2,
      params: { panels: ['left'], column },
    }),
  ];
  const book = validateVariantBook(
    {
      version: 2,
      activeId: 'initial',
      variants: [{ id: 'initial', name: 'Initial', levels: { [levelId]: items } }],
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
  assert.deepEqual(paramsFor(packed, 'shower')?.column, column);
});

test('the column and its head are checked in windowVolumes', () => {
  const shower = createFurniture({
    kind: 'shower',
    width: 1.2,
    depth: 0.9,
    params: { panels: ['left'], column },
  });
  const volumes = CATEGORY_MODELS.shower.windowVolumes!(shower);
  const bar = volumes.find((v) => v.bottom === 0.8 && v.top === 1.95);
  const head = volumes.find((v) => v.bottom === 1.93 && v.top === 1.97);
  assert.ok(bar, 'the column blocks the window');
  assert.ok(head, 'the head blocks the window');
  const xs = head.polygon.map((point) => point[0]);
  assert.equal(Math.max(...xs) - Math.min(...xs), 0.26);
});

test('a shower without a column keeps its legacy column volume', () => {
  const shower = createFurniture({ kind: 'shower', width: 0.9, params: {} });
  const volumes = CATEGORY_MODELS.shower.windowVolumes!(shower);
  const legacy = volumes.find((v) => v.top === 1.9 && v.bottom === 0.8);
  assert.ok(legacy, 'the fixed column still blocks the window as before');
  const xs = legacy.polygon.map((point) => point[0]);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 0.1, 'no 26 cm head volume appeared');
});

test('a shower saved with untouched column controls keeps its absent column', () => {
  const shower = createFurniture({ kind: 'shower', width: 0.9, params: {} });
  const next = structuredClone(shower);
  (next.params! as ShowerParams).column = { ...defaultShowerColumn(0.9, shower.height) };
  const untouchedForm = {
    elements: {
      namedItem: (name: string) => (name === 'showerHandShower' ? { checked: false } : null),
    },
  };
  showerForm.keepExact!(next, shower, () => true, untouchedForm as never);
  assert.equal((next.params! as ShowerParams).column, undefined);
  // A ticked hand shower is a real edit: the column stays.
  const ticked = structuredClone(shower);
  (ticked.params! as ShowerParams).column = {
    ...defaultShowerColumn(0.9, shower.height),
    handShower: true,
  };
  const tickedForm = {
    elements: {
      namedItem: (name: string) => (name === 'showerHandShower' ? { checked: true } : null),
    },
  };
  showerForm.keepExact!(ticked, shower, () => true, tickedForm as never);
  assert.ok((ticked.params! as ShowerParams).column);
});

test('the shower form reads the column settings', () => {
  const data = new FormData();
  data.set('showerHeadShape', 'round');
  data.set('showerHeadSize', '26');
  data.set('showerColumnHeight', '195');
  data.set('showerHandShower', 'on');
  data.set('showerColumnSide', 'left');
  const read = measurementsFromForm(data, 'shower');
  assert.deepEqual((read.params as ShowerParams | undefined)?.column, column);
});
