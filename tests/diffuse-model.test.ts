import assert from 'node:assert/strict';
import test from 'node:test';
import { Constants } from '@babylonjs/core/Engines/constants';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Scene } from '@babylonjs/core/scene';
import { installDiffuseModel } from '../src/scene/diffuseModel';

test('every new material uses the light diffuse model', () => {
  installDiffuseModel();
  const engine = new NullEngine();
  const material = new PBRMaterial('any', new Scene(engine));
  assert.equal(material.brdf.baseDiffuseModel, Constants.MATERIAL_DIFFUSE_MODEL_LAMBERT);
  engine.dispose();
});
