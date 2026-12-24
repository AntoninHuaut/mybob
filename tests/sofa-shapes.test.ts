import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FurnitureLayer } from '../src/furniture/layer';
import { measurementsFromForm } from '../src/furniture/measurements';
import { validateFurnishing } from '../src/furniture/layouts';
import { encodeShareLinkHash } from '../src/model/shareLink';
import { validateProject } from '../src/model/validate';
import type { FurnitureItem, SofaConfiguration, SofaUpholstery } from '../src/furniture/model';
import type { HouseProject } from '../src/model/types';
import { paramsFor } from '../src/furniture/model';
import { decodePlanLink } from './planLinks';
import test from 'node:test';
import {
  createFurniture,
  footprint,
  footprintParts,
  FURNITURE_PRESETS,
  validateFurnitureList,
} from '../src/furniture/model';
import { checkFurniture, polygonsOverlap } from '../src/furniture/checks';
import {
  constrainFurnitureDrag,
  findFurniturePlacement,
  getBuildingPlacementIssues,
} from '../src/furniture/placement';
import { polygonArea } from '../src/model/geometry';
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
const lSofa = () =>
  createFurniture({
    kind: 'sofa',
    width: 3,
    depth: 2,
    height: 0.85,
    position: [3, 3],
    params: { shape: 'corner', side: 'left', seatDepth: 0.8, returnWidth: 1 },
  });

test('corner and chaise have real occupied L footprints, with the empty corner excluded', () => {
  for (const shape of ['corner', 'chaise'] as const) {
    const sofa = lSofa();
    paramsFor(sofa, 'sofa')!.shape = shape;
    const parts = footprintParts(sofa);
    assert.equal(parts.length, 2);
    assert.ok(Math.abs(parts.reduce((a, p) => a + polygonArea(p), 0) - 3.6) < 0.0001);
    assert.equal(polygonsOverlap(parts[0], parts[1]), false);
    const table = createFurniture({
      kind: 'coffee-table',
      width: 0.4,
      depth: 0.4,
      height: 0.4,
      position: [3.75, 3.4],
    });
    assert.ok(
      polygonsOverlap(footprint(sofa), footprint(table)),
      'the bounding rectangle alone would be too conservative',
    );
    assert.equal(
      checkFurniture([sofa, table], level).some((i) => i.severity === 'error'),
      false,
    );
    table.position = [2, 3.4];
    assert.ok(checkFurniture([sofa, table], level).some((i) => i.severity === 'error'));
  }
});

test('left return is local negative X and follows rotation while overall dimensions stay unchanged', () => {
  const sofa = lSofa();
  const extension = footprintParts(sofa)[1];
  assert.ok(extension.every((p) => p[0] <= 2.5));
  paramsFor(sofa, 'sofa')!.side = 'right';
  assert.ok(footprintParts(sofa)[1].every((p) => p[0] >= 3.5));
  sofa.rotation = Math.PI / 2;
  assert.ok(footprintParts(sofa)[1].every((p) => p[1] <= 2.5));
  assert.equal(sofa.width, 3);
  assert.equal(sofa.depth, 2);
});

test('the actual L can fit a concave outline even when the unused bounding corner is outside', () => {
  const notch = structuredClone(level);
  notch.outline = [
    [0, 0],
    [6, 0],
    [6, 2.8],
    [2.5, 2.8],
    [2.5, 6],
    [0, 6],
  ];
  assert.equal(getBuildingPlacementIssues(lSofa(), notch).length, 0);
  const ordinary = createFurniture({ kind: 'sofa', width: 3, depth: 2, position: [3, 3] });
  assert.ok(getBuildingPlacementIssues(ordinary, notch).some((i) => i.message.includes('contour')));
});

test('swept constraints allow a wall in the empty corner but block the occupied arm', () => {
  const emptyCorner = structuredClone(level);
  emptyCorner.walls = [{ id: 'short', start: [4, 3.1], end: [4, 3.8], thickness: 0.07 }];
  const origin = lSofa();
  origin.position = [2.5, 3];
  const target = { ...origin, position: [3, 3] as [number, number] };
  assert.deepEqual(constrainFurnitureDrag(origin, target, emptyCorner).position, target.position);
  const partition = structuredClone(level);
  partition.walls = [{ id: 'partition', start: [5, 0], end: [5, 8], thickness: 0.07 }];
  const result = constrainFurnitureDrag(lSofa(), { ...lSofa(), position: [7, 3] }, partition);
  assert.ok(result.position[0] < 3.5);
  assert.equal(getBuildingPlacementIssues(result, partition).length, 0);
});

test('automatic placement can put a table in the unoccupied inside corner of an L', () => {
  const sofa = lSofa();
  const table = createFurniture({
    kind: 'coffee-table',
    width: 0.4,
    depth: 0.4,
    position: [3.75, 3.4],
  });
  assert.deepEqual(
    findFurniturePlacement(table, level, [sofa], 'inside')?.position,
    table.position,
  );
});

