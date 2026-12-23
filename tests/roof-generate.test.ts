import assert from 'node:assert/strict';
import { unpackPlan } from './planLinks';
import test from 'node:test';
import {
  buildRoof,
  defaultEave,
  deleteRoof,
  deleteRoofWindow,
  generateRoofs,
  inferRoofSettings,
  placeRoofWindow,
  roofAfterLevels,
  roofEnds,
  splitIntoRectangles,
  updateRoofWindow,
  type RoofSettings,
} from '../src/model/roofGenerate';
import { ceilingHeightAt } from '../src/model/ceiling';
import { pointInPolygon, roofFaceHeightAt, roofFacePlanOutline } from '../src/model/geometry';
import { addLevelBelow, addLevelOnTop, deleteLevel } from '../src/model/levelEdit';
import { packShareDocument } from '../src/model/linkPacker';
import { placeDormer } from '../src/model/roofDormer';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject, Point2, SiteRoof } from '../src/model/types';

function house(corners: Point2[]): HouseProject {
  const project = emptyHouse('test');
  return { ...project, levels: [addWallChain(project.levels[0], corners, true, 0.2)] };
}
const rectangle = () =>
  house([
    [0, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ]);
const ell: Point2[] = [
  [0, 0],
  [10, 0],
  [10, 6],
  [4, 6],
  [4, 10],
  [0, 10],
];
const settings = (change: Partial<RoofSettings> = {}): RoofSettings => ({
  type: 'gable',
  pitch: 45,
  ridge: 'auto',
  eave: 2.5,
  ...change,
});
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);
const near1 = (a: number, b: number) => Math.abs(a - b) < 1e-6;

test('overhang extends the covering and leaves the gables, attic and roof window in place', () => {
  const base = settings({ eave: 1.2 });
  const { project } = buildRoof(rectangle(), base);
  const withWindow = placeRoofWindow(project, [4, 1.5], 'window');
  const { project: extended, dropped } = buildRoof(withWindow, {
    ...base,
    eaveOverhang: 0.4,
    gableOverhang: 0.2,
  });
  validateProject(extended);
  const [roof] = extended.site!.roofs!;
  const cover = roof.faces.flatMap((face) => face.map((i) => roof.vertices[i]));
  near(Math.min(...cover.map((v) => v[0])), -0.3);
  near(Math.min(...cover.map((v) => v[2])), -0.5);
  near(Math.min(...cover.map((v) => v[1])), 0.8);
  near(Math.min(...roof.gables!.flatMap((face) => face.map((i) => roof.vertices[i][0]))), -0.1);
  assert.equal(dropped, 0);
  assert.deepEqual(roof.windows, withWindow.site!.roofs![0].windows);
  assert.deepEqual(extended.levels[0].ceilingSlopes, project.levels[0].ceilingSlopes);
  const read = inferRoofSettings(extended.site, extended.levels[0].outline)!;
  near(read.eave, 1.2);
  near(read.eaveOverhang!, 0.4);
  near(read.gableOverhang!, 0.2);
  assert.deepEqual(
    buildRoof(extended, { ...read, eaveOverhang: 0, gableOverhang: 0 }).project.site!.roofs,
    withWindow.site!.roofs,
  );
});

test('a rectangle gets one gabled roof along its long side, and stays valid', () => {
  const { project, dropped } = buildRoof(rectangle(), settings());
  assert.equal(dropped, 0);
  validateProject(project);
  const [roof] = project.site!.roofs!;
  assert.equal(project.site!.roofs!.length, 1);
  assert.equal(roof.faces.length, 2);
  assert.equal(roof.gables!.length, 2);
  const ridge = roof.vertices.filter((v) => v[1] > 2.5);
  // The outline follows the walls' outer faces: 6.2 m deep, so the ridge stands 3.1 m up.
  assert.equal(ridge.length, 2);
  for (const v of ridge) {
    near(v[1], 5.6);
    near(v[2], 3);
  }
  // Without a plot, one is drawn two metres around the house to carry the roof.
  near(project.site!.boundary[0][0], -2.1);
  near(project.site!.boundary[0][1], -2.1);
});

