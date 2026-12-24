import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { clickPlan, drawClearRoom, pagePoint } from './planDrawing';
import { startupDone } from './startup';
import { clickHeaderMenuAction } from './headerMenu';

type Point = [number, number];

async function exportedSite(page: Page) {
  const event = page.waitForEvent('download');
  await clickHeaderMenuAction(page, '#export-project');
  const path = await (await event).path();
  return JSON.parse(await readFile(path!, 'utf8')).site;
}

// Clicks land on the 5 cm grid and the plot is checked to the centimetre: the plan needs more
// than 40 px per metre, which 1280 × 720 no longer leaves under the edit stack and its row.
test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.goto('/');
  await startupDone(page);
  await expect(page.locator('#project-select')).toContainText('Démonstration');
});

test('« Modifier l’extérieur » draws a plot, gravel, a hedge and a gate, then undoes', async ({
  page,
}) => {
  test.slow();
  const [x0, z0] = await drawClearRoom(page);
  // Page points are read from the wall tool's corners before the exterior bar turns it off.
  const at = (points: Point[]) =>
    Promise.all(points.map(([x, z]) => pagePoint(page, [x0 + x, z0 + z])));
  const plot = await at([
    [-0.6, -0.6],
    [4.8, -0.6],
    [4.8, 3.8],
    [-0.6, 3.8],
  ]);
  const gravel = await at([
    [0.5, 2.5],
    [2.5, 2.5],
    [2.5, 3.6],
    [0.5, 3.6],
  ]);
  const hedge = await at([
    [0.5, -0.3],
    [3, -0.3],
  ]);
  const gate = await at([
    [-0.4, 0.8],
    [-0.4, 1.8],
  ]);
  const hint = page.locator('#plan-hint');
  const inspector = page.locator('#site-inspector');

  await page.locator('#tool-site-edit').click();
  await expect(page.locator('#site-edit-bar')).toBeVisible();
  await expect(page.locator('#plan-edit-bar')).toBeHidden();
  // A house without a plot opens on « Terrain ».
  await expect(page.locator('#site-plot')).toHaveAttribute('aria-pressed', 'true');
  await expect(hint).toContainText('premier angle du terrain');
  for (const p of plot) await clickPlan(page, p);
  await page.mouse.move(...plot[0], { steps: 4 });
  await expect(page.locator('#site-draft-target')).toHaveText('Fermer le contour');
  await clickPlan(page, plot[0]);
  await expect(hint).toContainText('Terrain dessiné');
  await expect(inspector.getByRole('heading', { level: 2 })).toHaveText('Terrain');
  await expect(inspector.getByLabel('Largeur')).toHaveValue('540');
  await expect(page.locator('#house-closed')).toBeHidden();

  await page.locator('#site-surface').click();
  await expect(page.locator('[data-surface=gravel]')).toHaveAttribute('aria-pressed', 'true');
  const siteBar = page.locator('#site-edit-bar');
  const optionsRow = page.locator('#plan-tool-options');
  await expect(siteBar.locator('.plan-edit-options')).toHaveCount(0);
  await expect(optionsRow).toBeVisible();
  const siteBarBefore = (await siteBar.boundingBox())!;
  const surfaceBtnBox = (await page.locator('#site-surface').boundingBox())!;
  const surfaceRowBox = (await optionsRow.boundingBox())!;
  expect(surfaceRowBox.y).toBeGreaterThanOrEqual(siteBarBefore.y + siteBarBefore.height - 1);
  expect(surfaceRowBox.width).toBeLessThan(siteBarBefore.width);
  expect(surfaceRowBox.x).toBeGreaterThanOrEqual(siteBarBefore.x - 1);
  expect(surfaceRowBox.x + surfaceRowBox.width).toBeLessThanOrEqual(
    siteBarBefore.x + siteBarBefore.width + 1,
  );
  expect(
    Math.abs(
      surfaceRowBox.x + surfaceRowBox.width / 2 - (surfaceBtnBox.x + surfaceBtnBox.width / 2),
    ),
  ).toBeLessThanOrEqual(4);
  for (const p of gravel) await clickPlan(page, p);
  await clickPlan(page, gravel[0]);
  await expect(inspector.getByRole('heading', { level: 2 })).toHaveText('Gravier');

  await page.locator('#site-boundary').click();
  await expect(page.locator('#boundary-options')).toBeVisible();
  const siteBarAfter = (await siteBar.boundingBox())!;
  expect(Math.abs(siteBarAfter.width - siteBarBefore.width)).toBeLessThanOrEqual(1);
  for (const p of hedge) await clickPlan(page, p);
  await page.keyboard.press('Enter');
  await expect(inspector.getByRole('heading', { level: 2 })).toHaveText('Haie');
  await inspector.getByLabel('Hauteur').fill('120');
  await inspector.getByLabel('Hauteur').press('Tab');
  await expect(inspector.getByLabel('Hauteur')).toHaveValue('120');

  // A gate ends on its second post.
  await page.locator('[data-boundary=gate]').click();
  for (const p of gate) await clickPlan(page, p);
  await expect(inspector.getByRole('heading', { level: 2 })).toHaveText('Portail');

  const site = await exportedSite(page);
  expect(site.boundary).toHaveLength(4);
  expect(site.surfaces).toMatchObject([{ kind: 'gravel' }]);
  expect(site.boundaries).toMatchObject([
    { kind: 'hedge', height: 1.2 },
    {
      kind: 'gate',
      points: [[expect.closeTo(x0 - 0.4, 6), expect.closeTo(z0 + 0.8, 6)], expect.anything()],
    },
  ]);

  // The plot carries the house colours; each change is one undoable edit.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await clickPlan(page, plot[0]);
  await expect(inspector.getByRole('heading', { level: 2 })).toHaveText('Terrain');
  await inspector.getByText('Couleurs de la maison').click();
  await inspector.getByLabel('Façade').fill('#aabbcc');
  await expect(inspector.getByLabel('Façade')).toHaveValue('#aabbcc');
  await page.locator('#undo-site').click();
  await expect(hint).toContainText('Modification annulée');
  await expect(inspector.getByLabel('Façade')).not.toHaveValue('#aabbcc');
  await page.locator('#undo-site').click();
  expect((await exportedSite(page)).boundaries).toHaveLength(1);
});

