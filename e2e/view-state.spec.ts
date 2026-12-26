import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { startupDone } from './startup';
import {
  HOUSE_LOAD,
  importProject,
  projectReady,
  projectShown,
  selectProject,
} from './importProject';

async function importHouse(page: Page) {
  const project = JSON.parse(await readFile('public/projects/maison-atelier.json', 'utf8'));
  project.levels.push({
    ...JSON.parse(JSON.stringify(project.levels[0]), (key, value) =>
      key === 'id' || key.endsWith('Id') ? `upper-${value}` : value,
    ),
    id: 'upper-test',
    name: 'Upper test level',
    elevation: 3,
  });
  const menu = page.locator('#toggle-sidebar');
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
  await importProject(page, {
    name: 'view-state.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await projectShown(page, 'view-state');
}

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.goto('/');
  await startupDone(page);
  await expect(page.locator('#view-title')).toHaveText('Vue 3D');
});

test('import and project selection acknowledge the action before replacing the house', async ({
  page,
}) => {
  const demo = JSON.parse(await readFile('public/projects/studio-demo.json', 'utf8'));
  demo.id = 'opening-test';
  await page.locator('#import-file').setInputFiles({
    name: 'test.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(demo)),
  });
  const confirm = page.getByRole('button', { name: 'Importer', exact: true });
  await confirm.waitFor();
  const firstFrame = await confirm.evaluate(
    (button: HTMLButtonElement) =>
      new Promise((resolve) => {
        button.closest('dialog')!.addEventListener('close', () =>
          requestAnimationFrame(() => {
            resolve({
              busy: !!document.querySelector('dialog:modal[aria-busy=true]'),
              project: document.querySelector<HTMLSelectElement>('#project-select')!.value,
            });
          }),
        );
        button.click();
      }),
  );
  expect(firstFrame).toEqual({ busy: true, project: 'studio-demo' });
  await projectReady(page);
  const select = page.locator('#project-select');
  await expect(select).toHaveValue(demo.id);
  await select.focus();
  const guarded = await select.evaluate((element: HTMLSelectElement) => {
    element.value = 'studio-demo';
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return !!document.querySelector('dialog:modal[aria-busy=true]');
  });
  expect(guarded).toBe(true);
  await projectReady(page);
  await expect(page.locator('#rename-project')).toBeDisabled();
  await expect(page.locator('#scene')).toBeFocused();
});

test('view controls derive chrome from the accepted view', async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await importHouse(page);
  await expect(page.locator('#scene')).toHaveAccessibleName('Vue 3D ouverte');
  await page.locator('#house-closed').click();
  await expect(page.locator('#scene')).toHaveAccessibleName('Vue 3D fermée');
  await expect(page.locator('#view-title')).toHaveText('Vue 3D');
  await expect(page.locator('#house-closed')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-view=overview]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-view=plan]').click();
  await expect(page.locator('#scene')).toHaveAccessibleName('Plan');
  await expect(page.locator('[id^=plan-style-][aria-pressed=true]')).toHaveCSS(
    'box-shadow',
    /inset.*1px|1px.*inset/,
  );
  const measure = page.locator('#tool-measure');
  await measure.click();
  await expect(measure).toHaveCSS('box-shadow', /inset.*2px|2px.*inset/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#view-title')).toHaveText('Plan de la maison');
  await expect(page.locator('#house-closed')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('[data-view=walk]').click();
  await expect(page.locator('#scene')).toHaveAccessibleName('Visite');
  await expect(page.locator('#view-title')).toHaveText('Visite intérieure');
  await expect(page.locator('#viewport')).toHaveClass(/walking/);
  expect(errors).toEqual([]);
});

