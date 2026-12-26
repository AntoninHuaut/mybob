import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { catalogueEntry, placeable } from '../../src/furniture/catalogueEntries';
import { createFurniture, paramsFor } from '../../src/furniture/model';
import { addWallChain, emptyHouse } from '../../src/model/wallDraft';
import type { Point2 } from '../../src/model/types';
import { fixSelects } from '../happyDomSelects';
import { bootApp } from './harness';

let house: Awaited<ReturnType<typeof bootApp>>;
let siteButtonAtStart: boolean;
before(async () => {
  fixSelects();
  house = await bootApp();
  siteButtonAtStart = !house.$('#tool-site-edit').hidden;
  await house.install({ ...house.demo(), id: 'placing', name: 'Pose' });
  house.app.viewer.setMode('plan');
  house.$('#tool-plan-edit').click();
});

const pieces = () => house.furniture.committedFurniture();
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

test('« Modifier l’extérieur » is offered as soon as the application starts', () => {
  assert.ok(siteButtonAtStart);
});

test('« Verrouiller les meubles » is offered in the open Vue 3D and lets go of the selection', () => {
  const { viewer } = house.app;
  const button = house.$('#tool-lock');
  assert.ok(button.hidden, 'hidden in Plan');
  viewer.setMode('overview');
  assert.ok(!button.hidden);
  house.furniture.selectFurniture(pieces()[0].id);
  button.click();
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.equal(house.furniture.clearSelectedFurniture(), false, 'nothing left selected');
  viewer.setExteriorView(true);
  assert.ok(button.hidden, 'hidden when the house is closed');
  viewer.setExteriorView(false);
  assert.equal(button.getAttribute('aria-pressed'), 'true', 'kept from one view to the next');
  button.click();
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  viewer.setMode('plan');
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

test('starting any tool that takes the next click ends the one before', async () => {
  const { planTools } = await import('../../src/app/planTools');
  const { startPlacing } = await import('../../src/app/furniturePlacing');
  const { viewer } = house.app;
  viewer.setMode('plan');
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  const bar = () => planTools.current();
  const start: Record<string, () => void> = {
    measure: () => house.$('#tool-measure').click(),
    'go-to': () => house.$('#go-to').click(),
    passage: () => house.$('#tool-passage').click(),
    placing: () => startPlacing(placeable(catalogueEntry('chair'))),
    wall: () => house.$('#wall-tool').click(),
  };
  const held = () => {
    const names = ['measure', 'go-to', 'passage', 'placing'].filter((n) => planTools.isActive(n));
    return names.length ? names : [bar()];
  };
  for (const before of Object.keys(start))
    for (const next of Object.keys(start)) {
      if (before === next) continue;
      start[before]();
      start[next]();
      assert.deepEqual(held(), [next], `${before} then ${next}`);
      for (const [button, name] of [
        ['#tool-measure', 'measure'],
        ['#go-to', 'go-to'],
        ['#tool-passage', 'passage'],
      ])
        assert.equal(house.$(button).classList.contains('active'), next === name, button);
      house.$('#select-tool').click();
      assert.deepEqual(held(), ['select']);
    }
  // The bar's tool waits behind a measure, and « Aller à » gets its click with the bar open.
  for (const waiting of ['measure', 'go-to', 'passage']) {
    start.wall();
    start[waiting]();
    assert.ok(house.$('#plan-hint').hidden, `${waiting}: one instruction at a time`);
    house.press('Escape');
    assert.deepEqual(held(), ['wall'], waiting);
    assert.ok(!house.$('#plan-hint').hidden);
  }
  house.$('#select-tool').click();
  start['go-to']();
  assert.ok(!viewer.planPointer?.('tap', [1, 1], { button: 0 } as PointerEvent));
  house.press('Escape');
  assert.deepEqual(held(), ['select']);
  house.$('#tool-plan-edit').click();
});

test('walls begun in Plan survive a piece placed in Vue 3D', async () => {
  const { startPlacing } = await import('../../src/app/furniturePlacing');
  const { wallHint } = await import('../../src/app/wallDrawing');
  await house.install({ ...emptyHouse('Brouillon'), id: 'draft' });
  house.app.viewer.setMode('plan');
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
  house.$('#wall-tool').click();
  click([1, 1]);
  const begun = wallHint().text;
  house.app.viewer.setMode('overview');
  startPlacing(placeable(catalogueEntry('chair')));
  house.press('Escape');
  house.app.viewer.setMode('plan');
  assert.equal(wallHint().text, begun);
  house.press('Escape');
  assert.notEqual(wallHint().text, begun);
  house.$('#select-tool').click();
});

test('« Modifier l’extérieur » opens on « Terrain » from « Modifier le plan »', () => {
  assert.ok(!house.app.current.site && !house.$('#plan-edit-bar').hidden);
  house.$('#tool-site-edit').click();
  assert.equal(house.$('#site-plot').getAttribute('aria-pressed'), 'true');
  house.$('#tool-site-edit').click();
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
  house.furniture.openCatalogue('ceiling-light');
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

  // Starting linking while an exterior drawing tool is armed disarms it instead of cancelling.
  viewer.setMode('plan');
  house.$('#tool-site-edit').click();
  house.$('#site-surface').click();
  house.furniture.openFurnitureEditor(plate().id);
  house.$('[data-plate-link]').click();
  assert.ok(!house.$('#linking-bar').hidden);
  assert.ok(house.$('#plan-hint').hidden, 'one instruction at a time');
  house.press('Escape');
  assert.ok(house.$('#linking-bar').hidden);
});
