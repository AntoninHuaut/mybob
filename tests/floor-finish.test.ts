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
import { planksGrid } from '../src/scene/surfaceMaps';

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

test('the house floor lays real boards at their size, tinted, and shares the paint grain', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const original = createMaterials(scene);
    const paint = original.paint('#abcd12');
    assert.ok(paint === original.paint('#abcd12'));
    assert.ok(paint.bumpTexture === original.plaster.bumpTexture);
    assert.ok(paint.microSurfaceTexture === original.plaster.microSurfaceTexture);
    assert.equal(paint.roughness, original.plaster.roughness);
    const parquet = createMaterials(scene, { floorFinish: 'blond-parquet', floorTint: '#808080' });
    assert.ok(parquet.wood.albedoColor.r < original.wood.albedoColor.r);
    // Floor UVs span 4.8 × 3.2 m: 2 × 6 boards of 120 × 20 cm, 4 × 12 strips of 80 × 10 cm.
    for (const [material, scale] of [
      [original.wood, [2, 3.2 / 1.2]],
      [parquet.wood, [1.5, 3.2 / 1.2]],
    ] as const)
      for (const texture of [
        material.albedoTexture,
        material.bumpTexture,
        material.microSurfaceTexture,
      ]) {
        assert.ok(texture instanceof Texture);
        near(texture.uScale, scale[0]);
        near(texture.vScale, scale[1]);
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
    const [columns, rows] = planksGrid(1.2);
    // Floor UVs span 4.8 × 3.2 m; planks tile across the board grid with matching relief and roughness.
    for (const texture of [planks.albedoTexture, planks.bumpTexture, planks.microSurfaceTexture]) {
      assert.ok(texture instanceof Texture, 'planks carry albedo, normal and roughness maps');
      near(texture.uScale, 4.8 / (columns * 1.2));
      near(texture.vScale, 3.2 / (rows * 0.23));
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

test('a frosted pane shows its near face only, so that ambient occlusion does not blacken it', (t) => {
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
    assert.equal(createMaterials(scene).frosted.backFaceCulling, true);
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
