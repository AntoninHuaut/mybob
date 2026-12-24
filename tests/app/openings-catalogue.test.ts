import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import type { Point2 } from '../../src/model/types';
import { addLevelOnTop } from '../../src/model/levelEdit';
import { addWallChain, emptyHouse } from '../../src/model/wallDraft';
import { fixSelects } from '../happyDomSelects';
import { bootApp } from './harness';

let house: Awaited<ReturnType<typeof bootApp>>;
before(async () => {
  fixSelects();
  house = await bootApp();
  await install('openings');
});

const settled = () => new Promise((resolve) => setTimeout(resolve));
const card = (entry: string) => house.$<HTMLButtonElement>(`[data-catalogue-entry=${entry}]`);
const armed = () =>
  [...document.querySelectorAll<HTMLElement>('[data-catalogue-entry][aria-pressed=true]')].map(
    ({ dataset }) => dataset.catalogueEntry,
  );
const catalogueOpen = () => !house.$('.furniture-catalogue').hidden;
const openings = () => house.app.viewer.level.walls.flatMap((wall) => wall.openings ?? []);
const click = (at: Point2) => {
  for (const type of ['move', 'down', 'up', 'tap'] as const)
    house.app.viewer.planPointer?.(type, at, {
      type: `pointer${type}`,
      button: 0,
      clientX: at[0] * 100,
      clientY: at[1] * 100,
      shiftKey: true,
    } as PointerEvent);
};

/** A 12 m square with a storey above, its plan being edited. */
async function install(id: string) {
  const empty = emptyHouse('Ouvertures');
  const square: Point2[] = [
    [0, 0],
    [12, 0],
    [12, 12],
    [0, 12],
  ];
  const ground = addWallChain(empty.levels[0], square, true, 0.2);
  const { project } = addLevelOnTop({ ...empty, id, levels: [ground] });
  await house.install(project);
  house.app.viewer.setMode('plan');
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
}

test('P, F and E open the catalogue on their family, ready to place', () => {
  for (const [key, entry, family] of [
    ['p', 'opening-door', 'Portes et fenêtres'],
    ['f', 'opening-window', 'Portes et fenêtres'],
    ['e', 'stair-straight', 'Escaliers'],
  ]) {
    house.press(key);
    assert.ok(catalogueOpen(), key);
    assert.deepEqual(armed(), [entry]);
    assert.equal(
      house.$(`[data-catalogue-family="${family}"]`).getAttribute('aria-pressed'),
      'true',
    );
    assert.equal(house.$('#plan-add').getAttribute('aria-pressed'), 'true');
  }
  house.press('Escape');
  assert.deepEqual(armed(), []);
  assert.ok(catalogueOpen());
});

test('doors go on several walls with the catalogue open, then Échap shows the last one', async () => {
  house.press('p');
  card('opening-double-door').click();
  assert.match(house.$('#plan-hint').textContent!, /la porte double/);
  click([3, 0]);
  click([0, 5]);
  await settled();
  assert.deepEqual(
    openings().map(({ leaves }) => leaves),
    [2, 2],
  );
  assert.ok(catalogueOpen());
  assert.ok(house.$('#plan-settings').hidden);
  house.press('Escape');
  await settled();
  assert.ok(!house.$('#plan-settings').hidden);
  assert.match(house.$('#plan-settings-title').textContent!, /Porte double/);
  assert.ok(!catalogueOpen());

  house.press('p');
  await settled();
  assert.ok(house.$('#plan-settings').hidden);
  assert.deepEqual(armed(), ['opening-double-door'], 'the type last chosen');
});

test('a piece of furniture and an opening take the pointer from each other', async () => {
  const { placingEntry } = await import('../../src/app/furniturePlacing');
  card('chair').click();
  await settled();
  assert.equal(placingEntry(), 'chair');
  assert.deepEqual(armed(), ['chair']);
  assert.ok(catalogueOpen(), 'the door placed before does not show its settings');
  card('opening-window').click();
  assert.equal(placingEntry(), undefined);
  assert.deepEqual(armed(), ['opening-window']);
  card('opening-window').click();
  assert.deepEqual(armed(), [], 'a second press puts it down');
});

test('a stair is placed once, then its settings replace the catalogue', async () => {
  house.press('e');
  card('stair-hatch').click();
  card('stair-quarter').click();
  click([6, 6]);
  await settled();
  assert.equal(house.app.viewer.level.stairs?.length, 1);
  assert.equal(house.$('#plan-settings-title').textContent, 'Escalier');
  assert.ok(!catalogueOpen());
  assert.deepEqual(armed(), []);
});

