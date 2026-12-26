import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { deleteLevel } from '../../src/model/levelEdit';
import {
  validateFurnishing,
  LayoutSession,
  furnishingStorageKey,
} from '../../src/furniture/layouts';
import { FurnitureLayer } from '../../src/furniture/layer';
import type { HouseProject, Level } from '../../src/model/types';
import { HouseViewer } from '../../src/scene/viewer';
import { bootApp } from './harness';

let house: Awaited<ReturnType<typeof bootApp>>;
before(async () => {
  house = await bootApp();
});

const GROUND = 'studio-rdc';
const UPPER = 'studio-etage';
const open = (id: string) => house.install({ ...house.demo(), id, name: id });
const edited = () => house.store.findProject(house.app.current.id)!;
const pieces = (id: string, level: string) =>
  house.app.layoutSession.load(id, level).map((item) => item.id);
const deleteUpper = () =>
  house.planHistory.applyPlanEdit(edited(), deleteLevel(edited(), UPPER), GROUND);
const stepPlan = (direction: 'undo' | 'redo') =>
  house.planHistory.restorePlanEdit(edited(), direction);

test('a stored arrangement still naming a deleted level opens without it', async () => {
  await open('deleted-level');
  assert.ok(pieces('deleted-level', GROUND).length);
  const kept = pieces('deleted-level', GROUND);
  // Written by a version that left the deleted level in the book.
  const book = localStorage.getItem(furnishingStorageKey('deleted-level'))!;
  assert.ok(JSON.parse(book).levels[UPPER].length);
  const reloaded = new LayoutSession();
  reloaded.register('deleted-level', [GROUND]);
  assert.deepEqual(
    reloaded.load('deleted-level', GROUND).map((item) => item.id),
    kept,
  );
  assert.throws(
    () => validateFurnishing(JSON.parse(book), [GROUND]),
    /niveau absent du projet/,
    'an import stays strict',
  );
});

test('undoing a level deletion gives back its furniture and its paint', async () => {
  await open('undo-level');
  const upstairs = pieces('undo-level', UPPER);
  assert.ok(upstairs.length);
  const room = house.demo().levels[1].rooms[0].id;
  const paint = { [UPPER]: { [room]: '#123456' } };
  localStorage.setItem('maison-atelier:paint:undo-level', JSON.stringify(paint));
  deleteUpper();
  assert.equal(house.app.current.levels.length, 1);
  const { layoutSession } = house.app;
  layoutSession.save('undo-level', GROUND, layoutSession.load('undo-level', GROUND).slice(1));
  stepPlan('undo');
  assert.deepEqual(pieces('undo-level', UPPER), upstairs);
  assert.deepEqual(JSON.parse(localStorage.getItem('maison-atelier:paint:undo-level')!), paint);
  assert.equal(house.app.current.levels[1].rooms[0].wallColor, '#123456');
  stepPlan('redo');
  assert.equal(house.app.current.levels.length, 1);
  stepPlan('undo');
  assert.deepEqual(pieces('undo-level', UPPER), upstairs);
});

test('a plan edit whose furniture cannot be saved is refused whole, and so is its undo', async () => {
  await open('refused-level');
  const furnishing = furnishingStorageKey('refused-level');
  const room = house.demo().levels[1].rooms[0].id;
  localStorage.setItem(
    'maison-atelier:paint:refused-level',
    JSON.stringify({ [UPPER]: { [room]: '#123456' } }),
  );
  const stored = () => ({ ...localStorage });
  const refused = (act: () => void) => {
    const before = stored();
    const shown = { project: house.app.current, history: house.planHistory.planHistory(edited()) };
    const upstairs = pieces('refused-level', UPPER);
    const real = localStorage;
    const failing = new Proxy(real, {
      get: (target, name) => {
        if (name === 'setItem')
          return (key: string, value: string) => {
            if (key === furnishing) throw new Error('Quota');
            target.setItem(key, value);
          };
        const value = Reflect.get(target, name, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: failing });
    try {
      assert.throws(act, /rien n’a été changé/);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: real });
    }
    assert.deepEqual(stored(), before);
    assert.equal(house.app.current, shown.project);
    assert.deepEqual(house.planHistory.planHistory(edited()), shown.history);
    assert.deepEqual(pieces('refused-level', UPPER), upstairs);
    assert.equal(house.app.layoutSession.hasUnsaved, false);
  };
  refused(deleteUpper);
  deleteUpper();
  refused(() => stepPlan('undo'));
  stepPlan('undo');
  assert.equal(house.app.current.levels.length, 2);
});

