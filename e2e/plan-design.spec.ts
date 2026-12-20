import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { clickPlan, drawClearRoom, pagePoint } from './planDrawing';
import { startupDone } from './startup';
import { clickHeaderMenuAction } from './headerMenu';

type Point = [number, number];
interface ExportedLevel {
  walls: {
    id: string;
    start: Point;
    end: Point;
    exterior?: boolean;
    openings?: { kind: string; offset: number; width: number; swing?: number }[];
  }[];
  rooms: { id: string; name: string; polygon: Point[] }[];
  stairs?: { start: Point; end?: Point }[];
}

const area = (polygon: Point[]) =>
  Math.abs(
    polygon.reduce((sum, [x, z], i) => {
      const [nx, nz] = polygon[(i + 1) % polygon.length];
      return sum + x * nz - nx * z;
    }, 0) / 2,
  );

async function exportedLevel(page: Page): Promise<ExportedLevel> {
  const event = page.waitForEvent('download');
  await clickHeaderMenuAction(page, '#export-project');
  const path = await (await event).path();
  return JSON.parse(await readFile(path!, 'utf8')).levels[0];
}

const partition = (level: ExportedLevel) => level.walls.find((w) => !w.exterior)!;

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort());
  await page.goto('/');
  await startupDone(page);
  await expect(page.locator('#project-select')).toContainText('Démonstration');
});

test('open an editable demo in one named confirmation', async ({ page }) => {
  await page.locator('[data-view=plan]').click();
  await page.locator('#tool-plan-edit').press('Enter');
  const name = page.getByRole('dialog').getByLabel('Nom du projet');
  await expect(name).toHaveValue(/copie/, { timeout: 2000 });
  await name.fill('Mon atelier');
  await name.press('Enter');
  await expect(page.locator('#plan-edit-bar')).toBeVisible();
  await expect(page.locator('#project-select option:checked')).toHaveText('Mon atelier');
});

