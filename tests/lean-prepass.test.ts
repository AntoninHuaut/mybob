import assert from 'node:assert/strict';
import test from 'node:test';
import { Constants } from '@babylonjs/core/Engines/constants';
import { PrePassRenderer } from '@babylonjs/core/Rendering/prePassRenderer';
import { installLeanPrePass } from '../src/scene/leanPrePass';

test('the prepass keeps 8 bits for the tone-mapped colour and two components for the velocity', () => {
  const before = PrePassRenderer.TextureFormats.map((target) => ({ ...target }));
  installLeanPrePass();
  const changed = PrePassRenderer.TextureFormats.filter(
    ({ type, format }, index) => type !== before[index].type || format !== before[index].format,
  );
  assert.deepEqual(
    changed.map(({ name, type, format }) => [name, type, format]),
    [
      ['prePass_Color', Constants.TEXTURETYPE_UNSIGNED_BYTE, Constants.TEXTUREFORMAT_RGBA],
      ['prePass_VelocityLinear', Constants.TEXTURETYPE_HALF_FLOAT, Constants.TEXTUREFORMAT_RG],
    ],
  );
});
