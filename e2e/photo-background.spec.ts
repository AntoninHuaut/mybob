import { test, expect } from '@playwright/test';
import { startupDone } from './startup';
import { clickHeaderMenuAction } from './headerMenu';
test('transparent background refreshes only an active level preview', async ({ page }) => {
  await page.goto('/app');
  await startupDone(page);
  await page.getByRole('button', { name: 'Visite', exact: true }).click();
  await page.locator('#capture-mouse').click();
  await page.evaluate(() => document.exitPointerLock());
  await clickHeaderMenuAction(page, '#export-image');
  const preview = page.locator('#image-preview canvas'),
    level = page.locator('#image-level'),
    background = page.locator('#image-transparent');
  await background.check();
  await expect(preview).toHaveCount(0);
  await level.check();
  await expect(preview).toHaveAttribute('data-transparent', 'true');
  await background.uncheck();
  await expect(preview).toHaveAttribute('data-transparent', 'false');
  await background.check();
  await expect(preview).toHaveAttribute('data-transparent', 'true');
  await level.uncheck();
  await expect(preview).toHaveCount(0);
});
