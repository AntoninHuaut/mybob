import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { importProject, projectReady } from './importProject';
import { startupDone } from './startup';

test('collapsible furniture sections work end-to-end on studio-demo', async ({ page }) => {
  await page.goto('/app');
  await startupDone(page);

  const dismissCard = page.locator('#start-card').getByRole('button', {
    name: 'Masquer les premiers pas',
  });
  if (await dismissCard.isVisible()) await dismissCard.click();

  const menu = page.locator('#toggle-sidebar');
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
  const studio = JSON.parse(await readFile('public/projects/studio-demo.json', 'utf8'));
  await importProject(page, {
    name: 'studio-demo.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(studio)),
  });
  await projectReady(page);
  await page.getByRole('tab', { name: /Meubles/ }).click();

  const panel = page.locator('#furniture-panel');
  await expect(panel.locator('.furniture-section')).toHaveCount(0);

  // Create two sections via inline + Section form.
  await panel.locator('[data-furniture-action="add-section"]').click();
  const createInput = panel.locator('[data-section-create-form] input[name="sectionName"]');
  await createInput.fill('Coin lecture');
  await panel.locator('[data-section-create-form] button[type="submit"]').click();

  await panel.locator('[data-furniture-action="add-section"]').click();
  await createInput.fill('Espace repas');
  await panel.locator('[data-section-create-form] button[type="submit"]').click();

  await expect(panel.locator('.furniture-section')).toHaveCount(2);
  await expect(panel.locator('.furniture-section-name')).toHaveText([
    'Coin lecture',
    'Espace repas',
  ]);

  // Collapse and expand the first section via its summary. Click on the left
  // of the row: the hover-revealed action chip overlays the tail of the title.
  const firstSection = panel.locator('.furniture-section').first();
  await expect(firstSection).toHaveAttribute('open', '');
  await firstSection.locator('.furniture-section-summary').click({ position: { x: 12, y: 18 } });
  await expect(firstSection).not.toHaveAttribute('open', '');
  await firstSection.locator('.furniture-section-summary').click({ position: { x: 12, y: 18 } });
  await expect(firstSection).toHaveAttribute('open', '');

  // Reorder with ↓ and verify it swaps order without collapsing the section.
  // The section actions only show on hover: reveal them first and ensure they stay compact.
  await firstSection.locator('.furniture-section-summary').hover();
  const summaryBox = await firstSection.locator('.furniture-section-summary').boundingBox();
  const actionsBox = await firstSection.locator('.furniture-section-actions').boundingBox();
  expect(summaryBox).not.toBeNull();
  expect(actionsBox).not.toBeNull();
  expect(actionsBox!.height).toBeLessThan(summaryBox!.height);
  expect(actionsBox!.y).toBeGreaterThanOrEqual(summaryBox!.y);
  expect(actionsBox!.y + actionsBox!.height).toBeLessThanOrEqual(
    summaryBox!.y + summaryBox!.height,
  );
  await firstSection.locator('[data-section-action="move-down"]').click();
  await expect(panel.locator('.furniture-section-name')).toHaveText([
    'Espace repas',
    'Coin lecture',
  ]);
  await expect(panel.locator('.furniture-section').nth(1)).toHaveAttribute('open', '');

  // Quick-add (+) into "Espace repas" with a small ottoman so placement always succeeds.
  const diningSection = panel.locator('.furniture-section').first();
  await diningSection.locator('.furniture-section-summary').hover();
  await diningSection.locator('[data-section-action="add"]').click();
  const catalogue = page.getByRole('region', { name: 'Ajouter dans « Espace repas »' });
  await catalogue.getByRole('button', { name: 'Pouf', exact: true }).click();
  await page.locator('#placing-here').click();
  await catalogue.getByRole('button', { name: 'Retour à la liste' }).click();
  await expect(diningSection.locator('.furniture-section-count')).toHaveText('1');

  await diningSection.locator('[data-furniture-edit-id]').first().click();
  const settings = page.locator('.furniture-inspector');
  await expect(settings.locator('[data-footprint] svg')).toBeVisible();
  const material = settings.locator('[name=surface]');
  const sample = settings.locator('[data-sample=surface]');
  const colors = new Set<string>();
  for (const value of ['wood', 'stone', 'gloss', 'mirror', '']) {
    await material.focus();
    await material.selectOption(value);
    await expect(material).toBeFocused();
    colors.add(
      await sample.evaluate((canvas: HTMLCanvasElement) => {
        const pixels = canvas.getContext('2d')!.getImageData(0, 0, 48, 32).data;
        return String(pixels.reduce((sum, c, i) => sum + c * (i + 1), 0));
      }),
    );
  }
  expect(colors.size).toBe(5);

  // « + Nouvelle section… » waits for a name, then creates the section and moves the piece.
  await settings.getByRole('button', { name: 'Avancé', exact: true }).click();
  await settings.locator('select[name="sectionId"]').selectOption('__new__');
  await expect(settings.locator('input[name="newSectionName"]')).toBeFocused();
  await expect(panel.locator('.furniture-section')).toHaveCount(2);
  await settings.locator('input[name="newSectionName"]').fill('Coin café');
  await page.keyboard.press('Enter');
  await expect(panel.locator('.furniture-section')).toHaveCount(3);
  for (let i = 0; i < 2; i++) await settings.locator('[data-inspect-action=back]').click();
  await expect(settings).toBeHidden();
  await expect(panel.locator('.furniture-section-name')).toHaveText([
    'Espace repas',
    'Coin lecture',
    'Coin café',
  ]);
  await expect(
    panel.locator('.furniture-section').nth(2).locator('.furniture-section-count'),
  ).toHaveText('1');

  // Two pieces picked with Maj + clic move into "Coin lecture" in 1 undo step.
  const arrangement = page.locator('.arrangement-panel');
  await expect(arrangement).toBeHidden();
  const row = (name: string) => panel.getByRole('button', { name, exact: true });
  await row('Cuisine').click();
  await row('Canapé').click({ modifiers: ['Shift'] });
  await expect(arrangement).toContainText('2 meubles sélectionnés');
  const readingId = await panel
    .locator('.furniture-section')
    .nth(1)
    .getAttribute('data-section-id');
  await arrangement.locator('[data-arrangement-section]').selectOption(readingId!);
  await expect(
    panel.locator('.furniture-section').nth(1).locator('.furniture-section-count'),
  ).toHaveText('2');

  // One undo reverts the bulk section assignment.
  await panel.locator('[data-furniture-action="undo"]').click();
  await expect(
    panel.locator('.furniture-section').nth(1).locator('.furniture-section-count'),
  ).toHaveText('0');

  // The same list goes by room, alike pieces under one row.
  await row('Pièces').click();
  await expect(panel.locator('.furniture-section')).toHaveCount(0);
  await expect(panel.locator('[data-furniture-group]').filter({ hasText: 'Chaise' })).toContainText(
    '×4',
  );
});
