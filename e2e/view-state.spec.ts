import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { startupDone } from './startup';
import { openFurnishings } from './furniture';
import { changeFloor, clickTool } from './headerMenu';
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
  await page.goto('/app');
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
              project: document.querySelector<HTMLElement>('#project-list [aria-checked=true]')!
                .dataset.house,
            });
          }),
        );
        button.click();
      }),
  );
  expect(firstFrame).toEqual({ busy: true, project: 'studio-demo' });
  await projectReady(page);
  const shown = page.locator('#project-list [aria-checked=true]');
  await expect(shown).toHaveAttribute('data-house', demo.id);
  await page.locator('#project-button').click();
  const other = page.locator('#project-list [data-house=studio-demo]');
  const guarded = await other.evaluate((item: HTMLElement) => {
    item.click();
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
  for (const direction of ['up', 'down', 'up'] as const) {
    await changeFloor(page, direction);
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
  await changeFloor(page, 'up');
  await expect(page.locator('#header-level')).toHaveText('Combles aménagés');
  await page.locator('#house-closed').click();
  await expect(page.locator('#view-title')).toHaveText('Vue 3D');
  await changeFloor(page, 'down');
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
  await expect(page.locator('#project-list [aria-checked=true]')).toHaveAttribute(
    'data-house',
    'bare-house',
    HOUSE_LOAD,
  );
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
  await page.goto('/app');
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
  await page.locator('#toggle-sidebar').click();
  await expect(sidebar).not.toHaveAttribute('inert', '');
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
  test('a phone bar fits, and its menu and tools hold the rest', async ({ page }) => {
    await expect(page.locator('#header-level')).toHaveAttribute('data-short', 'RDC');
    for (const id of ['#toggle-sidebar', '#project-button', '#header-level', '#header-more']) {
      const box = (await page.locator(id).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.height, `${id} under a finger`).toBeGreaterThanOrEqual(44);
    }
    // Neither name is cut short.
    for (const id of ['#header-project', '#header-level'])
      expect(await page.locator(id).evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await page.locator('#header-more').tap();
    await expect(page.getByRole('menuitem', { name: 'Copier le lien' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Renommer le projet' })).toBeDisabled();
    await page.keyboard.press('Escape');
    // The views stand under the thumb.
    const views = (await page.locator('.view-switch').boundingBox())!;
    expect(views.y + views.height).toBe(790);
    await expect(page.locator('#tool-navigation')).toBeHidden();
    await page.locator('#tool-more').tap();
    await expect(page.locator('#tool-sheet').getByText('Mesurer')).toBeVisible();
    await page.locator('#tool-navigation').tap();
    await expect(page.locator('#tool-sheet')).toBeHidden();
    await expect(page.locator('#navigation-panel #quality')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#tool-more')).toBeFocused();
  });

  test('no control stands on another nor leaves the screen, whatever the format', async ({
    page,
  }) => {
    test.slow();
    const crowded = () =>
      page.evaluate(() => {
        const shown = [
          '.view-companion:not([hidden])',
          '.start-card',
          '.received-banner',
          '.plan-edit-stack > *',
          '.floating-tools',
          '.walk-stick',
          '.mini-card',
          '.orientation',
          '#frame-rate',
          '#exit-fullscreen',
          '#bottom-center > *',
          '.app-header > *',
        ]
          .flatMap((name) => [...document.querySelectorAll<HTMLElement>(name)])
          .map((element) => ({
            name: element.id || element.className,
            box: element.getBoundingClientRect(),
          }))
          .filter(({ box }) => box.width && box.height);
        const slack = 0.6;
        return shown.flatMap(({ name, box: a }, i) => [
          ...(a.left < -slack ||
          a.top < -slack ||
          a.right > innerWidth + slack ||
          a.bottom > innerHeight + slack
            ? [`${name} off screen`]
            : []),
          ...shown
            .slice(i + 1)
            .filter(
              ({ box: b }) =>
                a.right > b.left + slack &&
                b.right > a.left + slack &&
                a.bottom > b.top + slack &&
                b.bottom > a.top + slack,
            )
            .map((other) => `${name} on ${other.name}`),
        ]);
      });
    const checkFormats = async (state: string) => {
      for (const [width, height] of [
        [360, 640],
        [390, 790],
        [640, 340],
        [860, 310],
        [860, 412],
        [820, 1080],
        [1180, 690],
      ]) {
        await page.setViewportSize({ width, height });
        // Polled: what follows the panel slides into place.
        await expect.poll(crowded, `${state} at ${width} x ${height}`).toEqual([]);
      }
      await page.setViewportSize({ width: 390, height: 790 });
      // The tools fold a moment after the resize: until then a tool still reads as visible.
      await expect(page.locator('#tool-sheet')).toBeHidden();
    };
    await checkFormats('Vue 3D');
    await clickTool(page, '#tool-navigation');
    await page.locator('#show-fps').check();
    await page.locator('#close-navigation').tap();
    await expect(page.locator('#frame-rate')).toBeVisible();
    await expect(page.locator('.solar-timeline')).toBeHidden();
    await page.locator('#tool-solar').tap();
    await page.locator('.solar-dialog [name=latitude]').fill('48');
    await page.locator('.solar-dialog [name=longitude]').fill('2');
    await page.locator('.solar-dialog').getByText('Appliquer', { exact: true }).tap();
    await page.locator('[data-solar-timeline-more]').tap();
    await checkFormats('sun unfolded');
    await clickTool(page, '#tool-measure');
    await checkFormats('measuring');
    await page.locator('#end-measure').tap();
    await openFurnishings(page);
    await page.locator('[data-furniture-select]').first().tap();
    await page.locator('#collapse-sidebar').tap();
    await expect(page.locator('#furniture-context-toolbar')).toBeVisible();
    await checkFormats('piece selected');
    await page.locator('[data-view=plan]').tap();
    await checkFormats('Plan');
    await clickTool(page, '#tool-plan-edit');
    await page.getByRole('dialog').getByLabel('Nom du projet').press('Enter');
    await expect(page.locator('#plan-edit-bar')).toBeVisible();
    await checkFormats('drawing the plan');
    // Nothing caps the names of a house: the bar does.
    await page.evaluate(() => {
      const level = document.querySelector<HTMLElement>('#header-level')!;
      level.dataset.short = level.textContent = 'Appartement du rez-de-jardin sur cour';
      document.querySelector('#header-project')!.textContent = 'Maison de la rue des Peupliers';
    });
    await checkFormats('long names');
    await page.locator('[data-view=walk]').tap();
    await page.locator('#capture-mouse').tap();
    await checkFormats('Visite');
    await page.locator('#tool-solar').tap();
    await expect(page.locator('.solar-timeline')).toBeHidden();
    await checkFormats('Visite, sun put away');
    // Like an iPhone, which refuses it: a window in full screen cannot be resized.
    await page.evaluate(() => {
      Object.assign(document.documentElement, { requestFullscreen: undefined });
    });
    await page.locator('#tool-fullscreen').tap();
    await expect(page.locator('#exit-fullscreen')).toBeVisible();
    await checkFormats('full screen');
  });

  test('a phone shows the scene alone, then comes back', async ({ page }) => {
    // Held sideways with the browser's bars, every tool in sight stays on screen.
    for (const height of [345, 280]) {
      await page.setViewportSize({ width: 850, height });
      for (const view of ['plan', 'overview']) {
        await page.locator(`[data-view=${view}]`).tap();
        const button = (await page.locator('#tool-more').boundingBox())!;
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
    // The pinned frame rate stands above the map, not over it.
    await page.locator('#frame-rate').evaluate((meter) => {
      meter.removeAttribute('hidden');
      meter.classList.add('pinned');
      meter.textContent = '60 fps';
    });
    const map = (await page.locator('.mini-card').boundingBox())!;
    const meter = (await page.locator('#frame-rate').boundingBox())!;
    expect(meter.y + meter.height).toBeLessThanOrEqual(map.y);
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
