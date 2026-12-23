import assert from 'node:assert/strict';
import { insideSwing } from '../src/model/geometry';
import test from 'node:test';
import { pointInPolygon, polygonArea } from '../src/model/geometry';
import {
  addOpening,
  deleteOpening,
  deleteWall,
  joinWall,
  moveCorner,
  moveOpening,
  moveWall,
  pickPlan,
  placeOpening,
  setOpeningFinish,
  setOpeningType,
  setWallExterior,
  setWallHeight,
  setWallLength,
  setWallThickness,
  splitWall,
  updateOpening,
  updateRoom,
} from '../src/model/planEdit';
import type { Level } from '../src/model/types';
import { addRoomBoundary, addWallChain, emptyHouse } from '../src/model/wallDraft';

// 4 × 3 m clear inside 0.20 m walls, split by a 0.10 m partition 1.5 m from the left face.
function house(): Level {
  const empty = emptyHouse('test').levels[0];
  const box = addWallChain(
    empty,
    [
      [-0.1, -0.1],
      [4.1, -0.1],
      [4.1, 3.1],
      [-0.1, 3.1],
    ],
    true,
    0.2,
  );
  const level = addWallChain(
    box,
    [
      [1.55, -0.1],
      [1.55, 3.1],
    ],
    false,
    0.1,
  );
  const partition = level.walls.find((w) => w.id === 'wall-5')!;
  partition.openings = [{ id: 'door', kind: 'door', offset: 1, width: 0.9, height: 2.05 }];
  return level;
}
const areas = (level: Level) => level.rooms.map((r) => polygonArea(r.polygon));
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const rightRoom = (level: Level) => level.rooms.find((r) => pointInPolygon([3, 1.5], r.polygon))!;

test('a click picks an opening before its wall, a wall before a room, and nothing outside', () => {
  const level = house();
  assert.deepEqual(pickPlan(level, [1.55, 1.4], 0.05), {
    kind: 'opening',
    wallId: 'wall-5',
    id: 'door',
  });
  assert.deepEqual(pickPlan(level, [1.58, 2.5], 0.05), { kind: 'wall', id: 'wall-5' });
  assert.deepEqual(pickPlan(level, [3, 1.5], 0.05), { kind: 'room', id: rightRoom(level).id });
  assert.equal(pickPlan(level, [8, 6], 0.05), undefined);
});

test('a click near a room boundary picks it before the rooms it divides', () => {
  const level = addRoomBoundary(house(), [
    [3, -0.1],
    [3, 3.1],
  ]);
  const [boundary] = level.roomBoundaries!;
  assert.deepEqual(pickPlan(level, [3.03, 0.6], 0.05), { kind: 'boundary', id: boundary.id });
  assert.equal(pickPlan(level, [3.2, 0.6], 0.05)?.kind, 'room');
});

test('a thicker partition shrinks both rooms it separates and keeps their identity', () => {
  const level = house();
  const next = setWallThickness(level, 'wall-5', 0.15);
  assert.equal(next.walls.find((w) => w.id === 'wall-5')!.thickness, 0.15);
  assert.deepEqual(
    next.rooms.map((r) => r.id),
    level.rooms.map((r) => r.id),
  );
  areas(next).forEach((a, i) => assert.ok(close(a, areas(level)[i] - 0.025 * 3)));
  assert.throws(() => setWallThickness(level, 'wall-5', 0), /épaisseur/i);
});

test('a new length moves the end corner and every wall meeting there follows', () => {
  const level = house();
  const next = setWallLength(level, 'wall-2', 3.7);
  const [bottom, right, top] = ['wall-1', 'wall-2', 'wall-3'].map((id) =>
    next.walls.find((w) => w.id === id)!,
  );
  assert.ok(close(right.end[0], 4.1) && close(right.end[1], 3.6));
  assert.deepEqual(top.start, right.end);
  assert.deepEqual(bottom, level.walls[0]);
  assert.throws(() => setWallLength(level, 'wall-5', 1.5), /bout du mur/);
});

test('deleting the partition merges its rooms into the one that overlaps most', () => {
  const level = house();
  const next = deleteWall(level, 'wall-5');
  assert.equal(next.walls.length, 4);
  assert.equal(next.rooms.length, 1);
  assert.equal(next.rooms[0].id, rightRoom(level).id);
});

