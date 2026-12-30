import { expect, test } from '@playwright/test';
import { clickHeaderMenuAction } from './headerMenu';
import { startupDone } from './startup';

test('landing page renders without Babylon or console errors and routes to demo and new house', async ({
  page,
}) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Dessinez votre maison');
  await expect(page.getByRole('link', { name: 'Visiter la démo' })).toHaveAttribute('href', '/app');
  await expect(page.getByRole('link', { name: 'Dessiner ma maison' })).toHaveAttribute(
    'href',
    '/app?nouveau',
  );
  expect(requests.filter((url) => /babylon/i.test(url))).toEqual([]);
  expect(errors).toEqual([]);

  await page.getByRole('link', { name: 'Visiter la démo' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
  await startupDone(page);
  await expect(page.locator('#header-project')).toHaveText(/Maison de démonstration/);

  await clickHeaderMenuAction(page, '#about');
  const dialog = page.locator('#info-dialog');
  await expect(dialog).toBeVisible();
  const homeLink = dialog.getByRole('link', { name: 'Revoir la page d’accueil' });
  await expect(homeLink).toHaveAttribute('href', '/');
  await homeLink.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Dessinez votre maison');
});

test('drawing CTA starts a new house in Plan with the wall tool and strips ?nouveau', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Dessiner ma maison' }).click();
  await startupDone(page);

  await expect(page.locator('[data-view="plan"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#wall-tool')).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.has('nouveau')).toBe(false);
});