test('a plan edit that cannot be displayed gives back the storage and the level shown', async () => {
  await open('undisplayed');
  house.view.loadProject('undisplayed', UPPER);
  const { viewer } = house.app;
  const before = { ...localStorage };
  const upstairs = pieces('undisplayed', UPPER);
  let failed = false;
  viewer.load = (...args) => {
    if (failed) return HouseViewer.prototype.load.apply(viewer, args);
    failed = true;
    throw new Error('Affichage impossible');
  };
  try {
    assert.throws(deleteUpper, /Affichage impossible/);
  } finally {
    Reflect.deleteProperty(viewer, 'load');
  }
  assert.deepEqual({ ...localStorage }, before);
  assert.equal(viewer.level.id, UPPER);
  assert.deepEqual(pieces('undisplayed', UPPER), upstairs);
  // The project list is known as stored: the next edit is not taken for another tab's.
  deleteUpper();
  assert.equal(house.app.current.levels.length, 1);
});

test('an import that cannot be displayed gives back the house it replaced', async () => {
  await open('unshown');
  deleteUpper();
  localStorage.setItem('maison-atelier:solar:unshown', 'null');
  const { viewer } = house.app;
  const before = { ...localStorage };
  let failed = false;
  viewer.load = (...args) => {
    if (failed) return HouseViewer.prototype.load.apply(viewer, args);
    failed = true;
    throw new Error('Affichage impossible');
  };
  try {
    await assert.rejects(open('unshown'), /Affichage impossible/);
  } finally {
    Reflect.deleteProperty(viewer, 'load');
  }
  assert.deepEqual({ ...localStorage }, before);
  assert.equal(house.app.current.levels.length, 1);
  assert.equal(edited().levels.length, 1);
});

test('choosing another level keeps the scene and mounts that level’s furniture', async () => {
  await open('level-choice');
  house.view.loadProject('level-choice', GROUND);
  const { viewer } = house.app;
  const { scene } = viewer;
  const drawn = (id: string) =>
    scene.meshes.some((mesh) => mesh.name.startsWith(`furniture:${id}`) && mesh.isEnabled());
  await house.view.loadLevel(UPPER);
  assert.equal(viewer.scene, scene);
  assert.equal(house.$('#header-level').textContent, viewer.level.name);
  assert.ok(pieces('level-choice', UPPER).every(drawn));
  assert.ok(!pieces('level-choice', GROUND).some(drawn));
  await house.view.loadLevel(GROUND);
  assert.ok(pieces('level-choice', GROUND).every(drawn));
  assert.ok(!pieces('level-choice', UPPER).some(drawn));
});

test('undoing a move to another level takes the piece back, and redoing gives it again', async () => {
  await open('moved');
  house.view.loadProject('moved', GROUND);
  const id = 'demo-chaise-1';
  const everywhere = () => [...pieces('moved', GROUND), ...pieces('moved', UPPER)];
  const before = everywhere();
  house.furniture.selectFurniture(id);
  house.$('#move-selected-furniture').click();
  house.$(`[data-move-level="${UPPER}"]:not([disabled])`).click();
  assert.ok(pieces('moved', UPPER).includes(id), house.$('#move-room-status').textContent!);
  assert.deepEqual(everywhere().sort(), [...before].sort());
  house.view.loadLevel(GROUND);
  house.press('z', { ctrlKey: true });
  assert.deepEqual(everywhere(), before);
  house.press('y', { ctrlKey: true });
  assert.ok(pieces('moved', UPPER).includes(id));
  assert.deepEqual(everywhere().sort(), [...before].sort());
});

