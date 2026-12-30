import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { clickPlan, drawClearRoom, pagePoint, planNotice } from './planDrawing';
import { startupDone } from './startup';
import { clickHeaderMenuAction } from './headerMenu';

async function exportedProject(page: Page) {
  const event = page.waitForEvent('download');
  await clickHeaderMenuAction(page, '#export-project');
  const path = await (await event).path();
  return JSON.parse(await readFile(path!, 'utf8'));
}

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.goto('/app');
  await startupDone(page);
  await expect(page.locator('#project-list')).toContainText('Maison de démonstration');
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
  const addRoof = panel.getByRole('button', { name: 'Ajouter un toit' });
  await planNotice(page, 'Toit ajouté', () => addRoof.click());
  await expect(page.locator('#roof-draft .roof-face')).toHaveCount(2);
  await expect(panel.getByRole('button', { name: 'Supprimer le toit' })).toBeVisible();
  await expect(page.locator('#house-closed')).toBeHidden();

  await clickPlan(page, onSlope);
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Fenêtre de toit');
  await expect(panel.getByLabel('Largeur')).toHaveValue('78');
  const { site } = await exportedProject(page);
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

test('« Lucarne » places a dormer with its façade wall, window and flat ceiling, then undoes it', async ({
  page,
}) => {
  test.slow();
  // The roof needs enough run before the ridge for its underside to clear the flat ceiling.
  const [x0, z0] = await drawClearRoom(page, ['520', '420']);
  const onSlope = await pagePoint(page, [x0 + 2.6, z0 + 0.8]);
  const panel = page.locator('#roof-inspector');
  const hint = page.locator('#plan-hint');
  // What a click places is the « Toit » tool's choice, in the row under the bar.
  const dormerMode = page
    .locator('#plan-tool-options')
    .getByRole('button', { name: 'Lucarne', exact: true });

  await page.locator('#roof-tool').click();
  await expect(dormerMode).toBeDisabled();
  // A dormer lights an attic: the eave comes down below the ceiling first.
  await panel.getByLabel('Pente').fill('45');
  await panel.getByLabel('Pente').press('Tab');
  await panel.getByLabel('Hauteur de l’égout').fill('120');
  await panel.getByLabel('Hauteur de l’égout').press('Tab');
  const addRoof = panel.getByRole('button', { name: 'Ajouter un toit' });
  await planNotice(page, 'Toit ajouté', () => addRoof.click());
  await dormerMode.click();
  await expect(dormerMode).toHaveAttribute('aria-pressed', 'true');
  await expect(hint).toContainText('placer une lucarne');

  await clickPlan(page, onSlope);
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Lucarne');
  await expect(panel.getByLabel('Largeur')).toHaveValue('120');
  await expect(panel.getByLabel('Fenêtre dans sa façade')).toBeChecked();
  await expect(page.locator('#roof-draft .roof-dormer')).toHaveCount(1);
  const project = await exportedProject(page);
  const [dormer] = project.site.roofs[0].dormers;
  const level = project.levels[0];
  const back = level.walls.find((w: { id: string }) => w.id === dormer.wallId);
  expect(back).toMatchObject({ exterior: true, height: 2.5 });
  expect(back.openings).toMatchObject([{ kind: 'window' }]);
  expect(level.walls).toHaveLength(6);
  const north = level.ceilingSlopes.find((s: { id: string }) => s.id === 'rampant-nord');
  expect(north.gaps).toHaveLength(1);

  await page.locator('#undo-plan').click();
  await expect(page.locator('#roof-draft .roof-dormer')).toHaveCount(0);
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Toit');
});
