import assert from 'node:assert/strict';
import { paramsFor } from '../src/furniture/model';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  createFurniture,
  createFurnitureSection,
  deleteFurnitureSection,
  footprint,
  footprintParts,
  FurnitureHistory,
  localToWorld,
  validateFurnitureList,
  validateSectionList,
} from '../src/furniture/model';
import {
  checkFurniture,
  furnitureDistances,
  polygonBounds,
  polygonsOverlap,
  snapFurniture,
} from '../src/furniture/checks';
import { validateProject } from '../src/model/validate';
import { showerOpening } from '../src/furniture/categories/shower/panels';
import type { Level } from '../src/model/types';

const near = (a: number, b: number, epsilon = 0.001) =>
  assert.ok(Math.abs(a - b) < epsilon, `${a} ≠ ${b}`);
const room: Level = {
  id: 'room',
  name: 'Pièce',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [6, 0],
    [6, 5],
    [0, 5],
  ],
  walls: [
    { id: 'north', start: [0, 0.15], end: [6, 0.15], thickness: 0.3 },
    { id: 'east', start: [5.85, 0], end: [5.85, 5], thickness: 0.3 },
    { id: 'south', start: [0, 4.85], end: [6, 4.85], thickness: 0.3 },
    { id: 'west', start: [0.15, 0], end: [0.15, 5], thickness: 0.3 },
  ],
  rooms: [
    {
      id: 'inside',
      name: 'Intérieur',
      kind: 'living',
      polygon: [
        [0.3, 0.3],
        [5.7, 0.3],
        [5.7, 4.7],
        [0.3, 4.7],
      ],
      label: [3, 2.5],
      viewpoint: [3, 2.5],
    },
  ],
  lights: [],
  spawn: { position: [3, 2.5], yaw: Math.PI },
};

test('furniture footprints use metres and Babylon Y rotation', () => {
  const item = createFurniture({ width: 2, depth: 1, position: [3, 2], rotation: Math.PI / 2 });
  const points = footprint(item);
  near(Math.min(...points.map((p) => p[0])), 2.5);
  near(Math.max(...points.map((p) => p[0])), 3.5);
  near(Math.min(...points.map((p) => p[1])), 1);
  near(Math.max(...points.map((p) => p[1])), 3);
});

test('SAT detects rotated overlaps without treating exact contact as penetration', () => {
  const a = createFurniture({ width: 1, depth: 1, position: [2, 2] });
  const b = createFurniture({ width: 1, depth: 1, position: [3, 2] });
  assert.equal(polygonsOverlap(footprint(a), footprint(b)), false);
  b.rotation = Math.PI / 4;
  assert.equal(polygonsOverlap(footprint(a), footprint(b)), true);
});

test('fit checks detect furniture, walls, outside contours and ceilings', () => {
  const a = createFurniture({ name: 'Table', position: [3, 2] });
  const b = createFurniture({ name: 'Bureau', position: [3.2, 2] });
  assert.ok(checkFurniture([a, b], room).some((i) => i.itemId === a.id && i.severity === 'error'));
  const collision = createFurniture({ position: [0.3, 2] });
  assert.ok(checkFurniture([collision], room).some((i) => i.message.includes('mur')));
  const outside = createFurniture({ position: [-3, 2] });
  assert.ok(checkFurniture([outside], room).some((i) => i.message.includes('contour')));
  const high = createFurniture({ position: [3, 2], height: 2.6 });
  assert.ok(checkFurniture([high], room).some((i) => i.message.includes('plafond')));
});

test('required clearances and drawer opening are conservative warnings', () => {
  const cabinet = createFurniture({
    position: [3, 3.8],
    depth: 0.5,
    opening: { kind: 'drawer', reach: 0.9 },
    clearances: { front: 1, back: 0, left: 0, right: 0 },
  });
  const issues = checkFurniture([cabinet], room);
  assert.equal(issues.filter((i) => i.severity === 'error').length, 0);
  assert.ok(issues.some((i) => i.message.includes('espace libre')));
  assert.ok(issues.some((i) => i.message.includes('ouverture')));
  assert.equal(issues.filter((issue) => issue.code === 'clearance').length, 1);
  assert.equal(issues.filter((issue) => issue.code === 'opening').length, 1);
  const withoutClearances = issues.filter((issue) => issue.code !== 'clearance');
  assert.ok(withoutClearances.some((issue) => issue.message.includes('ouverture')));
  assert.ok(!withoutClearances.some((issue) => issue.message.includes('espace libre')));
});