test('a television above its stand does not collide, but a lowered television does', () => {
  const stand = createFurniture({ kind: 'tv-stand', position: [3, 3] });
  const tv = createFurniture({ kind: 'tv', position: [3, 3] });
  assert.equal(tv.elevation, 0.6);
  assert.equal(
    checkFurniture([stand, tv], level).some((i) => i.severity === 'error'),
    false,
  );
  assert.deepEqual(findFurniturePlacement(tv, level, [stand], 'inside')?.position, tv.position);
  tv.elevation = 0.5;
  assert.ok(checkFurniture([stand, tv], level).some((i) => i.severity === 'error'));
  tv.elevation = 2;
  assert.ok(getBuildingPlacementIssues(tv, level).some((i) => i.message.includes('plafond')));
});

test('elevation participates in lintel constraints and continuous dragging', () => {
  const doorway = structuredClone(level);
  doorway.walls = [
    {
      id: 'wall',
      start: [5, 0],
      end: [5, 8],
      thickness: 0.07,
      openings: [{ id: 'door', kind: 'door', offset: 2, width: 2, height: 2.04 }],
    },
  ];
  const tv = createFurniture({
    kind: 'tv',
    width: 0.7,
    depth: 0.1,
    height: 0.5,
    elevation: 1.2,
    position: [3, 3],
  });
  assert.deepEqual(
    constrainFurnitureDrag(tv, { ...tv, position: [7, 3] }, doorway).position,
    [7, 3],
  );
  tv.elevation = 1.8;
  const stopped = constrainFurnitureDrag(tv, { ...tv, position: [7, 3] }, doorway);
  assert.ok(stopped.position[0] < 5);
  assert.equal(getBuildingPlacementIssues(stopped, doorway).length, 0);
});

test('variants and elevation validate without altering legacy rectangular sofas', () => {
  const old = createFurniture({ kind: 'sofa' });
  assert.equal(old.width, 2.1);
  assert.equal(old.depth, 0.9);
  assert.equal(old.params, undefined);
  assert.equal(footprintParts(old).length, 1);
  const defaultL = createFurniture({ kind: 'sofa', params: { shape: 'corner', side: 'right' } });
  assert.equal(defaultL.width, 2.8);
  assert.equal(defaultL.depth, 1.8);
  assert.ok(paramsFor(defaultL, 'sofa')!.seatDepth > 0);
  assert.throws(() => createFurniture({ kind: 'table', params: { shape: 'corner' } }));
  assert.throws(() => createFurniture({ kind: 'sofa', params: { seatDepth: 10 } }));
  assert.throws(() => createFurniture({ kind: 'sofa', params: { returnWidth: 10 } }));
  assert.throws(() => createFurniture({ elevation: -0.01 }));
  assert.throws(() => createFurniture({ elevation: Infinity }));
  for (const kind of [
    'tv-stand',
    'tv',
    'coffee-table',
    'bookcase',
    'ottoman',
    'side-table',
  ] as const) {
    assert.ok(FURNITURE_PRESETS[kind]);
    assert.equal(validateFurnitureList([createFurniture({ kind })])[0].kind, kind);
  }
});

const upholstery: SofaUpholstery = {
  seats: 2,
  seatHeight: 0.45,
  backHeight: 0.72,
  headrests: true,
  armWidth: 0.24,
  armHeight: 0.62,
};
const upholsteredChaise: SofaConfiguration = {
  shape: 'chaise',
  side: 'right',
  seatDepth: 1.08,
  returnWidth: 0.95,
  upholstery,
};
const chaise = (params: SofaConfiguration = upholsteredChaise) =>
  createFurniture({
    kind: 'sofa',
    width: 2.6,
    depth: 1.62,
    height: 0.98,
    color: '#772c10',
    params,
  });

test('a shaped sofa keeps its upholstery, and absurd upholstery is refused', () => {
  assert.deepEqual(paramsFor(chaise(), 'sofa'), upholsteredChaise);
  const refused = (overrides: Partial<SofaUpholstery>) =>
    assert.throws(
      () => chaise({ ...upholsteredChaise, upholstery: { ...upholstery, ...overrides } }),
      /mesures/i,
    );
  refused({ seats: 0 });
  refused({ seats: 1.5 });
  refused({ seats: 7 });
  refused({ seatHeight: 0.1 });
  refused({ seatHeight: 0.8 });
  refused({ backHeight: 1.2 });
  refused({ armHeight: 0.3 });
  refused({ armHeight: 1.2 });
  refused({ armWidth: 0.01 });
  refused({ armWidth: 0.9 });
  refused({ headrests: 'yes' as never });
});

