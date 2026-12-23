import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import {
  ceilingHeightAt,
  ceilingProfile,
  ceilingSteps,
  ceilingTriangles,
  headroom,
  lowestCeiling,
  roofWindowWells,
} from '../src/model/ceiling';
import { pointInPolygon } from '../src/model/geometry';
import { validateProject } from '../src/model/validate';
import { polygonArea } from '../src/model/geometry';
import {
  packShareDocument,
  unpackShareDocument,
  type ShareDocument,
} from '../src/model/linkPacker';
import { buildHouse } from '../src/scene/buildHouse';
import { addDormer } from '../src/model/roofDormer';
import { buildRoof } from '../src/model/roofGenerate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { Materials } from '../src/scene/materials';
import type { CeilingSlope, HouseProject, Level, Point2 } from '../src/model/types';

const studio = (): HouseProject => {
  const project = JSON.parse(
    readFileSync('public/projects/studio-demo.json', 'utf8'),
  ) as HouseProject & {
    furnishing?: unknown;
  };
  const ground = structuredClone(project.levels[0]);
  delete ground.stairs;
  for (const wall of ground.walls) if (wall.id === 'studio-e') delete wall.openings;
  delete project.site;
  delete project.flues;
  delete project.furnishing;
  project.levels = [ground];
  return project;
};

const near = (actual: number, expected: number, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);

test('the lowest ceiling is found inside a footprint, not only at its corners', () => {
  const level = attic([
    {
      id: 'dip',
      start: [5, 1],
      end: [3, 1],
      height: 1.5,
      rise: 1,
      extent: [
        [3, 1],
        [5, 1],
        [5, 2],
        [3, 2],
      ],
    },
  ]);
  const wide: Point2[] = [
    [1, 0.5],
    [7, 0.5],
    [7, 3],
    [1, 3],
  ];
  near(lowestCeiling(level, wide), 1.5, 0.003);
  // Next to the slope, touching it: the flat ceiling.
  near(
    lowestCeiling(level, [
      [5, 0.5],
      [7, 0.5],
      [7, 3],
      [5, 3],
    ]),
    2.7,
  );
  // A gap wider than the footprint opens the slope over it.
  level.ceilingSlopes![0] = { ...NORTH, gaps: [[2, 5]] };
  near(
    lowestCeiling(level, [
      [3, 0.5],
      [5, 0.5],
      [5, 1],
      [3, 1],
    ]),
    2.7,
  );
});

/**
 * The studio as an attic: an 8 × 6 m plan, a 2.70 m flat ceiling, a north slope
 * rising from 1.20 m on the inner face of the north wall, at 45°. Drawn east to west,
 * so its left — the rising side — is the south.
 */
const NORTH: CeilingSlope = { id: 'r-n', start: [7.7, 0.3], end: [0.3, 0.3], height: 1.2, rise: 1 };

function attic(slopes: CeilingSlope[] = [NORTH]): Level {
  const level = structuredClone(studio().levels[0]);
  level.ceilingSlopes = slopes;
  return level;
}

test('the ceiling is the lowest of the flat ceiling and of each slope', () => {
  const level = attic();
  near(ceilingHeightAt(level, [4, 0.3]), 1.2);
  near(ceilingHeightAt(level, [4, 1]), 1.9);
  near(ceilingHeightAt(level, [4, 3]), 2.7);
  // Behind the foot line the slope keeps going down.
  near(ceilingHeightAt(level, [4, 0.15]), 1.05);
  // Without a slope, the flat ceiling everywhere.
  near(ceilingHeightAt(studio().levels[0], [4, 0.3]), 2.7);
});

test('a gap interrupts the slope under a dormer, along the foot line', () => {
  // From the east end: 3 to 4 m along the foot line is x 3.7 to 4.7.
  const level = attic([{ ...NORTH, gaps: [[3, 4]] }]);
  near(ceilingHeightAt(level, [4.2, 0.5]), 2.7);
  near(ceilingHeightAt(level, [3.5, 0.5]), 1.4);
  near(ceilingHeightAt(level, [4.9, 0.5]), 1.4);
});

/** The east half of the studio. */
const EAST: Point2[] = [
  [4, 0],
  [8, 0],
  [8, 6],
  [4, 6],
];

