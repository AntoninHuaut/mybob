import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodePlanLink } from './planLinks';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { bedForm } from '../src/furniture/categories/bed/form';
import { defaultBedParams } from '../src/furniture/categories/bed/model';
import { FurnitureLayer } from '../src/furniture/layer';
import { measurementsFromForm } from '../src/furniture/measurements';
import {
  createFurniture,
  paramsFor,
  validateFurnitureList,
  type BedParams,
  type FurnitureItem,
} from '../src/furniture/model';
import { validateFurnishing } from '../src/furniture/layouts';
import { encodeShareLinkHash } from '../src/model/shareLink';
import type { HouseProject } from '../src/model/types';
import { validateProject } from '../src/model/validate';

const readPlan = (path: string): HouseProject =>
  validateProject(JSON.parse(readFileSync(path, 'utf8')));

const tediber: BedParams = {
  headboard: false,
  legShape: 'round',
  legHeight: 0.2,
  legColor: '#1c2a48',
  baseHeight: 0.155,
  mattressHeight: 0.27,
  beddingColor: '#b54026',
};

test('a parametric bed stores its skin settings', () => {
  const bed = createFurniture({
    kind: 'bed',
    width: 1.6,
    depth: 2,
    height: 0.75,
    color: '#1e1e20',
    params: tediber,
  });
  assert.deepEqual(paramsFor(bed, 'bed'), tediber);
});

test('a bed without params remains valid and unchanged', () => {
  const bed = createFurniture({ kind: 'bed', width: 1.6, depth: 2, height: 0.55 });
  assert.equal(paramsFor(bed, 'bed'), undefined);
});

test('a bed with out-of-range params, invalid shape or invalid colour is refused', () => {
  const item = (overrides: Record<string, unknown>) => ({
    id: 'b',
    name: 'Lit',
    kind: 'bed',
    width: 1.6,
    depth: 2,
    height: 0.75,
    position: [0, 0],
    rotation: 0,
    locked: false,
    color: '#1e1e20',
    params: { ...tediber, ...overrides },
  });
  assert.throws(() => validateFurnitureList([item({ headboard: 'no' }) as never]), /lit/i);
  assert.throws(() => validateFurnitureList([item({ legShape: 'oval' }) as never]), /lit/i);
  assert.throws(() => validateFurnitureList([item({ legHeight: -0.05 }) as never]), /lit/i);
  assert.throws(() => validateFurnitureList([item({ legHeight: 0.9 }) as never]), /lit/i);
  assert.throws(() => validateFurnitureList([item({ legColor: 'navy' }) as never]), /lit/i);
  assert.throws(() => validateFurnitureList([item({ baseHeight: 0.01 }) as never]), /lit/i);
  assert.throws(() => validateFurnitureList([item({ mattressHeight: 0.01 }) as never]), /lit/i);
  assert.throws(
    () =>
      validateFurnitureList([
        item({ legHeight: 0.4, baseHeight: 0.3, mattressHeight: 0.3 }) as never,
      ]),
    /lit/i,
  );
  assert.throws(() => validateFurnitureList([item({ beddingColor: 'red' }) as never]), /lit/i);
  assert.doesNotThrow(() => validateFurnitureList([item({ beddingColor: undefined }) as never]));
});

test('a parametric bed survives the share link with and without bedding', async () => {
  const project = readPlan('public/projects/maison-atelier.json');
  const levelId = project.levels[0].id;
  const bare: BedParams = {
    headboard: true,
    legShape: 'square',
    legHeight: 0.12,
    legColor: '#5e4736',
    baseHeight: 0.18,
    mattressHeight: 0.22,
  };
  const items = [
    createFurniture({
      kind: 'bed',
      width: 1.6,
      depth: 2,
      height: 0.75,
      color: '#1e1e20',
      params: tediber,
    }),
    createFurniture({
      kind: 'bed',
      width: 1.4,
      depth: 1.9,
      height: 0.9,
      color: '#8a7b6c',
      params: bare,
    }),
    createFurniture({ kind: 'bed', width: 1.6, depth: 2, height: 0.55 }),
  ];
  const furnishing = validateFurnishing(
    { version: 3, levels: { [levelId]: items } },
    project.levels.map((level) => level.id),
  );
  const hash = await encodeShareLinkHash({
    ...project,
    furnishing,
  });
  const decoded = await decodePlanLink(hash);
  const unpacked = Object.values(decoded.document.furnishing!.levels)[0] as FurnitureItem[];
  assert.deepEqual(paramsFor(unpacked[0], 'bed'), tediber);
  assert.deepEqual(paramsFor(unpacked[1], 'bed'), bare);
  assert.equal(paramsFor(unpacked[2], 'bed'), undefined);
});

test('the bed form reads parametric bed settings', () => {
  const data = new FormData();
  data.set('bedLegShape', 'round');
  data.set('bedLegHeight', '20');
  data.set('bedLegColor', '#1c2a48');
  data.set('bedBaseHeight', '15.5');
  data.set('bedMattressHeight', '27');
  data.set('bedHasBedding', 'on');
  data.set('bedBeddingColor', '#b54026');
  const read = measurementsFromForm(data, 'bed');
  assert.deepEqual(read.params as BedParams | undefined, tediber);
});