test('a plot is drawn from typed distances, its first corner typed from a house corner', async ({
  page,
}) => {
  const [x0, z0] = await drawClearRoom(page);
  // The outline's north-west corner: 0.10 m out from the walls' axes.
  const corner = await pagePoint(page, [x0 - 0.1, z0 - 0.1]);
  await page.locator('#tool-site-edit').click();
  await expect(page.locator('#site-plot')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(...corner, { steps: 4 });
  const type = async (length: string, arrow: string) => {
    await page.keyboard.type(length);
    await page.keyboard.press(arrow);
  };
  // Off the 5 cm grid on both axes, then three sides typed and Entrée to close.
  await type('52.5', 'ArrowLeft');
  await type('61.2', 'ArrowUp');
  await expect(page.locator('#plan-hint')).toContainText('Poser le point');
  await page.keyboard.press('Enter');
  await type('600', 'ArrowRight');
  // A slanted side: Shift moves the next point across, then down, and Entrée sets it.
  await type('100', 'Shift+ArrowLeft');
  await type('500', 'Shift+ArrowDown');
  await page.keyboard.press('Enter');
  await type('500', 'ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(page.locator('#plan-hint')).toContainText('Terrain dessiné');
  const [first, , third] = (await exportedSite(page)).boundary as Point[];
  expect(first[0]).toBeCloseTo(x0 - 0.625, 9);
  expect(first[1]).toBeCloseTo(z0 - 0.712, 9);
  expect(third[0] - first[0]).toBeCloseTo(5, 9);
  expect(third[1] - first[1]).toBeCloseTo(5, 9);
});
