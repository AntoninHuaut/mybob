import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { catalogueEntry, placeable } from '../../src/furniture/catalogueEntries';
import { createFurniture, paramsFor } from '../../src/furniture/model';
import { addLevelOnTop } from '../../src/model/levelEdit';
import { addWallChain, emptyHouse } from '../../src/model/wallDraft';
import type { Point2 } from '../../src/model/types';
import { fixSelects } from '../happyDomSelects';
import { bootApp } from './harness';

let house: Awaited<ReturnType<typeof bootApp>>;
before(async () => {
  fixSelects();
  house = await bootApp();
  await house.install({ ...house.demo(), id: 'keys', name: 'Clavier' });
  house.app.viewer.setMode('plan');
  house.$('#tool-plan-edit').click();
});

const pieces = () => house.furniture.committedFurniture();
const walls = () => house.app.viewer.level.walls.length;
const hint = () => house.$('#plan-hint').textContent!;
/** A full click of the Plan pointer, as the viewer reports it to the active tool. */
const click = (at: Point2) => {
  for (const type of ['move', 'down', 'up', 'tap'] as const)
    house.app.viewer.planPointer?.(type, at, {
      type: `pointer${type}`,
      button: 0,
      clientX: 0,
      clientY: 0,
      shiftKey: true,
    } as PointerEvent);
};

test('Delete removes the furniture just selected, not the wall selected before it', () => {
  const partition = house.app.viewer.level.walls.find((wall) => !wall.exterior)!;
  click([(partition.start[0] + partition.end[0]) / 2, (partition.start[1] + partition.end[1]) / 2]);
  assert.match(house.$('#plan-inspector').textContent!, /Supprimer/);
  const [before, count] = [walls(), pieces().length];
  house.furniture.selectFurniture('demo-chaise-1');
  house.press('Delete');
  assert.equal(walls(), before);
  assert.equal(pieces().length, count - 1);
});

test('Maj + clic gathers pieces, a plain choice or Échap lets them go', () => {
  const pane = house.$('#arrangement-panel .arrangement-panel');
  house.furniture.selectFurniture('demo-chaise-2');
  assert.equal(pane.hidden, true);
  house.furniture.selectFurniture('demo-canape', true);
  assert.equal(pane.hidden, false);
  assert.match(pane.textContent!, /meubles sélectionnés/);
  house.press('Escape');
  assert.equal(pane.hidden, true);
  house.furniture.selectFurniture('demo-chaise-2', true);
  assert.equal(pane.hidden, true, 'one piece is a plain selection');

  // A press on the row of alike pieces takes them all, the one already selected included.
  const row = () =>
    [...house.$('#furniture-panel').querySelectorAll<HTMLElement>('[data-furniture-group]')].find(
      (button) => /Chaise/.test(button.textContent!),
    )!;
  const chosen = () =>
    house.$('#furniture-panel').querySelectorAll('.furniture-item.selected').length;
  house.$('[data-furniture-action=choose]').click();
  row().click();
  assert.equal(chosen(), JSON.parse(row().dataset.groupIds!).length);
  house.press('Escape');
  assert.equal(chosen(), 0);
  assert.equal(house.$('[data-furniture-action=choose]').getAttribute('aria-pressed'), 'false');
});