test('door swing is checked even while the wall aperture is geometrically clear', () => {
  const level = structuredClone(room);
  level.walls[0].openings = [
    { id: 'entry', kind: 'door', offset: 2, width: 1, height: 2.1, hinge: 'start', swing: -1 },
  ];
  const item = createFurniture({ width: 0.3, depth: 0.3, position: [2.5, 0.65] });
  assert.ok(
    checkFurniture([item], level).some(
      (i) => i.message === 'Gêne le débattement de la porte extérieure de « Intérieur ».',
    ),
  );
});

test('each leaf of a double door sweeps its own half', () => {
  const level = structuredClone(room);
  const door = { id: 'entry', kind: 'door' as const, offset: 2, width: 1.6, height: 2.1 };
  // 1.2 m in front of the first jamb: a 1.6 m leaf reaches it, a 0.8 m one does not.
  const item = createFurniture({ width: 0.3, depth: 0.3, position: [2.2, 1.35] });
  const blocked = () =>
    checkFurniture([item], level).some((issue) => issue.message.includes('débattement'));
  level.walls[0].openings = [{ ...door, swing: -1 }];
  assert.equal(blocked(), true);
  level.walls[0].openings = [{ ...door, swing: -1, leaves: 2 }];
  assert.equal(blocked(), false);
  item.position = [3.5, 0.65];
  assert.equal(blocked(), true);
});

test('a piece stands under the high part of an open flight, not of a solid one', () => {
  const level = structuredClone(room);
  level.stairs = [{ id: 'flight', start: [2, 1], end: [2, 4], width: 0.9, steps: 14, rise: 2.8 }];
  const sofa = createFurniture({ width: 0.4, depth: 0.4, height: 0.74, position: [2, 3] });
  const refused = (position: [number, number]) =>
    checkFurniture([{ ...sofa, position }], level).length > 0;
  assert.ok(refused([2, 3]));
  level.stairs[0].open = true;
  assert.ok(!refused([2, 3]));
  assert.ok(refused([2, 1.6]), 'the boards come down to the seat');
  assert.ok(refused([1.4, 1.04]), 'the newel at the foot is in the way');
  assert.ok(!refused([1.3, 1.04]));
});

test('stairs and floor openings are reported, a shelf above the steps is not', () => {
  const level = structuredClone(room);
  level.stairs = [
    { id: 'flight', start: [2, 1], end: [2, 4], width: 0.9, steps: 14, rise: 2.8 },
  ] as Level['stairs'];
  const messages = (extra: Parameters<typeof createFurniture>[0]) =>
    checkFurniture([createFurniture({ width: 0.4, depth: 0.4, ...extra })], level).map(
      (issue) => `${issue.severity} ${issue.message}`,
    );
  assert.deepEqual(messages({ position: [2, 3] }), ['warning Empiète sur l’escalier.']);
  assert.deepEqual(messages({ position: [2, 1.3], elevation: 1.5, height: 0.3 }), []);
  assert.deepEqual(messages({ position: [4, 3] }), []);
  delete level.stairs;
  level.floorVoids = [
    [
      [1.5, 1],
      [2.5, 1],
      [2.5, 4],
      [1.5, 4],
    ],
  ];
  assert.deepEqual(messages({ position: [2, 3] }), [
    'warning Dépasse au-dessus d’une ouverture du plancher.',
  ]);
  assert.deepEqual(messages({ position: [4, 3] }), []);
});

const partitioned = (): Level => {
  const level = structuredClone(room);
  const half = (id: string, name: string, x0: number, x1: number) => ({
    ...level.rooms[0],
    id,
    name,
    polygon: [
      [x0, 0.3],
      [x1, 0.3],
      [x1, 4.7],
      [x0, 4.7],
    ] as [number, number][],
  });
  level.rooms = [half('west', 'Ouest', 0.3, 2.95), half('east', 'Est', 3.05, 5.7)];
  level.walls.push({ id: 'partition', start: [3, 0.3], end: [3, 4.7], thickness: 0.1 });
  return level;
};
const swingMessages = (level: Level, position: [number, number]) =>
  checkFurniture([createFurniture({ width: 0.3, depth: 0.3, position })], level)
    .map((issue) => issue.message)
    .filter((message) => message.includes('débattement'));