test('a level added after a deletion starts empty', async () => {
  await open('fresh-level');
  deleteUpper();
  const { layoutSession } = house.app;
  layoutSession.register('fresh-level', [GROUND, UPPER]);
  assert.deepEqual(pieces('fresh-level', UPPER), []);
});

test('replacing a project drops its plan history and its local sun settings', async () => {
  await open('replaced');
  const sun = 'maison-atelier:solar:replaced';
  localStorage.setItem(sun, 'null');
  deleteUpper();
  await house.install({ ...house.demo(), id: 'replaced', name: 'Version reçue' });
  assert.equal(house.planHistory.planHistory(house.app.current).undo.length, 0);
  assert.equal(localStorage.getItem(sun), null);
  assert.equal(house.stored('replaced')?.levels.length, 2);
});

test('undoing a plan edit keeps the project name', async () => {
  await open('renamed');
  deleteUpper();
  const renaming = house.library.renameProject();
  house.$<HTMLInputElement>('dialog[open] input').value = 'Nouveau nom';
  house.$<HTMLDialogElement>('dialog[open]').close('confirm');
  await renaming;
  assert.equal(house.app.current.name, 'Nouveau nom');
  stepPlan('undo');
  assert.equal(house.app.current.levels.length, 2);
  assert.equal(house.app.current.name, 'Nouveau nom');
});

/** Moves the chair of the ground floor upstairs with « Déplacer vers… ». */
const moveChairUp = (project: string) => {
  house.view.loadProject(project, GROUND);
  house.furniture.selectFurniture('demo-chaise-1');
  house.$('#move-selected-furniture').click();
  house.$(`[data-move-level="${UPPER}"]:not([disabled])`).click();
  assert.ok(pieces(project, UPPER).includes('demo-chaise-1'));
  house.view.loadLevel(GROUND);
};

test('redoing a move to a level deleted since is refused, and the piece stays', async () => {
  await open('gone');
  moveChairUp('gone');
  house.press('z', { ctrlKey: true });
  const before = pieces('gone', GROUND);
  deleteUpper();
  house.$('#redo-selected-furniture').click();
  assert.deepEqual(
    house.furniture.committedFurniture().map((item) => item.id),
    before,
  );
  assert.deepEqual(pieces('gone', GROUND), before);
});

test('a level given back leaves out the piece an undone move took off it', async () => {
  await open('twice');
  moveChairUp('twice');
  deleteUpper();
  // Ctrl Z would give the level back first: the list's own button steps the furniture alone.
  house.$('#furniture-panel [data-furniture-action=undo]').click();
  assert.ok(pieces('twice', GROUND).includes('demo-chaise-1'));
  stepPlan('undo');
  assert.ok(pieces('twice', UPPER).length);
  assert.ok(!pieces('twice', UPPER).includes('demo-chaise-1'));
});

test('furniture mounted by a stair of the visit cannot be selected', async (t) => {
  await open('stair-furniture');
  house.view.loadProject('stair-furniture', GROUND);
  const { viewer } = house.app;
  viewer.setMode('walk');
  const views: string[] = [];
  const setView = FurnitureLayer.prototype.setView;
  t.mock.method(
    FurnitureLayer.prototype,
    'setView',
    function (this: FurnitureLayer, state: Parameters<typeof setView>[0]) {
      views.push(state.mode);
      return setView.call(this, state);
    },
  );
  const { replaceLevel } = viewer as unknown as {
    replaceLevel(project: HouseProject, next: Level, byStair: boolean): boolean;
  };
  const upper = house.app.current.levels.find((level) => level.id === UPPER)!;
  replaceLevel.call(viewer, house.app.current, upper, true);
  assert.equal(views.at(-1), 'walk', 'told it stands in the visit, where nothing is selected');
  viewer.setMode('overview');
});
