import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkFurniture } from '../src/furniture/checks';
import { createFurniture, paramsFor, type KitchenConfiguration } from '../src/furniture/model';
import { frontHeights, splashbackSpans } from '../src/furniture/categories/kitchen/model';
import {
  packShareDocument,
  unpackShareDocument,
  type ShareDocument,
} from '../src/model/linkPacker';
import type { Level } from '../src/model/types';
import { validateProject } from '../src/model/validate';

const level: Level = {
  id: 'kitchen',
  name: 'Cuisine',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [6, 0],
    [6, 6],
    [0, 6],
  ],
  walls: [],
  rooms: [],
  lights: [],
  spawn: { position: [3, 5], yaw: 0 },
};

const kitchen = (params: Partial<KitchenConfiguration>, height = 2.2) =>
  createFurniture({ id: 'k', kind: 'kitchen', height, position: [3, 3], params });
/** 2.4 m of worktop, 60 cm of it over free legs at the 0 cm end. */
const island: Partial<KitchenConfiguration> = {
  runDepth: 0.9,
  runs: [{ length: 2.4 }],
  island: { overhang: { start: 0.6, end: 0 }, panels: { end: 'worktop' }, legs: true },
};
const splashback = { heights: [0.2, 0.1], thickness: 0.03, color: '#a07050' };

test('a stool slides under an island overhang, not into its units', () => {
  const clash = (x: number) =>
    checkFurniture(
      [
        kitchen(island, 0.92),
        createFurniture({
          id: 's',
          kind: 'stool',
          width: 0.3,
          depth: 0.3,
          height: 0.7,
          position: [x, 3],
        }),
      ],
      level,
    ).some(({ severity }) => severity === 'error');
  assert.equal(clash(2.15), false);
  assert.equal(clash(2.6), true);
});

test('a splashback follows each run, rises behind the hob and stops at the columns', () => {
  const k = paramsFor(
    kitchen({
      runs: [{ length: 3, turn: 'right' }, { length: 2 }],
      slots: [
        { kind: 'fridge', run: 0, offset: 0, width: 0.6 },
        { kind: 'hob', run: 0, offset: 1.5, width: 0.6 },
      ],
      splashback: { ...splashback, hob: { height: 0.7, width: 0.9 } },
    }),
    'kitchen',
  )!;
  const rounded = (run: number) =>
    splashbackSpans(k, run).map(({ from, to, height }) =>
      [from, to, height].map((value) => Number(value.toFixed(3))),
    );
  assert.deepEqual(rounded(0), [
    [0.6, 1.35, 0.2],
    [1.35, 2.25, 0.7],
    [2.25, 3, 0.2],
  ]);
  assert.deepEqual(rounded(1), [[0.03, 2, 0.1]]);
});

test('stated drawer heights hold, and the top front takes what they leave', () => {
  const front = { run: 0, offset: 0, width: 0.9, kind: 'drawers' as const, drawers: 2 };
  const heights = frontHeights({ ...front, heights: [0.46, 0.27] }, 0.76);
  assert.deepEqual(
    heights.map((height) => Number(height.toFixed(3))),
    [0.46, 0.3],
  );
  const shared = frontHeights(front, 0.78);
  assert.ok(shared[0] > shared[1] && Math.abs(shared[0] + shared[1] - 0.78) < 1e-9);
});

test('impossible kitchens are refused with their reason', () => {
  const front = { run: 0, offset: 0, width: 0.6, kind: 'door' as const };
  const refused: [Partial<KitchenConfiguration>, RegExp][] = [
    [{ ...island, runs: [{ length: 2, turn: 'left' }, { length: 2 }] }, /un seul tronçon/],
    [{ ...island, splashback: { ...splashback, heights: [0.1] } }, /ni crédence/],
    [{ ...island, slots: [{ kind: 'sink', run: 0, offset: 0, width: 0.6 }] }, /au-dessus/],
    [{ splashback: { ...splashback, heights: [2] } }, /crédence/],
    [{ ...island, fronts: [front] }, /débord/],
    [
      { runs: [{ length: 3, turn: 'right' }, { length: 2 }], fronts: [{ ...front, run: 1 }] },
      /angle/,
    ],
    [{ worktopThickness: 0.5 }, /épaisseur/i],
    [{ fronts: [{ ...front, offset: 3 }] }, /tronçon/],
    [{ fronts: [{ ...front, back: true }] }, /tronçon/],
    [{ fronts: [front, { ...front, offset: 0.3 }] }, /chevauchent/],
    [{ fronts: [{ ...front, kind: 'drawers', drawers: 2, heights: [0.3] }] }, /par tiroir/],
    [{ fronts: [{ ...front, kind: 'drawers', drawers: 1, heights: [0.9] }] }, /par tiroir/],
    [{ slots: [{ kind: 'sink', run: 0, offset: 0, width: 0.6, lowerDoor: 0.5 }] }, /réfrigérateur/],
  ];
  for (const [params, reason] of refused) assert.throws(() => kitchen(params), reason);
});

test('every kitchen setting survives a share link', () => {
  const project = validateProject(
    JSON.parse(readFileSync('public/projects/maison-atelier.json', 'utf8')),
  );
  const pieces = [
    kitchen({}),
    kitchen({
      runs: [{ length: 3, turn: 'right' }, { length: 2 }],
      worktopThickness: 0.03,
      slots: [
        { kind: 'fridge', run: 0, offset: 0, width: 0.6, lowerDoor: 0.55 },
        { kind: 'hob', run: 0, offset: 1.5, width: 0.6 },
      ],
      splashback: { ...splashback, surface: 'wood', hob: { height: 0.7, width: 0.9 } },
      fronts: [
        { run: 0, offset: 0.7, width: 0.6, kind: 'drawers', drawers: 2, heights: [0.4, 0.35] },
        { run: 1, offset: 1, width: 0.5, kind: 'door' },
      ],
    }),
    kitchen(
      { ...island, fronts: [{ run: 0, offset: 1, width: 0.6, kind: 'door', back: true }] },
      0.92,
    ),
  ];
  const levels = Object.fromEntries(project.levels.map(({ id }) => [id, []]));
  const packed = packShareDocument({
    ...project,
    furnishing: { version: 3, levels: { ...levels, [project.levels[0].id]: pieces } },
  });
  const [read] = Object.values((unpackShareDocument(packed) as ShareDocument).furnishing!.levels);
  assert.deepEqual(
    read.map(({ params }) => params),
    pieces.map(({ params }) => params),
  );
});

test('a share link rounding a splashback up to the ceiling of its kitchen still opens', () => {
  // Height 2.2004, worktop 0.8996: rounded to the millimetre, they leave 1.3 m for 1.301 m.
  assert.doesNotThrow(() =>
    kitchen({ worktopHeight: 0.9, splashback: { ...splashback, heights: [1.301] } }),
  );
});
