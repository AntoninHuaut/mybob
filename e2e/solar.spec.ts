import { test, expect } from '@playwright/test';
import { startupDone } from './startup';
test.use({ locale: 'en-US' });
test('manual coordinates use French pair validation and accept zero', async ({ page }) => {
  await page.goto('/app');
  await startupDone(page);
  await page.locator('#tool-solar').click();
  await page.locator('[data-solar-timeline-more]').click();
  await page.locator('[data-solar-timeline-settings]').click();
  const dialog = page.locator('.solar-dialog'),
    lat = dialog.locator('[name=latitude]'),
    lon = dialog.locator('[name=longitude]'),
    apply = dialog.getByText('Appliquer', { exact: true }),
    status = dialog.locator('[data-solar-status]');
  await dialog.locator('summary').click();
  await lat.fill('');
  await lon.fill('');
  await apply.click();
  await expect(status).toHaveText('Indiquez la latitude et la longitude.');
  await expect(lat).toBeFocused();
  await lat.fill('0');
  await apply.click();
  await expect(lon).toBeFocused();
  await lon.fill('181');
  await apply.click();
  await expect(status).toContainText('entre -180 et 180');
  await lon.fill('0');
  await apply.click();
  await expect(dialog).not.toBeVisible();
});
