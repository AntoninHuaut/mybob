import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unpackPlan } from './planLinks';
import test from 'node:test';
import { ceilingHeightAt, headroom } from '../src/model/ceiling';
import { pointInPolygon, polygonArea } from '../src/model/geometry';
import { packShareDocument } from '../src/model/linkPacker';
import { deriveRooms, exteriorOutline } from '../src/model/roomDerivation';
import { withRoomViewpoints } from '../src/model/roomViewpoint';
import { simplePolygon, validateProject } from '../src/model/validate';
import { enclosure } from '../src/model/wallChain';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import { deleteHatch, placeHatch, resizeHatch } from '../src/model/stairEdit';
import type { HouseProject, Point2, Room, Wall } from '../src/model/types';

// 4 × 3 m clear inside 0.20 m walls: axes 0.10 m outside the finished faces.
const box: Wall[] = [
  [
    [-0.1, -0.1],
    [4.1, -0.1],
  ],
  [
    [4.1, -0.1],
    [4.1, 3.1],
  ],
  [
    [4.1, 3.1],
    [-0.1, 3.1],
  ],
  [
    [-0.1, 3.1],
    [-0.1, -0.1],
  ],
].map(([start, end], i) => ({
  id: `wall-${i + 1}`,
  start: start as Point2,
  end: end as Point2,
  thickness: 0.2,
  exterior: true,
}));
// 0.10 m partition across the depth, 1.5 m from the left face.
const partition: Wall = { id: 'wall-5', start: [1.55, -0.1], end: [1.55, 3.1], thickness: 0.1 };
const area = (room: Room) => polygonArea(room.polygon);

test('a closed rectangle of walls gives one room on its finished faces', () => {
  const [room] = deriveRooms(box, []);
  assert.ok(Math.abs(area(room) - 12) < 1e-9);
  assert.equal(room.name, 'Pièce 1');
});

test('a partition splits the room; the larger part keeps the original identity', () => {
  const original: Room = {
    ...deriveRooms(box, [])[0],
    id: 'salon',
    name: 'Salon',
    kind: 'living',
    planArea: 12.1,
    wallColor: '#d8cbb4',
    wallFaces: [{ wallId: 'wall-1', side: 1, color: '#9fb39a' }],
  };
  const rooms = deriveRooms([...box, partition], [original]);
  assert.equal(rooms.length, 2);
  assert.ok(Math.abs(rooms.reduce((sum, r) => sum + area(r), 0) - (12 - 0.1 * 3)) < 1e-9);
  const [kept, added] = rooms;
  assert.deepEqual(
    [kept.id, kept.name, kept.planArea, kept.wallColor, kept.wallFaces],
    ['salon', 'Salon', 12.1, '#d8cbb4', original.wallFaces],
  );
  assert.ok(Math.abs(area(kept) - 2.4 * 3) < 1e-9);
  assert.equal(added.name, 'Pièce 2');
  assert.notEqual(added.id, 'salon');

  const merged = deriveRooms(box, rooms);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'salon');
  assert.ok(Math.abs(area(merged[0]) - 12) < 1e-9);
});

test('an angled chain gives the same finished outline as the drawing tool', () => {
  const axes: Point2[] = [
    [0, 0],
    [5, 0],
    [6, 3],
    [1, 4],
  ];
  const walls = axes.map((start, i) => ({
    id: `w${i}`,
    start,
    end: axes[(i + 1) % axes.length],
    thickness: 0.2,
  }));
  const [room] = deriveRooms(walls, []);
  assert.ok(Math.abs(area(room) - polygonArea(enclosure(axes, 0.2).polygon)) < 1e-9);
});

test('a step between flush façades shorter than its wall is thick keeps a simple outline', () => {
  // Outer faces flush at z = 5 over two thicknesses: their axes step 6 cm at x = 3.
  const axes: [Point2, number][] = [
    [[0.17, 4.83], 0.34],
    [[0.17, 0.11], 0.22],
    [[5.89, 0.11], 0.22],
    [[5.89, 4.89], 0.22],
    [[3, 4.89], 0.34],
    [[3, 4.83], 0.34],
  ];
  const walls = axes.map(([start, thickness], i) => ({
    id: `w${i}`,
    start,
    end: axes[(i + 1) % axes.length][0],
    thickness,
    exterior: true,
  }));
  const outline = exteriorOutline(walls)!;
  assert.ok(simplePolygon(outline), JSON.stringify(outline));
  assert.ok(Math.abs(polygonArea(outline) - 30) < 1e-9, JSON.stringify(outline));
});

test('walls that close no loop give no room', () => {
  assert.deepEqual(deriveRooms(box.slice(0, 3), []), []);
  assert.deepEqual(deriveRooms([], []), []);
});

