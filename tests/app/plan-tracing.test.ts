import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { addWallChain, emptyHouse } from '../../src/model/wallDraft';
import type { StoredTracing } from '../../src/app/tracingStore';
import { tracingPoint } from '../../src/model/tracing';
import type { Point2 } from '../../src/model/types';
import { bootApp } from './harness';

let house: Awaited<ReturnType<typeof bootApp>>;
let layTracing: typeof import('../../src/app/planTracing').layTracing;
let tracingStep: typeof import('../../src/app/planTracing').tracingStep;

/** What the browser's database holds, by `project,level`. */
const stored = new Map<string, StoredTracing>();
/** Just enough of IndexedDB for `tracingStore`. */
function memoryDatabase() {
  const later = (target: object, event: string) =>
    queueMicrotask(() => (target as Record<string, () => void>)[event]());
  const done = <T>(result: T) => ({ result });
  const store = {
    get: (key: string[]) => done(stored.get(String(key))),
    put: (value: StoredTracing, key: string[]) => done(stored.set(String(key), value)),
    delete: (key: string[] | { project: string }) => {
      const prefix = Array.isArray(key) ? String(key) : `${key.project},`;
      for (const name of [...stored.keys()]) if (name.startsWith(prefix)) stored.delete(name);
      return done(undefined);
    },
  };
  const opened = (target: object, event: string) => (later(target, event), target);
  const database = {
    transaction: () => opened({ objectStore: () => store }, 'oncomplete'),
    close() {},
  };
  Object.assign(globalThis, {
    indexedDB: { open: () => opened({ result: database }, 'onsuccess') },
    IDBKeyRange: { bound: ([project]: string[]) => ({ project }) },
  });
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

before(async () => {
  memoryDatabase();
  house = await bootApp();
  Object.assign(URL, { createObjectURL: () => 'blob:plan', revokeObjectURL() {} });
  ({ layTracing, tracingStep } = await import('../../src/app/planTracing'));
});

const hint = () => house.$('#plan-hint').textContent!;
const pointer = (type: 'down' | 'move' | 'up' | 'tap', at: Point2) =>
  house.app.viewer.planPointer?.(type, at, { type: `pointer${type}`, button: 0 } as PointerEvent);
const click = (at: Point2) => {
  for (const type of ['move', 'down', 'up', 'tap'] as const) pointer(type, at);
};
const openPlan = () => {
  house.app.viewer.setMode('plan');
  if (house.$('#plan-edit-bar').hidden) house.$('#tool-plan-edit').click();
};

test('« Calque »: two clicks and a length scale the picture, a drag moves it', async () => {
  await house.install({ ...emptyHouse('Calque'), id: 'calque' });
  openPlan();
  house.press('i');
  assert.equal(tracingStep(), 'empty');
  assert.ok(house.$('#trace-scale').hidden);

  layTracing(new Blob(['plan']), 1000, 800);
  assert.ok(!house.$('#trace-overlay').hasAttribute('hidden'));
  assert.match(hint(), /extrémité d’une cote/);
  click([0, 0]);
  click([0.01, 0]);
  assert.match(hint(), /trop proches/);
  click([2, 0.02]);
  assert.ok(!house.$('#trace-length').hidden);
  house.$<HTMLInputElement>('#trace-length input').value = '600';
  house.$('#trace-length').dispatchEvent(new Event('submit', { cancelable: true }));
  assert.equal(tracingStep(), 'placed');
  assert.ok(house.$('#trace-length').hidden);

  const middle = () => tracingPoint(stored.get('calque,level-1')!.frame, [500, 400]);
  await settled();
  const [x, z] = middle();
  const drag = (cancelled = false) => {
    pointer('down', [x, z]);
    pointer('move', [x + 1, z + 0.5]);
    if (cancelled) house.$('#scene').dispatchEvent(new Event('pointercancel', { bubbles: true }));
    pointer('up', [x + 1, z + 0.5]);
  };
  drag(true);
  drag();
  await settled();
  const moved = middle().map((v, i) => Number((v - [x, z][i]).toFixed(6)));
  assert.deepEqual(moved, [1, 0.5], 'only the finished drag counts');

  house.$('#tool-measure').click();
  assert.ok(!pointer('tap', [x, z]), 'Mesurer takes the clicks');
  house.$('#tool-measure').click();

  // The page's own walls are drawn over it, and leaving the bar hides it.
  house.$('#wall-tool').click();
  assert.ok(!house.$('#trace-overlay').hasAttribute('hidden'));
  house.$('#tool-plan-edit').click();
  assert.ok(house.$('#trace-overlay').hasAttribute('hidden'));
});

test('the picture of a deleted project does not come back with a project of the same id', async () => {
  const project = { ...emptyHouse('Calque'), id: 'gone' };
  await house.install(project);
  openPlan();
  layTracing(new Blob(['plan']), 1000, 800);
  await settled();
  assert.ok(stored.has('gone,level-1'));

  const { openRemoveProject } = await import('../../src/app/projectLibrary');
  openRemoveProject();
  house.$('#confirm-delete-project').click();
  await settled();
  assert.ok(!stored.has('gone,level-1'));

  await house.install(project);
  openPlan();
  await settled();
  assert.equal(tracingStep(), 'empty');
});

test('a new level does not take the picture of the deleted one whose id it gets', async () => {
  const square: Point2[] = [
    [0, 0],
    [6, 0],
    [6, 6],
    [0, 6],
  ];
  const empty = emptyHouse('Étages');
  const ground = addWallChain(empty.levels[0], square, true, 0.2);
  await house.install({ ...empty, id: 'floors', levels: [ground] });
  openPlan();
  house.$('#level-panel').click();
  house.$('[data-action="add-level"]').click();
  layTracing(new Blob(['plan']), 1000, 800);
  await settled();
  assert.ok(stored.has('floors,level-2'));

  house.$('[data-action="delete-level"]').click();
  house.$('#confirm-delete-level').click();
  house.press('z', { ctrlKey: true });
  await settled();
  assert.ok(stored.has('floors,level-2'), 'undoing the deletion finds the picture again');
  house.press('y', { ctrlKey: true });

  if (house.$('#plan-inspector').hidden) house.$('#level-panel').click();
  house.$('[data-action="add-level"]').click();
  await settled();
  assert.equal(house.app.viewer.level.id, 'level-2');
  assert.equal(tracingStep(), 'empty');
});
