import { expect, test } from '@playwright/test';
import { startupDone } from './startup';

test('collapsible furniture sections work end-to-end on studio-demo', async ({ page }) => {
  await page.goto('/');
  await startupDone(page);

  const dismissCard = page.locator('#start-card').getByRole('button', {
    name: 'Masquer les premiers pas',
  });
  if (await dismissCard.isVisible()) await dismissCard.click();

  const menu = page.locator('#toggle-sidebar');
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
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
  const addDialog = page.locator('dialog.furniture-dialog[open]');
  await expect(addDialog).toBeVisible();
  for (const [width, height] of [
    [1024, 640],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(addDialog.locator('.furniture-dialog-footer')).toBeInViewport({ ratio: 1 });
  }
  const diningId = await diningSection.getAttribute('data-section-id');
  await expect(addDialog.locator('select[name="sectionId"]')).toHaveValue(diningId!);
  await addDialog.locator('[name=kind][value=sofa]').check();
  const outline = addDialog.locator('[data-footprint] svg');
  await expect(outline).toBeVisible();
  await addDialog.locator('[name=sofaShape]').selectOption('corner');
  const side = addDialog.locator('[name=sofaSide]');
  await side.selectOption('left');
  const left = await outline.innerHTML();
  await side.selectOption('right');
  expect(await outline.innerHTML()).not.toBe(left);
  const right = await outline.innerHTML();
  const widthInput = addDialog.locator('[name=width]');
  await widthInput.fill('');
  await expect(widthInput).toBeFocused();
  expect(await outline.innerHTML()).toBe(right);
  await addDialog.locator('[name=kind][value=ottoman]').check();
  const material = addDialog.locator('[name=surface]');
  const sample = addDialog.locator('[data-sample=surface]');
  const colors = new Set<string>();
  for (const value of ['', 'wood', 'stone', 'gloss']) {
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
  expect(colors.size).toBe(4);
  await addDialog.locator('input[name="name"]').fill('Pouf section');
  await addDialog.getByRole('button', { name: 'Ajouter dans la maison' }).click();
  await expect(addDialog).toBeHidden();
  await expect(diningSection.locator('.furniture-section-count')).toHaveText('1');

  // Edit popup: "+ Nouvelle section…" + Annuler discards both section and assignment.
  await diningSection.locator('[data-furniture-edit-id]').first().click();
  const editDialog = page.locator('dialog.furniture-edit-dialog[open]');
  await expect(editDialog).toBeVisible();
  await editDialog.locator('select[name="sectionId"]').selectOption('__new__');
  await editDialog.locator('input[name="newSectionName"]').fill('Brouillon annulé');
  await editDialog.locator('[data-edit-close]').first().click();
  await expect(editDialog).toBeHidden();
  await expect(panel.locator('.furniture-section')).toHaveCount(2);
  await expect(diningSection.locator('.furniture-section-count')).toHaveText('1');

  // Edit popup: "+ Nouvelle section…" + Enregistrer commits both together.
  await diningSection.locator('[data-furniture-edit-id]').first().click();
  await expect(editDialog).toBeVisible();
  await editDialog.locator('select[name="sectionId"]').selectOption('__new__');
  await editDialog.locator('input[name="newSectionName"]').fill('Coin café');
  await editDialog.locator('button[type="submit"]').click();
  await expect(editDialog).toBeHidden();
  await expect(panel.locator('.furniture-section-name')).toHaveText([
    'Espace repas',
    'Coin lecture',
    'Coin café',
  ]);
  await expect(
    panel.locator('.furniture-section').nth(2).locator('.furniture-section-count'),
  ).toHaveText('1');

  // Placement précis bulk assign moves two ticked pieces into "Coin lecture" in 1 undo step.
  const arrangement = page.locator('#arrangement-panel .arrangement-panel');
  await arrangement.locator('> summary').click();
  const checkboxes = arrangement.locator('[data-arrangement-select]');
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();
  const readingId = await panel
    .locator('.furniture-section')
    .nth(1)
    .getAttribute('data-section-id');
  await arrangement.locator('[data-arrangement-section]').selectOption(readingId!);
  await arrangement.locator('[data-assign-section]').click();
  await expect(
    panel.locator('.furniture-section').nth(1).locator('.furniture-section-count'),
  ).toHaveText('2');

  // One undo reverts the bulk section assignment.
  await panel.locator('[data-furniture-action="undo"]').click();
  await expect(
    panel.locator('.furniture-section').nth(1).locator('.furniture-section-count'),
  ).toHaveText('0');
});