test('an extent limits a slope to its part of the plan', () => {
  const level = attic([{ ...NORTH, extent: EAST }]);
  near(ceilingHeightAt(level, [6, 1]), 1.9);
  near(ceilingHeightAt(level, [2, 1]), 2.7);
  // Along x, the profile steps where the extent starts (within its millimetre margin).
  const runs = ceilingProfile(level, [2, 1], [6, 1]);
  assert.equal(runs.length, 2);
  near(runs[0].end, 2, 0.002);
  near(runs[0].from, 2.7);
  near(runs[1].from, 1.9);
  near(runs[1].to, 1.9);
});

test('a room’s habitable area is its floor under at least 1.80 m of ceiling', () => {
  // The bathroom spans x 0.3 to 2.3, z 0.3 to 2.6; the slope reaches 1.80 m at z 0.9.
  const level = attic();
  const bathroom = level.rooms.find((r) => r.id === 'studio-sdb')!;
  const { area, lines } = headroom(level, bathroom);
  near(area, 2 * 1.7, 1e-6);
  assert.equal(lines.length, 1);
  let length = 0;
  lines[0].forEach((p, i) => {
    near(p[1], 0.9, 1e-6);
    if (i) length += Math.hypot(p[0] - lines[0][i - 1][0], p[1] - lines[0][i - 1][1]);
  });
  near(length, 2, 1e-6);
  // A floor 20 cm lower has 1.80 m of ceiling from z 0.7.
  near(headroom(level, { ...bathroom, floorOffset: -0.2 }).area, 2 * 1.9, 1e-6);
  // Without slopes, the whole floor and no line.
  const flat = headroom(studio().levels[0], bathroom);
  near(flat.area, 2 * 2.3, 1e-9);
  assert.deepEqual(flat.lines, []);
});

test('overlapping pieces of one ceiling plane count their common area once', () => {
  const level = attic([NORTH, { ...NORTH, id: 'adjacent', extent: EAST }]);
  const room = { ...level.rooms[0], polygon: level.outline };
  near(headroom(level, room).area, headroom(attic(), room).area);
});

test('a partition across the slope gets a sloping run, then a flat one', () => {
  const runs = ceilingProfile(attic(), [2.35, 0.3], [2.35, 2.65]);
  assert.equal(runs.length, 2);
  near(runs[0].start, 0);
  near(runs[0].end, 1.5);
  near(runs[0].from, 1.2);
  near(runs[0].to, 2.7);
  near(runs[1].from, 2.7);
  near(runs[1].to, 2.7);
  near(runs[1].end, 2.35);
});

test('a wall caps its own profile, and a wall along the slope stays one flat run', () => {
  const capped = ceilingProfile(attic(), [2.35, 0.3], [2.35, 2.65], 2);
  near(capped[0].to, 2);
  near(capped[capped.length - 1].to, 2);
  const along = ceilingProfile(attic(), [0.3, 0.5], [7.7, 0.5]);
  assert.equal(along.length, 1);
  near(along[0].from, 1.4);
  near(along[0].to, 1.4);
});

test('the profile steps at the edges of a gap', () => {
  const level = attic([{ ...NORTH, gaps: [[3, 4]] }]);
  const runs = ceilingProfile(level, [2, 0.5], [6, 0.5]);
  assert.deepEqual(
    runs.map((run) =>
      [run.start, run.end, run.from, run.to].map((v) => Math.round(v * 1000) / 1000),
    ),
    [
      [0, 1.7, 1.4, 1.4],
      [1.7, 2.7, 2.7, 2.7],
      [2.7, 4, 1.4, 1.4],
    ],
  );
});

test('the ceiling surface covers the outline once and lies on the ceiling', () => {
  for (const level of [
    attic(),
    attic([
      { ...NORTH, gaps: [[3, 4]] },
      { id: 'r-s', start: [0.3, 5.7], end: [7.7, 5.7], height: 1.2, rise: 1 },
    ]),
    attic([{ ...NORTH, extent: EAST }]),
    studio().levels[0],
  ]) {
    const triangles = ceilingTriangles(level);
    let area = 0;
    for (const [a, b, c] of triangles) {
      area += Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2;
      const centre: [number, number] = [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3];
      near((a[1] + b[1] + c[1]) / 3, ceilingHeightAt(level, centre), 1e-6);
    }
    near(area, 48, 1e-6);
  }
});