test('« Ajouter », Suppr after an undo, and leaving with a door just placed', async () => {
  await install('leaving');
  const placeDoor = () => {
    house.press('p');
    click([3, 0]);
  };
  placeDoor();
  house.$('#plan-add').focus();
  house.$('#plan-add').click();
  await settled();
  assert.ok(catalogueOpen(), 'the door just placed does not take the panel');
  assert.deepEqual(armed(), []);
  house.$('[data-catalogue-close]').click();
  assert.equal(document.activeElement?.id, 'plan-add');

  const placed = openings().length;
  house.press('p');
  click([8, 0]);
  house.press('z', { ctrlKey: true });
  house.press('Delete');
  house.press('y', { ctrlKey: true });
  assert.equal(openings().length, placed + 1, 'nothing to delete: the redo is still there');

  house.press('p');
  click([0, 8]);
  house.$('#collapse-sidebar').click();
  await settled();
  assert.ok(house.$('#plan-settings').hidden, 'folded for good');

  for (const view of ['walk', 'overview'] as const) {
    house.press('p');
    house.app.viewer.setMode(view);
    if (catalogueOpen()) house.$('[data-catalogue-close]').click();
    house.app.viewer.setMode('plan');
    assert.deepEqual(armed(), [], view);
    const count = openings().length;
    click([12, 4]);
    assert.equal(openings().length, count, view);
    house.press('Escape');
  }
});

test('« Sélection » puts down what waits on the pointer', async () => {
  const { placingEntry } = await import('../../src/app/furniturePlacing');
  house.press('l');
  assert.ok(house.$('#plan-hint').hidden, 'one instruction at a time');
  house.$('#select-tool').click();
  assert.equal(placingEntry(), undefined);
  assert.ok(!house.$('#plan-hint').hidden);
});

test('from Vue 3D, a door opens the plan to be placed', async () => {
  house.$('#tool-plan-edit').click();
  house.app.viewer.setMode('overview');
  house.furniture.openCatalogue();
  const count = openings().length;
  card('opening-door').click();
  assert.equal(house.app.viewer.mode, 'plan');
  assert.ok(!house.$('#plan-edit-bar').hidden);
  assert.deepEqual(armed(), ['opening-door']);
  click([12, 9]);
  assert.equal(openings().length, count + 1);
  house.$('[data-catalogue-close]').click();
  assert.deepEqual(armed(), []);
  assert.equal(house.$('#select-tool').getAttribute('aria-pressed'), 'true');
});

test('a ceiling light is listed with its room, and opens in the plan from Vue 3D', async () => {
  await house.install({ ...house.demo(), id: 'lights', name: 'Plafonniers' });
  house.app.viewer.setMode('overview');
  const { lights } = house.app.viewer.level;
  const listed = [...document.querySelectorAll<HTMLElement>('.furniture-room [data-light-edit]')];
  assert.deepEqual(
    listed.map(({ dataset }) => dataset.lightEdit).sort(),
    lights.map(({ id }) => id).sort(),
  );
  listed[0].click();
  await settled();
  assert.equal(house.app.viewer.mode, 'plan');
  assert.equal(house.$('#plan-settings-title').textContent, 'Plafonnier');
  house.press('Delete');
  assert.equal(house.app.viewer.level.lights.length, lights.length - 1);
  assert.equal(document.querySelectorAll('[data-light-edit]').length, lights.length - 1);
});

test('dragging a ceiling light holds the camera until the release', async (t) => {
  await house.install({ ...house.demo(), id: 'light-drag', name: 'Plafonniers' });
  const { viewer } = house.app;
  const [light] = viewer.level.lights;
  document.querySelector<HTMLElement>(`[data-light-edit="${light.id}"]`)!.click();
  await settled();
  let held = 0;
  t.mock.method(viewer, 'beginGesture', () => {
    held++;
    return () => held--;
  });
  const [x, z] = light.position;
  const send = (type: 'down' | 'move' | 'up', at: Point2) =>
    viewer.planPointer!(type, at, {
      button: 0,
      clientX: at[0] * 100,
      clientY: at[1] * 100,
      shiftKey: true,
    } as PointerEvent);
  send('down', [x, z]);
  send('move', [x + 0.3, z]);
  assert.equal(held, 1);
  send('up', [x + 0.3, z]);
  assert.equal(held, 0);
  const moved = viewer.level.lights.find(({ id }) => id === light.id)!;
  assert.ok(Math.abs(moved.position[0] - x - 0.3) < 1e-3);
});

test('without a wall, a door is refused and the catalogue stays usable', async () => {
  const empty = emptyHouse('Vide');
  await house.install({ ...empty, id: 'vide' });
  house.app.viewer.setMode('plan');
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  house.press('p');
  assert.deepEqual(armed(), []);
  house.$('#plan-add').click();
  assert.ok(catalogueOpen());
  card('opening-door').click();
  assert.deepEqual(armed(), []);
  assert.match(house.$('#toast').textContent!, /murs/);
});

test('the bar releases Niveau on Escape and Ajouter when Calque takes the pointer', async () => {
  await install('bar-state');
  const pressed = (id: string) => house.$(id).getAttribute('aria-pressed');
  house.$('#level-panel').click();
  assert.equal(pressed('#level-panel'), 'true');
  house.press('Escape');
  assert.equal(pressed('#level-panel'), 'false');
  house.press('l');
  assert.equal(pressed('#plan-add'), 'true');
  house.$('#trace-tool').click();
  assert.equal(pressed('#trace-tool'), 'true');
  assert.equal(pressed('#plan-add'), 'false');
});
