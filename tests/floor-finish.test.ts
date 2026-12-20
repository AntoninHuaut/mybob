import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Scene } from '@babylonjs/core/scene';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { packShareDocument, unpackShareDocument } from '../src/model/linkPacker';
import { validateProject } from '../src/model/validate';
import { createMaterials } from '../src/scene/materials';
import { PLANKS_COLUMNS, PLANKS_ROWS } from '../src/scene/surfaceMaps';

test('import and sharing preserve the blond parquet finish', async () => {
  const project = JSON.parse(
    await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
  );
  project.finishes = { ...project.finishes, floorFinish: 'blond-parquet' };
  const imported = validateProject(project);
  assert.equal(imported.finishes?.floorFinish, 'blond-parquet');
  assert.deepEqual(unpackShareDocument(packShareDocument(imported)).finishes, imported.finishes);
  project.finishes.floorFinish = 'unknown';
  assert.throws(() => validateProject(project), /Finition de sol/);
});

test('staggered boards repeat the same tone and grain on both sides of the wrap', (t) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const rows = new Map<number, string[]>();
  let x = 0,
    y = 0;
  const ctx = {
    fillStyle: '',
    fillRect(left: number, top: number, width: number) {
      if (width > 256) return;
      x = Math.floor(left / 128) * 128;
      y = Math.floor(top / 64);
      if (x === -128 || x === 896) rows.set(y * 2 + Number(x > 0), [this.fillStyle]);
    },
    beginPath() {},
    moveTo() {},
    stroke() {},
    bezierCurveTo(a: number, b: number, c: number, d: number) {
      if (x === -128 || x === 896)
        rows.get(y * 2 + Number(x > 0))!.push([a - x, b, c - x, d].join(','));
    },
  };
  t.mock.method(engine, 'createCanvas', (width: number, height: number) => ({
    width,
    height,
    getContext: () => ctx,
  }));
  try {
    for (const finish of [{}, { floorFinish: 'blond-parquet' as const }]) {
      rows.clear();
      createMaterials(scene, finish);
      assert.equal(rows.size, 16);
      for (let row = 1; row < 16; row += 2)
        assert.deepEqual(rows.get(row * 2), rows.get(row * 2 + 1));
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('parquet scales the colour, grain and fine joints to the same strips', (t) => {
  const engine = new NullEngine();
  t.mock.method(engine, 'createCanvas', (width: number, height: number) => ({
    width,
    height,
    getContext: () => ({
      fillRect() {},
      beginPath() {},
      moveTo() {},
      bezierCurveTo() {},
      stroke() {},
    }),
  }));
  const scene = new Scene(engine);
  try {
    const original = createMaterials(scene);
    const paint = original.paint('#abcd12');
    assert.ok(paint === original.paint('#abcd12'));
    assert.ok(paint.bumpTexture === original.plaster.bumpTexture);
    assert.ok(paint.microSurfaceTexture === original.plaster.microSurfaceTexture);
    assert.equal(paint.roughness, original.plaster.roughness);
    const parquet = createMaterials(scene, { floorFinish: 'blond-parquet' });
    assert.equal(
      original.concrete.albedoColor.toHexString(),
      parquet.concrete.albedoColor.toHexString(),
    );
    assert.ok(parquet.wood.bumpTexture!.level < original.wood.bumpTexture!.level);
    for (const texture of [
      parquet.wood.albedoTexture,
      parquet.wood.bumpTexture,
      parquet.wood.microSurfaceTexture,
    ]) {
      assert.ok(texture instanceof Texture);
      assert.deepEqual([texture.uScale, texture.vScale], [1.5, 2]);
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

const oakPlanks = { pattern: 'planks', color: '#c8a27a', length: 1.2, width: 0.23 } as const;
const slateTiles = { pattern: 'tiles', color: '#4a4b4d', length: 0.45, width: 0.45 } as const;

test('import and sharing preserve a room floor finish, and refuse a malformed one', async () => {
  const project = JSON.parse(
    await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
  );
  project.levels[0].rooms[0].floorFinish = oakPlanks;
  const imported = validateProject(project);
  assert.deepEqual(imported.levels[0].rooms[0].floorFinish, oakPlanks);
  const shared = unpackShareDocument(packShareDocument(imported));
  assert.deepEqual(shared.levels[0].rooms[0].floorFinish, oakPlanks);
  assert.equal(shared.levels[0].rooms[1]?.floorFinish, undefined);
  for (const bad of [
    { ...oakPlanks, pattern: 'herringbone' },
    { ...oakPlanks, color: 'oak' },
    { ...oakPlanks, length: 0.01 },
    { ...oakPlanks, width: 4 },
  ]) {
    project.levels[0].rooms[0].floorFinish = bad;
    assert.throws(() => validateProject(project), /Revêtement de sol/);
  }
});

test('a room finish tiles its boards or tiles at their real size on the floor UVs', (t) => {
  const engine = new NullEngine();
  t.mock.method(engine, 'createCanvas', (width: number, height: number) => ({
    width,
    height,
    getContext: () => ({
      fillRect() {},
      beginPath() {},
      moveTo() {},
      bezierCurveTo() {},
      stroke() {},
    }),
  }));
  const scene = new Scene(engine);
  try {
    const materials = createMaterials(scene);
    const planks = materials.floor(oakPlanks);
    assert.equal(materials.floor({ ...oakPlanks }), planks, 'one material per finish');
    // Floor UVs span 4.8 × 3.2 m; planks tile across PLANKS_COLUMNS × PLANKS_ROWS with matching relief and roughness.
    for (const texture of [planks.albedoTexture, planks.bumpTexture, planks.microSurfaceTexture]) {
      assert.ok(texture instanceof Texture, 'planks carry albedo, normal and roughness maps');
      near(texture.uScale, 4.8 / (PLANKS_COLUMNS * 1.2));
      near(texture.vScale, 3.2 / (PLANKS_ROWS * 0.23));
    }
    const tiles = materials.floor(slateTiles).albedoTexture as Texture;
    near(tiles.uScale, 4.8 / (4 * 0.45));
    near(tiles.vScale, 3.2 / (4 * 0.45));
    assert.notEqual(materials.floor(slateTiles), planks);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('default wood and joinery contrast are richer while preserving custom finishes', (t) => {
  const engine = new NullEngine();
  t.mock.method(engine, 'createCanvas', (width: number, height: number) => ({
    width,
    height,
    getContext: () => ({
      fillRect() {},
      beginPath() {},
      moveTo() {},
      bezierCurveTo() {},
      stroke() {},
    }),
  }));
  const scene = new Scene(engine);
  try {
    const defaults = createMaterials(scene);
    assert.ok(defaults.wood.roughness !== null && defaults.wood.roughness < 0.7);
    assert.ok(defaults.frame.roughness !== null && defaults.frame.roughness < 0.4);
    const custom = createMaterials(scene, {
      wallColor: '#dce4e8',
      floorTint: '#e8d9c5',
      joineryColor: '#2c3531',
    });
    // PBR materials convert sRGB hexes to linear RGB so all surfaces share one colour space.
    assert.equal(
      custom.plaster.albedoColor.toHexString().toLowerCase(),
      Color3.FromHexString('#dce4e8').toLinearSpace(true).toHexString().toLowerCase(),
    );
    assert.equal(
      custom.wood.albedoColor.toHexString().toLowerCase(),
      Color3.FromHexString('#e8d9c5').toLinearSpace(true).toHexString().toLowerCase(),
    );
    assert.equal(
      custom.frame.albedoColor.toHexString().toLowerCase(),
      Color3.FromHexString('#2c3531').toLinearSpace(true).toHexString().toLowerCase(),
    );
    assert.equal(
      custom.joinery('#2b3a44').albedoColor.toHexString().toLowerCase(),
      Color3.FromHexString('#2b3a44').toLinearSpace(true).toHexString().toLowerCase(),
    );
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('import and sharing keep a tiled finish’s mineral surface and grout colour', async () => {
  const project = JSON.parse(
    await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
  );
  const mineral = { ...slateTiles, surface: 'mineral', groutColor: '#3f4042' } as const;
  project.levels[0].rooms[0].floorFinish = mineral;
  const imported = validateProject(project);
  assert.deepEqual(imported.levels[0].rooms[0].floorFinish, mineral);
  const shared = unpackShareDocument(packShareDocument(imported));
  assert.deepEqual(shared.levels[0].rooms[0].floorFinish, mineral);
  for (const bad of [
    { ...mineral, surface: 'polished' },
    { ...mineral, groutColor: 'grey' },
  ]) {
    project.levels[0].rooms[0].floorFinish = bad;
    assert.throws(() => validateProject(project), /Revêtement de sol/);
  }
});