test('beside a gap, a vertical step closes the ceiling from the slope up to the flat part', () => {
  const steps = ceilingSteps(attic([{ ...NORTH, gaps: [[3, 4]] }]));
  // Each edge of the gap (x 4.7 and 3.7) gets a triangle of 1.8 × 1.8 m: from 0.90 m at
  // the north outline (z 0) up to 2.70 m, where the slope meets the flat ceiling (z 1.8).
  let area = 0;
  for (const { points } of steps) {
    const [b0, b1, t1, t0] = points;
    const run = Math.hypot(b1[0] - b0[0], b1[2] - b0[2]);
    area += (run * (t0[1] - b0[1] + (t1[1] - b1[1]))) / 2;
    assert.ok([3.7, 4.7].some((x) => Math.abs(b0[0] - x) < 1e-9));
  }
  near(area, 2 * 1.62, 1e-6);
  assert.deepEqual(ceilingSteps(attic()), []);
});

function validated(level: Level) {
  const project = studio();
  project.levels[0] = level;
  return () => validateProject(structuredClone(project));
}

test('validation: a slope rising toward the inside of the plan is accepted', () => {
  // High enough at the north wall axis (2.25 m) for the 0.90 + 1.30 m window.
  validated(attic([{ ...NORTH, height: 2.4 }]))();
});

test('validation: a gapped slope can rise into one wing of a concave attic', () => {
  const level = attic([]);
  level.outline = [
    [0, 0],
    [7, 0],
    [7, 7],
    [4, 7],
    [4, 3],
    [0, 3],
  ];
  level.walls = [];
  level.rooms = [
    {
      id: 'loft',
      name: 'Combles',
      kind: 'storage',
      polygon: structuredClone(level.outline),
      label: [5.5, 5],
      viewpoint: [5.5, 5],
    },
  ];
  level.spawn = { position: [5.5, 5], yaw: 0 };
  level.ceilingSlopes = [
    { id: 'wing', start: [4, -1], end: [4, 8], height: 1.2, rise: 1, gaps: [[0, 4.1]] },
  ];
  validated(level)();
  near(ceilingHeightAt(level, [4.5, 5]), 1.7);
  near(ceilingHeightAt(level, [1, 1]), level.ceilingHeight);
  const area = ceilingTriangles(level).reduce(
    (sum, [a, b, c]) =>
      sum + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2,
    0,
  );
  near(area, polygonArea(level.outline));
  const project = studio();
  project.levels = [level];
  const decoded = unpackShareDocument(packShareDocument(project as ShareDocument));
  validateProject(decoded);
  assert.deepEqual(decoded.levels[0].ceilingSlopes![0].gaps, [[0, 4.1]]);
  // Without the gap, this plane would cut the other wing below the floor.
  delete level.ceilingSlopes[0].gaps;
  assert.throws(validated(level), /monter vers l’intérieur/);
  // Gaps must not make an outward-facing active wing valid.
  level.ceilingSlopes = [
    { id: 'backwards', start: [7, 8], end: [7, -1], height: 1.2, rise: 1, gaps: [[0, 4.1]] },
  ];
  // Reverse it so the active floor lies entirely on the wrong side.
  [level.ceilingSlopes[0].start, level.ceilingSlopes[0].end] = [
    level.ceilingSlopes[0].end,
    level.ceilingSlopes[0].start,
  ];
  assert.throws(validated(level), /monter vers l’intérieur/);
});

test('validation: an opening above the slope is refused, unless a gap carries it', () => {
  assert.throws(validated(attic()), /plafond en pente/);
  // The north window spans x 4.9 to 6.9, 0.8 to 2.8 m along the foot line.
  validated(attic([{ ...NORTH, height: 2.2, gaps: [[0.7, 2.9]] }]))();
});

test('validation: a slope drawn backwards, or with unordered gaps, is refused', () => {
  const backwards = { ...NORTH, height: 2.4, start: NORTH.end, end: NORTH.start };
  assert.throws(validated(attic([backwards])), /monter vers l’intérieur/);
  assert.throws(
    validated(
      attic([
        {
          ...NORTH,
          height: 2.4,
          gaps: [
            [3, 4],
            [2, 2.5],
          ],
        },
      ]),
    ),
    /Interruptions/,
  );
  assert.throws(validated(attic([{ ...NORTH, height: 3 }])), /Rampant invalide/);
});