test('rooms are renamed and retyped without touching their geometry', () => {
  const level = house();
  const id = level.rooms[0].id;
  const next = updateRoom(level, id, { name: 'Bureau', kind: 'bedroom' });
  assert.equal(next.rooms[0].name, 'Bureau');
  assert.equal(next.rooms[0].kind, 'bedroom');
  assert.equal(next.rooms[0].polygon, level.rooms[0].polygon);
  assert.throws(() => updateRoom(level, id, { name: ' ' }), /nom/);
});

test('openings are edited from either jamb, refused past the wall, and deleted', () => {
  const level = house();
  const moved = updateOpening(level, 'wall-5', 'door', { reference: 'end', distance: 0.5 });
  const door = moved.walls.find((w) => w.id === 'wall-5')!.openings![0];
  assert.ok(close(door.offset, 3.2 - 0.9 - 0.5));
  assert.equal(door.height, 2.05);
  assert.throws(() => updateOpening(level, 'wall-5', 'door', { width: 4 }), /bout du mur/);
  assert.equal(level.walls[4].openings![0].width, 0.9);
  assert.deepEqual(deleteOpening(level, 'wall-5', 'door').walls[4].openings, []);
});

const wall = (level: Level, id: string) => level.walls.find((w) => w.id === id)!;

test('a dragged partition slides its ends along its hosts and keeps its door offset', () => {
  const level = house();
  const next = moveWall(level, 'wall-5', 0.3);
  assert.deepEqual(wall(next, 'wall-5').start, [1.25, -0.1]);
  assert.deepEqual(wall(next, 'wall-5').end, [1.25, 3.1]);
  assert.equal(wall(next, 'wall-5').openings![0].offset, 1);
  assert.deepEqual(wall(next, 'wall-1'), wall(level, 'wall-1'));
  const [before, after] = [areas(level), areas(next)];
  assert.ok(close(after[0] + after[1], before[0] + before[1]));
  assert.ok(close(Math.abs(after[0] - before[0]), 0.9));
  assert.deepEqual(
    next.rooms.map((r) => r.id),
    level.rooms.map((r) => r.id),
  );
});

test('a dragged outer wall stretches its neighbours and the partitions meeting it', () => {
  const level = house();
  wall(level, 'wall-3').openings = [{ id: 'w', kind: 'window', offset: 1, width: 1, height: 1 }];
  const right = moveWall(level, 'wall-2', -0.5);
  assert.deepEqual(wall(right, 'wall-1').end, [4.6, -0.1]);
  assert.deepEqual(wall(right, 'wall-3').start, [4.6, 3.1]);
  // The window stays where it was, measured from the wall start that moved.
  assert.ok(close(wall(right, 'wall-3').openings![0].offset, 1.5));
  const bottom = moveWall(level, 'wall-1', 0.2);
  assert.ok(close(wall(bottom, 'wall-5').start[1], 0.1));
  assert.ok(close(wall(bottom, 'wall-5').openings![0].offset, 0.8));
});