test('four pans hip both ends; one pan rises from the bottom of the plan', () => {
  const [hip] = generateRoofs(rectangle().levels[0].outline, settings({ type: 'hip' }));
  assert.equal(hip.faces.length, 4);
  assert.equal(hip.gables!.length, 0);
  assert.equal(hip.faces.filter((f) => f.length === 3).length, 2);
  const [shed] = generateRoofs(rectangle().levels[0].outline, settings({ type: 'shed' }));
  assert.equal(shed.faces.length, 1);
  assert.equal(shed.gables!.length, 3);
  assert.ok(shed.vertices.filter((v) => v[1] > 2.5).every((v) => Math.abs(v[2] + 0.1) < 1e-9));
  assert.throws(() => generateRoofs(ell, settings({ type: 'shed' })), /contour rectangulaire/);
  assert.throws(() => generateRoofs(ell, settings({ pitch: 70 })), /60°/);
});

test('an L splits into a main body and a wing reaching to its ridge', () => {
  assert.deepEqual(splitIntoRectangles(ell), [
    { x0: 0, x1: 10, z0: 0, z1: 6 },
    { x0: 0, x1: 4, z0: 6, z1: 10 },
  ]);
  const [main, wing] = generateRoofs(ell, settings());
  assert.equal(main.gables!.length, 2);
  // The wing's ridge, 2 m up, runs down the plan from where it meets the main south slope
  // (z = 4; the wing reaches in up to the main ridge, z = 3, under that slope), gabled at its end.
  const ridge = wing.vertices.filter((v) => v[1] > 2.5);
  assert.deepEqual(
    [Math.min(...ridge.map((v) => v[2])), Math.max(...ridge.map((v) => v[2]))],
    [4, 10],
  );
  assert.ok(ridge.every((v) => v[0] === 2 && near1(v[1], 4.5)));
  assert.equal(wing.gables!.length, 1);
  assert.throws(
    () =>
      splitIntoRectangles([
        [0, 0],
        [4, 0],
        [5, 3],
        [0, 3],
      ]),
    /angles droits/,
  );
});

/** The roof over a plan point, as a test oracle: the highest wing, each the lowest of its faces. */
function roofHeight(roofs: SiteRoof[], [x, z]: Point2): number {
  let top = -Infinity;
  for (const roof of roofs) {
    const xs = roof.vertices.map((v) => v[0]);
    const zs = roof.vertices.map((v) => v[2]);
    if (x < Math.min(...xs) || x > Math.max(...xs) || z < Math.min(...zs) || z > Math.max(...zs))
      continue;
    let wing = Infinity;
    for (const face of roof.faces) {
      const [a, b, c] = face.map((i) => roof.vertices[i]);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      wing = Math.min(wing, a[1] - (n[0] * (x - a[0]) + n[2] * (z - a[2])) / n[1]);
    }
    top = Math.max(top, wing);
  }
  return top;
}

/** Every 20 cm over the top level, the ceiling is the flat one or the roof, whichever is lower. */
function assertCeilingFollowsRoof(project: HouseProject) {
  const level = project.levels.at(-1)!;
  const roofs = project.site!.roofs!;
  const xs = level.outline.map((p) => p[0]);
  const zs = level.outline.map((p) => p[1]);
  let checked = 0;
  for (let x = Math.min(...xs) + 0.05; x < Math.max(...xs); x += 0.2)
    for (let z = Math.min(...zs) + 0.05; z < Math.max(...zs); z += 0.2) {
      if (!pointInPolygon([x, z], level.outline)) continue;
      const expected = Math.min(level.ceilingHeight, roofHeight(roofs, [x, z]) - level.elevation);
      assert.ok(
        Math.abs(ceilingHeightAt(level, [x, z]) - expected) < 0.005,
        `at ${x.toFixed(2)}, ${z.toFixed(2)}: ${ceilingHeightAt(level, [x, z])} ≠ ${expected}`,
      );
      checked++;
    }
  assert.ok(checked > 100);
}

test('no wing’s covering runs under another wing’s roof: they stop at the valleys', () => {
  for (const type of ['gable', 'hip'] as const) {
    const roofs = generateRoofs(ell, settings({ type }));
    let sampled = 0;
    for (const roof of roofs)
      for (const face of roof.faces) {
        const points = face.map((i) => roof.vertices[i]);
        const [cx, cy, cz] = [0, 1, 2].map(
          (k) => points.reduce((sum, p) => sum + p[k], 0) / points.length,
        );
        // The centre and each corner pulled a quarter of the way to it.
        for (const p of [
          [cx, cy, cz],
          ...points.map((q) => q.map((v, k) => v + ([cx, cy, cz][k] - v) / 4)),
        ]) {
          assert.ok(
            p[1] >= roofHeight(roofs, [p[0], p[2]]) - 1e-6,
            `${type} ${roof.id}: ${p.map((v) => v.toFixed(2))} under ${roofHeight(roofs, [p[0], p[2]])}`,
          );
          sampled++;
        }
      }
    assert.ok(sampled > 20);
    assert.equal(
      inferRoofSettings({ boundary: [], elevation: 0, notes: [], roofs }, ell)!.type,
      type,
    );
  }
});

