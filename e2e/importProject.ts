import { expect, type Page } from '@playwright/test';

type Files = Parameters<Page['setInputFiles']>[1];

/** The new project title can appear while its first frames are still behind a modal. */
export async function projectReady(page: Page) {
  await page.locator('dialog[aria-busy=true]').waitFor({ state: 'detached' });
}

/** selectOption can change a native control even when a modal makes it inert. */
export async function selectProject(page: Page, id: string) {
  await projectReady(page);
  await page.locator('#project-select').selectOption(id);
  await projectReady(page);
}

/** « Importer »: the file, then its name, kept as the file has it unless `name` is given. */
export async function importProject(page: Page, files: Files, name?: string) {
  await page.locator('#import-file').setInputFiles(files);
  const dialog = page.getByRole('dialog', { name: 'Importer une maison' });
  if (name !== undefined) await dialog.getByLabel('Nom du projet').fill(name);
  await dialog.getByRole('button', { name: 'Importer', exact: true }).click();
}

/** Loading a house can block a slow CI runner's page for more than the default 10 s. */
export const HOUSE_LOAD = { timeout: 30_000 };

export async function projectShown(page: Page, name: string) {
  const shown = page.locator('#project-select option:checked');
  await expect(shown).toHaveText(name, HOUSE_LOAD);
}
