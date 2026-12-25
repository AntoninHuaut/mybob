import assert from 'node:assert/strict';
import test from 'node:test';
import { GRAVEL_GAIN, SLATE_GAIN, exteriorMaps } from '../src/scene/exteriorMaps';
import { MapSet } from '../src/scene/mapSet';
import { STONE_GAIN, WOOD_GAIN, furnitureMaps, surfaceMaps } from '../src/scene/surfaceMaps';

test('sizes and gains given before the pixels are those of the pixels', async () => {
  for (const set of [surfaceMaps, furnitureMaps, exteriorMaps] as MapSet<never>[]) {
    const maps = set.get() as Record<string, { size: number }>;
    const late = new MapSet(
      () => assert.fail('generated twice'),
      (set as unknown as { sizes: Record<string, number> }).sizes,
    );
    void late.expect(Promise.resolve(maps as never));
    for (const name of Object.keys(maps)) assert.equal(late.source(name).size, maps[name].size);
  }
  const { woodAlbedo, stoneAlbedo } = furnitureMaps.get();
  const { slateAlbedo, gravelAlbedo } = exteriorMaps.get();
  for (const [{ gain }, known] of [
    [woodAlbedo, WOOD_GAIN],
    [stoneAlbedo, STONE_GAIN],
    [slateAlbedo, SLATE_GAIN],
    [gravelAlbedo, GRAVEL_GAIN],
  ] as const)
    assert.ok(Math.abs(gain! - known) < 1e-3, `${gain} against ${known}`);
});