test('validation: an extent must be convex and on the rising side of its slope', () => {
  const north: Point2[] = [
    [0, 0],
    [8, 0],
    [8, 3],
    [0, 3],
  ];
  const slope = { ...NORTH, height: 2.4, extent: north };
  validated(attic([slope]))();
  const notch: Point2[] = [
    [0, 0],
    [8, 0],
    [4, 1],
    [8, 3],
    [0, 3],
  ];
  assert.throws(validated(attic([{ ...slope, extent: notch }])), /Emprise de rampant invalide/);
  const behind: Point2[] = [
    [0, -3],
    [8, -3],
    [8, -1],
    [0, -1],
  ];
  assert.throws(validated(attic([{ ...slope, extent: behind }])), /intérieur de son emprise/);
});

test('validation: a visit point under a low slope is refused', () => {
  // The window is in the gap; the bathroom visit point (z 1.5) is 1.70 m under the slope.
  assert.throws(
    validated(attic([{ ...NORTH, height: 0.5, gaps: [[0.7, 2.9]] }])),
    /point de visite/,
  );
});

test('the share link carries the slopes and their gaps', () => {
  const project = studio();
  project.levels[0].ceilingSlopes = [{ ...NORTH, height: 2.4, gaps: [[1.6, 4.3]] }];
  const decoded = unpackShareDocument(packShareDocument(project as ShareDocument));
  assert.deepEqual(decoded.levels[0].ceilingSlopes, [
    {
      id: 'rampant-0-0',
      start: [7.7, 0.3],
      end: [0.3, 0.3],
      height: 2.4,
      rise: 1,
      gaps: [[1.6, 4.3]],
    },
  ]);
  validateProject(structuredClone(decoded));
});

test('the share link carries a slope’s extent', () => {
  const extent: Point2[] = [
    [0, 0],
    [8, 0],
    [8, 3],
    [0, 3],
  ];
  const withExtent = studio();
  withExtent.levels[0].ceilingSlopes = [{ ...NORTH, height: 2.4, extent }];
  const packed = packShareDocument(withExtent as ShareDocument);
  assert.deepEqual(unpackShareDocument(packed).levels[0].ceilingSlopes![0].extent, extent);
});

function scene(level: Level, project?: HouseProject) {
  const engine = new NullEngine(),
    built = new Scene(engine);
  built.useRightHandedSystem = true;
  const material = new StandardMaterial('test', built);
  const materials = {
    ...Object.fromEntries(
      ['plaster', 'wood', 'concrete', 'frame', 'glass', 'metal', 'slab', 'glow', 'selection'].map(
        (key) => [key, material],
      ),
    ),
    paint: () => material,
    outdoorJoinery: () => material,
  } as unknown as Materials;
  const house = buildHouse(level, built, materials, undefined, [], undefined, [], true, project);
  built.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
  return { built, house };
}

const hit = (built: Scene, origin: Vector3, direction: Vector3, prefix: string) =>
  built.pickWithRay(new Ray(origin, direction, 20), (mesh) => mesh.name.startsWith(prefix))
    ?.pickedPoint?.y;

test('scene: a partition across the slope follows it, and so does the ceiling', () => {
  const { built, house } = scene(attic());
  const down = new Vector3(0, -1, 0);
  // The bathroom partition runs north–south at x 2.35: 1.50 m high 0.3 m from the foot line.
  near(hit(built, new Vector3(2.35, 5, 0.6), down, 'wall:studio-sdb-e')!, 1.5, 0.01);
  near(hit(built, new Vector3(2.35, 5, 2.4), down, 'wall:studio-sdb-e')!, 2.7, 0.01);
  house.ceiling.setEnabled(true);
  near(hit(built, new Vector3(4, 1, 1), new Vector3(0, 1, 0), 'ceiling')!, 1.9, 0.001);
  near(hit(built, new Vector3(4, 1, 4), new Vector3(0, 1, 0), 'ceiling')!, 2.7, 0.001);
});

test('scene: a fixture under the slope hangs from the slope', () => {
  const level = attic();
  level.lights = [{ id: 'l', position: [4, 1] }];
  const { house } = scene(level);
  near(house.fixtures[0].position.y, 1.9 - 0.025, 1e-6);
});

