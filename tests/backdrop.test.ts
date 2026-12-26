import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Scene } from '@babylonjs/core/scene';
import { groundLevel } from '../src/model/geometry';
import { validateProject } from '../src/model/validate';
import { Backdrop } from '../src/scene/backdrop';

test('a transparent export swaps the surroundings for the plinth, then gives them back', async (t) => {
  const project = validateProject(
    JSON.parse(
      await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
    ),
  );
  const engine = new NullEngine();
  const scene = new Scene(engine);
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });
  const exterior = { lawn: new PBRMaterial('lawn', scene) };
  const backdrop = new Backdrop(scene, groundLevel(project), project.site, exterior);
  const shown = () => [
    ...scene.layers.filter((layer) => layer.isEnabled).map(({ name }) => name),
    ...scene.meshes.filter((mesh) => mesh.isEnabled(false)).map(({ name }) => name),
  ];
  const night = { headset: false, planColors: false, altitudeDeg: -20 };

  backdrop.show({ mode: 'overview', ...night });
  assert.deepEqual(shown(), ['sky', 'model-ground', 'stars']);
  assert.deepEqual(
    backdrop.cutoutMeshes().map(({ name }) => name),
    ['model-plinth'],
  );
  const restore = backdrop.cutOut();
  assert.deepEqual(shown(), ['model-plinth']);
  restore();
  assert.deepEqual(shown(), ['sky', 'model-ground', 'stars']);

  backdrop.show({ mode: 'walk', ...night });
  assert.deepEqual(backdrop.cutoutMeshes(), [], 'Visite has no model on a plinth');
  backdrop.cutOut();
  assert.deepEqual(shown(), []);
});

test('a house without a plot stands on its shadow and needs no lawn', async (t) => {
  const project = validateProject(
    JSON.parse(
      await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
    ),
  );
  const engine = new NullEngine();
  const scene = new Scene(engine);
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });
  const exterior = {
    get lawn(): PBRMaterial {
      throw new Error('no lawn without a plot');
    },
  };
  const backdrop = new Backdrop(scene, groundLevel(project), undefined, exterior);
  backdrop.show({ mode: 'overview', headset: false, planColors: false });
  assert.equal(scene.getMeshByName('model-shadow')?.isEnabled(false), true);
  assert.equal(scene.getMeshByName('model-ground'), null);
  assert.deepEqual(backdrop.cutoutMeshes(), []);
});