test('door swing warning names both rooms, the furniture side first', () => {
  const level = partitioned();
  const door = { id: 'pass', kind: 'door' as const, offset: 2, width: 0.9, height: 2.1 };
  level.walls[4].openings = [{ ...door, hinge: 'start', swing: 1 }];
  assert.deepEqual(swingMessages(level, [3.4, 2.6]), [
    'Gêne le débattement de la porte « Est » - « Ouest ».',
  ]);
  level.walls[4].openings = [{ ...door, hinge: 'start', swing: -1 }];
  assert.deepEqual(swingMessages(level, [2.6, 2.6]), [
    'Gêne le débattement de la porte « Ouest » - « Est ».',
  ]);
});

test('door swing warning falls back to one room, then to the generic text', () => {
  const level = partitioned();
  level.walls[4].openings = [
    { id: 'pass', kind: 'door', offset: 2, width: 0.9, height: 2.1, hinge: 'start', swing: 1 },
  ];
  level.rooms = [level.rooms[1]];
  assert.deepEqual(swingMessages(level, [3.4, 2.6]), [
    'Gêne le débattement d’une porte de « Est ».',
  ]);
  level.rooms = [];
  assert.deepEqual(swingMessages(level, [3.4, 2.6]), [
    'Gêne le débattement d’une porte de la maison.',
  ]);
});

test('face distances stop at solid walls and furniture, respecting a full-height doorway', () => {
  const item = createFurniture({ width: 1, depth: 1, position: [3, 2.5] });
  const distances = furnitureDistances(item, room, []);
  near(distances.find((d) => d.label === 'Devant')!.distance, 1.7);
  near(distances.find((d) => d.label === 'Derrière')!.distance, 1.7);
  const level = structuredClone(room);
  level.walls[0].openings = [{ id: 'entry', kind: 'door', offset: 2.3, width: 1.4, height: 2.1 }];
  near(furnitureDistances(item, level, []).find((d) => d.label === 'Derrière')!.distance, 2);
  const obstacle = createFurniture({ width: 1, depth: 0.3, position: [3, 3.5] });
  near(
    furnitureDistances(item, room, [obstacle]).find((d) => d.label === 'Devant')!.distance,
    0.35,
  );
});

test('neighbour gaps are real distances, capped and group-aware', () => {
  const table = createFurniture({
    id: 'table',
    kind: 'table',
    width: 1,
    depth: 1,
    position: [3, 2],
  });
  // Diagonal neighbour: none of the 4 rays reaches it, only the real dimension
  // between footprints must appear (corner to corner: 0.14 m).
  const diagonal = createFurniture({
    id: 'side',
    name: 'Table d’appoint',
    kind: 'side-table',
    width: 0.4,
    depth: 0.4,
    position: [3.8, 2.8],
  });
  const gaps = furnitureDistances(table, room, [table, diagonal]);
  const side = gaps.find((d) => d.label === 'Table d’appoint');
  assert.ok(side, 'la cote du voisin diagonal doit exister');
  near(side!.distance, Math.SQRT2 * 0.1);
  // Two chairs of its set are never dimensioned; only the neighbour remains.
  const chairs = [
    { ...createFurniture({ id: 'c1', position: [2.2, 2] }), groupId: 'ensemble' },
    { ...createFurniture({ id: 'c2', position: [3.8, 2] }), groupId: 'ensemble' },
  ];
  const linked = { ...table, groupId: 'ensemble' };
  const withGroup = furnitureDistances(linked, room, [linked, ...chairs, diagonal]);
  assert.equal(
    withGroup.filter((d) => d.label === 'Canapé' || d.label === 'Table').length,
    0,
    'aucun membre de l’ensemble ne doit être coté',
  );
  assert.ok(
    withGroup.some((d) => d.label === 'Table d’appoint'),
    'le voisin hors ensemble reste coté',
  );
  // Beyond one metre, no neighbour dimension.
  const far = createFurniture({ id: 'far', width: 0.4, depth: 0.4, position: [5.2, 4.2] });
  assert.equal(
    furnitureDistances(table, room, [table, far]).filter(
      (d) =>
        d.label !== 'Devant' &&
        d.label !== 'Derrière' &&
        d.label !== 'À gauche' &&
        d.label !== 'À droite',
    ).length,
    0,
  );
});

