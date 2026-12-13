import type { Page } from '@playwright/test';

export async function clickHeaderMenuAction(page: Page, selector: string) {
  const action = page.locator(selector);
  if (!(await action.isVisible())) await page.locator('#header-more').click();
  await action.click();
}