test('a stub carves its notch out of the room it stands in', () => {
  // 0.10 m stub from the north wall, 1 m into the room; a second one on its side, an L.
  const stub: Wall = { id: 'wall-5', start: [2, -0.1], end: [2, 1], thickness: 0.1 };
  const [room] = deriveRooms([...box, stub], []);
  assert.ok(Math.abs(area(room) - (12 - 0.1)) < 1e-9, `${area(room)}`);
  assert.ok(simplePolygon(room.polygon));
  assert.equal(pointInPolygon([2, 0.5], room.polygon), false);
  assert.equal(pointInPolygon([2, 1.2], room.polygon), true);
  const elbow: Wall = { id: 'wall-6', start: [2, 1], end: [3, 1], thickness: 0.1 };
  const [l] = deriveRooms([...box, stub, elbow], []);
  // The stub now runs to the elbow's far face (1.05 × 0.10), the elbow 0.95 × 0.10 past it.
  assert.ok(Math.abs(area(l) - (12 - 0.105 - 0.095)) < 1e-9, `${area(l)}`);
  assert.ok(simplePolygon(l.polygon));
  // A room boundary left dangling divides nothing.
  const level = { roomBoundaries: [{ id: 'b', start: [2, -0.1], end: [2, 1] }] } as never;
  assert.ok(Math.abs(area(deriveRooms(box, [], level)[0]) - 12) < 1e-9);
});

test('a partition drawn to another wall’s face carves nothing with its end inside that wall', () => {
  // From the north wall down to 1.5 m, then east to the face of a partition rising from the
  // south wall: its last 5 cm stand inside that partition, past its axis.
  const down: Wall = { id: 'wall-5', start: [2, -0.1], end: [2, 1.5], thickness: 0.1 };
  const across: Wall = { id: 'wall-6', start: [2, 1.5], end: [3.05, 1.5], thickness: 0.1 };
  const up: Wall = { id: 'wall-7', start: [3, 3.1], end: [3, 1.5], thickness: 0.1 };
  const rooms = deriveRooms([...box, down, across, up], []);
  assert.equal(rooms.length, 2);
  for (const room of rooms) assert.ok(simplePolygon(room.polygon), room.name);
  // The two rooms share the clear floor: 12 m² less the partitions' own.
  const partitions = 1.55 * 0.1 + 0.9 * 0.1 + 1.55 * 0.1;
  const total = rooms.reduce((sum, room) => sum + area(room), 0);
  assert.ok(Math.abs(total - (12 - partitions)) < 1e-9, `${total}`);
});

test('a walled well over a floor void is no room, and comes back once the void goes', () => {
  // A 1 × 1 m well walled off in the corner of the 4 × 3 m room.
  let level = addWallChain(
    emptyHouse('test').levels[0],
    [
      [-0.1, -0.1],
      [4.1, -0.1],
      [4.1, 3.1],
      [-0.1, 3.1],
    ],
    true,
    0.2,
  );
  level = addWallChain(
    level,
    [
      [1.05, -0.1],
      [1.05, 1.05],
      [-0.1, 1.05],
    ],
    false,
    0.1,
  );
  assert.equal(level.rooms.length, 2);
  // A hatch over the well, then grown to fill it: the well is no longer a room.
  level = resizeHatch(placeHatch(level, [0.1, 0.1]), 0, { width: 0.9, depth: 0.9 });
  assert.equal(level.rooms.length, 1);
  assert.ok(area(level.rooms[0]) > 10);
  assert.equal(deriveRooms(level.walls, level.rooms, level).length, 1);
  level = deleteHatch(level, 0);
  assert.equal(level.rooms.length, 2);
});

test('the rooms of the bundled demonstrations derive from their walls', () => {
  for (const file of ['studio-demo', 'maison-atelier']) {
    const project = JSON.parse(
      readFileSync(`public/projects/${file}.json`, 'utf8'),
    ) as HouseProject;
    for (const level of project.levels) {
      const derived = deriveRooms(level.walls, level.rooms);
      assert.deepEqual(
        derived.map((r) => r.id).sort(),
        level.rooms.map((r) => r.id).sort(),
        `${file} ${level.id}`,
      );
      for (const room of level.rooms) {
        const twin = derived.find((r) => r.id === room.id)!;
        assert.ok(
          Math.abs(area(twin) - area(room)) < 1e-3,
          `${file} ${room.id}: ${area(twin)} vs ${area(room)}`,
        );
        for (const corner of room.polygon)
          assert.ok(
            twin.polygon.some((p) => Math.hypot(p[0] - corner[0], p[1] - corner[1]) < 1e-3),
            `${file} ${room.id}: corner ${corner.join(', ')}`,
          );
      }
    }
  }
});

/**
 * A 6 × 4 m clear attic under a slope rising from 1.00 m on the north façade, 70 cm per
 * metre: the ceiling reaches 1.80 m 1.14 m in, 94 cm past the north wall's inner face.
 */
function attic(): HouseProject {
  const house = emptyHouse('combles');
  const level = addWallChain(
    house.levels[0],
    [
      [1, 1],
      [7.2, 1],
      [7.2, 5.2],
      [1, 5.2],
    ],
    true,
    0.2,
  );
  return validateProject({
    ...house,
    levels: [
      {
        ...level,
        ceilingSlopes: [{ id: 'pan', start: [7.3, 0.9], end: [0.9, 0.9], height: 1, rise: 0.7 }],
        // The middle of the room, where the ceiling is high.
        rooms: level.rooms.map((r) => ({ ...r, viewpoint: [4, 3.5], label: [4, 3.5] })),
        spawn: { position: [4, 3.5], yaw: 0 },
      },
    ],
  });
}
const knee = (project: HouseProject, z: number): HouseProject => ({
  ...project,
  levels: [
    addWallChain(
      project.levels[0],
      [
        [1, z],
        [7.2, z],
      ],
      false,
      0.1,
    ),
  ],
});