test('wall snapping retains contact without penetrating a wall', () => {
  const item = createFurniture({ width: 1, depth: 0.6, position: [3, 0.7] });
  const result = snapFurniture(item, room, [], 0.15);
  near(result.position[1], 0.6);
  assert.equal(
    checkFurniture([result], room).some((i) => i.severity === 'error'),
    false,
  );
  const far = createFurniture({ position: [3, 2.5] });
  assert.deepEqual(snapFurniture(far, room, []), far);
});

test('undo/redo isolate snapshots and new edits invalidate the redo branch', () => {
  const a = createFurniture({ position: [3, 2] });
  const history = new FurnitureHistory();
  history.commit([a]);
  const copy = history.items;
  copy[0].position[0] = 100;
  near(history.items[0].position[0], 3);
  history.commit([{ ...a, locked: true }]);
  assert.equal(history.undo(), true);
  assert.equal(history.items[0].locked, false);
  assert.equal(history.redo(), true);
  assert.equal(history.items[0].locked, true);
  history.undo();
  history.commit([{ ...a, name: 'Autre' }]);
  assert.equal(history.canRedo, false);
  history.reset([]);
  assert.equal(history.canUndo, false);
});

test('invalid dimensions, duplicated ids and unsafe clearances are rejected', () => {
  assert.throws(() => createFurniture({ width: -0.1 }));
  assert.throws(() => createFurniture({ height: NaN }));
  const item = createFurniture();
  assert.throws(() => validateFurnitureList([item, item]));
  assert.throws(() => createFurniture({ clearances: { front: -1, back: 0, left: 0, right: 0 } }));
});

test('duplicating with an undefined id creates a fresh id without discarding factory defaults', () => {
  const original = createFurniture({ kind: 'sofa' });
  const duplicate = createFurniture({ ...original, id: undefined, name: 'Copie' });
  assert.notEqual(duplicate.id, original.id);
  assert.equal(duplicate.width, original.width);
  assert.equal(duplicate.name, 'Copie');
  const defaulted = createFurniture({ kind: 'sofa', width: undefined });
  assert.equal(defaulted.width, 2.1);
});

test('an L kitchen keeps its empty corner free and validates appliance positions', () => {
  const kitchen = createFurniture({
    kind: 'kitchen',
    params: {
      runDepth: 0.6,
      runs: [{ length: 3.2, turn: 'right' }, { length: 2.1 }],
      worktopHeight: 0.9,
      worktopColor: '#aa8855',
      slots: [
        { run: 0, offset: 0, width: 0.6, kind: 'fridge' },
        { run: 0, offset: 1.4, width: 0.6, kind: 'hob' },
        { run: 1, offset: 0.8, width: 0.6, kind: 'sink' },
      ],
    },
  });
  near(kitchen.width, 3.2);
  near(kitchen.depth, 2.1);
  assert.equal(kitchen.height, 2.2);
  assert.equal(validateFurnitureList([kitchen]).length, 1);
  assert.throws(() =>
    validateFurnitureList([
      {
        ...kitchen,
        params: {
          ...paramsFor(kitchen, 'kitchen')!,
          slots: [{ run: 1, offset: 2, width: 0.6, kind: 'sink' }],
        },
      },
    ]),
  );
});

test('an L kitchen fits against two walls without filling the free inside corner', () => {
  const kitchen = createFurniture({
    kind: 'kitchen',
    position: [1.9, 1.35],
    params: {
      runs: [{ length: 3.2, turn: 'right' }, { length: 2.1 }],
    },
  });
  const table = createFurniture({ kind: 'table', width: 0.4, depth: 0.4, position: [1, 1.5] });
  assert.deepEqual(
    checkFurniture([kitchen, table], room).filter((i) => i.severity === 'error'),
    [],
  );
  const throughWall = { ...kitchen, position: [1.9, 1.3] as [number, number] };
  assert.ok(checkFurniture([throughWall], room).some((i) => i.severity === 'error'));
});

