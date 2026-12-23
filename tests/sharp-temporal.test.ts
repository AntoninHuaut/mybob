import assert from 'node:assert/strict';
import test from 'node:test';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { taaPixelShader } from '@babylonjs/core/Shaders/taa.fragment';
import {
  installSharpTemporal,
  patchTemporalShader,
  SHARP_TEMPORAL_MARK,
} from '../src/scene/sharpTemporal';

/** Pinned to Babylon's text: an upgrade that reshapes the shader must be re-read. */
test("the moving history of Babylon's temporal shader is no longer read bilinearly", () => {
  const patched = patchTemporalShader(taaPixelShader.shader);
  assert.ok(!patched.includes('texture2D(historySampler,vUV+v.xy)'));
  assert.ok(patched.includes(SHARP_TEMPORAL_MARK));
  assert.ok(patched.includes('vec4 h=texelFetch(historySampler,pos,0);'), 'orbit read untouched');
  assert.ok(patched.indexOf('h=clamp(h,cmin,cmax)') > patched.indexOf('/(top+left+middle'));
  for (const line of patched.split('\n'))
    assert.ok(line.indexOf('#') <= 0, `a directive starts its line: ${line}`);
  assert.equal(patchTemporalShader(patched), patched, 'patching twice changes nothing');
});

test('a shader of another shape is refused rather than patched blindly', () => {
  assert.throws(() => patchTemporalShader('void main() {}'), /unexpected Babylon shader/);
});

test('the installed shader replaces the one Babylon registered', () => {
  installSharpTemporal();
  assert.ok(ShaderStore.ShadersStore[taaPixelShader.name].includes(SHARP_TEMPORAL_MARK));
});
