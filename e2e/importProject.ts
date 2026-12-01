import type { Page } from '@playwright/test';

type Files = Parameters<Page['setInputFiles']>[1];

/** « Importer »: the file, then its name, kept as the file has it unless `name` is given. */
export async function importProject(page: Page, files: Files, name?: string) {
  await page.locator('#import-file').setInputFiles(files);
  const dialog = page.getByRole('dialog', { name: 'Importer une maison' });
  if (name !== undefined) await dialog.getByLabel('Nom du projet').fill(name);
  await dialog.getByRole('button', { name: 'Importer', exact: true }).click();
}