test('a selected wall borrows the left panel, which « Revenir au départ » and Échap serve', async () => {
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  const panel = house.$('#plan-settings');
  const open = () => house.$('#toggle-sidebar').getAttribute('aria-expanded');
  const wasOpen = open();
  const partition = house.app.viewer.level.walls.find((wall) => !wall.exterior)!;
  click([(partition.start[0] + partition.end[0]) / 2, (partition.start[1] + partition.end[1]) / 2]);
  await settled();
  assert.equal(panel.hidden, false);
  assert.equal(open(), 'true');
  assert.equal(house.$('#plan-settings-title').textContent, 'Cloison');
  assert.equal(house.$('#plan-settings-footer').hidden, true);

  const thickness = house.$<HTMLInputElement>('#plan-inspector [name=thickness]');
  const change = (value: string) => {
    thickness.value = value;
    thickness.dispatchEvent(new Event('change', { bubbles: true }));
  };
  change('99999');
  assert.equal(thickness.closest('label')!.nextElementSibling!.getAttribute('role'), 'alert');
  change('12');
  await settled();
  const now = () => house.app.viewer.level.walls.find(({ id }) => id === partition.id)!.thickness;
  assert.equal(now(), 0.12);
  assert.equal(panel.hidden, false, 'the house reloads under the settings');
  house.$('#plan-settings-reset').click();
  await settled();
  assert.equal(now(), partition.thickness);
  assert.equal(house.$('#plan-settings-footer').hidden, true);

  // Escape in a field already applied closes, and takes nothing back.
  const again = house.$<HTMLInputElement>('#plan-inspector [name=thickness]');
  again.focus();
  again.value = '11';
  again.dispatchEvent(new Event('change', { bubbles: true }));
  await settled();
  assert.ok(again.isConnected, 'the form is not rebuilt');
  again.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await settled();
  assert.equal(now(), 0.11);
  assert.equal(panel.hidden, true);
  assert.equal(open(), wasOpen);
  for (let i = 0; i < 3; i++) house.press('z', { ctrlKey: true });
});

test('undo takes back the last edit, plan or furniture, while the plan bar is open', () => {
  const count = pieces().length;
  house.press('z', { ctrlKey: true });
  assert.equal(pieces().length, count + 1);
  house.press('y', { ctrlKey: true });
  assert.equal(pieces().length, count);
  house.press('z', { ctrlKey: true });
});

test('Delete on an interface button leaves the selected furniture alone', () => {
  const count = pieces().length;
  house.furniture.selectFurniture('demo-chaise-1');
  house.press('Delete', {}, house.$('#tool-plan-edit'));
  assert.equal(pieces().length, count);
});

test('keys go to the wall being drawn, not to the selected furniture', () => {
  house.furniture.selectFurniture('demo-chaise-1');
  const before = JSON.stringify(pieces());
  house.$('#wall-tool').click();
  for (const key of ['ArrowRight', 'Backspace', 'Delete']) house.press(key);
  assert.equal(JSON.stringify(pieces()), before);
});

test('R turns the stair to come, and the click places it that way', async () => {
  const empty = emptyHouse('Escalier');
  const square: Point2[] = [
    [0, 0],
    [12, 0],
    [12, 12],
    [0, 12],
  ];
  const ground = addWallChain(empty.levels[0], square, true, 0.2);
  const { project } = addLevelOnTop({ ...empty, id: 'stair', levels: [ground] });
  await house.install(project);
  house.app.viewer.setMode('plan');
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  const placed = (turns: number) => {
    house.$('#place-stair').click();
    house.app.viewer.planPointer?.('move', [6, 6], { shiftKey: true } as PointerEvent);
    for (let turn = 0; turn < turns; turn++) house.press('r');
    assert.equal(house.$('#place-stair').getAttribute('aria-pressed'), 'true', 'not « Toit »');
    assert.ok(house.$('#plan-stair-preview'));
    click([6, 6]);
    const [stair] = house.app.viewer.level.stairs!;
    house.press('z', { ctrlKey: true });
    return [Math.sign(stair.end![0] - 6), Math.sign(stair.end![1] - 6)];
  };
  assert.deepEqual(placed(0), [1, 0]);
  assert.deepEqual(placed(1), [0, 1]);
  assert.deepEqual(placed(3), [0, -1]);

  // A foot typed from the pointer is the one shown, so the one a click anywhere places.
  house.$('#place-stair').click();
  house.app.viewer.planPointer?.('move', [6, 6], { shiftKey: true } as PointerEvent);
  for (const key of ['1', '0', '0', 'ArrowRight']) house.press(key);
  const shown = house.$('#plan-stair-foot').getAttribute('cx');
  click([3, 3]);
  const [stair] = house.app.viewer.level.stairs!;
  assert.ok(shown);
  assert.notDeepEqual(stair.start, [3, 3]);
});

