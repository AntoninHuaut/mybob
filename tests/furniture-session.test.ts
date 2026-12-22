import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFurniture } from '../src/furniture/checks';
import { createFurniture, FurnitureHistory } from '../src/furniture/model';
import { FurnitureSession, MemoryLayoutStore } from '../src/furniture/session';
import { STALE_MESSAGE } from '../src/furniture/variants';
import type { Level } from '../src/model/types';

const level: Level = {
  id: 'room',
  name: 'Pièce',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [10, 0],
    [10, 8],
    [0, 8],
  ],
  walls: [],
  rooms: [
    {
      id: 'inside',
      name: 'Intérieur',
      kind: 'living',
      polygon: [
        [0, 0],
        [10, 0],
        [10, 8],
        [0, 8],
      ],
      label: [5, 4],
      viewpoint: [5, 4],
    },
  ],
  lights: [],
  spawn: { position: [3, 3], yaw: Math.PI },
};
const setup = () => {
  const store = new MemoryLayoutStore();
  const session = new FurnitureSession(new FurnitureHistory(), store, () => level);
  return { store, session };
};
const table = (id: string, position: [number, number] = [3, 3]) =>
  createFurniture({ id, kind: 'table', width: 1, depth: 1, height: 0.75, position });

test('a commit the building refuses changes nothing: no save, no history, no notification', () => {
  const { store, session } = setup();
  let notified = 0;
  session.onChange(() => notified++);
  const result = session.commit([table('far', [40, 40])]);
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.message : '', /^Placement impossible/);
  assert.deepEqual(session.items, []);
  assert.equal(session.canUndo, false);
  assert.equal(store.saved.length, 0);
  assert.equal(notified, 0);
});

test('a duplicated linked set lands clear of the others, and lowering it back leaves no residue', () => {
  const { session } = setup();
  const set = [
    { ...table('a', [3, 3]), groupId: 'g' },
    { ...table('b', [4, 3]), groupId: 'g' },
  ];
  assert.ok(session.commit(set).ok);
  assert.ok(session.duplicate('a').ok);
  const copy = session.items[3];
  // Only the second member of the copy would land on this one.
  session.undo();
  assert.ok(session.commit([...set, table('near', [copy.position[0] + 0.9, copy.position[1]])]).ok);
  assert.ok(session.duplicate('a').ok);
  assert.deepEqual(
    checkFurniture(session.items, level).filter((issue) => issue.severity === 'error'),
    [],
  );
  for (const elevation of [0.3, 0.9, 0])
    assert.ok(session.update({ ...session.items[0], elevation }).ok, `${elevation}`);
  assert.equal(session.items[1].elevation, 0);
});

test('a read-only project and a stale tab refuse with their own French message', () => {
  const { store, session } = setup();
  store.outcome = 'readOnly';
  const readOnly = session.commit([table('a')]);
  assert.ok(
    !readOnly.ok && readOnly.reason === 'readOnly' && /lecture seule/.test(readOnly.message),
  );
  store.outcome = 'stale';
  const stale = session.commit([table('a')]);
  assert.ok(!stale.ok && stale.reason === 'stale' && stale.message === STALE_MESSAGE);
  assert.deepEqual(session.items, []);
  store.outcome = 'ok';
  assert.ok(session.commit([table('a')]).ok);
  assert.equal(session.items.length, 1);
});

test('a stale tab refuses undo and leaves the history where it was', () => {
  const { store, session } = setup();
  session.commit([table('a')]);
  store.outcome = 'stale';
  assert.equal(session.undo().ok, false);
  assert.equal(session.items.length, 1);
  store.outcome = 'ok';
  assert.ok(session.undo().ok);
  assert.equal(session.items.length, 0);
  assert.ok(session.redo().ok);
  assert.equal(session.items.length, 1);
});

test('a failing storage medium keeps the change and returns a warning', () => {
  const { store, session } = setup();
  store.failure = 'Sauvegarde impossible.';
  const result = session.commit([table('a')]);
  assert.ok(result.ok && result.warning === 'Sauvegarde impossible.');
  assert.equal(session.items.length, 1);
});

test('creating a Section and assigning a piece to it is one undo step', () => {
  const { session } = setup();
  const sofa = createFurniture({
    id: 'sofa',
    kind: 'ottoman',
    position: [3, 3],
    sectionId: 'salon',
  });
  assert.ok(session.add(sofa, { newSection: { id: 'salon', name: 'Salon' } }).ok);
  assert.equal(session.sections.length, 1);
  assert.equal(session.items[0].sectionId, 'salon');
  assert.ok(session.undo().ok);
  assert.deepEqual(session.items, []);
  assert.deepEqual(session.sections, []);
});

test('linking two pieces is one step that undo takes back', () => {
  const { session } = setup();
  session.commit([table('a', [3, 3]), table('b', [6, 3])]);
  assert.ok(session.link('a', 'b').ok);
  const [a, b] = session.items;
  assert.ok(a.groupId && a.groupId === b.groupId);
  assert.ok(session.unlink('a').ok);
  assert.equal(session.items[0].groupId, undefined);
  assert.ok(session.undo().ok);
  assert.ok(session.items[0].groupId);
  assert.ok(session.undo().ok);
  assert.equal(session.items[0].groupId, undefined);
});

test('a locked piece is not removed, and removing another one is undoable', () => {
  const { session } = setup();
  session.commit([{ ...table('a'), locked: true }, table('b', [6, 3])]);
  const refused = session.remove('a');
  assert.ok(!refused.ok && /verrouillé/.test(refused.message));
  assert.ok(session.remove('b').ok);
  assert.equal(session.items.length, 1);
  assert.ok(session.undo().ok);
  assert.equal(session.items.length, 2);
});

test('duplicating a piece adds a copy on free ground in one step', () => {
  const { session } = setup();
  session.commit([table('a')]);
  const result = session.duplicate('a');
  assert.ok(result.ok && result.ids?.length === 1);
  assert.equal(session.items.length, 2);
  session.undo();
  assert.equal(session.items.length, 1);
});

test('a session reset replaces the layout and forgets the history', () => {
  const { session } = setup();
  session.commit([table('a')]);
  session.reset({ items: [], sections: [] });
  assert.equal(session.canUndo, false);
  assert.deepEqual(session.items, []);
  assert.ok(session.holds({ items: [], sections: [] }));
});