test('a level change keeps the visit', async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // On the demonstration: each level of the larger house freezes CI's renderer for 20 to 46 s.
  await page.locator('[data-view=walk]').click();
  await expect(page.locator('#view-title')).toHaveText('Visite intérieure');
  for (const direction of ['up', 'down', 'up']) {
    await page.locator(`[data-floor-direction=${direction}]`).click();
    await expect(page.locator('#header-level')).toHaveText(
      direction === 'up' ? 'Combles aménagés' : 'Rez-de-chaussée',
    );
    await expect(page.locator('#view-title')).toHaveText('Visite intérieure');
    await expect(page.locator('#viewport')).toHaveClass(/walking/);
    await expect(page.locator('[data-view=walk]')).toHaveAttribute('aria-pressed', 'true');
  }
  await page.locator('[data-view=overview]').click();
  await expect(page.locator('#view-title')).toHaveText('Vue 3D');
  expect(errors).toEqual([]);
});

test('a level change keeps the closed house', async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.locator('[data-floor-direction=up]').click();
  await expect(page.locator('#header-level')).toHaveText('Combles aménagés');
  await page.locator('#house-closed').click();
  await expect(page.locator('#view-title')).toHaveText('Vue 3D');
  await page.locator('[data-floor-direction=down]').click();
  await expect(page.locator('#view-title')).toHaveText('Vue 3D');
  await expect(page.locator('#house-closed')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('a project change resets the view', async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await importHouse(page);
  await page.locator('#house-closed').click();
  await expect(page.locator('#house-closed')).toHaveAttribute('aria-pressed', 'true');
  await selectProject(page, 'studio-demo');
  await expect(page.locator('#view-title')).toHaveText('Vue 3D');
  await expect(page.locator('#house-closed')).toBeVisible();
  const bare = JSON.parse(await readFile('public/projects/studio-demo.json', 'utf8'));
  bare.id = 'bare-house';
  bare.name = 'Sans extérieur';
  delete bare.site;
  delete bare.flues;
  const menu = page.locator('#toggle-sidebar');
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
  await importProject(page, {
    name: 'bare-house.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(bare)),
  });
  await expect(page.locator('#project-select')).toHaveValue('bare-house', HOUSE_LOAD);
  // Maison fermée does not need a declared plot: the closed house frames on the building.
  await expect(page.locator('#house-closed')).toBeVisible();
  await page.locator('#house-closed').click();
  await expect(page.locator('#house-closed')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#view-title')).toHaveText('Vue 3D');
  await page.locator('#house-closed').click();
  await expect(page.locator('#house-closed')).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('toggling the floating desktop sidebar keeps the WebGL canvas full-bleed with zero resize', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await startupDone(page);
  const canvas = page.locator('#scene');
  const sidebar = page.locator('#project-sidebar');
  const readCanvas = () =>
    canvas.evaluate((el) => ({
      width: (el as HTMLCanvasElement).width,
      height: (el as HTMLCanvasElement).height,
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
    }));
  await expect(sidebar).toHaveAttribute('inert', '');
  // « Automatique » resizes the drawing buffer by itself once it has measured a slow machine.
  await page.locator('#tool-navigation').click();
  await page.locator('#quality').selectOption('high');
  await page.locator('#close-navigation').click();
  await expect.poll(async () => (await readCanvas()).width).toBe(1280);
  const initial = await readCanvas();
  await page.locator('#rail-furniture').click();
  await expect(sidebar).not.toHaveAttribute('inert', '');
  await expect(page.locator('#sidebar-furniture-tab')).toHaveAttribute('aria-selected', 'true');
  expect(await readCanvas()).toEqual(initial);
  await page.locator('#collapse-sidebar').click();
  await expect(sidebar).toHaveAttribute('inert', '');
  expect(await readCanvas()).toEqual(initial);
  await page.locator('#toggle-sidebar').click();
  await expect(sidebar).not.toHaveAttribute('inert', '');
  expect(await readCanvas()).toEqual(initial);
});

test.describe('touch-only navigation', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 790 } });
  test('a phone header fits, and its menu and settings hold the rest', async ({ page }) => {
    const level = page.locator('#header-level');
    await expect(level).toHaveAttribute('data-short', 'RDC');
    for (const id of ['#project-select', '#header-level', '#header-more']) {
      const box = (await page.locator(id).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    // Neither name is cut short.
    for (const id of ['#project-select', '#header-level'])
      expect(await page.locator(id).evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await page.locator('#header-more').tap();
    await expect(page.getByRole('menuitem', { name: 'Copier le lien' })).toBeVisible();
    // A bundled example cannot be renamed: the menu says so like the header button.
    await expect(page.getByRole('menuitem', { name: 'Renommer le projet' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.locator('#tool-navigation').tap();
    await expect(page.locator('#quality-slot #quality')).toBeVisible();
  });

  test('a tablet header is compact, and its tools stay clear of the map', async ({ page }) => {
    // An 11-inch tablet held sideways, under the browser's bars.
    await page.setViewportSize({ width: 1180, height: 690 });
    await expect(page.locator('#new-house')).toBeHidden();
    await page.locator('#header-more').tap();
    await expect(page.getByRole('menuitem', { name: 'Nouvelle maison' })).toBeVisible();
    await page.keyboard.press('Escape');
    const tools = (await page.locator('.floating-tools').boundingBox())!;
    const map = (await page.locator('.mini-card').boundingBox())!;
    expect(map.x + map.width <= tools.x || tools.y + tools.height <= map.y).toBe(true);
  });

  test('a phone keeps its floating controls clear of each other', async ({ page }) => {
    await page.locator('#tool-navigation').tap();
    await page.locator('#show-fps').check();
    await page.locator('#close-navigation').tap();
    await page.locator('#tool-solar').tap();
    await page.locator('.solar-dialog [name=latitude]').fill('48');
    await page.locator('.solar-dialog [name=longitude]').fill('2');
    await page.locator('.solar-dialog').getByText('Appliquer', { exact: true }).tap();
    const meter = page.locator('#frame-rate');
    await expect(meter).toBeVisible();
    for (const view of ['overview', 'plan', 'walk']) {
      await page.locator(`[data-view=${view}]`).tap();
      if (view === 'walk') await page.locator('#capture-mouse').tap();
      for (const [width, height] of [
        [390, 790],
        [640, 340],
        [860, 412],
        [860, 310],
      ]) {
        await page.setViewportSize({ width, height });
        const overlaps = () =>
          page.evaluate(() => {
            const names = [
              '#frame-rate',
              '.mini-card',
              '.floating-tools',
              '.bottom-controls',
              '.solar-timeline',
              '.walk-stick',
            ];
            const boxes = names.map((name) =>
              document.querySelector(name)!.getBoundingClientRect(),
            );
            return names.flatMap((name, i) =>
              names.slice(i + 1).flatMap((other, j) => {
                const [a, b] = [boxes[i], boxes[i + 1 + j]];
                const apart =
                  !a.width ||
                  !b.width ||
                  a.right <= b.left ||
                  b.right <= a.left ||
                  a.bottom <= b.top ||
                  b.bottom <= a.top;
                return apart ? [] : [`${name} on ${other}`];
              }),
            );
          });
        // Polled: the row slides when the window crosses the phone's breakpoint.
        await expect.poll(overlaps, `${view} at ${width} x ${height}`).toEqual([]);
      }
    }
  });

  test('a phone shows the scene alone, then comes back', async ({ page }) => {
    // Held sideways with the browser's bars, the mini-map leaves the button free.
    for (const height of [345, 280]) {
      await page.setViewportSize({ width: 850, height });
      for (const view of ['plan', 'overview']) {
        await page.locator(`[data-view=${view}]`).tap();
        await expect(page.locator('#tool-lock')).toBeVisible({ visible: view === 'overview' });
        const button = (await page.locator('#tool-fullscreen').boundingBox())!;
        expect(button.y + button.height, `${view} at ${height} px`).toBeLessThanOrEqual(height);
      }
    }
    await page.locator('[data-view=walk]').tap();
    await page.locator('#capture-mouse').tap();
    await expect(page.locator('#mini-plan')).toBeVisible();
    await page.locator('#tool-fullscreen').tap();
    await expect(page.locator('.app-header')).toBeHidden();
    await expect(page.locator('.floating-tools')).toBeHidden();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    // The pinned frame rate stands under the map, not over it.
    await page.locator('#frame-rate').evaluate((meter) => {
      meter.removeAttribute('hidden');
      meter.classList.add('pinned');
      meter.textContent = '60 fps';
    });
    const map = (await page.locator('.mini-card').boundingBox())!;
    const meter = (await page.locator('#frame-rate').boundingBox())!;
    expect(map.y + map.height).toBeLessThanOrEqual(meter.y);
    await page.locator('#exit-fullscreen').tap();
    await expect(page.locator('.app-header')).toBeVisible();
    await expect(page.locator('#exit-fullscreen')).toBeHidden();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  });

  test('a phone walks with the stick, looks with a drag and leaves the visit', async ({ page }) => {
    test.slow();
    const viewport = page.locator('#viewport');
    const marker = page.locator('#map-marker');
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
      });
    await expect(page.locator('#walk-stick')).toBeHidden();
    await page.locator('[data-view=walk]').tap();
    await expect(viewport).toHaveClass(/walking/);
    await expect(page.locator('#info-dialog')).toBeHidden();
    await page.locator('#capture-mouse').tap();
    await expect(page.locator('#walk-start')).toBeHidden();
    await expect(page.locator('#resume-walk')).toBeHidden();
    await expect(page.locator('#control-hint')).toContainText('Joystick pour marcher');

    // The marker reads translate(x y) rotate(heading).
    const pose = async () =>
      ((await marker.getAttribute('transform')) ?? '').match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
    const start = await pose();
    const stick = (await page.locator('#walk-stick').boundingBox())!;
    const [x, y] = [stick.x + stick.width / 2, stick.y + stick.height / 2];
    await touch('touchStart', x, y);
    await touch('touchMove', x, y - 50);
    await expect
      .poll(async () => {
        const now = await pose();
        return Math.hypot(now[0] - start[0], now[1] - start[1]);
      })
      .toBeGreaterThan(0.3);
    await touch('touchEnd');
    await expect(page.locator('#control-hint')).toBeHidden();

    const heading = (await pose())[2];
    await touch('touchStart', 200, 300);
    await touch('touchMove', 260, 300);
    await touch('touchMove', 320, 300);
    await expect.poll(async () => Math.abs((await pose())[2] - heading)).toBeGreaterThan(5);
    await touch('touchEnd');

    // Anywhere on the tile opens the plan.
    await page.locator('.mini-card').tap();
    await expect(page.locator('[data-view=plan]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#walk-stick')).toBeHidden();
  });
});

test('companion mode pills toggle overview and persisted plan styles cleanly', async ({ page }) => {
  await expect(page.locator('#overview-style-switch')).toBeVisible();
  await expect(page.locator('#house-open')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#house-closed')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#plan-style-switch')).toBeHidden();

  await page.locator('[data-view=plan]').click();
  await expect(page.locator('#overview-style-switch')).toBeHidden();
  await expect(page.locator('#plan-style-switch')).toBeVisible();
  await expect(page.locator('#plan-style-blueprint')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#plan-style-colors')).toHaveAttribute('aria-pressed', 'false');

  await page.locator('#plan-style-colors').click();
  await expect(page.locator('#plan-style-colors')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#plan-style-blueprint')).toHaveAttribute('aria-pressed', 'false');

  await page.locator('[data-view=walk]').click();
  await expect(page.locator('#overview-style-switch')).toBeHidden();
  await expect(page.locator('#plan-style-switch')).toBeHidden();

  await page.reload();
  await startupDone(page);
  await page.locator('[data-view=plan]').click();
  await expect(page.locator('#plan-style-colors')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#plan-style-blueprint').click();
  await expect(page.locator('#plan-style-blueprint')).toHaveAttribute('aria-pressed', 'true');
});