test('a refused drawing keeps its points', () => {
  house.$('#tool-site-edit').click();
  house.$('#site-plot').click();
  // This plot cuts through the house.
  const corners: Point2[] = [
    [-5, -5],
    [1, -5],
    [1, 5],
    [-5, 5],
  ];
  for (const corner of [...corners, corners[0]]) click(corner);
  assert.equal(house.$('#plan-hint').dataset.tone, 'error', hint());
  const site = JSON.stringify(house.app.current.site);
  // The last corner is still there to take back, then the outline can go on.
  house.press('Backspace');
  click([-5, 5]);
  click(corners[0]);
  assert.equal(house.$('#plan-hint').dataset.tone, 'error', hint());
  assert.equal(JSON.stringify(house.app.current.site), site);
});

test('Delete removes the furniture just selected, not the flue placed before it', async () => {
  await house.install({ ...house.demo(), id: 'flue', name: 'Conduit' });
  house.app.viewer.setMode('plan');
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  house.$('#flue-tool').click();
  const [x, z] = house.app.viewer.level.spawn.position;
  click([x, z]);
  const flues = () => house.app.current.flues?.length ?? 0;
  const [before, count] = [flues(), pieces().length];
  assert.ok(before, hint());
  house.furniture.selectFurniture('demo-chaise-1');
  house.press('Delete');
  assert.equal(flues(), before);
  assert.equal(pieces().length, count - 1);
});

test('undo takes back the last edit of the level shown, plan or furniture', async () => {
  await house.install({ ...house.demo(), id: 'order', name: 'Ordre' });
  house.app.viewer.setMode('plan');
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  const [ground, upper] = house.app.current.levels.map((level) => level.id);
  const removeFirst = () => {
    house.furniture.selectFurniture(pieces().find((item) => !item.locked)!.id);
    house.press('Delete');
  };
  removeFirst();
  const count = pieces().length;
  const plan = house.library.findProject('order')!;
  const renamed = plan.levels.map((level, i) => (i ? level : { ...level, name: 'Bas' }));
  house.planHistory.applyPlanEdit(plan, { ...plan, levels: renamed });
  house.view.loadLevel(upper);
  removeFirst();
  house.view.loadLevel(ground);
  house.press('z', { ctrlKey: true });
  assert.notEqual(house.app.viewer.level.name, 'Bas');
  assert.equal(pieces().length, count);
  house.press('z', { ctrlKey: true });
  assert.equal(pieces().length, count + 1);
});

test('L hangs ceiling lights until Échap, Sélection picks one and Delete removes it', async () => {
  await house.install({ ...house.demo(), id: 'light', name: 'Luminaire' });
  house.app.viewer.setMode('plan');
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  const lights = () => house.app.viewer.level.lights;
  const before = lights().length;
  const room = house.app.viewer.level.rooms.find(({ kind }) => kind !== 'unused')!;
  const at: Point2 = [room.label[0] + 0.7, room.label[1]];
  house.press('l');
  assert.equal(
    house.$('[data-catalogue-entry=ceiling-light]').getAttribute('aria-pressed'),
    'true',
    'from the catalogue',
  );
  click(at);
  assert.equal(lights().length, before + 1);
  click(at);
  assert.equal(lights().length, before + 1, 'a double click hangs one light');
  assert.ok(!house.$('#light-draft').hasAttribute('hidden'));
  assert.ok(!house.$('#placing-bar').hidden, 'another one waits');
  house.press('Escape');
  assert.ok(house.$('#placing-bar').hidden);
  assert.ok(house.$('#light-inspector').hidden);
  click(at);
  assert.ok(!house.$('#light-inspector').hidden);
  const [wall] = house.app.viewer.level.walls;
  click([wall.start[0] * 0.9 + wall.end[0] * 0.1, wall.start[1] * 0.9 + wall.end[1] * 0.1]);
  assert.ok(house.$('#light-inspector').hidden);
  assert.ok(!house.$('#plan-inspector').hidden, 'one click selects the wall instead');
  click(at);
  house.press('Delete');
  assert.equal(lights().length, before);
  house.press('z', { ctrlKey: true });
  assert.equal(lights().length, before + 1);
});