test('an L house gets attic slopes under both wings, meeting along the valleys', () => {
  const original = house(ell);
  const built = buildRoof(original, settings({ eave: 1 }));
  assert.equal(built.project.site!.roofs!.length, 2);
  validateProject(built.project);
  const level = built.project.levels[0];
  assert.notDeepEqual(level.rooms[0].viewpoint, original.levels[0].rooms[0].viewpoint);
  assert.ok(ceilingHeightAt(level, level.rooms[0].viewpoint!) >= 1.8);
  assert.deepEqual(level.spawn.position, level.rooms[0].viewpoint);
  const slopes = level.ceilingSlopes!;
  assert.ok(slopes.every((s) => s.extent && near1(s.height, 1) && near1(s.rise, 1)));
  // Main body, north slope: 1.1 m from the outer face of the north wall.
  near(ceilingHeightAt(level, [8, 1]), 2.1);
  // In the wing, the wing's west slope; the main south slope stops where the main roof does.
  near(ceilingHeightAt(level, [1, 8]), 2.1);
  near(ceilingHeightAt(level, [3.5, 9.9]), 1.6);
  // Over the junction, the wing's slope goes on into the main body up to the valley...
  near(ceilingHeightAt(level, [0.5, 5.9]), 1.6);
  // ...beyond it the main south slope takes over, and the two meet on the valley line.
  near(ceilingHeightAt(level, [5, 5.9]), 1.2);
  near(ceilingHeightAt(level, [1, 5]), 2.1);
  // No flat patch between the wings: the flat ceiling only where the roof rises above it.
  near(ceilingHeightAt(level, [2, 5.5]), 2.5);
  assertCeilingFollowsRoof(built.project);
});

test('a valid 1.80 m flat ceiling can accommodate a relocated viewpoint', () => {
  const original = house(ell);
  original.levels[0].ceilingHeight = 1.8;
  const { project } = buildRoof(original, settings({ eave: 1 }));
  validateProject(project);
  assert.ok(ceilingHeightAt(project.levels[0], project.levels[0].rooms[0].viewpoint!) >= 1.8);
});

test('a low independent walk spawn moves to its room viewpoint', () => {
  const original = rectangle();
  original.levels[0].spawn.position = [2, 0.3];
  const { project } = buildRoof(original, settings({ eave: 1 }));
  assert.deepEqual(project.levels[0].spawn.position, project.levels[0].rooms[0].viewpoint);
  validateProject(project);
});

test('building a roof preserves a room viewpoint that keeps enough headroom', () => {
  const original = rectangle();
  const { project } = buildRoof(original, settings({ eave: 1 }));
  assert.deepEqual(project.levels[0].rooms[0].viewpoint, original.levels[0].rooms[0].viewpoint);
  validateProject(project);
});

test('hipped L, T and U houses get ceilings that follow their roofs', () => {
  const tee: Point2[] = [
    [0, 0],
    [12, 0],
    [12, 5],
    [8, 5],
    [8, 10],
    [4, 10],
    [4, 5],
    [0, 5],
  ];
  const you: Point2[] = [
    [0, 0],
    [12, 0],
    [12, 10],
    [8, 10],
    [8, 5],
    [4, 5],
    [4, 10],
    [0, 10],
  ];
  for (const outline of [ell, tee, you])
    for (const type of ['gable', 'hip'] as const) {
      const { project } = buildRoof(house(outline), settings({ type, eave: 1, pitch: 40 }));
      validateProject(project);
      assertCeilingFollowsRoof(project);
    }
});

