import { test, expect } from '@playwright/test';
import { build } from 'vite';
import type { sampleGlass } from './glazingFixture';

test('clear glazing keeps a neutral patch visible through two panes', async ({ page }) => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: {
      write: false,
      minify: false,
      lib: { entry: 'e2e/glazingFixture.ts', formats: ['iife'], name: 'Glazing' },
    },
  });
  const bundle = Array.isArray(result) ? result[0] : result;
  if (!('output' in bundle)) throw Error('Missing fixture bundle');
  await page.addScriptTag({ content: bundle.output[0].code });
  const samples = await page.evaluate(() =>
    (window as unknown as { Glazing: { sampleGlass: typeof sampleGlass } }).Glazing.sampleGlass(),
  );
  console.log('Neutral patch RGB', JSON.stringify(samples));
  for (const { bare, one, two } of samples) {
    expect(bare).toEqual([180, 180, 180]);
    expect(one).not.toEqual(bare);
    expect(two).not.toEqual(one);
    expect(Math.min(...two)).toBeGreaterThan(100);
    expect(Math.max(...two) - Math.min(...two)).toBeLessThan(15);
  }
});