test('scene: the eave wall behind a recessed dormer stays below its window', () => {
  const project = emptyHouse('test');
  project.levels[0] = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
    ],
    true,
    0.2,
  );
  const roofed = buildRoof(project, { type: 'gable', pitch: 45, ridge: 'x', eave: 1.2 }).project;
  const attic = addDormer(
    roofed,
    {
      at: [4, 1],
      width: 1.2,
      setback: 0.5,
      openings: [
        { id: 'raised-window', kind: 'window', offset: 0.2, width: 0.8, sill: 1.5, height: 0.8 },
      ],
    },
    'dormer',
  );
  const level = attic.levels[0];
  const eave = level.walls.find((wall) => wall.start[1] === 0 && wall.end[1] === 0)!;
  const { built } = scene(level, attic);
  const down = new Vector3(0, -1, 0);
  near(hit(built, new Vector3(4, 4, 0), down, `wall:${eave.id}:`)!, 1.4, 0.01);
  near(hit(built, new Vector3(4, 4, 0.5), down, 'wall:dormer-mur:')!, 2.5, 0.01);
});

test('a roof window opens a well through the sloping ceiling, on to the height of its top', () => {
  const project = studio();
  project.levels[0] = attic();
  // The roof face runs 0.60 m above the north slope of the ceiling (0.90 + z): 1.50 + z.
  project.site = {
    boundary: [
      [-2, -2],
      [10, -2],
      [10, 8],
      [-2, 8],
    ],
    elevation: 0,
    notes: [],
    roofs: [
      {
        id: 'toit',
        vertices: [
          [-1, 1, -0.5],
          [9, 1, -0.5],
          [9, 4.5, 3],
          [-1, 4.5, 3],
        ],
        faces: [[0, 1, 2, 3]],
        windows: [{ id: 'velux', center: [4, 0.9], width: 0.8, height: 0.8 }],
      },
    ],
  };
  const level = project.levels[0];
  const wells = roofWindowWells(project, level);
  assert.equal(wells.cutouts.length, 1);
  // In plan the window spans z 0.617–1.183; its top edge is 2.683 m above the floor,
  // which the ceiling reaches 0.60 m further in, at z 1.783.
  const half = 0.4 * Math.SQRT1_2;
  const topEdge = 0.9 + half;
  const top = 1.5 + topEdge;
  const inner = topEdge + (top - (0.9 + topEdge));
  let area = 0;
  for (const [a, b, c] of ceilingTriangles(level, undefined, [], wells.cutouts))
    area += Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2;
  near(area, 48 - 0.8 * (inner - (0.9 - half)), 1e-6);
  // Eave side, two sides cut where the roof passes the top height, and the flat top.
  assert.equal(wells.reveals.length, 6);
  for (const { points, normal } of wells.reveals) {
    if (normal[1] === -1) {
      for (const p of points) near(p[1], top, 1e-6);
      continue;
    }
    const [b0, b1, t1, t0] = points;
    for (const [bottom, upper] of [
      [b0, t0],
      [b1, t1],
    ]) {
      near(bottom[1], ceilingHeightAt(level, [bottom[0], bottom[2]]), 1e-6);
      near(upper[1], Math.min(1.5 + upper[2], top), 1e-6);
    }
  }
  // A level with a flat ceiling gets no well.
  project.levels[0] = studio().levels[0];
  assert.deepEqual(roofWindowWells(project, project.levels[0]), {
    cutouts: [],
    surfaces: [],
    reveals: [],
  });
});

test('the well of a roof window rising above the flat ceiling reaches the whole window', () => {
  const project = studio();
  const level = attic();
  project.levels[0] = level;
  project.site = {
    boundary: [
      [-2, -2],
      [10, -2],
      [10, 8],
      [-2, 8],
    ],
    elevation: 0,
    notes: [],
    roofs: [
      {
        id: 'toit',
        vertices: [
          [-1, 1, -0.5],
          [9, 1, -0.5],
          [9, 4.5, 3],
          [-1, 4.5, 3],
        ],
        faces: [[0, 1, 2, 3]],
        windows: [{ id: 'velux', center: [4, 1.1], width: 0.8, height: 0.8 }],
      },
    ],
  };
  const { reveals, surfaces } = roofWindowWells(project, level);
  // The top edge stands 2.883 m high, above the 2.70 m flat ceiling that starts at z 1.8.
  const topEdge = 1.1 + 0.4 * Math.SQRT1_2;
  const top = 1.5 + topEdge;
  near(surfaces[0](4, topEdge), top, 1e-6);
  const lid = reveals.filter(({ normal }) => normal[1] === -1);
  assert.equal(lid.length, 1);
  for (const [, y] of lid[0].points) near(y, top, 1e-6);
  near(Math.min(...lid[0].points.map((p) => p[2])), topEdge, 1e-6);
  near(Math.max(...lid[0].points.map((p) => p[2])), 1.8, 1e-6);
  const end = reveals.find(({ normal }) => normal[2] === -1);
  assert.ok(end, 'an upright side closes the well above the flat ceiling');
  near(Math.min(...end.points.map((p) => p[1])), 2.7, 1e-6);
  near(Math.max(...end.points.map((p) => p[1])), top, 1e-6);
});