test('only oven columns accept a boolean microwave option', () => {
  const kitchen = createFurniture({
    kind: 'kitchen',
    params: {
      slots: [{ kind: 'oven', run: 0, offset: 0, width: 0.6, microwave: true }],
    },
  });
  for (const slot of [
    { kind: 'fridge', run: 0, offset: 0, width: 0.6, microwave: true },
    { kind: 'oven', run: 0, offset: 0, width: 0.6, microwave: 'yes' },
  ])
    assert.throws(() =>
      validateFurnitureList([
        { ...kitchen, params: { ...paramsFor(kitchen, 'kitchen'), slots: [slot] } },
      ]),
    );
});

test('a furniture surface and a kitchen worktop surface accept only known materials', () => {
  const kitchen = createFurniture({ kind: 'kitchen' });
  const valid = {
    ...kitchen,
    surface: 'stone',
    params: { ...paramsFor(kitchen, 'kitchen')!, worktopSurface: 'wood' },
  };
  assert.deepEqual(validateFurnitureList([valid])[0], valid);
  for (const surface of ['wood', 'stone', 'gloss'])
    assert.equal(validateFurnitureList([{ ...kitchen, surface }])[0].surface, surface);
  assert.throws(() => validateFurnitureList([{ ...kitchen, surface: 'marble' }]), /matière/i);
  assert.throws(
    () =>
      validateFurnitureList([
        { ...kitchen, params: { ...paramsFor(kitchen, 'kitchen')!, worktopSurface: 'marble' } },
      ]),
    /matière/i,
  );
});

test('a bar stool is a furniture kind of its own, sized for a kitchen counter', () => {
  const stool = createFurniture({ kind: 'stool' });
  assert.equal(stool.name, 'Tabouret haut');
  assert.ok(stool.height > 0.9 && stool.height < 1.1);
  assert.deepEqual(validateFurnitureList([stool])[0], stool);
});

test('a kitchen allows backsplashes and hoods above the worktop while catching column overlaps', () => {
  const kitchen = createFurniture({
    id: 'k',
    kind: 'kitchen',
    position: [3, 1.5],
    height: 2.1,
    params: {
      runDepth: 0.6,
      worktopHeight: 0.9,
      worktopColor: '#b58d62',
      runs: [{ length: 3 }],
      slots: [
        { kind: 'oven', run: 0, offset: 0, width: 0.6 },
        { kind: 'hob', run: 0, offset: 1.2, width: 0.6 },
      ],
    },
  });
  const backsplash = createFurniture({
    id: 'credence',
    kind: 'custom',
    name: 'Crédence',
    position: [3.6, 1.25],
    width: 1.8,
    depth: 0.05,
    height: 0.5,
    elevation: 0.9,
  });
  const hood = createFurniture({
    id: 'hotte',
    kind: 'custom',
    name: 'Hotte',
    position: [3.0, 1.4],
    width: 0.6,
    depth: 0.4,
    height: 0.5,
    elevation: 1.55,
  });
  const issues = checkFurniture([kitchen, backsplash, hood], room);
  assert.deepEqual(
    issues.filter((issue) => issue.message.includes('Chevauche')),
    [],
  );
  const colliding = createFurniture({
    id: 'clash',
    kind: 'custom',
    name: 'Étagère colonne',
    position: [1.8, 1.4],
    width: 0.4,
    depth: 0.3,
    height: 0.4,
    elevation: 1.2,
  });
  const clashIssues = checkFurniture([kitchen, colliding], room);
  assert.ok(clashIssues.some((issue) => issue.message.includes('Chevauche')));
});

