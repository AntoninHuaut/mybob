import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { clickPlan, drawClearRoom, pagePoint } from './planDrawing';
import { startupDone } from './startup';

async function exportedSite(page: Page) {
  const event = page.waitForEvent('download');
  await page.locator('#export-project').click();
  const path = await (await event).path();
  return JSON.parse(await readFile(path!, 'utf8')).site;
}

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.goto('/');
  await startupDone(page);
  await expect(page.locator('#project-select')).toContainText('Démonstration');
});

test('« Toit » adds a gabled roof and a roof window, then undoes both', async ({ page }) => {
  test.slow();
  const [x0, z0] = await drawClearRoom(page);
  // Read from the wall tool's corners: a point on the slope at the top of the plan.
  const onSlope = await pagePoint(page, [x0 + 2.1, z0 + 0.8]);
  const panel = page.locator('#roof-inspector');
  const hint = page.locator('#plan-hint');

  await page.locator('#roof-tool').click();
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Toit');
  await expect(hint).toContainText('Ajouter un toit');
  await expect(panel.getByLabel('Hauteur de l’égout')).toHaveValue('250');
  await panel.getByRole('button', { name: 'Ajouter un toit' }).click();
  await expect(hint).toContainText('Toit ajouté');
  await expect(page.locator('#roof-draft .roof-face')).toHaveCount(2);
  await expect(panel.getByRole('button', { name: 'Supprimer le toit' })).toBeVisible();
  await expect(page.locator('#view-exterior')).toBeVisible();

  await clickPlan(page, onSlope);
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Fenêtre de toit');
  await expect(panel.getByLabel('Largeur')).toHaveValue('78');
  const site = await exportedSite(page);
  expect(site.roofs).toHaveLength(1);
  expect(site.roofs[0].gables).toHaveLength(2);
  expect(site.roofs[0].windows).toMatchObject([{ width: 0.78, height: 0.98 }]);

  await page.locator('#undo-plan').click();
  await expect(page.locator('#roof-draft .roof-window')).toHaveCount(0);
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Toit');
  await page.locator('#undo-plan').click();
  await expect(page.locator('#roof-draft .roof-face')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Ajouter un toit' })).toBeVisible();
});