test('a partition closing a strip entirely under 1.80 m gives a room without viewpoint', () => {
  // 55 cm wide, then 30 cm: too narrow to walk, which a strip nobody visits may be.
  for (const z of [1.7, 1.45]) {
    const project = validateProject(knee(attic(), z));
    const level = project.levels[0];
    const [room, strip] = level.rooms;
    assert.equal(level.rooms.length, 2);
    assert.deepEqual(room.viewpoint, [4, 3.5]);
    assert.equal(strip.viewpoint, undefined);
    assert.ok(pointInPolygon(strip.label, strip.polygon));
    assert.equal(headroom(level, strip).area, 0);
  }
});

test('the strip survives export and import, as JSON and in a share link', () => {
  const project = validateProject(knee(attic(), 1.7));
  const exported = validateProject(JSON.parse(JSON.stringify(project)));
  assert.equal('viewpoint' in exported.levels[0].rooms[1], false);
  const linked = validateProject(unpackPlan(packShareDocument(project)));
  assert.equal(linked.levels[0].rooms[1].viewpoint, undefined);
  assert.deepEqual(linked.levels[0].rooms[0].viewpoint, [4, 3.5]);
});

test('a strip marked as unused space keeps it through a new partition, export and a share link', () => {
  const marked = knee(attic(), 1.7);
  const level = marked.levels[0];
  level.rooms[1] = { ...level.rooms[1], kind: 'unused' };
  const project = validateProject(marked);
  // A partition elsewhere derives the rooms again: the strip stays unused space.
  const parted = addWallChain(
    project.levels[0],
    [
      [4, 1.7],
      [4, 5.2],
    ],
    false,
    0.1,
  );
  assert.equal(parted.rooms.find((r) => r.id === level.rooms[1].id)?.kind, 'unused');
  const exported = validateProject(JSON.parse(JSON.stringify(project)));
  assert.equal(exported.levels[0].rooms[1].kind, 'unused');
  const linked = validateProject(unpackPlan(packShareDocument(project)));
  assert.equal(linked.levels[0].rooms[1].kind, 'unused');
});

test('a room with some floor at 1.80 m still needs its viewpoint there', () => {
  const project = validateProject(knee(attic(), 1.7));
  const edit = (index: number, viewpoint: Point2 | undefined) => {
    const next = structuredClone(project);
    const room = next.levels[0].rooms[index];
    if (viewpoint) room.viewpoint = viewpoint;
    else delete room.viewpoint;
    return next;
  };
  assert.throws(() => validateProject(edit(0, undefined)), /au moins 1,80 m de plafond/);
  assert.throws(() => validateProject(edit(0, [4, 1.9])), /au moins 1,80 m de plafond/);
  assert.throws(
    () => validateProject(edit(1, [4, 1.35])),
    /entièrement sous 1,80 m.*pas de point de visite/,
  );
});

test('a new room reaching 1.80 m gets its viewpoint on the high side', () => {
  // The north part now stretches past 1.80 m, but its middle stays under it.
  const level = knee(attic(), 2.45).levels[0];
  const [, north] = level.rooms;
  assert.ok(headroom(level, north).area > 0);
  assert.ok(ceilingHeightAt(level, north.viewpoint!) >= 1.8);
  assert.doesNotThrow(() => validateProject(knee(attic(), 2.45)));
});

test('viewpoints follow the headroom when the ceiling changes, and the visit starts upright', () => {
  const project = validateProject(knee(attic(), 1.7));
  const level = project.levels[0];
  assert.equal(withRoomViewpoints(level), level, 'nothing to change keeps the level');
  const flat = withRoomViewpoints({ ...level, ceilingSlopes: undefined });
  assert.ok(flat.rooms[1].viewpoint, 'the strip can be visited under a flat ceiling');
  // Starting in the strip, back under the slope: the visit starts in the first room instead.
  const back = withRoomViewpoints({
    ...flat,
    ceilingSlopes: level.ceilingSlopes,
    spawn: { position: flat.rooms[1].viewpoint!, yaw: 0 },
  });
  assert.equal(back.rooms[1].viewpoint, undefined);
  assert.deepEqual(back.spawn.position, back.rooms[0].viewpoint);
});

test('an oblique wall stopping short of a façade leaves the room whole', () => {
  // Its axis stops 11 cm from the façade's, clear of it, but a corner of its end stands inside.
  const oblique: Wall = { id: 'wall-5', start: [1, 1], end: [2.5, 2.99], thickness: 0.1 };
  const [room, ...others] = deriveRooms([...box, oblique], []);
  assert.equal(others.length, 0);
  assert.ok(simplePolygon(room.polygon));
  assert.ok(area(room) > 11.7, `${area(room)}`);
});