test('a dimension of the selection is typed in place: Entrée applies, Échap and a refusal do not', async () => {
  const empty = emptyHouse('Cotes');
  const square: Point2[] = [
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 4],
  ];
  const ground = addWallChain(empty.levels[0], square, true, 0.2);
  ground.walls[0].openings = [
    { id: 'fenetre', kind: 'window', offset: 1, width: 1.2, height: 1.2, sill: 0.9 },
  ];
  await house.install({ ...empty, id: 'cotes', levels: [ground] });
  house.app.viewer.setMode('plan');
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  const form = house.$<HTMLFormElement>('#plan-dimension-form');
  const field = form.querySelector('input')!;
  const type = (part: string, value: string) => {
    const label = document.querySelector(`#plan-selection [data-dimension=${part}] text`)!;
    label.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    assert.ok(!form.hidden, part);
    field.value = value;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  };
  const opening = () => house.app.viewer.level.walls[0].openings![0];

  house.press('v');
  click([1.6, 0]);
  type('before', '250');
  assert.ok(form.hidden);
  assert.equal(opening().offset, 2.5);
  type('width', '100');
  assert.deepEqual([opening().offset, opening().width], [2.5, 1]);
  type('after', '100');
  assert.ok(Math.abs(opening().offset - 4) < 1e-9);

  type('after', '900');
  assert.equal(house.$('#plan-hint').dataset.tone, 'error', hint());
  assert.ok(!form.hidden, 'the refused value stays to be corrected');
  house.press('Escape', {}, field);
  assert.ok(form.hidden);
  assert.match(house.$('#plan-inspector').textContent!, /Fenêtre/, 'still selected');
  assert.ok(Math.abs(opening().offset - 4) < 1e-9);

  click([3, 4]);
  type('length', '700');
  const lengths = house.app.viewer.level.walls.map((w) =>
    Math.round(Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]) * 100),
  );
  assert.ok(lengths.includes(700), String(lengths));
});

test('a new piece goes where the house is clicked, in Vue 3D or Plan, turned by R', async () => {
  const { startPlacing, placingFurniture } = await import('../../src/app/furniturePlacing');
  const empty = emptyHouse('Pose');
  const square: Point2[] = [
    [0, 0],
    [6, 0],
    [6, 6],
    [0, 6],
  ];
  const ground = addWallChain(empty.levels[0], square, true, 0.2);
  await house.install({ ...empty, id: 'pose', levels: [ground] });
  house.app.viewer.setMode('overview');
  const chair = () => placeable(catalogueEntry('chair'));
  const table = createFurniture({ kind: 'table', width: 1.6, depth: 0.8 });
  startPlacing({ entry: 'table', name: 'Table', item: table });
  assert.equal(house.app.viewer.mode, 'overview', 'placed from the view in use');
  assert.ok(house.app.viewer.pointerIn3d);
  assert.ok(!house.$('#placing-bar').hidden);

  click([20, 20]);
  assert.equal(pieces().length, 0);
  assert.ok(house.$('#placing-status').hasAttribute('data-refused'), 'refused outside the house');
  assert.ok(placingFurniture(), 'still waiting');

  house.press('r');
  click([3, 2.5]);
  assert.ok(!placingFurniture());
  assert.ok(house.$('#placing-bar').hidden);
  assert.deepEqual(pieces()[0].position, [3, 2.5]);
  assert.ok(Math.abs(Math.abs(pieces()[0].rotation) - Math.PI / 2) < 1e-9);

  // A tool left armed gives way, whether the piece is chosen in Plan or in 3D.
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  for (const view of ['plan', 'overview'] as const)
    for (const key of ['m', 'p', 'e', 'c', 'l', 'r', 'i']) {
      house.app.viewer.setMode('plan');
      house.press(key);
      house.app.viewer.setMode(view);
      startPlacing(chair());
      assert.ok(placingFurniture(), `${key} from ${view}`);
      house.press('Escape');
    }

  startPlacing(chair());
  house.press('Escape');
  assert.ok(!placingFurniture());

  startPlacing(chair());
  house.$('#tool-measure').click();
  assert.ok(!placingFurniture(), 'another tool takes the plan');
  assert.ok(!house.app.viewer.planPointer?.('tap', [1, 1], { button: 0 } as PointerEvent));
  house.$('#tool-measure').click();
  assert.equal(pieces().length, 1);
  assert.ok(!house.app.viewer.pointerIn3d);

  // Changing between the two views keeps the piece; a visit has no floor to click.
  startPlacing(chair());
  for (const view of ['overview', 'plan'] as const) house.app.viewer.setMode(view);
  assert.ok(placingFurniture());
  house.$('#placing-here').click();
  assert.equal(pieces().length, 2, 'placed without a pointer');
  startPlacing(chair());
  house.press('Delete');
  assert.equal(pieces().length, 2, 'the piece placed before is left alone');
  house.app.viewer.setMode('walk');
  startPlacing(chair());
  assert.equal(house.app.viewer.mode, 'plan');
  assert.ok(placingFurniture());
  house.press('Escape');
});