test('each free end may be a gable or a hip, whatever the roof type, and reads back', () => {
  // The main body keeps its west gable and hips its east end; the wing hips its far (south) end.
  const ends = { '1-east': 'hip', '2-south': 'hip' } as const;
  assert.deepEqual(
    roofEnds(ell, settings()).map(({ key, end }) => [key, end]),
    [
      ['1-west', 'gable'],
      ['1-east', 'gable'],
      ['2-south', 'gable'],
    ],
  );
  const roofs = generateRoofs(ell, settings({ ends }));
  assert.equal(roofs[0].gables!.length, 1);
  assert.equal(roofs[1].gables?.length ?? 0, 0);
  const site = { boundary: [], elevation: 0, notes: [], roofs };
  // Read back, the same roof: here a hipped one with a west gable.
  const back = inferRoofSettings(site, ell)!;
  assert.deepEqual([back.type, back.ends], ['hip', { '1-west': 'gable' }]);
  assert.deepEqual(
    roofEnds(ell, back).map(({ key, end }) => [key, end]),
    [
      ['1-west', 'gable'],
      ['1-east', 'hip'],
      ['2-south', 'hip'],
    ],
  );
  // On a hipped roof, the override is the gable.
  const hipped = generateRoofs(ell, settings({ type: 'hip', ends: { '1-west': 'gable' } }));
  const read = inferRoofSettings({ ...site, roofs: hipped }, ell)!;
  assert.equal(read.type, 'hip');
  assert.deepEqual(read.ends, { '1-west': 'gable' });
  assert.equal(
    inferRoofSettings({ ...site, roofs: generateRoofs(ell, settings()) }, ell)!.ends,
    undefined,
  );
});

test('settings are read back from the generated geometry', () => {
  const { project } = buildRoof(rectangle(), settings({ type: 'hip', pitch: 35, eave: 2.4 }));
  const read = inferRoofSettings(project.site)!;
  assert.equal(read.type, 'hip');
  assert.equal(read.ridge, 'x');
  near(read.eave, 2.4);
  near(read.pitch, 35);
  assert.equal(inferRoofSettings(deleteRoof(project).site), undefined);
  assert.equal(defaultEave(rectangle()), 2.5);
});

test('an eave below the ceiling derives the attic slopes, replacing hand-made ones', () => {
  const start = rectangle();
  start.levels[0].ceilingSlopes = [{ id: 'old', start: [8, 0], end: [0, 0], height: 2, rise: 0.5 }];
  const { project } = buildRoof(start, settings({ eave: 1.2 }));
  const slopes = project.levels[0].ceilingSlopes!;
  assert.deepEqual(
    slopes.map((s) => s.id),
    ['rampant-nord', 'rampant-sud'],
  );
  // Each foot line runs along an eave, the inside of the level on its left.
  const expected = [
    [8.1, -0.1, -0.1, -0.1],
    [-0.1, 6.1, 8.1, 6.1],
  ];
  slopes.forEach((s, i) => [...s.start, ...s.end].forEach((v, k) => near(v, expected[i][k])));
  for (const s of slopes) {
    near(s.height, 1.2);
    near(s.rise, 1);
  }
  validateProject(project);
  // Back above the ceiling, the roof no longer cuts it.
  assert.equal(buildRoof(project, settings()).project.levels[0].ceilingSlopes, undefined);
});

test('a roof thickness sets the attic ceiling under the covering, square to the slope', () => {
  // 30 cm square to a 45° slope: the ceiling stands 0.3 × √2 lower than the covering.
  const drop = 0.3 * Math.SQRT2;
  const { project } = buildRoof(rectangle(), settings({ eave: 1.2, thickness: 0.3 }));
  validateProject(project);
  for (const s of project.levels[0].ceilingSlopes!) near(s.height, 1.2 - drop);
  assert.ok(project.site!.roofs!.every((r) => r.thickness === 0.3));
  assert.equal(inferRoofSettings(project.site, project.levels[0].outline)!.thickness, 0.3);
  // An L: both wings come down alike and still meet along the valleys.
  const level = buildRoof(house(ell), settings({ eave: 1, thickness: 0.3 })).project.levels[0];
  near(ceilingHeightAt(level, [8, 1]), 2.1 - drop);
  near(ceilingHeightAt(level, [5, 5.9]), 1.2 - drop);
  // An eave just above the ceiling still slopes it once the roof has a thickness.
  const high = (thickness?: number) =>
    buildRoof(rectangle(), settings({ eave: 2.6, thickness })).project.levels[0].ceilingSlopes;
  assert.equal(high(), undefined);
  assert.ok(high(0.3)?.length);
  const linked = validateProject(unpackPlan(packShareDocument(project)));
  assert.equal(linked.site!.roofs![0].thickness, 0.3);
});