test('sofa upholstery survives the share link, and a plain shape stays plain', async () => {
  const project: HouseProject = validateProject(
    JSON.parse(readFileSync('public/projects/maison-atelier.json', 'utf8')),
  );
  const levelId = project.levels[0].id;
  const plain: SofaConfiguration = {
    shape: 'corner',
    side: 'left',
    seatDepth: 0.8,
    returnWidth: 1,
  };
  const items = [chaise(), chaise(plain)];
  const furnishing = validateFurnishing(
    { version: 3, levels: { [levelId]: items } },
    project.levels.map((level) => level.id),
  );
  const decoded = await decodePlanLink(await encodeShareLinkHash({ ...project, furnishing }));
  const unpacked = Object.values(decoded.document.furnishing!.levels)[0] as FurnitureItem[];
  assert.deepEqual(paramsFor(unpacked[0], 'sofa'), upholsteredChaise);
  assert.deepEqual(paramsFor(unpacked[1], 'sofa'), plain);
});

test('the sofa form reads upholstery only when its box is ticked', () => {
  const data = new FormData();
  for (const [name, value] of Object.entries({
    width: '260',
    depth: '108',
    height: '98',
    sofaShape: 'chaise',
    sofaSide: 'right',
    returnDepth: '162',
    returnWidth: '95',
    sofaSeats: '2',
    sofaSeatHeight: '45',
    sofaBackHeight: '72',
    sofaArmWidth: '24',
    sofaArmHeight: '62',
  }))
    data.set(name, value);
  assert.equal(
    paramsFor({ kind: 'sofa', params: measurementsFromForm(data, 'sofa').params } as never, 'sofa')
      ?.upholstery,
    undefined,
  );
  data.set('sofaUpholstery', 'on');
  data.set('sofaHeadrests', 'on');
  assert.deepEqual(measurementsFromForm(data, 'sofa').params, upholsteredChaise);
});

test('an upholstered sofa stands on a plinth instead of wooden legs', () => {
  const project: HouseProject = validateProject(
    JSON.parse(readFileSync('public/projects/maison-atelier.json', 'utf8')),
  );
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const layer = new FurnitureLayer(scene, project.levels[0]);
  const plain = chaise({ ...upholsteredChaise, upholstery: undefined });
  const upholstered = chaise();
  layer.setItems([plain, upholstered]);
  const finishes = (item: FurnitureItem) =>
    scene.meshes.filter(
      (mesh) => mesh.metadata?.kind === 'furniture' && mesh.metadata?.id === item.id,
    ).length;
  // Plain: fabric, cushions and wooden legs; upholstered: one cloth all over.
  assert.equal(finishes(plain), 3);
  assert.equal(finishes(upholstered), 1);
  for (const shape of ['chaise', 'corner'] as const)
    for (const side of ['left', 'right'] as const) {
      const item = chaise({ ...upholsteredChaise, shape, side });
      layer.setItems([item]);
      const normals = scene.meshes
        .filter((m) => m.metadata?.id === item.id)
        .flatMap((m) => Array.from(m.getVerticesData('normal') ?? []));
      assert.ok(normals.length > 0 && normals.every(Number.isFinite));
      assert.ok(
        normals.filter((n) => Math.abs(n) > 0.4 && Math.abs(n) < 0.9).length > 100,
        'cushion edges carry intermediate normals',
      );
    }
  layer.dispose();
  scene.dispose();
  engine.dispose();
});

test('an upholstered sofa stays inside its size at the narrowest accepted returns and seats', () => {
  const project = validateProject(
    JSON.parse(readFileSync('public/projects/maison-atelier.json', 'utf8')),
  );
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const layer = new FurnitureLayer(scene, project.levels[0]);
  const smallest: SofaUpholstery = {
    ...upholstery,
    seatHeight: 0.2,
    armHeight: 0.3,
    backHeight: 0.4,
  };
  try {
    for (const shape of ['chaise', 'corner'] as const)
      for (const side of ['left', 'right'] as const)
        for (const [returnWidth, seatDepth, armWidth] of [
          [0.2, 1.08, 0.3],
          [0.95, 0.2, 0.24],
          [0.2, 0.2, 1],
          [0.4, 0.5, 0.05],
        ])
          for (const cushions of [upholstery, smallest]) {
            const item = chaise({
              ...upholsteredChaise,
              shape,
              side,
              returnWidth,
              seatDepth,
              upholstery: { ...cushions, armWidth },
            });
            layer.setItems([item]);
            const meshes = scene.meshes.filter(
              (mesh) => mesh.metadata?.kind === 'furniture' && mesh.metadata.id === item.id,
            );
            assert.ok(meshes.length);
            const half = [item.width / 2, item.depth / 2];
            for (const mesh of meshes) {
              const points = mesh.getVerticesData('position')!;
              for (let i = 0; i < points.length; i += 3)
                for (const [axis, limit] of [
                  [0, half[0]],
                  [2, half[1]],
                ])
                  assert.ok(
                    Math.abs(points[i + axis]) <= limit + 0.001,
                    `${shape} ${side} ${returnWidth}/${seatDepth}/${armWidth}: ${points[i + axis]}`,
                  );
            }
          }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