test('a roof window whose lower edge sits behind an interior knee wall closes its sill at the knee wall', () => {
  const project = studio();
  const level = attic();
  // Interior knee wall at z = 1.0 (5 cm thick -> inner face at z = 1.025), eaves behind it unused.
  level.walls.push({
    id: 'knee-n',
    start: [0.3, 1.0],
    end: [7.7, 1.0],
    thickness: 0.05,
  });
  level.rooms.push({
    id: 'eaves-n',
    name: 'Sous-pente nord',
    kind: 'unused',
    polygon: [
      [0, 0],
      [8, 0],
      [8, 1.0],
      [0, 1.0],
    ],
    label: [4, 0.5],
  });
  project.levels[0] = level;
  // Roof face 0.60 m above the north slope (0.90 + z): 1.50 + z.
  // Window centered at z = 1.0 spans z ≈ 0.717–1.283: lower edge is in Sous-pente nord.
  project.site = {
    boundary: [
      [-2, -2],
      [10, -2],
      [10, 8],
      [-2, 8],
    ],
    elevation: 0,
    notes: [],
    roofs: [
      {
        id: 'toit',
        vertices: [
          [-1, 1, -0.5],
          [9, 1, -0.5],
          [9, 4.5, 3],
          [-1, 4.5, 3],
        ],
        faces: [[0, 1, 2, 3]],
        windows: [{ id: 'velux', center: [4, 1.0], width: 0.8, height: 0.8 }],
      },
    ],
  };
  const wells = roofWindowWells(project, level);
  assert.equal(wells.cutouts.length, 1);
  // The ceiling cutout starts at the knee wall's inner face (z ≈ 1.025), leaving the eaves intact.
  for (const [, z] of wells.cutouts[0]) {
    assert.ok(z >= 1.024, `cutout vertex z=${z} extends behind the knee wall`);
  }
  // A sloped sill closes the bottom from the knee wall's inner face up to the window's lower edge.
  const sills = wells.reveals.filter((r) => r.normal[1] > 0.1);
  assert.equal(sills.length, 1);
  const lowZ = 1.0 - 0.4 * Math.SQRT1_2;
  const sillZs = sills[0].points.map((p) => p[2]).sort((a, b) => a - b);
  near(sillZs[0], lowZ, 1e-6);
  near(sillZs[1], lowZ, 1e-6);
  near(sillZs[2], 1.025, 0.002);
  near(sillZs[3], 1.025, 0.002);
  // Two side triangles close the cheeks between the knee wall face and the window's lower edge.
  const triangles = wells.reveals.filter((r) => r.points.length === 3);
  assert.equal(triangles.length, 2);
  // No vertical quad extends behind the knee wall.
  for (const r of wells.reveals) {
    if (r.points.length === 4 && Math.abs(r.normal[1]) < 1e-6) {
      for (const p of r.points) {
        assert.ok(p[2] >= 1.024, `vertical reveal vertex z=${p[2]} extends behind the knee wall`);
      }
    }
  }
});

