import { test, expect } from '@playwright/test';
import { startupDone } from './startup';
import { clickHeaderMenuAction } from './headerMenu';
test('the level preview and download action fit together on a laptop', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto('/app');
  await startupDone(page);
  await page.getByRole('button', { name: 'Visite', exact: true }).click();
  await page.locator('#capture-mouse').click();
  await page.evaluate(() => document.exitPointerLock());
  await clickHeaderMenuAction(page, '#export-image');
  await page.locator('#image-level').check();
  const preview = page.locator('#image-preview canvas');
  await expect(preview).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator('#download-scene-image')).toBeInViewport({ ratio: 0.99 });
});
