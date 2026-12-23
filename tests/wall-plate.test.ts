import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFurniture,
  validateFurnitureList,
  type FurnitureItem,
  type WallPlatePost,
} from '../src/furniture/model';
import { planSymbolLines } from '../src/furniture/planSymbols';
import { plateDrawing } from '../src/furniture/categories/wall-plate/geometry';
import { plateTargets, postAction, postAt } from '../src/furniture/categories/wall-plate/controls';
import type { Level, ProjectSite } from '../src/model/types';

const plate = (posts: WallPlatePost[]) =>
  createFurniture({ kind: 'wall-plate', params: { posts } });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('a wall plate is as wide as its row of 71 mm posts', () => {
  const single = createFurniture({ kind: 'wall-plate' });
  assert.deepEqual(single.params, { posts: ['socket'] });
  near(single.width, 0.08);
  near(plate(['socket', 'rj45', 'tv']).width, 0.222);
  near(createFurniture({ kind: 'wall-plate', width: 0.3, params: { posts: ['tv'] } }).width, 0.3);
});

test('a wall plate refuses an empty, overlong or unknown row', () => {
  for (const posts of [[], Array(6).fill('socket'), ['usb'], undefined]) {
    const item = { ...plate(['socket']), params: { posts } } as unknown as FurnitureItem;
    assert.throws(() => validateFurnitureList([item]), /plaque/);
  }
});

test('each post has its own front and its own plan symbol', () => {
  const kinds: WallPlatePost[] = ['socket', 'rj45', 'tv', 'cable', 'switch', 'shutter'];
  const fronts = kinds.map((kind) => JSON.stringify(plateDrawing([kind], 0.08, 0.08, '#ffffff')));
  const symbols = kinds.map((kind) => JSON.stringify(planSymbolLines(plate([kind]))));
  assert.equal(new Set(fronts).size, kinds.length);
  assert.equal(new Set(symbols).size, kinds.length);
});

const level: Level = {
  id: 'rdc',
  name: 'Rez-de-chaussée',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [8, 0],
    [8, 4],
    [0, 4],
  ],
  walls: [
    {
      id: 'south',
      start: [0, 0],
      end: [8, 0],
      thickness: 0.2,
      exterior: true,
      openings: [
        { id: 'w1', kind: 'window', offset: 0.5, width: 1, height: 1.2, sill: 0.9 },
        { id: 'w2', kind: 'window', offset: 2.5, width: 1, height: 1.2, sill: 0.9 },
        { id: 'bare', kind: 'window', offset: 4.1, width: 0.5, height: 1, noShutter: true },
        { id: 'bay', kind: 'sliding', offset: 5, width: 2, height: 2.1 },
      ],
    },
    {
      id: 'middle',
      start: [4, 0],
      end: [4, 4],
      thickness: 0.1,
      openings: [{ id: 'inner', kind: 'sliding', offset: 1, width: 1, height: 2 }],
    },
  ],
  rooms: [
    {
      id: 'bed',
      name: 'Chambre',
      kind: 'bedroom',
      polygon: [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
      ],
      label: [2, 2],
    },
    {
      id: 'living',
      name: 'Séjour',
      kind: 'living',
      polygon: [
        [4, 0],
        [8, 0],
        [8, 4],
        [4, 4],
      ],
      label: [6, 2],
    },
  ],
  lights: [],
  spawn: { position: [2, 2], yaw: 0 },
};
const site = { boundary: [], elevation: 0, notes: [], shutterColor: '#ffffff' } as ProjectSite;

test('a level lists its shutters by room, numbered only when a room has several alike', () => {
  assert.deepEqual(plateTargets(level, site, []), [
    { id: 'w1', post: 'shutter', room: 'Chambre', label: 'Fenêtre 1' },
    { id: 'w2', post: 'shutter', room: 'Chambre', label: 'Fenêtre 2' },
    { id: 'bay', post: 'shutter', room: 'Séjour', label: 'Baie vitrée' },
  ]);
  assert.deepEqual(plateTargets(level, { ...site, shutterColor: undefined }, []), []);
});

test('a plate links its control posts only, each target once', () => {
  const linked = (targets: unknown) => {
    const item = plate(['socket', 'shutter']);
    return validateFurnitureList([
      { ...item, params: { ...item.params, targets } } as unknown as FurnitureItem,
    ]);
  };
  assert.deepEqual(linked([[], ['bay', 'w1']])[0].params, {
    posts: ['socket', 'shutter'],
    targets: [[], ['bay', 'w1']],
  });
  for (const targets of [[['bay'], []], [['bay']], [[], ['bay', 'bay']], [[], [3]], 'bay'])
    assert.throws(() => linked(targets), /poste/);
});

test('the post under the aim is the one that answers', () => {
  const posts: WallPlatePost[] = ['shutter', 'socket', 'switch'];
  assert.equal(postAt(posts, 0.222, -0.08), 0);
  assert.equal(postAt(posts, 0.222, 0.01), 1);
  assert.equal(postAt(posts, 0.222, 0.11), 2);
});

test('a post says what it does next: all off as soon as one is on', () => {
  const shutters = (...raised: boolean[]) =>
    postAction(
      'shutter',
      raised.map((on) => ({ on, room: 'Séjour' })),
    );
  assert.deepEqual(shutters(true), { label: 'Baisser le volet', on: false });
  assert.deepEqual(shutters(false, true), { label: 'Baisser les volets', on: false });
  assert.deepEqual(shutters(false, false), { label: 'Lever les volets', on: true });
  assert.deepEqual(shutters(), { label: 'Non relié' });
  const lit = (on: boolean) => ['Séjour', 'Séjour', 'Hall'].map((room) => ({ on, room }));
  assert.deepEqual(postAction('switch', lit(true)), {
    label: 'Éteindre : Séjour, Hall',
    on: false,
  });
  assert.deepEqual(postAction('switch', lit(false)), { label: 'Allumer : Séjour, Hall', on: true });
});