test('roof windows one above the other share their wells, and nothing hides the upper one', () => {
  const project = studio();
  const level = attic();
  project.levels[0] = level;
  const roof = (_x: number, z: number) => 1.5 + z;
  for (const shift of [0, 0.1, 0.00008]) {
    project.site = {
      boundary: [
        [-2, -2],
        [10, -2],
        [10, 8],
        [-2, 8],
      ],
      elevation: 0,
      notes: [],
      roofs: [
        {
          id: 'toit',
          vertices: [
            [-1, 1, -0.5],
            [9, 1, -0.5],
            [9, 4.5, 3],
            [-1, 4.5, 3],
          ],
          faces: [[0, 1, 2, 3]],
          windows: [
            { id: 'low', center: [4, 0.5], width: 0.6, height: 0.6 },
            { id: 'high', center: [4 + shift, 0.95], width: 0.6, height: 0.6 },
          ],
        },
      ],
    };
    const { cutouts, reveals } = roofWindowWells(project, level);
    const across = (id: number) => 4 + (id ? shift : 0);
    const half = 0.3 * Math.SQRT1_2;
    const tops = [1.5 + 0.5 + half, 1.5 + 0.95 + half];
    /** The surface over a point: the ceiling, or the highest well open there. */
    const over = (x: number, z: number) =>
      cutouts.reduce(
        (high, polygon, i) =>
          pointInPolygon([x, z], polygon) ? Math.max(high, Math.min(roof(x, z), tops[i])) : high,
        ceilingHeightAt(level, [x, z]),
      );
    for (const [i, z0] of [0.5, 0.95].entries())
      for (const x of [-0.25, 0, 0.25])
        for (const z of [-0.2, 0, 0.2]) {
          const p: [number, number] = [across(i) + x, z0 + z];
          near(over(...p), roof(...p), 1e-6);
          const lids = reveals.filter(
            ({ points, normal }) =>
              normal[1] === -1 &&
              pointInPolygon(
                p,
                points.map((q) => [q[0], q[2]]),
              ),
          );
          assert.equal(lids.length, 0, `shift ${shift}: a lid hides window ${i}`);
        }
    // Along lines across the wells, each jump of the surface is closed by one upright face.
    const upright = reveals.filter(({ normal }) => normal[1] === 0);
    const closing = (x: number, z: number, y: number, along: 0 | 2) =>
      upright.filter(({ points, normal }) => {
        if (Math.abs(normal[along]) < 0.9) return false;
        const axis = along === 0 ? 2 : 0;
        if (Math.abs(points[0][along] - [x, 0, z][along]) > 0.002) return false;
        return pointInPolygon(
          [[x, 0, z][axis], y],
          points.map((q) => [q[axis], q[1]]),
        );
      }).length;
    const step = 0.001;
    let jumps = 0;
    for (const [along, x0, z0] of [
      [0, 3.5, 0.55],
      [0, 3.5, 0.9],
      [0, 3.5, 1.3],
      [2, 4.021, 0.1],
      [2, 3.753, 0.1],
    ] as const)
      for (let s = 0; s < 2.4; s += step) {
        const at = (t: number) => (along === 0 ? [x0 + t, z0] : [x0, z0 + t]) as [number, number];
        const [a, b] = [over(...at(s)), over(...at(s + step))];
        if (Math.abs(a - b) < 0.01) continue;
        jumps++;
        const [x, z] = at(s + step / 2);
        assert.equal(closing(x, z, (a + b) / 2, along), 1, `shift ${shift}: open at ${x}, ${z}`);
      }
    assert.ok(jumps >= 8, `${jumps}`);
  }
});

test('the well of a roof window stops on its own side of the ridge', () => {
  const project = studio();
  for (const eave of [2.5, 3, 4.5]) {
    // The opposite slope comes back down within a few metres of the window.
    const level = attic([
      NORTH,
      { id: 'r-s', start: [0.3, eave], end: [7.7, eave], height: NORTH.height, rise: NORTH.rise },
    ]);
    project.levels[0] = level;
    project.site = {
      boundary: [
        [-2, -2],
        [10, -2],
        [10, 8],
        [-2, 8],
      ],
      elevation: 0,
      notes: [],
      roofs: [
        {
          id: 'toit',
          vertices: [
            [-1, 1, -0.5],
            [9, 1, -0.5],
            [9, 4.5, 3],
            [-1, 4.5, 3],
          ],
          faces: [[0, 1, 2, 3]],
          windows: [{ id: 'low', center: [4, 0.5], width: 0.6, height: 0.6 }],
        },
      ],
    };
    const { cutouts, reveals } = roofWindowWells(project, level);
    const ridge = (NORTH.start[1] + eave) / 2;
    const depths = [...cutouts.flat().map((p) => p[1])];
    depths.push(...reveals.flatMap(({ points }) => points.map((p) => p[2])));
    assert.equal(cutouts.length, 1);
    assert.ok(Math.max(...depths) <= ridge + 1e-6, `eave ${eave}: ${Math.max(...depths)}`);
  }
});