test('place a flue and add a wood stove from the furniture catalogue', async ({ page }) => {
  const [x, z] = await drawClearRoom(page);
  // In a corner of the room, clear of its name label at the centre.
  const point = await pagePoint(page, [x + 0.6, z + 0.6]);
  await page.locator('#flue-tool').click();
  await clickPlan(page, point);
  const inspector = page.locator('#flue-inspector');
  await expect(inspector.getByLabel('Diamètre du tuyau')).toHaveValue('15');
  await expect(inspector.getByLabel('Largeur du coffrage')).toHaveValue('40');
  await inspector.getByLabel('Largeur de la souche').fill('60');
  await inspector.getByLabel('Largeur de la souche').press('Tab');
  await expect(inspector.getByLabel('Largeur de la souche')).toHaveValue('60');
  await page.locator('#select-tool').click();
  await expect(inspector).toBeHidden();
  await expect(page.locator('#flue-draft circle')).toBeVisible();
  const menu = page.locator('#toggle-sidebar');
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
  await page.getByRole('tab', { name: /Meubles/ }).click();
  await page.getByRole('button', { name: 'Ajouter un meuble', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter un meuble', exact: true });
  await dialog.getByLabel('Type de meuble').selectOption('wood-stove');
  await dialog.getByRole('button', { name: 'Ajouter dans la maison' }).click();
  await expect(dialog).not.toBeVisible();
  const event = page.waitForEvent('download');
  await clickHeaderMenuAction(page, '#export-project');
  const exported = JSON.parse(await readFile((await (await event).path())!, 'utf8'));
  expect(exported.flues).toEqual([
    expect.objectContaining({ diameter: 0.15, casing: 0.4, stack: 0.6 }),
  ]);
  const activeVariant = exported.furnishing.variants.variants.find(
    (v: { id: string }) => v.id === exported.furnishing.variants.activeId,
  );
  expect(activeVariant.levels[exported.levels[0].id]).toEqual([
    expect.objectContaining({ kind: 'wood-stove' }),
  ]);
});

test('design two rooms in Plan, then walk through their door in Visite', async ({ page }) => {
  // A drawing, several drags, a reload and a software-rendered walk on CI.
  test.slow();
  const [x0, z0] = await drawClearRoom(page);
  await expect(page.locator('#plan-edit-bar')).toBeVisible();
  const first = await exportedLevel(page);
  expect(first.rooms.map((r) => area(r.polygon))).toEqual([expect.closeTo(12, 6)]);

  // The start faces +z (yaw 0): a partition across the depth puts the door straight ahead.
  // Its axis 1.9 m from the top axis leaves 1.75 m on the start side, 1.15 m beyond. It starts
  // on the right wall (« Premiers pas » may cover the left one) and its length is typed.
  const [x, y] = await pagePoint(page, [x0 + 4.2, z0 + 1.9]);
  await page.mouse.click(x, y);
  await page.keyboard.type('420');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#wall-draft .wall-draft-joint')).toHaveCount(6);
  const divided = await exportedLevel(page);
  expect(partition(divided).start[1]).toBeCloseTo(z0 + 1.9, 6);
  expect(divided.rooms.map((r) => area(r.polygon))).toEqual([
    expect.closeTo(7, 6),
    expect.closeTo(4.6, 6),
  ]);

  // Page points are read from the wall tool's corners before « Porte » turns it off.
  const [doorClick, doorTarget, onPartitionBefore, onPartition, tooNarrow, inStart, onDoor] =
    await Promise.all(
      (
        [
          [x0 + 3, z0 + 1.9],
          [x0 + 2.1, z0 + 1.9],
          [x0 + 3.5, z0 + 1.9],
          [x0 + 3.5, z0 + 2.1],
          [x0 + 3.5, z0 + 2.9],
          [x0 + 3.5, z0 + 1],
          [x0 + 2.1, z0 + 2.1],
        ] as Point[]
      ).map((p) => pagePoint(page, p)),
    );
  const inspector = page.locator('#plan-inspector');
  const layer = page.locator('#plan-selection');

  // A door placed by click, centred 1.2 m along the partition, then dragged to 1.65 m.
  await page.locator('#place-door').click();
  await expect(page.locator('#plan-hint')).toContainText('placer la porte');
  // The door shows under the pointer, with its distances, before the click places it.
  await page.mouse.move(...doorClick, { steps: 4 });
  await expect(layer.locator('.plan-ghost')).toHaveCount(1);
  await clickPlan(page, doorClick);
  await expect(inspector.getByLabel('Largeur')).toHaveValue('90');
  await expect(inspector.getByLabel('Distance au jambage')).toHaveValue('75');
  // « Porte » stays armed for the next door; Échap goes back to Sélection, door still selected.
  await expect(page.locator('#place-door')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#plan-hint')).toContainText('Porte placée');
  await page.keyboard.press('Escape');
  await expect(page.locator('#select-tool')).toHaveAttribute('aria-pressed', 'true');
  const sizes = layer.locator('.plan-dimension-label');
  await expect(sizes.nth(0)).toHaveText('75 cm');
  await expect(sizes.nth(1)).toHaveText('90 cm');
  await page.mouse.move(...doorClick);
  await page.mouse.down();
  await page.mouse.move(...doorTarget, { steps: 8 });
  await expect(page.locator('#plan-drag-distances')).toHaveText('165 cm · 165 cm');
  await page.mouse.up();
  await expect(inspector.getByLabel('Distance au jambage')).toHaveValue('165');
  expect(partition(await exportedLevel(page)).openings![0]).toMatchObject({
    kind: 'door',
    offset: 1.65,
    width: 0.9,
    swing: 1,
  });

  // Select the partition, then drag it 0.20 m away from the start: the 5 cm grid keeps it exact.
  await clickPlan(page, onPartitionBefore);
  await expect(inspector.getByLabel('Épaisseur')).toHaveValue('10');
  await page.mouse.move(...onPartitionBefore);
  await page.mouse.down();
  await page.mouse.move(...onPartition, { steps: 8 });
  await expect(layer).toHaveAttribute('data-drag-state', 'valid');
  await expect(layer.locator('.plan-drag-area')).toHaveCount(2);
  console.log(
    `Partition drag, pointer to preview: ${await layer.getAttribute('data-preview-latency-ms')} ms`,
  );
  await page.mouse.up();
  const moved = await exportedLevel(page);
  expect(partition(moved).start[1]).toBeCloseTo(z0 + 2.1, 6);
  expect(partition(moved).openings![0].offset).toBeCloseTo(1.65, 6);

  await page.getByRole('button', { name: 'Annuler la modification du plan' }).click();
  expect(partition(await exportedLevel(page)).start[1]).toBeCloseTo(z0 + 1.9, 6);
  await page.getByRole('button', { name: 'Rétablir la modification du plan' }).click();
  expect(await exportedLevel(page)).toEqual(moved);

  // Too close to the far wall to walk: red while dragging, back to the last house on release.
  await page.mouse.move(...onPartition);
  await page.mouse.down();
  await page.mouse.move(...tooNarrow, { steps: 8 });
  await expect(layer).toHaveAttribute('data-drag-state', 'invalid');
  await expect(page.locator('#plan-drag-message')).not.toBeEmpty();
  await page.mouse.up();
  expect(await exportedLevel(page)).toEqual(moved);

  await clickPlan(page, onPartition);
  await expect(inspector.getByLabel('Épaisseur')).toHaveValue('10');
  await inspector.getByLabel('Épaisseur').fill('15');
  await inspector.getByLabel('Épaisseur').press('Enter');
  const thicker = await exportedLevel(page);
  expect(thicker.rooms.map((r) => area(r.polygon))).toEqual([
    expect.closeTo(7.7, 6),
    expect.closeTo(3.7, 6),
  ]);
  await page.locator('#scene').focus();
  await page.keyboard.press('Control+z');
  await expect(inspector.getByLabel('Épaisseur')).toHaveValue('10');
  expect(await exportedLevel(page)).toEqual(moved);

  await clickPlan(page, onDoor);
  await inspector.getByLabel('Largeur').fill('500');
  await inspector.getByLabel('Largeur').press('Enter');
  await expect(inspector.getByRole('alert')).toHaveText('L’ouverture dépasse le bout du mur.');
  expect(await exportedLevel(page)).toEqual(moved);

  await clickPlan(page, inStart);
  // A lost click once hung here until the test timeout (#374): fail fast, naming what is shown.
  await expect(inspector.getByRole('heading')).toHaveText('Pièce');
  await inspector.getByLabel('Nom').fill('Entrée');
  await inspector.getByLabel('Nom').press('Enter');
  await expect(page.locator('#scene-labels')).toContainText('Entrée');
  const renamed = await exportedLevel(page);
  expect(renamed.rooms[0].name).toBe('Entrée');

  // A window dragged onto the door turns red and goes back to where it was placed.
  // « Fenêtre » offers its types; the last one chosen is what the next click places.
  await page.locator('#place-window').click();
  await page.locator('[data-opening-type="bay"]').click();
  await expect(page.locator('#plan-hint')).toContainText('placer la baie vitrée');
  await expect(page.locator('[data-opening-type="door"]')).toBeHidden();
  await page.locator('[data-opening-type="window"]').click();
  await clickPlan(page, onPartition);
  await expect(inspector.getByLabel('Hauteur d’allège')).toHaveValue('90');
  await page.keyboard.press('Escape');
  // Retyped from its panel, in place, then undone.
  await inspector.getByLabel('Type').selectOption('bay');
  await expect(inspector.getByRole('heading')).toHaveText('Baie vitrée');
  await expect(inspector.getByLabel('Hauteur d’allège')).toHaveValue('0');
  await page.locator('#undo-plan').click();
  await expect(inspector.getByRole('heading')).toHaveText('Fenêtre');
  const windowed = await exportedLevel(page);
  await page.mouse.move(...onPartition);
  await page.mouse.down();
  await page.mouse.move(...onDoor, { steps: 8 });
  await expect(layer).toHaveAttribute('data-drag-state', 'invalid');
  await expect(page.locator('#plan-drag-message')).toHaveText(
    'L’ouverture chevauche une autre ouverture.',
  );
  await page.mouse.up();
  await expect(page.locator('#plan-hint')).toContainText(
    'L’ouverture chevauche une autre ouverture.',
  );
  await expect(page.locator('#plan-hint')).toHaveAttribute('role', 'alert');
  expect(await exportedLevel(page)).toEqual(windowed);

  await page.reload();
  await startupDone(page);
  await expect(page.locator('#header-project')).toHaveText('Nouvelle maison');
  await expect(page.locator('#room-list')).toContainText('Entrée');
  const level = await exportedLevel(page);
  expect(level).toEqual(windowed);
  // The larger part kept the drawn room's identity.
  const [start, beyond] = level.rooms;
  expect(start.id).toBe(first.rooms[0].id);
  expect(area(start.polygon)).toBeCloseTo(7.8, 6);
  expect(area(beyond.polygon)).toBeCloseTo(3.8, 6);
  const door = partition(level).openings![0];
  expect(door).toMatchObject({ kind: 'door', offset: 1.65, width: 0.9, swing: 1 });

  await page.getByRole('button', { name: 'Visite', exact: true }).click();
  const viewport = page.locator('#viewport');
  await expect(viewport).toHaveAttribute('data-walk-room', start.id);
  await page.locator('#scene').focus();
  await page.keyboard.press('KeyE');
  await page.keyboard.down('KeyW');
  await expect(viewport).toHaveAttribute('data-walk-room', beyond.id, { timeout: 15_000 });
  await page.keyboard.up('KeyW');
});

test('every Plan click selects, however quick or long it is', async ({ page }) => {
  const [x0, z0] = await drawClearRoom(page);
  const [onWall, inRoom] = await Promise.all(
    (
      [
        [x0 + 2, z0 + 3.2],
        [x0 + 3.5, z0 + 1],
      ] as Point[]
    ).map((p) => pagePoint(page, p)),
  );
  await page.getByRole('button', { name: 'Sélection' }).click();
  const heading = page.locator('#plan-inspector').getByRole('heading');

  // Quick clicks, some within Babylon's double-click delay (#374).
  for (const at of [onWall, inRoom, onWall, inRoom]) await clickPlan(page, at);
  await expect(heading).toHaveText('Pièce');

  // A press longer than Babylon's long-press delay.
  await page.mouse.move(...onWall);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(heading).toHaveText('Mur extérieur');
});

test('a newcomer draws a room with the mouse, guided at each click, then undoes it', async ({
  page,
}) => {
  const menu = page.locator('#toggle-sidebar');
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
  await page.getByRole('button', { name: 'Nouvelle maison' }).click();
  const hint = page.locator('#plan-hint');
  await expect(hint).toContainText('premier angle');
  await expect(page.locator('#wall-tool')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#wall-exterior')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#wall-thickness')).toHaveValue('20');
  // Choosing to draw answers « Premiers pas »: the card no longer covers the plan.
  await expect(page.locator('#start-card')).toBeHidden();
  const box = (await page.locator('#scene').boundingBox())!;
  const [x, y] = [box.x + box.width * 0.45, box.y + box.height * 0.4];
  const corners: Point[] = [
    [x, y],
    [x + 160, y],
    [x + 160, y + 120],
    [x, y + 120],
  ];
  await clickPlan(page, corners[0]);
  await page.mouse.move(...corners[1], { steps: 4 });
  // The wall to be drawn shows with its thickness and its length.
  await expect(page.locator('#wall-draft .wall-draft-band')).toHaveCount(1);
  await expect(page.locator('#wall-draft-length')).toHaveText(/^\d+(,\d)? cm$/);
  for (const corner of corners.slice(1)) await clickPlan(page, corner);
  await page.mouse.move(...corners[0], { steps: 4 });
  await expect(page.locator('#wall-draft-target')).toHaveText('Fermer la pièce');
  await expect(hint).toContainText('fermer la pièce');
  await clickPlan(page, corners[0]);
  await expect(hint).toContainText(/Pièce fermée.*Cloison 10 cm/);
  await expect(page.locator('#wall-partition')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#room-list')).toContainText('Pièce 1');

  await page.getByRole('button', { name: 'Annuler la modification du plan' }).click();
  await expect(hint).toContainText('Modification annulée');
  await expect(page.locator('#room-list')).not.toContainText('Pièce 1');
});

test('« Niveau » adds an upper floor walled like the ground floor, then undoes it', async ({
  page,
}) => {
  await drawClearRoom(page);
  await page.locator('#level-panel').click();
  const inspector = page.locator('#plan-inspector');
  await expect(inspector.getByRole('heading', { level: 2 })).toHaveText('Niveau');
  await inspector.getByRole('button', { name: 'Ajouter un étage au-dessus de la maison' }).click();
  await expect(page.locator('#header-level')).toHaveText('Étage 1');
  await expect(page.locator('[data-floor-direction=down]')).toBeVisible();
  await expect(inspector.getByLabel('Hauteur du sol')).toHaveValue('300');
  await inspector.getByLabel('Hauteur sous plafond').fill('240');
  await inspector.getByLabel('Hauteur sous plafond').press('Tab');
  await expect(inspector.getByLabel('Hauteur sous plafond')).toHaveValue('240');
  await page.locator('#undo-plan').click();
  await expect(inspector.getByLabel('Hauteur sous plafond')).toHaveValue('250');
  await page.locator('#undo-plan').click();
  await expect(page.locator('#floor-navigation')).toBeHidden();
});

/**
 * Resolves when the dragged stair's preview leaves the page, with what was there at that very
 * moment. Call before releasing the pointer.
 */
async function watchDrop(page: Page) {
  await page.evaluate(() => {
    const host = window as unknown as { drop: Promise<unknown> };
    let frames = 0;
    let settled = false;
    addEventListener(
      'pointerup',
      () => {
        const count = () => {
          frames++;
          if (!settled) requestAnimationFrame(count);
        };
        requestAnimationFrame(count);
      },
      { capture: true, once: true },
    );
    host.drop = new Promise((resolve) => {
      new MutationObserver((_, observer) => {
        if (document.querySelector('.plan-drag-stair')) return;
        observer.disconnect();
        settled = true;
        resolve({
          framesAfterRelease: frames,
          heldPicture: !!document.querySelector('.held-frame'),
          newStair: !!document.querySelector('.plan-selection-outline.stair'),
          upMark: document.querySelector('[data-stair-mark]:not([hidden])')?.textContent,
        });
      }).observe(document.querySelector('#viewport')!, { childList: true, subtree: true });
    });
  });
}

interface Drop {
  framesAfterRelease: number;
  heldPicture: boolean;
  newStair: boolean;
  upMark?: string;
}

const dropped = (page: Page) =>
  page.evaluate(() => (window as unknown as { drop: Promise<Drop> }).drop);

test('« Escalier » climbs to the floor above and opens its stairwell there', async ({ page }) => {
  const [x0, z0] = await drawClearRoom(page);
  await page.locator('#level-panel').click();
  const inspector = page.locator('#plan-inspector');
  await inspector.getByRole('button', { name: 'Ajouter un étage au-dessus de la maison' }).click();
  await expect(page.locator('#header-level')).toHaveText('Étage 1');
  // A 2.70 m rise takes 15 steps, 3.75 m long: it fits the 4.20 m room.
  await inspector.getByLabel('Hauteur du sol').fill('270');
  await inspector.getByLabel('Hauteur du sol').press('Tab');
  await expect(inspector.getByLabel('Hauteur du sol')).toHaveValue('270');
  await page.locator('[data-floor-direction=down]').click();
  await expect(page.locator('#header-level')).toHaveText('Rez-de-chaussée');
  // Page points are read from the wall tool's corners.
  await page.locator('#wall-tool').click();
  const foot = await pagePoint(page, [x0 + 0.3, z0 + 1.6]);
  const stairMiddle = await pagePoint(page, [x0 + 1.1, z0 + 1.6]);
  const stairShift = await pagePoint(page, [x0 + 1.1, z0 + 1.8]);
  const outside = await pagePoint(page, [x0 + 1.1, z0 + 2.95]);
  await page.locator('#place-stair').click();
  await expect(page.locator('#plan-hint')).toContainText('première marche');
  // Its shape is chosen in the row under the bar; a straight flight is the default.
  await expect(page.locator('#plan-tool-options [data-stair-shape="straight"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await clickPlan(page, foot);
  await expect(inspector.getByRole('heading')).toHaveText('Escalier');
  await expect(inspector.getByLabel('Marches')).toHaveValue('15');
  await expect(inspector.locator('[data-value="riser"]')).toHaveText('18 cm');
  await clickPlan(page, stairMiddle);
  await page.mouse.move(...stairMiddle);
  await page.mouse.down();
  await page.mouse.move(...stairShift, { steps: 4 });
  await expect(page.locator('#plan-selection .plan-drag-stair')).toHaveCount(1);
  await expect(page.locator('#plan-selection')).toHaveAttribute('data-drag-state', 'valid');
  const shiftedOutline = await page
    .locator('#plan-selection .plan-drag-stair')
    .getAttribute('points');
  await page.mouse.move(...outside, { steps: 4 });
  await expect(page.locator('#plan-selection')).toHaveAttribute('data-drag-state', 'invalid');
  await expect(page.locator('#plan-selection .plan-drag-stair.invalid')).toHaveCount(1);
  await page.mouse.move(...stairMiddle, { steps: 4 });
  await expect(page.locator('#plan-selection .plan-drag-stair')).not.toHaveAttribute(
    'points',
    shiftedOutline!,
  );
  await page.mouse.move(...stairShift, { steps: 4 });
  await watchDrop(page);
  await page.mouse.up();
  // The preview outlives the rebuild: it goes only once the new stair is on screen.
  const atRemoval = await dropped(page);
  expect(atRemoval.framesAfterRelease).toBeGreaterThan(0);
  expect(atRemoval).toMatchObject({ heldPicture: false, newStair: true, upMark: 'Monte' });
  expect((await exportedLevel(page)).stairs![0].start[1]).toBeCloseTo(z0 + 1.8, 6);
  // Winders turning left at the top: the stairwell above takes the L.
  await inspector.locator('[name="stairShape"]').selectOption({ label: 'Quart tournant balancé' });
  await expect(inspector.locator('[name="stairSide"]')).toHaveValue('left');
  await expect(inspector.locator('[name="stairTurnAt"]')).toHaveValue('top');
  await expect(inspector.locator('[role=alert]')).toHaveText('');
  const turnedEvent = page.waitForEvent('download');
  await clickHeaderMenuAction(page, '#export-project');
  const turned = JSON.parse(await readFile((await (await turnedEvent).path())!, 'utf8'));
  expect(turned.levels[0].stairs[0].quarterTurn).toEqual({
    kind: 'winders',
    side: 'left',
    at: 'top',
  });
  expect(turned.levels[1].floorVoids[0]).toHaveLength(6);
  await inspector.locator('[name="stairShape"]').selectOption({ label: 'Droit' });
  await expect(inspector.locator('[name="stairSide"]')).toHaveCount(0);
  await page.locator('[data-floor-direction=up]').click();
  await expect(page.locator('#header-level')).toHaveText('Étage 1');
  const event = page.waitForEvent('download');
  await clickHeaderMenuAction(page, '#export-project');
  const exported = JSON.parse(await readFile((await (await event).path())!, 'utf8'));
  expect(exported.levels[1].floorVoids).toHaveLength(1);
  expect(exported.levels[1].floorVoids[0]).toHaveLength(4);
  expect(exported.levels[0].stairs[0]).toMatchObject({ steps: 15, width: 0.9 });
  expect(exported.levels[0].stairs[0].quarterTurn).toBeUndefined();
});

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const [width, height] of [
  [1280, 800],
  [1440, 900],
]) {
  test(`at ${width} × ${height}, the default framing keeps the house clear of the edit panels`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const [x0, z0] = await drawClearRoom(page);
    // « Murs » stays armed: its corner marks give the page positions of plan points.
    const beforeReset = await pagePoint(page, [x0, z0]);
    await page.locator('#tool-reset').click();
    await expect(async () => {
      const afterReset = await pagePoint(page, [x0, z0]);
      expect(
        Math.hypot(afterReset[0] - beforeReset[0], afterReset[1] - beforeReset[1]),
      ).toBeGreaterThan(2);
    }, 'reset updates the wall-draft coordinates in the framed viewport').toPass({
      timeout: 10_000,
    });
    // The level outline: the outer faces of the 20 cm walls around the 4 × 3 m room axes.
    const corners: Point[] = [];
    for (const corner of [
      [x0 - 0.1, z0 - 0.1],
      [x0 + 4.3, z0 + 3.3],
    ] as Point[])
      corners.push(await pagePoint(page, corner));
    const outline: Box = {
      x: corners[0][0],
      y: corners[0][1],
      width: corners[1][0] - corners[0][0],
      height: corners[1][1] - corners[0][1],
    };
    const flue = await pagePoint(page, [x0 + 1, z0 + 1]);
    await page.locator('#flue-tool').click();
    await expect(page.locator('#flue-tool')).toHaveAttribute('aria-pressed', 'true');
    // A click that reaches the Plan before it renders the armed tool is dropped: retry it. A repeat
    // on a flue already placed only selects it.
    await expect(async () => {
      await clickPlan(page, flue);
      await expect(page.locator('#flue-inspector')).toBeVisible({ timeout: 2_000 });
    }, 'the flue click places or selects a flue').toPass({ timeout: 20_000 });
    for (const selector of ['#plan-edit-bar', '#plan-hint', '#flue-inspector']) {
      const box = (await page.locator(selector).boundingBox())!;
      expect(overlaps(box, outline), `${selector} over the level outline`).toBe(false);
    }
    // The exterior bar takes over without moving the plan.
    await page.locator('#tool-site-edit').click();
    await expect(page.locator('#site-edit-bar')).toBeVisible();
    for (const selector of ['#site-edit-bar', '#plan-hint']) {
      const box = (await page.locator(selector).boundingBox())!;
      expect(overlaps(box, outline), `${selector} over the level outline`).toBe(false);
    }
  });
}

/** Every visible button of the bar is on screen, left of the tool column, with no scrolling. */
async function expectBarFits(page: Page, bar: string) {
  const layout = await page.evaluate((selector) => {
    const element = document.querySelector<HTMLElement>(selector)!;
    const column = document.querySelector('.floating-tools')!.getBoundingClientRect();
    return {
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      column: column.left,
      buttons: [...element.querySelectorAll('button')]
        .filter((button) => button.getClientRects().length)
        .map((button) => {
          const box = button.getBoundingClientRect();
          return { id: button.id || button.textContent, left: box.left, right: box.right };
        }),
    };
  }, bar);
  expect(layout.scrollWidth, `${bar} scrolls`).toBe(layout.clientWidth);
  for (const button of layout.buttons) {
    expect(button.left, `${button.id} on screen`).toBeGreaterThanOrEqual(0);
    expect(button.right, `${button.id} left of the tool column`).toBeLessThanOrEqual(layout.column);
  }
}

for (const width of [1280, 1440])
  for (const sidebar of [true, false])
    test(`at ${width} px, sidebar ${sidebar ? 'open' : 'closed'}, every edit-bar button fits`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 860 });
      await drawClearRoom(page);
      const menu = page.locator('#toggle-sidebar');
      if (((await menu.getAttribute('aria-expanded')) === 'true') !== sidebar) await menu.click();
      // « Murs » shows its options: the widest bar.
      await page.locator('#wall-tool').click();
      await expect(page.locator('#wall-options')).toBeVisible();
      await expectBarFits(page, '#plan-edit-bar');
      await page.locator('#place-door').click();
      await expectBarFits(page, '#plan-edit-bar');
      await page.locator('#select-tool').click();
      await expectBarFits(page, '#plan-edit-bar');
      const labels = page.locator('#plan-edit-bar #select-tool .plan-edit-label');
      if (width === 1440 && !sidebar) {
        await expect(labels).toBeVisible();
        await page.locator('#place-stair').click();
        const barBox = (await page.locator('#plan-edit-bar').boundingBox())!;
        const stairBox = (await page.locator('#place-stair').boundingBox())!;
        const optionsRow = page.locator('#plan-tool-options');
        await expect(optionsRow).toBeVisible();
        const rowBox = (await optionsRow.boundingBox())!;
        expect(rowBox.width).toBeLessThan(barBox.width * 0.6);
        expect(rowBox.x).toBeGreaterThanOrEqual(barBox.x - 1);
        expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(barBox.x + barBox.width + 1);
        const stairCenter = stairBox.x + stairBox.width / 2;
        const rowCenter = rowBox.x + rowBox.width / 2;
        expect(Math.abs(rowCenter - stairCenter)).toBeLessThanOrEqual(4);

        await page.locator('#wall-tool').click();
        const wallRowBox = (await optionsRow.boundingBox())!;
        expect(wallRowBox.x).toBeGreaterThanOrEqual(barBox.x - 1);
        expect(wallRowBox.x + wallRowBox.width).toBeLessThanOrEqual(barBox.x + barBox.width + 1);
        expect(wallRowBox.width).toBeLessThanOrEqual(barBox.width + 1);
      }
      await page.locator('#tool-site-edit').click();
      await page.locator('#site-plot').click();
      await expectBarFits(page, '#site-edit-bar');
    });

test('a double-click ends a chain of walls without closing it', async ({ page }) => {
  const [x0, z0] = await drawClearRoom(page);
  // Clear of the room's name, which sits in its middle.
  const onWall = await pagePoint(page, [x0 + 3.2, z0]);
  const end = await pagePoint(page, [x0 + 3.2, z0 + 0.8]);
  await clickPlan(page, onWall);
  await page.mouse.move(...end, { steps: 4 });
  await page.mouse.dblclick(...end);
  await expect(page.locator('#plan-hint')).toContainText('Murs ajoutés');
  const level = await exportedLevel(page);
  expect(level.walls).toHaveLength(5);
  expect(level.rooms).toHaveLength(1);
  expect(partition(level).end[1]).toBeCloseTo(z0 + 0.8, 6);
  // While a chain is under way, the hint says how to end it there.
  const [from, to] = [
    await pagePoint(page, [x0 + 1, z0]),
    await pagePoint(page, [x0 + 1, z0 + 0.8]),
  ];
  await clickPlan(page, from);
  await clickPlan(page, to);
  await expect(page.locator('#plan-hint')).toContainText('Terminer sans fermer');
});

test('a room boundary splits an open room without a wall, and its deletion joins it', async ({
  page,
}) => {
  const [x0, z0] = await drawClearRoom(page);
  await page.locator('#wall-boundary').click();
  await expect(page.locator('#wall-thickness')).toBeDisabled();
  // From the north wall to the south wall: no wall drawn, two rooms.
  await clickPlan(page, await pagePoint(page, [x0 + 1.5, z0]));
  await clickPlan(page, await pagePoint(page, [x0 + 1.5, z0 + 3.2]));
  await expect(page.locator('#plan-hint')).toContainText('Séparation ajoutée');
  const split = await exportedLevel(page);
  expect(split.walls).toHaveLength(4);
  // Clear widths 1.40 + 2.60 m: a boundary takes no room.
  expect(split.rooms.map((r) => area(r.polygon)).sort((a, b) => a - b)).toEqual([
    expect.closeTo(1.4 * 3, 6),
    expect.closeTo(2.6 * 3, 6),
  ]);

  const onBoundary = await pagePoint(page, [x0 + 1.5, z0 + 0.6]);
  await page.getByRole('button', { name: 'Sélection' }).click();
  await clickPlan(page, onBoundary);
  const inspector = page.locator('#plan-inspector');
  await expect(inspector.getByRole('heading')).toHaveText('Séparation de pièces');
  await page.keyboard.press('Delete');
  await expect(page.locator('#plan-hint')).toContainText('Séparation supprimée');
  expect((await exportedLevel(page)).rooms).toHaveLength(1);
});

test('a partition starts at a distance typed from the corner under the pointer', async ({
  page,
}) => {
  const [x0, z0] = await drawClearRoom(page);
  await page.mouse.move(...(await pagePoint(page, [x0, z0])), { steps: 4 });
  // A millimetre off the 5 cm grid: no click could place it.
  await page.keyboard.type('123.4');
  await expect(page.locator('#plan-hint')).toContainText('flèche');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('320');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#plan-hint')).toContainText('Murs ajoutés');
  const wall = partition(await exportedLevel(page));
  expect(wall.start[0]).toBeCloseTo(x0 + 1.234, 9);
  expect(wall.start[1]).toBeCloseTo(z0, 9);
  expect(wall.end[1]).toBeCloseTo(z0 + 3.2, 9);
});

test('a flight goes where typed from a corner, and its length sets the going', async ({ page }) => {
  const [x0, z0] = await drawClearRoom(page, ['800', '1000']);
  await page.locator('#level-panel').click();
  const inspector = page.locator('#plan-inspector');
  await inspector.getByRole('button', { name: 'Ajouter un étage au-dessus de la maison' }).click();
  await page.locator('[data-floor-direction=down]').click();
  await expect(page.locator('#header-level')).toHaveText('Rez-de-chaussée');
  await page.locator('#wall-tool').click();
  const corner = await pagePoint(page, [x0, z0]);
  await page.locator('#place-stair').click();
  await page.mouse.move(...corner, { steps: 4 });
  // Off the 5 cm grid on both axes: the foot is typed, never clicked.
  for (const [length, arrow] of [
    ['52.5', 'ArrowRight'],
    ['61.2', 'ArrowDown'],
  ]) {
    await page.keyboard.type(length);
    await page.keyboard.press(arrow);
  }
  await expect(page.locator('#plan-hint')).toContainText('Entrée');
  await page.keyboard.press('Enter');
  await expect(inspector.getByRole('heading')).toHaveText('Escalier');
  const steps = Number(await inspector.getByLabel('Marches').inputValue());
  await inspector.getByLabel('Longueur').fill(String(19 * steps));
  await inspector.getByLabel('Longueur').press('Tab');
  const [stair] = (await exportedLevel(page)).stairs!;
  expect(stair.start[0]).toBeCloseTo(x0 + 0.525, 9);
  expect(stair.start[1]).toBeCloseTo(z0 + 0.612, 9);
  expect(stair.end![0] - stair.start[0]).toBeCloseTo(0.19 * steps, 9);
});

test('a hatch opens the upper floor without a flight, sized in its panel, then goes', async ({
  page,
}) => {
  const [x0, z0] = await drawClearRoom(page, ['800', '1000']);
  await page.locator('#level-panel').click();
  const inspector = page.locator('#plan-inspector');
  await inspector.getByRole('button', { name: 'Ajouter un étage au-dessus de la maison' }).click();
  await expect(page.locator('#header-level')).toHaveText('Étage 1');
  await page.locator('#wall-tool').click();
  const corner = await pagePoint(page, [x0, z0]);
  await page.locator('#place-stair').click();
  await page.locator('[data-stair-shape="hatch"]').click();
  await page.mouse.move(...corner, { steps: 4 });
  for (const [length, arrow] of [
    ['200', 'ArrowRight'],
    ['300', 'ArrowDown'],
  ]) {
    await page.keyboard.type(length);
    await page.keyboard.press(arrow);
  }
  await page.keyboard.press('Enter');
  await expect(inspector.getByRole('heading')).toHaveText('Trémie');
  await inspector.getByLabel('Largeur').fill('180');
  await inspector.getByLabel('Largeur').press('Tab');
  await inspector.getByLabel('Profondeur').fill('90');
  await inspector.getByLabel('Profondeur').press('Tab');
  const exported = async () => {
    const event = page.waitForEvent('download');
    await clickHeaderMenuAction(page, '#export-project');
    const path = await (await event).path();
    return JSON.parse(await readFile(path!, 'utf8')).levels[1] as { floorVoids?: Point[][] };
  };
  const [hatch] = (await exported()).floorVoids!;
  expect(hatch[0][0]).toBeCloseTo(x0 + 2, 9);
  expect(hatch[0][1]).toBeCloseTo(z0 + 3, 9);
  expect(hatch[2][0] - hatch[0][0]).toBeCloseTo(1.8, 9);
  expect(hatch[2][1] - hatch[0][1]).toBeCloseTo(0.9, 9);

  await page.locator('#wall-tool').click();
  const inside = await pagePoint(page, [x0 + 2.9, z0 + 3.45]);
  await page.getByRole('button', { name: 'Sélection' }).click();
  await clickPlan(page, inside);
  await expect(inspector.getByRole('heading')).toHaveText('Trémie');
  await page.keyboard.press('Delete');
  await expect(page.locator('#plan-hint')).toContainText('Trémie supprimée');
  expect((await exported()).floorVoids ?? []).toHaveLength(0);
});

test('the click that captures the mouse on a tread stays on its floor', async ({ page }) => {
  const [x0, z0] = await drawClearRoom(page);
  await page.locator('#level-panel').click();
  const inspector = page.locator('#plan-inspector');
  await inspector.getByRole('button', { name: 'Ajouter un étage au-dessus de la maison' }).click();
  await inspector.getByLabel('Hauteur du sol').fill('270');
  await inspector.getByLabel('Hauteur du sol').press('Tab');
  await expect(inspector.getByLabel('Hauteur du sol')).toHaveValue('270');
  await page.locator('[data-floor-direction=down]').click();
  await expect(page.locator('#header-level')).toHaveText('Rez-de-chaussée');
  // A flight across the room, ahead of the visit's start, which faces +z.
  await page.locator('#wall-tool').click();
  const foot = await pagePoint(page, [x0 + 0.3, z0 + 2.4]);
  await page.locator('#place-stair').click();
  await clickPlan(page, foot);
  await expect(inspector.getByRole('heading')).toHaveText('Escalier');

  // Seated eyes: the level gaze meets the treads ahead.
  await page.locator('#tool-navigation').click();
  await page.locator('#eye-height').selectOption('1.15');
  await page.locator('#close-navigation').click();
  await page.getByRole('button', { name: 'Visite', exact: true }).click();
  // Wait for pointerlockchange, not only pointerLockElement: Babylon updates its own
  // isPointerLock flag on that event, which Chromium delivers on the next frame.
  await page.evaluate(() => {
    const host = window as unknown as { pointerLockDone?: Promise<void> };
    host.pointerLockDone = new Promise<void>((resolve) => {
      const onChange = () => {
        if (!document.pointerLockElement) return;
        document.removeEventListener('pointerlockchange', onChange);
        resolve();
      };
      document.addEventListener('pointerlockchange', onChange);
    });
  });
  await page.locator('#capture-mouse').click();
  await page.evaluate(
    () => (window as unknown as { pointerLockDone?: Promise<void> }).pointerLockDone,
  );
  await expect(page.locator('#stair-prompt')).toBeVisible();
  // Release the capture so the next press starts with a free mouse.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        if (!document.pointerLockElement) return resolve();
        const onChange = () => {
          if (document.pointerLockElement) return;
          document.removeEventListener('pointerlockchange', onChange);
          resolve();
        };
        document.addEventListener('pointerlockchange', onChange);
        document.exitPointerLock();
      }),
  );
  // The prompt follows the same forward ray as the click: the aim is on the flight as it lands.
  // Proven here rather than with E afterwards, as the new capture may turn the view on CI.
  await expect(page.locator('#stair-prompt')).toBeVisible();
  const box = (await page.locator('#scene').boundingBox())!;
  await clickPlan(page, [box.x + box.width * 0.3, box.y + box.height * 0.35]);
  await expect(page.locator('#header-level')).toHaveText('Rez-de-chaussée');
});
