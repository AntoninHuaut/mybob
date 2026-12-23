import type { Page } from '@playwright/test';

type Files = Parameters<Page['setInputFiles']>[1];

/** selectOption can change a native control even when a modal makes it inert. */
export async function selectProject(page: Page, id: string) {
  const opening = page.locator('dialog[aria-busy=true]');
  await opening.waitFor({ state: 'detached' });
  await page.locator('#project-select').selectOption(id);
  await opening.waitFor({ state: 'detached' });
}

/** « Importer »: the file, then its name, kept as the file has it unless `name` is given. */
export async function importProject(page: Page, files: Files, name?: string) {
  await page.locator('#import-file').setInputFiles(files);
  const dialog = page.getByRole('dialog', { name: 'Importer une maison' });
  if (name !== undefined) await dialog.getByLabel('Nom du projet').fill(name);
  await dialog.getByRole('button', { name: 'Importer', exact: true }).click();
}
