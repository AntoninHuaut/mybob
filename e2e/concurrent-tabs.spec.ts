import { expect, test, type Page } from '@playwright/test';
import { startupDone } from './startup';

// Two tabs on the same house: the second must never overwrite the first one's work.

// A cold start of the app (bundle, Babylon scene) while the other tab keeps rendering:
// on a busy CI runner it can take longer than the default 10 s of an assertion.
const BOOT_TIMEOUT = 30_000;

// TEMPORARY diagnostics for the missing #stale-banner on CI: never committed to main.
// Records every storage event the page receives (before app wiring) and dumps the
// page state when the banner does not appear. Removed once the cause is known.

async function appReady(page: Page) {
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toBeEnabled({
    timeout: BOOT_TIMEOUT,
  });
}

async function openTab(page: Page, label: string) {
  await page.addInitScript(() => {
    const w = window as unknown as { __storageEvents: { at: number; key: string | null }[] };
    w.__storageEvents = [];
    window.addEventListener('storage', (event) => {
      w.__storageEvents.push({ at: Date.now(), key: event.key });
    });
  });
  page.on('pageerror', (error) => console.log(`PAGEERROR ${label}: ${error}`));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.goto('/');
  await startupDone(page);
  await appReady(page);
}

// TEMPORARY: dumps what tab B saw when the banner is missing.
async function expectStaleBannerOrDump(page: Page) {
  try {
    await expect(page.locator('#stale-banner')).toBeVisible();
  } catch (error) {
    const state = await page.evaluate(() => {
      const w = window as unknown as { __storageEvents: unknown[] };
      return {
        storageEvents: w.__storageEvents,
        fatalHidden: (document.getElementById('fatal-error') as HTMLElement | null)?.hidden,
        fatalText: (document.getElementById('fatal-error') as HTMLElement | null)?.innerText,
        loadingClass: document.getElementById('loading')?.className,
        keys: Object.keys(localStorage),
        banner: Boolean(document.querySelector('#stale-banner')),
      };
    });
    console.log(`DIAGNOSTICS ${JSON.stringify(state)}`);
    throw error;
  }
}

async function addFurniture(page: Page, name: string) {
  const menu = page.locator('#toggle-sidebar');
  if (await menu.isVisible()) {
    if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
  }
  await page.getByRole('tab', { name: /Meubles/ }).click();
  await page.getByRole('button', { name: 'Ajouter un meuble', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter un meuble', exact: true });
  await dialog.getByLabel('Nom', { exact: true }).fill(name);
  await dialog
    .getByLabel(/Largeur/)
    .first()
    .fill('90');
  await dialog.getByRole('button', { name: 'Ajouter dans la maison' }).click();
}

const stored = (page: Page) =>
  page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.startsWith('maison-atelier:variants:v1:'))
      .map(([, value]) => value)
      .join('\n'),
  );

test('the second tab is read-only and does not delete the first one’s sofa', async ({
  context,
}) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await openTab(a, 'A');
  await openTab(b, 'B');

  await addFurniture(a, 'Canapé onglet A');
  await expect.poll(() => stored(a)).toContain('Canapé onglet A');

  // The storage event warns tab B; its addition is refused and nothing is written.
  await expectStaleBannerOrDump(b);
  await addFurniture(b, 'Table onglet B');
  const draft = b.getByRole('dialog', { name: 'Ajouter un meuble', exact: true });
  await expect(draft).toContainText('autre onglet');
  await draft.getByRole('button', { name: 'Annuler' }).click();
  const after = await stored(a);
  expect(after).toContain('Canapé onglet A');
  expect(after).not.toContain('Table onglet B');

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
