import type { Page } from '@playwright/test';

export async function clickHeaderMenuAction(page: Page, selector: string) {
  const action = page.locator(selector);
  if (!(await action.isVisible())) await page.locator('#header-more').click();
  await action.click();
}

/** The next level up or down, from the bar's menu, which lists them from top to bottom. */
export async function changeFloor(page: Page, direction: 'up' | 'down') {
  await page.locator('#header-level').click();
  const next =
    direction === 'up' ? 'button:has(+ [aria-checked=true])' : '[aria-checked=true] + button';
  await page.locator(`#header-level-menu ${next}`).click();
}

export const shownSubproject = (page: Page) =>
  page.locator('#project-list [data-subproject][aria-checked=true]');

export async function chooseSubproject(page: Page, name: string) {
  await page.locator('#project-button').click();
  await page
    .locator('#project-list [data-house][aria-checked=true] + .header-menu-subprojects')
    .getByRole('menuitemradio', { name, exact: true })
    .click();
}

/** Opens « Outils » first where a small screen folds the tool behind it. */
export async function clickTool(page: Page, selector: string) {
  const tool = page.locator(selector);
  if (!(await tool.isVisible())) await page.locator('#tool-more').click();
  await tool.click();
}