test('window proximity inspects 3D kitchen volumes and ignores counters flush at or below the sill', () => {
  const windowed = structuredClone(room);
  windowed.walls[0].openings = [
    { id: 'win', kind: 'window', offset: 2.2, width: 1.6, height: 1.2, sill: 0.9 },
  ];
  const desk = createFurniture({
    id: 'desk-under-win',
    kind: 'desk',
    position: [3.0, 0.65],
    width: 1.4,
    depth: 0.65,
    height: 0.9,
  });
  assert.deepEqual(
    checkFurniture([desk], windowed).filter((issue) => issue.message.includes('vitrage')),
    [],
  );
  const lowKitchen = createFurniture({
    id: 'k-low',
    kind: 'kitchen',
    position: [3.0, 0.6],
    height: 2.1,
    params: {
      runDepth: 0.6,
      worktopHeight: 0.9,
      worktopColor: '#b58d62',
      runs: [{ length: 3 }],
      slots: [
        // Column [1.5..2.1] stays clear of window x [2.2..3.8]; low sink sits under the window.
        { kind: 'fridge', run: 0, offset: 0, width: 0.6 },
        { kind: 'sink', run: 0, offset: 1.1, width: 0.8 },
      ],
    },
  });
  assert.deepEqual(
    checkFurniture([lowKitchen], windowed).filter((issue) => issue.message.includes('vitrage')),
    [],
  );
  const blockedKitchen = createFurniture({
    id: 'k-tall',
    kind: 'kitchen',
    position: [3.0, 0.6],
    height: 2.1,
    params: {
      runDepth: 0.6,
      worktopHeight: 0.9,
      worktopColor: '#b58d62',
      runs: [{ length: 3 }],
      slots: [{ kind: 'fridge', run: 0, offset: 1.2, width: 0.6 }],
    },
  });
  assert.equal(
    checkFurniture([blockedKitchen], windowed).filter((issue) => issue.message.includes('vitrage'))
      .length,
    1,
  );
});

test('validateSectionList enforces 30 sections, 1-60 char trimmed names, and unique id/name', () => {
  assert.deepEqual(validateSectionList([]), []);
  assert.deepEqual(validateSectionList([{ id: 's1', name: '  Coin repas  ' }]), [
    { id: 's1', name: 'Coin repas' },
  ]);
  const thirty = Array.from({ length: 30 }, (_, i) => ({ id: `s-${i}`, name: `Section ${i + 1}` }));
  assert.equal(validateSectionList(thirty).length, 30);
  assert.throws(
    () => validateSectionList([...thirty, { id: 's-30', name: 'Section 31' }]),
    /30 sections/,
  );
  assert.throws(() => validateSectionList([{ id: '', name: 'Salon' }]));
  assert.throws(() => validateSectionList([{ id: 'a'.repeat(101), name: 'Salon' }]));
  assert.throws(() =>
    validateSectionList([
      { id: 's1', name: 'Salon' },
      { id: 's1', name: 'Bureau' },
    ]),
  );
  assert.throws(() => validateSectionList([{ id: 's1', name: '   ' }]), /1 à 60/);
  assert.throws(() => validateSectionList([{ id: 's1', name: 'a'.repeat(61) }]), /1 à 60/);
  assert.throws(() =>
    validateSectionList([
      { id: 's1', name: 'Salon' },
      { id: 's2', name: ' salon ' },
    ]),
  );
});

test('validateFurnitureList validates sectionId format and rejects dangling section references', () => {
  const sections = validateSectionList([{ id: 'sec-1', name: 'Salon' }]);
  const sofa = createFurniture({ id: 'sofa', kind: 'sofa', sectionId: 'sec-1' });
  assert.equal(validateFurnitureList([sofa], sections)[0].sectionId, 'sec-1');
  assert.throws(() => validateFurnitureList([{ ...sofa, sectionId: '' }]));
  assert.throws(() => validateFurnitureList([{ ...sofa, sectionId: 'a'.repeat(101) }]));
  assert.throws(
    () => validateFurnitureList([{ ...sofa, sectionId: 'missing' }], sections),
    /section introuvable/,
  );
  assert.equal(
    validateFurnitureList([createFurniture({ id: 'plain' })], sections)[0].sectionId,
    undefined,
  );
});