test('a bed saved with untouched controls keeps its absent params', () => {
  const legacy = createFurniture({ kind: 'bed', width: 1.6, depth: 2, height: 0.55 });
  const next = structuredClone(legacy);
  (next as { params?: BedParams }).params = defaultBedParams(legacy.height);
  bedForm.keepExact!(next, legacy, () => true, {} as never);
  assert.equal(paramsFor(next, 'bed'), undefined);

  // Changing any setting keeps the parametric bed.
  const edited = structuredClone(legacy);
  (edited as { params?: BedParams }).params = {
    ...defaultBedParams(legacy.height),
    legShape: 'round',
  };
  bedForm.keepExact!(edited, legacy, (name) => name !== 'bedLegShape', {} as never);
  assert.equal(paramsFor(edited, 'bed')?.legShape, 'round');
});

test('a parametric bed with round legs and bedding builds its 3D meshes cleanly', () => {
  const project = readPlan('public/projects/maison-atelier.json');
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const layer = new FurnitureLayer(scene, project.levels[0]);
  const bed = createFurniture({
    kind: 'bed',
    width: 1.6,
    depth: 2,
    height: 0.75,
    color: '#1e1e20',
    params: tediber,
  });
  layer.setItems([bed]);
  const meshes = scene.meshes.filter(
    (mesh) => mesh.metadata?.kind === 'furniture' && mesh.metadata?.id === bed.id,
  );
  // Four distinct finishes merged: box spring (main), legs, pale mattress, bedding.
  assert.equal(meshes.length, 4);
  layer.dispose();
  scene.dispose();
  engine.dispose();
});

test('a made bed stays inside its box at every size, its duvet hanging to the box spring', () => {
  const project = readPlan('public/projects/maison-atelier.json');
  const scene = new Scene(new NullEngine());
  const layer = new FurnitureLayer(scene, project.levels[0]);
  const sizes = [
    { width: 0.9, depth: 1.9, height: 0.7 },
    { width: 1.6, depth: 2, height: 0.75 },
    { width: 2, depth: 2.2, height: 1.1 },
    // No headroom above the mattress, then far smaller than any real bed.
    { width: 1.6, depth: 2, height: 0.625 },
    { width: 0.3, depth: 0.2, height: 0.7 },
    { width: 0.1, depth: 0.1, height: 0.7 },
  ];
  for (const [i, size] of sizes.entries())
    for (const params of [tediber, undefined]) {
      const bed = createFurniture({ id: `bed-${i}`, kind: 'bed', position: [0, 0], ...size });
      layer.setItems([params ? { ...bed, params } : bed] as FurnitureItem[]);
      const meshes = scene.meshes.filter(
        (mesh) => mesh.metadata?.kind === 'furniture' && mesh.metadata.id === bed.id,
      );
      const inside = (values: number[], low: number, high: number) =>
        values.every((value) => value > low - 1e-4 && value < high + 1e-4);
      let duvetFoot = -Infinity;
      for (const mesh of meshes) {
        const points = mesh.getVerticesData('position')!;
        assert.ok(mesh.getVerticesData('normal')!.every(Number.isFinite));
        const along = (axis: number) =>
          Array.from(points)
            .filter((_, index) => index % 3 === axis)
            .map((value) => value + mesh.position.asArray()[axis]);
        assert.ok(inside(along(0), -size.width / 2, size.width / 2), mesh.name);
        assert.ok(inside(along(1), 0, size.height), mesh.name);
        assert.ok(inside(along(2), -size.depth / 2, size.depth / 2), mesh.name);
        if (!mesh.isVerticesDataPresent('color')) continue;
        duvetFoot = Math.max(...along(2));
        const { legHeight, baseHeight } = params ?? defaultBedParams(size.height);
        assert.ok(Math.abs(Math.min(...along(1)) - legHeight - baseHeight) < 1e-3);
      }
      assert.ok(duvetFoot > size.depth / 2 - 0.006);
    }
  layer.dispose();
  scene.dispose();
});
test('catalogue bed controls show the bedding rendered in the main colour', () => {
  const bed = createFurniture({ kind: 'bed', color: '#123456' });
  const html = bedForm.fields!(bed, { targets: [] });
  assert.match(html, /name="bedHasBedding" checked/);
  assert.match(html, /name="bedBeddingColor"[^>]+value="#123456"/);
});

test('a catalogue bed keeps a bedding colour changed on its own', () => {
  const bed = createFurniture({ kind: 'bed' });
  const next = { ...bed, params: tediber } as FurnitureItem;
  bedForm.keepExact!(next, bed, (name) => name !== 'bedBeddingColor', {} as HTMLFormElement);
  assert.deepEqual((next as { params?: unknown }).params, tediber);
});
