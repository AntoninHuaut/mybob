import { test, expect } from '@playwright/test';
import { build } from 'vite';
import type { paintShare } from './depthOffsetFixture';

test('wall paint covers its plaster but never a board standing millimetres in front of it', async ({
  page,
}) => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: {
      write: false,
      minify: false,
      lib: { entry: 'e2e/depthOffsetFixture.ts', formats: ['iife'], name: 'DepthOffset' },
    },
  });
  const bundle = Array.isArray(result) ? result[0] : result;
  if (!('output' in bundle)) throw Error('Missing fixture bundle');
  await page.addScriptTag({ content: bundle.output[0].code });
  const shares = await page.evaluate(async () => {
    const { paintShare: share } = (
      window as unknown as { DepthOffset: { paintShare: typeof paintShare } }
    ).DepthOffset;
    return {
      // A wardrobe's 6 mm back panel against the wall, seen across a room.
      behindBoard: await share({ distance: 3, angle: 40 }, 0.007),
      bareAcrossRoom: await share({ distance: 3, angle: 40 }),
      bareAcrossHouse: await share({ distance: 12, angle: 0 }),
    };
  });
  console.log('Blue paint share', JSON.stringify(shares));
  expect(shares.behindBoard).toBe(0);
  expect(shares.bareAcrossRoom).toBe(1);
  expect(shares.bareAcrossHouse).toBe(1);
});
