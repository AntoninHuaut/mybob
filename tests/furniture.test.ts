import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFurniture,
  footprint,
  FurnitureHistory,
  loadLayout,
  saveLayout,
  validateFurnitureList,
  layoutStorageKey,
} from '../src/furniture/model';
import {
  checkFurniture,
  furnitureDistances,
  polygonsOverlap,
  snapFurniture,
} from '../src/furniture/checks';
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

test('saved layouts stay isolated by project and level, and storage failures are explicit', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const entries = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
    },
  });
  try {
    const a = createFurniture({ name: 'Projet A' });
    saveLayout('a', 'rdc', [a]);
    saveLayout('b', 'rdc', []);
    assert.equal(loadLayout('a', 'rdc')[0].name, 'Projet A');
    assert.deepEqual(loadLayout('b', 'rdc'), []);
    assert.deepEqual(loadLayout('a', 'etage'), []);
    assert.notEqual(layoutStorageKey('a:b', 'c'), layoutStorageKey('a', 'b:c'));
    entries.set(layoutStorageKey('a', 'rdc'), '{oops');
    assert.throws(() => loadLayout('a', 'rdc'), /illisible/);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        setItem() {
          throw new Error('quota');
        },
      },
    });
    assert.throws(() => saveLayout('a', 'rdc', [a]), /mémoire locale/);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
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
    kitchen: {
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
        kitchen: {
          ...kitchen.kitchen!,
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
    kitchen: {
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
    kitchen: {
      slots: [{ kind: 'oven', run: 0, offset: 0, width: 0.6, microwave: true }],
    },
  });
  for (const slot of [
    { kind: 'fridge', run: 0, offset: 0, width: 0.6, microwave: true },
    { kind: 'oven', run: 0, offset: 0, width: 0.6, microwave: 'yes' },
  ])
    assert.throws(() =>
      validateFurnitureList([{ ...kitchen, kitchen: { ...kitchen.kitchen, slots: [slot] } }]),
    );
});

test('a furniture surface and a kitchen worktop surface accept only known materials', () => {
  const kitchen = createFurniture({ kind: 'kitchen' });
  const valid = {
    ...kitchen,
    surface: 'stone',
    kitchen: { ...kitchen.kitchen!, worktopSurface: 'wood' },
  };
  assert.deepEqual(validateFurnitureList([valid])[0], valid);
  for (const surface of ['wood', 'stone', 'gloss'])
    assert.equal(validateFurnitureList([{ ...kitchen, surface }])[0].surface, surface);
  assert.throws(() => validateFurnitureList([{ ...kitchen, surface: 'marble' }]), /matière/i);
  assert.throws(
    () =>
      validateFurnitureList([
        { ...kitchen, kitchen: { ...kitchen.kitchen!, worktopSurface: 'marble' } },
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
    kitchen: {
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
    kitchen: {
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
    kitchen: {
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
