import assert from 'node:assert/strict';
import test from 'node:test';
import { createFurniture } from '../src/furniture/model';
import { distinctNames, groupAlike, byRoom } from '../src/furniture/roomList';

const chair = (id: string, name: string, x = 1, width = 0.45) =>
  createFurniture({ id, name, kind: 'chair', position: [x, 1], width });

test('pieces are alike when only their place or trailing number differs', () => {
  const groups = groupAlike([
    chair('a', 'Chaise 1'),
    chair('b', 'Chaise 1 (copie)'),
    chair('c', 'Chaise 3', 1, 0.6),
    { ...chair('e', 'Chaise 4'), color: '#aa0000' },
    chair('d', 'Fauteuil de Léa'),
  ]);
  assert.deepEqual(
    groups.map(({ label, items }) => [label, items.length]),
    [
      ['Chaise', 2],
      ['Chaise', 1],
      ['Chaise', 1],
      ['Fauteuil de Léa', 1],
    ],
  );
});

test('only shared names get a number, one that no other piece has', () => {
  const chairs = [chair('a', 'Chaise 2'), chair('b', 'Chaise'), chair('c', 'Chaise')];
  assert.deepEqual(distinctNames(chairs, 'Chaise'), ['Chaise 2', 'Chaise 1', 'Chaise 3']);
});

test('rooms keep the order of the level, empty ones are left out, lights included, and what is in none comes last', () => {
  const room = (id: string, x0: number, x1: number) => ({
    id,
    name: id,
    kind: 'living' as const,
    polygon: [
      [x0, 0],
      [x1, 0],
      [x1, 4],
      [x0, 4],
    ] as [number, number][],
    label: [x0, 0] as [number, number],
    viewpoint: [x0, 0] as [number, number],
  });
  const rooms = [room('Salon', 0, 2), room('Entrée', 2, 4), room('Chambre', 4, 6)];
  const listed = byRoom(
    [chair('x', 'A', 20), chair('y', 'B', 5), chair('z', 'C', 1)],
    [
      { id: 'lamp', position: [3, 1] },
      { id: 'porch', position: [20, 1] },
    ],
    { rooms },
  );
  assert.deepEqual(
    listed.map(({ name, items, lights }) => [name, ...[...items, ...lights].map(({ id }) => id)]),
    [
      ['Salon', 'z'],
      ['Entrée', 'lamp'],
      ['Chambre', 'y'],
      ['Hors des pièces', 'x', 'porch'],
    ],
  );
});