test('sockets stay on the pointer and turn to face the room', async () => {
  await house.install({ ...house.demo(), id: 'plates', name: 'Prises' });
  house.app.viewer.setMode('overview');
  const { startPlacing, placingFurniture } = await import('../../src/app/furniturePlacing');
  const count = pieces().length;
  startPlacing(placeable(catalogueEntry('socket')));
  const { rooms } = house.app.viewer.level;
  for (const { label } of rooms.slice(0, 2)) {
    // Each click elsewhere on screen: the same spot would be a double click.
    house.app.viewer.planPointer?.('tap', label, {
      button: 0,
      clientX: label[0] * 100,
      clientY: label[1] * 100,
    } as PointerEvent);
  }
  assert.equal(pieces().length, count + 2);
  assert.equal(new Set(pieces().map(({ id }) => id)).size, pieces().length);
  assert.ok(placingFurniture(), 'ready for the next one');
  house.press('Escape');
});

test('a ceiling light hung in Vue 3D keeps the view, and Ctrl Z takes it back there', async () => {
  await house.install({ ...house.demo(), id: 'light-3d', name: 'Plafonnier' });
  house.app.viewer.setMode('overview');
  const lights = () => house.app.viewer.level.lights.length;
  const [before, room] = [lights(), house.app.viewer.level.rooms[0]];
  house.furniture.addCeilingLight();
  click([room.label[0] + 0.7, room.label[1]]);
  assert.equal(lights(), before + 1);
  assert.equal(house.app.viewer.mode, 'overview');
  const here = house.$('#placing-here');
  const after = () => (here.click(), lights());
  assert.equal(after(), after(), 'never two at the same point');
  while (lights() > before + 1) house.press('z', { ctrlKey: true });
  house.press('Escape');
  house.press('z', { ctrlKey: true });
  assert.equal(lights(), before);
  assert.equal(house.app.viewer.mode, 'overview');
});

test('a switch is linked by clicking a lamp in the house, and unlinked the same way', async () => {
  const demo = house.demo();
  await house.install({ ...demo, id: 'links', name: 'Liens' });
  house.app.viewer.setMode('overview');
  const { startPlacing } = await import('../../src/app/furniturePlacing');
  const { viewer } = house.app;
  startPlacing(placeable(catalogueEntry('switch')));
  house.$('#placing-here').click();
  house.press('Escape');
  const plate = () => pieces().find(({ name }) => name === 'Interrupteur')!;
  assert.ok(plate());
  house.furniture.openFurnitureEditor(plate().id);
  house.$('[data-plate-link]').click();
  assert.ok(!house.$('#linking-bar').hidden);
  const lamp = viewer.level.lights[0];
  const { ceilingHeightAt } = await import('../../src/model/ceiling');
  const { x, y } = viewer.projector()(lamp.position, ceilingHeightAt(viewer.level, lamp.position));
  const { left, top } = viewer.canvas.getBoundingClientRect();
  const tap = (dx = 0) =>
    viewer.planPointer?.('tap', [0, 0], {
      button: 0,
      clientX: left + x + dx,
      clientY: top + y,
    } as PointerEvent);
  tap(5);
  assert.deepEqual(paramsFor(plate(), 'wall-plate')!.targets, [[lamp.id]]);
  assert.equal(house.$('#linking-overlay').dataset.linked, '1');
  tap();
  assert.equal(paramsFor(plate(), 'wall-plate')!.targets, undefined);
  house.press('Escape');
  assert.ok(house.$('#linking-bar').hidden);
  assert.ok(!viewer.pointerIn3d);
});