test('FurnitureHistory tracks items and sections atomically and deleting a section ungroups without deleting furniture', () => {
  const sofa = createFurniture({ id: 'sofa', kind: 'sofa', position: [3, 2] });
  const table = createFurniture({ id: 'table', kind: 'table', position: [1, 1] });
  const history = new FurnitureHistory([sofa, table], []);
  const s1 = createFurnitureSection('Salon', history.sections);
  const s2 = createFurnitureSection('Salle à manger', [s1]);
  history.commit(
    [
      { ...sofa, sectionId: s1.id },
      { ...table, sectionId: s2.id },
    ],
    [s1, s2],
  );
  assert.equal(history.sections.length, 2);
  // Subsequent item-only commit preserves sections.
  history.commit([
    { ...sofa, sectionId: s1.id, locked: true },
    { ...table, sectionId: s2.id },
  ]);
  assert.equal(history.sections.length, 2);
  // Deleting a section ungroups its items in 1 undo step without deleting furniture.
  const deleted = deleteFurnitureSection(history.items, history.sections, s1.id);
  history.commit(deleted.items, deleted.sections);
  assert.equal(history.sections.length, 1);
  assert.equal(history.items.length, 2);
  assert.equal(history.items.find((i) => i.id === 'sofa')!.sectionId, undefined);
  assert.equal(history.items.find((i) => i.id === 'table')!.sectionId, s2.id);

  assert.equal(history.undo(), true);
  assert.equal(history.sections.length, 2);
  assert.equal(history.items.find((i) => i.id === 'sofa')!.sectionId, s1.id);
  assert.equal(history.redo(), true);
  assert.equal(history.sections.length, 1);
  assert.equal(history.items.find((i) => i.id === 'sofa')!.sectionId, undefined);

  const leakedSections = history.sections;
  leakedSections[0].name = 'Mutated';
  assert.equal(history.sections[0].name, 'Salle à manger');

  history.reset([sofa], []);
  assert.deepEqual(history.sections, []);
  assert.equal(history.canUndo, false);
});

test('solidVolumes lets a bar stool tuck under an elevated counter top while catching backrest clashes', () => {
  const counter = createFurniture({
    id: 'counter',
    kind: 'custom',
    name: 'Plateau',
    position: [3, 3.5],
    width: 2,
    depth: 1,
    height: 0.05,
    elevation: 0.87,
  });
  // Facing +Z (rotation 0): backrest is on the -Z outer side, seat clears the 0.87 m underside.
  const tucked = createFurniture({
    id: 'stool',
    kind: 'stool',
    name: 'Tabouret',
    position: [3, 2.87],
    width: 0.4,
    depth: 0.4,
    height: 1.015,
    rotation: 0,
  });
  assert.deepEqual(
    checkFurniture([counter, tucked], room).filter((i) => i.message.includes('Chevauche')),
    [],
  );
  // Turned 180°, the backrest sits on the +Z side inside the counter top.
  const reversed = { ...tucked, rotation: Math.PI };
  assert.ok(checkFurniture([counter, reversed], room).some((i) => i.message.includes('Chevauche')));
  // Pushed far enough under that the backrest enters the counter top.
  const deep = { ...tucked, position: [3, 3.19] as [number, number] };
  assert.ok(checkFurniture([counter, deep], room).some((i) => i.message.includes('Chevauche')));
});

test('solidVolumes lets a chair tuck under a table between its legs while catching leg and backrest clashes', () => {
  const table = createFurniture({
    id: 'table',
    kind: 'table',
    name: 'Table',
    position: [3, 3],
    width: 1.8,
    depth: 0.9,
    height: 0.75,
  });
  const tucked = createFurniture({
    id: 'chair',
    kind: 'chair',
    name: 'Chaise',
    position: [3, 2.5],
    width: 0.45,
    depth: 0.5,
    height: 0.85,
    rotation: 0,
  });
  assert.deepEqual(
    checkFurniture([table, tucked], room).filter((i) => i.message.includes('Chevauche')),
    [],
  );
  // Sliding sideways into the table's corner leg clashes.
  const hitsLeg = { ...tucked, position: [2.18, 2.55] as [number, number] };
  assert.ok(checkFurniture([table, hitsLeg], room).some((i) => i.message.includes('Chevauche')));
  // Pushing the backrest into the tabletop clashes.
  const hitsTop = { ...tucked, position: [3, 2.85] as [number, number] };
  assert.ok(checkFurniture([table, hitsTop], room).some((i) => i.message.includes('Chevauche')));
});

test('validateFurnitureList allows thin custom pieces down to 5 mm while keeping 5 cm minimum for other kinds', () => {
  const panel = createFurniture({
    id: 'front',
    kind: 'custom',
    width: 0.6,
    depth: 0.01,
    height: 0.76,
  });
  const mat = createFurniture({
    id: 'mat',
    kind: 'custom',
    width: 0.42,
    depth: 0.45,
    height: 0.005,
  });
  assert.equal(validateFurnitureList([panel, mat]).length, 2);
  assert.throws(() => validateFurnitureList([{ ...mat, height: 0.004 }]), /0,5 cm/);
  assert.throws(
    () => validateFurnitureList([createFurniture({ id: 't', kind: 'table', depth: 0.04 })]),
    /5 cm/,
  );
});

