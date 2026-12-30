import { expect, test } from '@playwright/test';
import { startupDone } from './startup';
import { clickHeaderMenuAction } from './headerMenu';

// Every test starts from empty storage: the start card is therefore visible.
test('the card offers three actions, stays open while they are tried and does not come back', async ({
  page,
}) => {
  await page.goto('/app');
  await startupDone(page);
  const card = page.locator('#start-card');
  await expect(card).toBeVisible();
  await expect(page.locator('#control-hint')).toBeHidden();
  await expect(page.locator('#frame-rate')).toBeHidden();
  await page.locator('#tool-navigation').click();
  await page.locator('#show-fps').check();
  await expect(page.locator('#frame-rate')).toBeVisible();
  await page.locator('#close-navigation').click();
  await expect(card.locator('[data-start-action]')).toHaveCount(3);
  await card.getByRole('button', { name: /Voir le plan/ }).click();
  await expect(page.locator('#view-title')).toHaveText('Plan de la maison');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Masquer les premiers pas' }).click();
  await expect(card).toBeHidden();
  await expect(page.locator('#control-hint')).toBeVisible();
  await page.reload();
  await startupDone(page);
  await expect(page.locator('#start-card')).toBeHidden();
});

test('a click in the scene does not dismiss the card', async ({ page }) => {
  await page.goto('/app');
  await startupDone(page);
  const card = page.locator('#start-card');
  await expect(card).toBeVisible();
  const box = (await page.locator('#scene').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(card).toBeVisible();
});

test('orbiting around the house raises no error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/app');
  await startupDone(page);
  const card = page.locator('#start-card');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: /Tourner autour de la maison/ }).click();
  await expect(card).toBeVisible();
  await expect(page.locator('#scene')).toHaveAttribute('data-orbit-tour', 'complete');
  expect(Number(await page.locator('#scene').getAttribute('data-orbit-tour-angle'))).toBeCloseTo(
    Math.PI / 3,
  );
  expect(errors).toEqual([]);
});

test('the preview rotation stays immediate when motion is reduced', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/app');
  await startupDone(page);
  const card = page.locator('#start-card');
  await expect(card).toBeVisible();
  const result = await card
    .getByRole('button', { name: /Tourner autour de la maison/ })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
      return { state: canvas.dataset.orbitTour, angle: Number(canvas.dataset.orbitTourAngle) };
    });
  expect(result.state).toBe('complete');
  expect(result.angle).toBeCloseTo(Math.PI / 3);
  await expect(card).toBeVisible();
  expect(errors).toEqual([]);
});

test('the short help fits in three gestures and leads to the detailed text', async ({ page }) => {
  await page.goto('/app');
  await startupDone(page);
  await clickHeaderMenuAction(page, '#help');
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-testid="first-steps-list"] > li')).toHaveCount(3);
  await dialog.getByRole('button', { name: /Tout voir/ }).click();
  await expect(dialog.locator('[data-testid="help-grid"]')).toBeVisible();
});

test('compact first steps leave the house clear and reopen from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto('/app');
  await startupDone(page);
  await expect(page.locator('#start-card')).toBeHidden();
  const help = page.locator('#header-more');
  await help.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#about')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#menu-source-info')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="first-steps-list"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(help).toBeFocused();
});

test('passage accepts points on the demonstration without covering the plan with help', async ({
  page,
}) => {
  await page.goto('/app');
  await startupDone(page);
  await page.locator('[data-view=plan]').click();
  await page.locator('#tool-passage').click();
  await expect(page.locator('#start-card')).toBeHidden();
  await page.locator('#scene').click({ position: { x: 650, y: 310 } });
  await expect(page.locator('#clear-passage')).toBeVisible();
});
