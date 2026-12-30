import { expect, test, type Page } from '@playwright/test';
import { startupDone } from './startup';
import { addFurniture } from './furniture';

// Two tabs on the same house: the second must never overwrite the first one's work.

// A cold start of the app (bundle, Babylon scene) while the other tab keeps rendering:
// on a busy CI runner it can take longer than the default 10 s of an assertion.
const BOOT_TIMEOUT = 30_000;

async function appReady(page: Page) {
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toBeEnabled({
    timeout: BOOT_TIMEOUT,
  });
}

async function openTab(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.goto('/app');
  await startupDone(page);
  await appReady(page);
}

const stored = (page: Page) =>
  page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.startsWith('maison-atelier:furnishing:v3:'))
      .map(([, value]) => value)
      .join('\n'),
  );

test('the second tab is read-only and does not delete the first one’s sofa', async ({
  context,
}) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await openTab(a);
  await openTab(b);

  await addFurniture(a, 'Chaise', 'Chaise onglet A');
  await expect.poll(() => stored(a)).toContain('Chaise onglet A');
  const before = await stored(a);

  // The storage event warns tab B; its addition is refused and nothing is written.
  // The event is queued, never lost, but the software-rendered CI runner can starve
  // tab B's main thread for more than the default 10 s of an assertion.
  await expect(b.locator('#stale-banner')).toBeVisible({ timeout: BOOT_TIMEOUT });
  await addFurniture(b, 'Table basse');
  await expect(b.locator('#toast')).toContainText('autre onglet');
  const after = await stored(a);
  expect(after).toContain('Chaise onglet A');
  expect(after).toBe(before);

  // Tag the stale document: the checks below must run on the reloaded one, not pass
  // on the old page before the reload has even started.
  type Tagged = Window & { staleDocument?: boolean };
  await b.evaluate(() => {
    (window as Tagged).staleDocument = true;
  });
  await b.getByRole('button', { name: 'Recharger' }).click();
  await expect
    .poll(() => b.evaluate(() => !(window as Tagged).staleDocument).catch(() => false), {
      timeout: BOOT_TIMEOUT,
    })
    .toBe(true);
  await appReady(b);
  await expect(b.locator('#stale-banner')).toHaveCount(0);
});