test('the demo house places the kitchen fridge flush at run start and faces the upstairs bed into the room', async () => {
  const raw = JSON.parse(
    await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
  );
  const project = validateProject(structuredClone(raw));
  const variant = raw.furnishing.variants.variants[0];
  for (const level of project.levels) {
    const items = validateFurnitureList(variant.levels[level.id] ?? []);
    assert.deepEqual(checkFurniture(items, level), []);
  }
  const rdcItems = validateFurnitureList(variant.levels['studio-rdc']);
  const kitchen = rdcItems.find((item) => item.id === 'demo-cuisine')!;
  const fridge = paramsFor(kitchen, 'kitchen')!.slots.find((slot) => slot.kind === 'fridge')!;
  assert.equal(fridge.offset, 0);
  const kitchenBox = polygonBounds(footprintParts(kitchen).flat());
  assert.ok(kitchenBox.minX >= 2.4 && kitchenBox.minX <= 2.41, `minX=${kitchenBox.minX}`);
  assert.ok(kitchenBox.minZ >= 0.3 && kitchenBox.minZ <= 0.31, `minZ=${kitchenBox.minZ}`);

  const etageItems = validateFurnitureList(variant.levels['studio-etage']);
  const bed = etageItems.find((item) => item.id === 'demo-lit')!;
  const head = localToWorld(bed, 0, -1);
  assert.ok(
    head[0] - bed.position[0] < -0.9,
    `expected bed headboard west, got dx=${head[0] - bed.position[0]}`,
  );

  const shower = rdcItems.find((item) => item.id === 'demo-douche')!;
  assert.ok(
    showerOpening(shower, 'front') >= 0.55,
    `expected front walk-in opening >= 0.55 m, got ${showerOpening(shower, 'front')}`,
  );
  assert.equal(showerOpening(shower, 'right'), 0);
});

test('shower window proximity only counts its tray, glass panels and column', () => {
  const windowed = (sill: number, height: number) => {
    const level = structuredClone(room);
    level.walls[0].openings = [
      { id: 'win', kind: 'window', offset: 2.2, width: 1.6, height, sill },
    ];
    return level;
  };
  const glassWarnings = (items: ReturnType<typeof createFurniture>[], level: Level) =>
    checkFurniture(items, level).filter((issue) => issue.message.includes('vitrage'));
  // Window wall on the shower's left; the only panel is on the right, opposite.
  const sideShower = createFurniture({
    kind: 'shower',
    position: [3, 0.75],
    rotation: -Math.PI / 2,
    width: 0.9,
    depth: 1.6,
    height: 2,
    params: { tray: 0.03, panels: ['right'] },
  });
  assert.equal(glassWarnings([sideShower], windowed(1.1, 1.05)).length, 0);
  // Window on the back wall; the column stays clear of the 12 cm zone.
  const backShower = createFurniture({
    kind: 'shower',
    position: [3, 1.07],
    width: 1.22,
    depth: 1.3,
    height: 2,
    params: { tray: 0.03, panels: ['front'] },
  });
  assert.equal(glassWarnings([backShower], windowed(1.2, 0.95)).length, 0);
  // A glass panel on the window wall itself still warns.
  const panelOnWindow = createFurniture({
    kind: 'shower',
    position: [3, 1],
    width: 1.22,
    depth: 1.3,
    height: 2,
    params: { tray: 0.03, panels: ['back'] },
  });
  assert.equal(glassWarnings([panelOnWindow], windowed(1.2, 0.95)).length, 1);
  // The full shower volume still collides with a wall-hung piece.
  const vanity = createFurniture({
    id: 'wall-vanity',
    kind: 'custom',
    name: 'Vasque',
    position: [3, 1.07],
    width: 0.5,
    depth: 0.4,
    height: 0.5,
    elevation: 0.4,
  });
  assert.ok(
    checkFurniture([backShower, vanity], windowed(1.2, 0.95)).some((issue) =>
      issue.message.includes('Chevauche'),
    ),
  );
});

test('a level holds up to 400 pieces', () => {
  const items = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      ...createFurniture({ kind: 'custom' }),
      id: `p${i}`,
    }));
  assert.equal(validateFurnitureList(items(400)).length, 400);
  assert.throws(() => validateFurnitureList(items(401)), /400 meubles/);
});