test('a drag that leaves a room too narrow to walk is refused', () => {
  assert.throws(
    () => moveWall(house(), 'wall-5', 1.35),
    /pièce trop étroite pour y passer \(moins de 39 cm/,
  );
  assert.throws(() => moveWall(house(), 'wall-5', 5));
});

test('a dragged corner moves every wall meeting there; the room keeps its id and paint', () => {
  const level = house();
  const box = { ...level, walls: level.walls.slice(0, 4) };
  box.rooms = [{ ...level.rooms[0], wallColor: '#aabbcc' }];
  const before = polygonArea(box.rooms[0].polygon);
  const next = moveCorner(box, [4.1, 3.1], [4.6, 3.6]);
  assert.deepEqual(wall(next, 'wall-2').end, [4.6, 3.6]);
  assert.deepEqual(wall(next, 'wall-3').start, [4.6, 3.6]);
  assert.equal(next.rooms.length, 1);
  assert.equal(next.rooms[0].id, box.rooms[0].id);
  assert.equal(next.rooms[0].wallColor, '#aabbcc');
  assert.equal(next.rooms[0].polygon.length, 4);
  assert.ok(polygonArea(next.rooms[0].polygon) > before);
});

test('a wall splits in two at a point, its openings going to the part that holds them', () => {
  const level = house();
  const next = splitWall(level, 'wall-5', 0.5);
  assert.equal(next.walls.length, 6);
  const [first, second] = [wall(next, 'wall-5'), next.walls.at(-1)!];
  assert.deepEqual(first.end, [1.55, 0.4]);
  assert.deepEqual(second.start, [1.55, 0.4]);
  assert.deepEqual(second.end, [1.55, 3.1]);
  assert.deepEqual(first.openings, []);
  assert.ok(close(second.openings![0].offset, 0.5));
  areas(next).forEach((a, i) => assert.ok(close(a, areas(level)[i])));
  assert.throws(() => splitWall(level, 'wall-5', 1.4), /ouverture/);
});

test('a split wall joins again with its openings, unless its parts no longer match', () => {
  const level = house();
  const split = splitWall(level, 'wall-5', 0.5);
  const second = split.walls.at(-1)!.id;
  const joined = joinWall(split, second);
  assert.equal(joined.walls.length, level.walls.length);
  const [before, after] = [wall(level, 'wall-5'), wall(joined, 'wall-5')];
  assert.deepEqual([after.start, after.end], [before.start, before.end]);
  assert.equal(after.openings!.length, before.openings!.length);
  assert.ok(close(after.openings![0].offset, before.openings![0].offset));
  const raised = setWallHeight(split, second, 2.4);
  assert.equal(joinWall(raised, second), raised);
});

test('a door or a window is placed centred on the clicked point, inside its wall', () => {
  const level = house();
  const placed = addOpening(level, 'wall-1', 'window', 2, 'win');
  const window = wall(placed, 'wall-1').openings!.at(-1)!;
  assert.deepEqual(window, {
    id: 'win',
    kind: 'window',
    offset: 2 - 0.6,
    width: 1.2,
    height: 1.2,
    sill: 0.9,
    exterior: true,
  });
  const door = wall(addOpening(level, 'wall-2', 'door', 0.1, 'd'), 'wall-2').openings![0];
  assert.deepEqual([door.offset, door.width, door.hinge, door.swing], [0, 0.9, 'start', -1]);
  assert.throws(() => addOpening(level, 'wall-5', 'window', 1.4, 'w'), /chevauche/);
  const snapped = addOpening(level, 'wall-1', 'door', 2.01, 's', 0.05);
  assert.ok(close(wall(snapped, 'wall-1').openings!.at(-1)!.offset, 1.55));
});

test('a new door in a façade wall opens into the house, whichever way the wall runs', () => {
  const level = house();
  const reversed: Level = {
    ...level,
    walls: level.walls.map((w) => (w.id === 'wall-2' ? { ...w, start: w.end, end: w.start } : w)),
  };
  const swing = (l: Level) =>
    wall(addOpening(l, 'wall-2', 'door', 1.5, 'd'), 'wall-2').openings![0].swing;
  assert.equal(swing(reversed), -swing(level)!);
  assert.equal(swing(level), insideSwing(level, wall(level, 'wall-2'), { offset: 1, width: 1 }));
});

test('a door or a window is placed where the pointer is, or says why it cannot be', () => {
  const level = house();
  const placed = placeOpening(level, 'window', [2, -0.12], 0.05, 'win', 0.05);
  assert.ok('opening' in placed);
  assert.equal(placed.wallId, 'wall-1');
  assert.ok(close(placed.opening.offset, 2 - 0.6 + 0.1));
  assert.deepEqual(wall(placed.level, 'wall-1').openings!.at(-1), placed.opening);
  assert.deepEqual(placeOpening(level, 'door', [3, 1.5], 0.05, 'd'), {
    error: 'Ici, il n’y a pas de mur. Cliquez sur un mur pour y placer la porte.',
  });
  const refused = placeOpening(level, 'window', [1.55, 1.4], 0.05, 'w');
  assert.equal(refused.wallId, 'wall-5');
  assert.match('error' in refused ? refused.error : '', /chevauche/);
});

test('an opening moves along its wall and is refused over another one', () => {
  const level = house();
  const moved = moveOpening(level, 'wall-5', 'door', 1.65);
  assert.equal(wall(moved, 'wall-5').openings![0].offset, 1.65);
  assert.equal(wall(moved, 'wall-5').openings![0].height, 2.05);
  const withWindow = addOpening(level, 'wall-5', 'window', 2.6, 'w');
  assert.throws(() => moveOpening(withWindow, 'wall-5', 'w', 1.2), /chevauche/);
  assert.throws(() => moveOpening(level, 'wall-5', 'door', 3), /bout du mur/);
});

const span = (points: [number, number][]) => {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
};

test('the level outline follows the outer faces when an exterior wall moves', () => {
  const level = house();
  const wider = moveWall(level, 'wall-2', -0.5);
  span(wider.outline).forEach((v, i) => assert.ok(close(v, [-0.2, -0.2, 4.7, 3.2][i])));
  const longer = setWallLength(level, 'wall-2', 3.7);
  // wall-3 now slants, so its outer face rises past 3.7 m at the moved corner.
  assert.ok(span(longer.outline)[3] > 3.7 && span(longer.outline)[3] < 3.75);
  assert.ok(longer.rooms.every((r) => r.polygon.every((p) => pointInPolygon(p, longer.outline))));
  // Edits that leave the exterior walls alone keep the stored outline.
  assert.equal(moveWall(level, 'wall-5', 0.3).outline, level.outline);
});

test('a moved wall may not cross another wall', () => {
  const level = house();
  const stub = addWallChain(
    level,
    [
      [-0.1, 1.5],
      [1, 1.5],
    ],
    false,
    0.1,
  );
  assert.throws(() => moveWall(stub, 'wall-5', 0.75), /croise/);
  // A corner dragged along a collinear stub overlaps it.
  const a = addWallChain(
    level,
    [
      [4.1, 0.5],
      [3, 0.5],
    ],
    false,
    0.1,
  );
  const both = addWallChain(
    a,
    [
      [1.55, 0.5],
      [2, 0.5],
    ],
    false,
    0.1,
  );
  assert.throws(() => moveCorner(both, [3, 0.5], [1.8, 0.5]), /croise/);
});

test('a stub attached only by its end grows from its free start', () => {
  const level = addWallChain(
    house(),
    [
      [3, 2],
      [3, 3.1],
    ],
    false,
    0.1,
  );
  const stub = level.walls[level.walls.length - 1];
  const next = setWallLength(level, stub.id, 1.5);
  const grown = next.walls.find((w) => w.id === stub.id)!;
  assert.deepEqual(grown.end, stub.end);
  assert.ok(close(grown.start[0], 3) && close(grown.start[1], 1.6));
});

test('a partition turned into a façade wall takes its openings along, and back', () => {
  const level = house();
  const facade = setWallExterior(level, 'wall-5', true);
  const turned = facade.walls.find((w) => w.id === 'wall-5')!;
  assert.equal(turned.exterior, true);
  assert.equal(turned.openings![0].exterior, true);
  const back = setWallExterior(facade, 'wall-5', false).walls.find((w) => w.id === 'wall-5')!;
  assert.equal('exterior' in back, false);
  assert.equal('exterior' in back.openings![0], false);
  assert.deepEqual(
    facade.rooms.map((r) => r.id),
    level.rooms.map((r) => r.id),
  );
});

test('walls drawn as partitions on an empty level leave the outline alone', () => {
  const empty = emptyHouse('test').levels[0];
  const square: [number, number][] = [
    [0, 0],
    [3, 0],
    [3, 3],
    [0, 3],
  ];
  const partitions = addWallChain(empty, square, true, 0.1, false);
  assert.ok(partitions.walls.every((w) => !w.exterior));
  assert.deepEqual(partitions.outline, empty.outline);
  const facade = addWallChain(
    partitions,
    square.map(([x, z]) => [x + 5, z]),
    true,
    0.2,
    true,
  );
  assert.ok(facade.walls.slice(4).every((w) => w.exterior));
  assert.notDeepEqual(facade.outline, empty.outline);
});

test('wall tiles follow a wall split in two, and back when it is joined again', () => {
  const level = house();
  const room = rightRoom(level);
  const zone = {
    wallId: 'wall-2',
    side: 1 as const,
    from: 0.5,
    to: 2.5,
    bottom: 0,
    top: 2,
    color: '#55595c',
    length: 0.2,
    width: 0.6,
  };
  level.rooms = level.rooms.map((r) => (r.id === room.id ? { ...r, wallTiles: [zone] } : r));
  const cut = splitWall(level, 'wall-2', 1.5);
  const second = cut.walls.at(-1)!.id;
  const tiles = (l: Level) => l.rooms.find((r) => r.id === room.id)!.wallTiles!;
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const parts = tiles(cut);
  assert.equal(parts.length, 2);
  assert.ok(parts.some((t) => t.wallId === 'wall-2' && near(t.from, 0.5) && near(t.to, 1.5)));
  assert.ok(parts.some((t) => t.wallId === second && near(t.from, 0) && near(t.to, 1)));
  const joined = tiles(joinWall(cut, 'wall-2'));
  assert.ok(joined.every((t) => t.wallId === 'wall-2'));
  assert.deepEqual(
    joined.map((t) => [t.from, t.to].map((x) => Math.round(x * 1000) / 1000)),
    [
      [0.5, 1.5],
      [1.5, 2.5],
    ],
  );
});

test('an opening takes its own colour and leaf design, and drops them back', () => {
  const level = house();
  const wall = level.walls.find((w) => w.openings?.some((o) => o.kind === 'door'))!;
  const door = wall.openings!.find((o) => o.kind === 'door')!;
  const finished = setOpeningFinish(level, wall.id, door.id, {
    color: '#263038',
    leafDesign: 'grooves',
  });
  const read = (l: Level) =>
    l.walls.find((w) => w.id === wall.id)!.openings!.find((o) => o.id === door.id)!;
  assert.equal(read(finished).color, '#263038');
  assert.equal(read(finished).leafDesign, 'grooves');
  const back = setOpeningFinish(finished, wall.id, door.id, { color: null, leafDesign: null });
  assert.equal('color' in read(back), false);
  assert.equal('leafDesign' in read(back), false);
  assert.throws(() => setOpeningFinish(level, wall.id, door.id, { color: 'blue' }), /couleur/);
});

test('only glass can be frosted, and the frosting comes off again', () => {
  const level = house();
  const wall = level.walls.find((w) => w.openings?.some((o) => o.kind === 'door'))!;
  const door = wall.openings!.find((o) => o.kind === 'door')!;
  assert.throws(() => setOpeningFinish(level, wall.id, door.id, { frosted: true }), /vitrage/);
  const glazed: Level = {
    ...level,
    walls: level.walls.map((w) =>
      w.id === wall.id
        ? {
            ...w,
            openings: w.openings!.map((o) => (o.id === door.id ? { ...o, glazed: true } : o)),
          }
        : w,
    ),
  };
  const read = (l: Level) =>
    l.walls.find((w) => w.id === wall.id)!.openings!.find((o) => o.id === door.id)!;
  const frosted = setOpeningFinish(glazed, wall.id, door.id, { frosted: true });
  assert.equal(read(frosted).frosted, true);
  assert.equal(
    'frosted' in read(setOpeningFinish(frosted, wall.id, door.id, { frosted: false })),
    false,
  );
});

test('only a window or a bay can go without a shutter, and takes it back', () => {
  const level = house();
  const wall = level.walls.find((w) => w.openings?.some((o) => o.kind === 'door'))!;
  const door = wall.openings!.find((o) => o.kind === 'door')!;
  assert.throws(() => setOpeningFinish(level, wall.id, door.id, { noShutter: true }), /volet/);
  const read = (l: Level) =>
    l.walls.find((w) => w.id === wall.id)!.openings!.find((o) => o.id === door.id)!;
  const window = setOpeningType(level, wall.id, door.id, 'window');
  const bare = setOpeningFinish(window, wall.id, door.id, { noShutter: true });
  assert.equal(read(bare).noShutter, true);
  const back = setOpeningFinish(bare, wall.id, door.id, { noShutter: false });
  assert.equal('noShutter' in read(back), false);
  assert.throws(
    () => setOpeningFinish(level, wall.id, door.id, { shutter: true }),
    /porte-fenêtre/,
  );
  const french = setOpeningType(level, wall.id, door.id, 'french-window');
  const rolled = setOpeningFinish(french, wall.id, door.id, { shutter: true });
  assert.equal(read(rolled).shutter, true);
  const without = setOpeningFinish(rolled, wall.id, door.id, { shutter: false });
  assert.equal('shutter' in read(without), false);
});

test('a room takes its own floor finish, and drops it back to the house floor', () => {
  const level = house();
  const room = rightRoom(level);
  const finish = { pattern: 'tiles', color: '#4a4b4d', length: 0.45, width: 0.45 } as const;
  const tiled = updateRoom(level, room.id, { floorFinish: finish });
  assert.deepEqual(tiled.rooms.find((r) => r.id === room.id)!.floorFinish, finish);
  const back = updateRoom(tiled, room.id, { floorFinish: null });
  assert.equal('floorFinish' in back.rooms.find((r) => r.id === room.id)!, false);
  assert.throws(
    () => updateRoom(level, room.id, { floorFinish: { ...finish, length: 0.01 } }),
    /Revêtement de sol/,
  );
});

test('a room floor lowers within a metre, and a wall height must clear its openings', () => {
  const level = house();
  const room = rightRoom(level);
  const lowered = updateRoom(level, room.id, { floorOffset: -0.2 });
  assert.equal(lowered.rooms.find((r) => r.id === room.id)!.floorOffset, -0.2);
  const back = updateRoom(lowered, room.id, { floorOffset: 0 });
  assert.equal('floorOffset' in back.rooms.find((r) => r.id === room.id)!, false);
  assert.throws(() => updateRoom(level, room.id, { floorOffset: -1.5 }), /100 cm/);
  const loweredWall = setWallHeight(level, 'wall-5', 2.2);
  assert.equal(loweredWall.walls.find((w) => w.id === 'wall-5')!.height, 2.2);
  assert.equal('height' in setWallHeight(loweredWall, 'wall-5', undefined).walls[4], false);
  assert.throws(() => setWallHeight(level, 'wall-5', 3.2), /plafond/);
  assert.throws(() => setWallHeight(level, 'wall-5', 1.9), /ouverture/);
});

const tiles = { side: 1 as const, bottom: 0, top: 1, color: '#ffffff', length: 0.1, width: 0.1 };

test('a tiled zone keeps its place when the start of its wall moves', () => {
  const level = house();
  const tiled: Level = {
    ...level,
    rooms: level.rooms.map((room, i) =>
      i ? room : { ...room, wallTiles: [{ ...tiles, wallId: 'wall-1', from: 0.5, to: 1.2 }] },
    ),
  };
  const zones = (l: Level) => l.rooms.flatMap((room) => room.wallTiles ?? []);
  const [longer] = zones(moveCorner(tiled, [-0.1, -0.1], [-1.1, -0.1]));
  assert.ok(Math.abs(longer.from - 1.5) < 1e-9 && Math.abs(longer.to - 2.2) < 1e-9);
  const [shorter] = zones(moveCorner(tiled, [-0.1, -0.1], [0.9, -0.1]));
  assert.ok(shorter.from === 0 && Math.abs(shorter.to - 0.2) < 1e-9, 'cut at the new start');
  assert.equal(zones(moveCorner(tiled, [-0.1, -0.1], [1.2, -0.1])).length, 0);
});

test('an opening under a sloping ceiling is refused before it is placed', () => {
  // A slope rising from 1 m along the south façade at 45°: 1 m high at the wall.
  const level: Level = {
    ...house(),
    ceilingSlopes: [{ id: 'pente', start: [-0.2, 3.2], end: [4.2, 3.2], height: 1, rise: 1 }],
  };
  const under = placeOpening(level, 'window', [2.8, 3.1], 0.1, 'o');
  assert.ok('error' in under && under.wallId);
  assert.match(under.error, /plafond/);
  const north = placeOpening(level, 'window', [2.8, -0.1], 0.1, 'o');
  assert.ok('level' in north);
  // Raised past the flat ceiling, or slid under the slope along the side wall.
  assert.throws(() => updateOpening(north.level, north.wallId, 'o', { sill: 2 }), /plafond/);
  const side = placeOpening(level, 'window', [4.1, 0.6], 0.1, 's');
  assert.ok('level' in side);
  assert.throws(() => moveOpening(side.level, side.wallId, 's', 1.9), /plafond/);
});