test('roof windows go on the visible slope, move, resize and survive a new pitch', () => {
  let { project } = buildRoof(rectangle(), settings());
  project = placeRoofWindow(project, [4, 1.5], 'velux');
  assert.deepEqual(project.site!.roofs![0].windows, [
    { id: 'velux', center: [4, 1.5], width: 0.78, height: 0.98 },
  ]);
  validateProject(project);
  project = updateRoofWindow(project, 'velux', { width: 1.14, center: [3, 1.5] });
  assert.deepEqual(project.site!.roofs![0].windows![0].center, [3, 1.5]);
  assert.throws(() => placeRoofWindow(project, [4, 3], 'faitage'), /un seul pan/);
  assert.throws(() => updateRoofWindow(project, 'velux', { height: 0.05 }), /10 et 500 cm/);
  const rebuilt = buildRoof(project, settings({ pitch: 40 }));
  assert.equal(rebuilt.dropped, 0);
  assert.equal(rebuilt.project.site!.roofs![0].windows!.length, 1);
  assert.equal(deleteRoofWindow(project, 'velux').site!.roofs![0].windows, undefined);
});

test('a hip roof too short for its hips reads back its gable overhang', () => {
  const chosen = settings({ type: 'hip', ridge: 'z', eaveOverhang: 0.4, gableOverhang: 0.3 });
  const { project } = buildRoof(rectangle(), chosen);
  assert.ok(project.site!.roofs![0].gables!.length);
  const read = inferRoofSettings(project.site, project.levels[0].outline)!;
  near(read.eaveOverhang!, 0.4);
  near(read.gableOverhang!, 0.3);
});

test('eaves under the attic floor: the slopes start where the roof clears it by 5 cm', async () => {
  const { addLevelOnTop } = await import('../src/model/levelEdit');
  const two = addLevelOnTop(house(ell)).project;
  const attic = two.levels[1];
  // 27 cm under the attic floor, still above the ground floor's ceiling.
  const eave = attic.elevation - 0.27;
  const built = buildRoof(two, settings({ eave }));
  validateProject(built.project);
  const level = built.project.levels[1];
  assert.ok(level.ceilingSlopes!.every((s) => near1(s.height, 0.05)));
  // The roof plane is unchanged: 1.1 m in from the north wall's outer face, 1.1 − 0.27 m.
  near(ceilingHeightAt(level, [8, 1]), 0.83);
  assert.throws(
    () => buildRoof(two, settings({ eave: two.levels[0].ceilingHeight - 0.1 })),
    /plafond du niveau inférieur/,
  );
});

test('a flat roof builds horizontal covering with no interior slopes and reads back', () => {
  const { project } = buildRoof(
    house(ell),
    settings({ type: 'flat', pitch: 0, eave: 2.6, eaveOverhang: 0.2 }),
  );
  validateProject(project);
  assert.equal(project.levels[0].ceilingSlopes, undefined);
  const read = inferRoofSettings(project.site, project.levels[0].outline)!;
  assert.equal(read.type, 'flat');
  assert.equal(read.pitch, 0);
});

test('a shed roof can flip its slope direction and deleteRoof clears attic slopes', () => {
  const flipped = buildRoof(
    rectangle(),
    settings({ type: 'shed', pitch: 20, eave: 1.5, shedFlipped: true }),
  ).project;
  validateProject(flipped);
  assert.ok(flipped.levels[0].ceilingSlopes?.length);
  const read = inferRoofSettings(flipped.site, flipped.levels[0].outline)!;
  assert.equal(read.type, 'shed');
  assert.equal(read.shedFlipped, true);
  const removed = deleteRoof(flipped);
  validateProject(removed);
  assert.equal(removed.site?.roofs, undefined);
  assert.equal(removed.levels[0].ceilingSlopes, undefined);
});

/** How far the ceiling stands above the underside of the roof, at worst, over the first room. */
function ceilingAboveRoof(project: HouseProject) {
  const level = project.levels[0];
  const roofs = project.site!.roofs!;
  let worst = 0;
  for (let x = 0.17; x < 12; x += 0.31)
    for (let z = 0.17; z < 12; z += 0.31) {
      const at: Point2 = [x, z];
      if (!pointInPolygon(at, level.rooms[0].polygon)) continue;
      const roof = Math.max(
        ...roofs.flatMap((r) =>
          r.faces
            .filter((f) => pointInPolygon(at, roofFacePlanOutline(r.vertices, f)))
            .map((f) => roofFaceHeightAt(r.vertices, f, x, z)!),
        ),
      );
      const expected = Math.min(level.ceilingHeight, roof);
      worst = Math.max(worst, Math.abs(ceilingHeightAt(level, at) - expected));
    }
  return worst;
}

