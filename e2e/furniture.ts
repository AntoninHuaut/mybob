import { expect, type Page } from '@playwright/test';

export async function openFurnishings(page: Page) {
  const menu = page.locator('#toggle-sidebar');
  if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) !== 'true')
    await menu.click();
  await page.getByRole('tab', { name: /Meubles/ }).click();
}

/** Adds the piece shown as `card` in the catalogue where there is room, and may rename it. */
export async function addFurniture(page: Page, card: string, name?: string) {
  await openFurnishings(page);
  await page.getByRole('button', { name: 'Ajouter un meuble', exact: true }).click();
  const catalogue = page.getByRole('region', { name: 'Ajouter', exact: true });
  await catalogue.getByRole('button', { name: card, exact: true }).click();
  await page.locator('#placing-here').click();
  await catalogue.getByRole('button', { name: 'Retour à la liste' }).click();
  if (!name) return;
  await openFurnishings(page);
  await page.locator('.furniture-item.selected [data-furniture-edit-id]').click();
  const settings = page.locator('.furniture-inspector');
  await settings.getByRole('button', { name: 'Avancé', exact: true }).click();
  const field = settings.getByLabel('Nom', { exact: true });
  await field.fill(name);
  await field.press('Enter');
  for (let i = 0; i < 2; i++) await settings.locator('[data-inspect-action=back]').click();
  await expect(settings).toBeHidden();
}
