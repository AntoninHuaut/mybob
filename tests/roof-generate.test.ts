import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRoof,
  defaultEave,
  deleteRoof,
  deleteRoofWindow,
  generateRoofs,
  inferRoofSettings,
  placeRoofWindow,
  splitIntoRectangles,
  updateRoofWindow,
  type RoofSettings,
} from '../src/model/roofGenerate';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject, Point2 } from '../src/model/types';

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

test('a rectangle gets one gabled roof along its long side, and stays valid', () => {
  const { project, dropped, slopesKept } = buildRoof(rectangle(), settings());
  assert.equal(dropped, 0);
  assert.equal(slopesKept, false);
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
  // The wing's ridge runs down the plan from the main ridge (z = 3), 2 m up, gabled at its far end.
  const ridge = wing.vertices.filter((v) => v[1] > 2.5);
  assert.deepEqual(
    ridge.map((v) => [v[0], v[2]]),
    [
      [2, 3],
      [2, 10],
    ],
  );
  near(ridge[0][1], 4.5);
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

test('an L house gets valid roofs and keeps its attic slopes', () => {
  const project = house([
    [0, 0],
    [10, 0],
    [10, 6],
    [4, 6],
    [4, 10],
    [0, 10],
  ]);
  const built = buildRoof(project, settings({ eave: 1.5 }));
  assert.equal(built.project.site!.roofs!.length, 2);
  assert.equal(built.slopesKept, true);
  assert.equal(built.project.levels[0].ceilingSlopes, undefined);
  validateProject(built.project);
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