test('the attic ceiling follows the faces of a roof with mixed ends or a turned slope', () => {
  const attic = { eave: 1.5 };
  for (const change of [
    { ends: { '1-west': 'hip' } },
    { type: 'hip', ends: { '1-west': 'gable' } },
    { type: 'hip', ridge: 'z' },
    { type: 'shed', pitch: 15, shedFlipped: true },
  ] as Partial<RoofSettings>[]) {
    const built = validateProject(
      buildRoof(rectangle(), settings({ ...attic, ...change })).project,
    );
    const worst = ceilingAboveRoof(built);
    assert.ok(worst < 0.01, `${JSON.stringify(change)}: ${worst.toFixed(2)} m`);
  }
});

const attic = settings({ eave: 1.2, thickness: 0.3 });

test('a storey added over an attic takes the roof, and the attic below gets its flat ceiling back', () => {
  const before = placeDormer(buildRoof(rectangle(), attic).project, [4, 4.8], 'lucarne');
  const { project: added } = addLevelOnTop(before);
  const { project, roof } = roofAfterLevels(before, added);
  assert.equal(roof, 'rebuilt');
  validateProject(project);
  const [ground, upper] = project.levels;
  assert.equal(ground.ceilingSlopes, undefined);
  assert.equal(upper.ceilingSlopes?.length, 2);
  near(inferRoofSettings(project.site, upper.outline)!.eave, upper.elevation + 1.2);
  const lost = deleteRoof(project);
  assert.ok(lost.levels.every((level) => !level.ceilingSlopes));
});

test('rebuilding a roof clears the slopes an older version left on a lower level', () => {
  const before = buildRoof(rectangle(), attic).project;
  const { project: added } = addLevelOnTop(before);
  const top = added.levels[1];
  const rebuilt = buildRoof(added, { ...attic, eave: top.elevation + 1.2 }).project;
  validateProject(rebuilt);
  assert.equal(rebuilt.levels[0].ceilingSlopes, undefined);
});

test('deleting the attic level puts its roof on the walls of the level below', () => {
  const { project: two, levelId } = addLevelOnTop(rectangle());
  const base = buildRoof(two, { ...attic, eave: two.levels[1].elevation + 1.2 }).project;
  const before = placeRoofWindow(placeDormer(base, [4, 4.8], 'lucarne'), [2, 1.8], 'velux');
  const { project, roof, dropped } = roofAfterLevels(before, deleteLevel(before, levelId));
  validateProject(project);
  assert.equal(roof, 'rebuilt');
  assert.equal(dropped, 1);
  near(inferRoofSettings(project.site, project.levels[0].outline)!.eave, 2.5);
  assert.equal(project.site!.roofs![0].windows?.length, 1);
});

test('a hand-written roof goes with the level it covered, and stays on a storey added over it', () => {
  const { project: two, levelId } = addLevelOnTop(rectangle());
  const built = buildRoof(two, settings({ eave: defaultEave(two) })).project;
  const custom = {
    ...built,
    site: { ...built.site!, roofs: built.site!.roofs!.map((r) => ({ ...r, id: 'couverture' })) },
  };
  const removed = roofAfterLevels(custom, deleteLevel(custom, levelId));
  assert.equal(removed.roof, 'removed');
  assert.equal(removed.project.site!.roofs, undefined);
  const added = addLevelOnTop(custom).project;
  assert.equal(roofAfterLevels(custom, added).project, added);
  // A basement leaves the roof alone.
  const below = addLevelBelow(built).project;
  assert.equal(roofAfterLevels(built, below).project, below);
});

test('deleting the level under the roof works over a door the lowered slope would cut', () => {
  const door = { id: 'porte', kind: 'door' as const, offset: 2, width: 0.9, height: 2.05 };
  for (const [pitch, thickness] of [
    [45, 0.4],
    [60, 0.6],
  ]) {
    const base = rectangle();
    const wall = base.levels[0].walls.find((w) => w.start[1] === w.end[1])!;
    wall.openings = [door];
    const { project: two, levelId } = addLevelOnTop(base);
    const top = defaultEave(two);
    const before = buildRoof(two, settings({ eave: top, pitch, thickness })).project;
    const { project, roof } = roofAfterLevels(before, deleteLevel(before, levelId));
    validateProject(project);
    assert.equal(roof, 'rebuilt');
  }
});
