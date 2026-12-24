import assert from 'node:assert/strict';
import test from 'node:test';
import { Constants } from '@babylonjs/core/Engines/constants';
import { PrePassRenderer } from '@babylonjs/core/Rendering/prePassRenderer';
import { installLeanPrePass } from '../src/scene/leanPrePass';

test('the prepass keeps 8 bits for the tone-mapped colour and two components for the velocity', () => {
  installLeanPrePass();
  const target = (name: string) => {
    const { type, format } = PrePassRenderer.TextureFormats.find((entry) => entry.name === name)!;
    return [type, format];
  };
  const { TEXTURETYPE_UNSIGNED_BYTE, TEXTURETYPE_HALF_FLOAT } = Constants;
  const { TEXTUREFORMAT_RGBA, TEXTUREFORMAT_RG } = Constants;
  assert.deepEqual(target('prePass_Color'), [TEXTURETYPE_UNSIGNED_BYTE, TEXTUREFORMAT_RGBA]);
  assert.deepEqual(target('prePass_VelocityLinear'), [TEXTURETYPE_HALF_FLOAT, TEXTUREFORMAT_RG]);
  assert.deepEqual(target('prePass_Normal'), [TEXTURETYPE_HALF_FLOAT, TEXTUREFORMAT_RGBA]);
});
