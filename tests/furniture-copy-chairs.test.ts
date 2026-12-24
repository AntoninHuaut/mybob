import assert from 'node:assert/strict';
import test from 'node:test';
import { FurnitureClipboard } from '../src/furniture/clipboard';
import { chairsAroundTable } from '../src/furniture/categories/tables/chairs';
import { createFurniture, FurnitureHistory, localToWorld } from '../src/furniture/model';
import { checkFurniture } from '../src/furniture/checks';
import type { Level } from '../src/model/types';

const level: Level = {
  id: 'room',
  name: 'Test',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [10, 0],
    [10, 8],
    [0, 8],
  ],
  walls: [],
  rooms: [],
  lights: [],
  spawn: { position: [5, 4], yaw: 0 },
};
const options = { width: 0.45, depth: 0.5, gap: 0.05, linked: true };

test('clipboard snapshots survive source edits and paste creates fresh unlocked independent IDs', () => {
  const clipboard = new FurnitureClipboard();
  assert.equal(clipboard.paste(), undefined);
  const source = createFurniture({
    id: 'a',
    kind: 'chair',
    position: [3, 3],
    locked: true,
    groupId: 'group',
  });
  clipboard.copy(source);
  source.width = 2;
  const a = clipboard.paste()!,
    b = clipboard.paste()!;
  assert.notEqual(a.id, source.id);
  assert.notEqual(a.id, b.id);
  assert.equal(a.width, 0.45);
  assert.equal(a.locked, false);
  assert.equal(a.groupId, undefined);
  a.position[0] = 9;
  assert.deepEqual(clipboard.paste()!.position, [3, 3]);
});

test('copyGroup and pasteGroup preserve linked group membership with fresh IDs and groupId', () => {
  const clipboard = new FurnitureClipboard();
  const table = createFurniture({ id: 't', kind: 'table', position: [4, 4], groupId: 'g1' });
  const chair = createFurniture({ id: 'c', kind: 'chair', position: [4, 5], groupId: 'g1' });
  const other = createFurniture({ id: 'o', kind: 'sofa', position: [2, 2] });
  clipboard.copyGroup([table, chair, other], 't');
  const pasted = clipboard.pasteGroup()!;
  assert.equal(pasted.length, 2);
  assert.ok(pasted[0].groupId && pasted[0].groupId !== 'g1');
  assert.equal(pasted[0].groupId, pasted[1].groupId);
  assert.notEqual(pasted[0].id, 't');
  assert.notEqual(pasted[1].id, 'c');
});

test('eight chairs face a rotated table, fit physically and are one undoable change', () => {
  for (const rotation of [0, Math.PI / 2, Math.PI / 5]) {
    const table = createFurniture({ id: 'table', kind: 'table', position: [5, 4], rotation });
    const source = [table],
      history = new FurnitureHistory(source);
    const placed = chairsAroundTable(source, table.id, 8, level, options);
    assert.equal(placed.length, 9);
    assert.equal(new Set(placed.map((item) => item.id)).size, 9);
    assert.ok(placed.every((item) => item.groupId === placed[0].groupId));
    assert.deepEqual(
      checkFurniture(placed, level).filter((issue) => issue.severity === 'error'),
      [],
    );
    for (const chair of placed.slice(1)) {
      const forward = localToWorld(chair, 0, 1);
      const dot =
        (forward[0] - chair.position[0]) * (table.position[0] - chair.position[0]) +
        (forward[1] - chair.position[1]) * (table.position[1] - chair.position[1]);
      assert.ok(dot > 0);
    }
    assert.equal(table.groupId, undefined);
    history.commit(placed);
    history.undo();
    assert.deepEqual(history.items, source);
    history.redo();
    assert.equal(history.items.length, 9);
  }
});

test('chair placement rejects blocked, oversized and duplicate rings atomically without mandatory gaps', () => {
  const table = createFurniture({ id: 'table', kind: 'table', position: [5, 4] });
  const source = [table],
    original = structuredClone(source);
  assert.throws(() => chairsAroundTable(source, table.id, 16, level, options), /ne tiennent pas/);
  assert.throws(() => chairsAroundTable(source, table.id, 0, level, options), /1 à 16/);
  const wall = {
    ...level,
    walls: [
      {
        id: 'wall',
        start: [0, 3.3] as [number, number],
        end: [10, 3.3] as [number, number],
        thickness: 0.2,
      },
    ],
  };
  assert.throws(() => chairsAroundTable(source, table.id, 8, wall, options), /Pas assez de place/);
  const placed = chairsAroundTable(source, table.id, 8, level, {
    ...options,
    linked: false,
    gap: 0,
  });
  assert.ok(placed.every((item) => !item.groupId));
  assert.throws(() => chairsAroundTable(placed, table.id, 8, level, options), /Pas assez de place/);
  assert.deepEqual(source, original);
});

test('clipboard and chairsAroundTable inherit source sectionId', () => {
  const clipboard = new FurnitureClipboard();
  const table = createFurniture({
    id: 'table',
    kind: 'table',
    position: [5, 4],
    sectionId: 'sec-repas',
  });
  clipboard.copy(table);
  assert.equal(clipboard.paste()!.sectionId, 'sec-repas');

  const chair = createFurniture({
    id: 'chair',
    kind: 'chair',
    position: [5, 5],
    groupId: 'g',
    sectionId: 'sec-repas',
  });
  clipboard.copyGroup([table, chair], 'table');
  const pastedGroup = clipboard.pasteGroup()!;
  assert.ok(pastedGroup.every((item) => item.sectionId === 'sec-repas'));

  const withChairs = chairsAroundTable([table], table.id, 4, level, options);
  assert.ok(withChairs.every((item) => item.sectionId === 'sec-repas'));
});
test('duplicating a linked switch and light keeps external targets and rewires internal ones', () => {
  const c = new FurnitureClipboard();
  const light = createFurniture({ kind: 'wall-light', groupId: 'g' });
  const plate = createFurniture({
    kind: 'wall-plate',
    groupId: 'g',
    params: { posts: ['switch'], targets: [[light.id, 'other']] },
  });
  c.copyGroup([light, plate], plate.id);
  const [copy, lamp] = c.pasteGroup()!;
  assert.ok(copy.kind === 'wall-plate');
  assert.deepEqual(copy.params.targets, [[lamp.id, 'other']]);
});
