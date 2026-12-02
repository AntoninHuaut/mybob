import assert from 'node:assert/strict';
import test from 'node:test';
import { ceilingHeightAt } from '../src/model/ceiling';
import { addLevelOnTop } from '../src/model/levelEdit';
import { setWallThickness } from '../src/model/planEdit';
import {
  DORMER_WIDTH,
  anchorDormers,
  dormerOutline,
  findDormer,
  placeDormer,
  removeDormer,
  updateDormer,
} from '../src/model/roofDormer';
import { buildRoof, placeRoofWindow, type RoofSettings } from '../src/model/roofGenerate';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject } from '../src/model/types';

/** An 8 × 6 m house (wall axes) under a gabled roof whose eave stands 1.2 m up. */
function roofed(change: Partial<RoofSettings> = {}): HouseProject {
  const project = emptyHouse('test');
  const ground = addWallChain(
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
  const settings: RoofSettings = { type: 'gable', pitch: 45, ridge: 'auto', eave: 1.2, ...change };
  return buildRoof({ ...project, levels: [ground] }, settings).project;
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);
const top = (project: HouseProject) => project.levels.at(-1)!;
const wallOf = (project: HouseProject, id: string) =>
  top(project).walls.find((w) => w.id === findDormer(project, id)!.wallId)!;

test('a click on a slope places a dormer: its back wall cut out of the eave wall, a gap above', () => {
  const start = roofed();
  const project = placeDormer(start, [4, 1], 'lucarne');
  validateProject(project);
  const dormer = findDormer(project, 'lucarne')!;
  // From the wall's inner face (z = 0.1) towards the ridge, deep enough to clear the ceiling.
  [...dormer.start, ...dormer.end].forEach((v, i) =>
    near(v, [4 - DORMER_WIDTH / 2, 0.1, 4 + DORMER_WIDTH / 2, 1.3][i]),
  );
  const walls = top(project).walls;
  assert.equal(walls.length, 6);
  const back = wallOf(project, 'lucarne');
  [...back.start, ...back.end].forEach((v, i) => near(v, [3.4, 0, 4.6, 0][i]));
  assert.equal(back.exterior, true);
  assert.equal(back.height, 2.5);
  assert.equal(back.openings!.length, 1);
  assert.equal(back.openings![0].kind, 'window');
  // The north slope stops over the dormer: the ceiling stays flat there.
  const north = top(project).ceilingSlopes!.find((s) => s.id === 'rampant-nord')!;
  near(north.gaps![0][0], 3.5);
  near(north.gaps![0][1], 4.7);
  near(ceilingHeightAt(top(project), [4, 0.5]), 2.5);
  near(ceilingHeightAt(top(project), [2, 0.5]), 1.8);
  // Its outline on the roof runs from the façade to the back.
  const outline = dormerOutline(project, dormer)!;
  near(Math.min(...outline.map((p) => p[1])), -0.1);
  near(Math.max(...outline.map((p) => p[1])), 1.3);
});

test('a dormer is refused where it cannot stand', () => {
  const project = roofed();
  assert.throws(() => placeDormer(roofed({ eave: 2.5 }), [4, 1], 'x'), /baissez d’abord l’égout/);
  const placed = placeDormer(project, [4, 1], 'lucarne');
  assert.throws(() => placeDormer(placed, [4.5, 1], 'autre'), /chevauche une autre lucarne/);
  assert.throws(() => placeRoofWindow(placed, [4, 1], 'velux'), /chevauche une lucarne/);
  assert.throws(() => updateDormer(placed, 'lucarne', { depth: 3 }), /faîtage/);
  assert.throws(() => updateDormer(placed, 'lucarne', { depth: 0.6 }), /au moins 110 cm/);
  assert.throws(() => updateDormer(placed, 'lucarne', { width: 9 }), /entre 30 et 600 cm/);
});

test('changing the overhang keeps a dormer anchored to the same wall', () => {
  const start = placeDormer(roofed(), [4, 1], 'lucarne');
  const { project, dropped } = buildRoof(start, {
    type: 'gable',
    pitch: 45,
    ridge: 'auto',
    eave: 1.2,
    eaveOverhang: 0.4,
    gableOverhang: 0.2,
  });
  validateProject(project);
  assert.equal(dropped, 0);
  const outline = (value: HouseProject) =>
    dormerOutline(value, findDormer(value, 'lucarne')!)!
      .flat()
      .map((coordinate) => Math.round(coordinate * 1e6));
  assert.deepEqual(outline(project), outline(start));
  near(ceilingHeightAt(top(project), [4, 0.5]), ceilingHeightAt(top(start), [4, 0.5]));
});

test('a dormer moves along the eave or to the other slope, and resizes', () => {
  let project = placeDormer(roofed(), [4, 1], 'lucarne');
  project = updateDormer(project, 'lucarne', { move: [1, 0] });
  validateProject(project);
  near(wallOf(project, 'lucarne').start[0], 4.4);
  // The old cut joined again before the new one.
  assert.equal(top(project).walls.length, 6);
  project = updateDormer(project, 'lucarne', { width: 1.6, depth: 1.5, slope: 0.2 });
  validateProject(project);
  const dormer = findDormer(project, 'lucarne')!;
  near(Math.abs(dormer.end[0] - dormer.start[0]), 1.6);
  near(Math.abs(dormer.end[1] - dormer.start[1]), 1.5);
  assert.equal(dormer.slope, 0.2);
  // The window stays centred in the wider façade.
  const window = wallOf(project, 'lucarne').openings![0];
  near(window.offset, 0.4);
  project = updateDormer(project, 'lucarne', { window: false, slope: null });
  assert.equal(wallOf(project, 'lucarne').openings, undefined);
  assert.equal(findDormer(project, 'lucarne')!.slope, undefined);
  // Dragged across the ridge, it stands on the south wall.
  project = updateDormer(project, 'lucarne', { move: [0, 4] });
  validateProject(project);
  assert.equal(wallOf(project, 'lucarne').start[1], 6);
  assert.ok(top(project).ceilingSlopes!.find((s) => s.id === 'rampant-sud')!.gaps);
  assert.equal(top(project).ceilingSlopes!.find((s) => s.id === 'rampant-nord')!.gaps, undefined);
});

test('deleting a dormer joins its wall back into the eave wall and closes the gap', () => {
  const start = roofed();
  const project = removeDormer(placeDormer(start, [4, 1], 'lucarne'), 'lucarne');
  validateProject(project);
  assert.deepEqual(top(project).walls, top(start).walls);
  assert.deepEqual(top(project).ceilingSlopes, top(start).ceilingSlopes);
  assert.equal(project.site!.roofs![0].dormers, undefined);
  assert.throws(() => removeDormer(project, 'lucarne'), /n’existe plus/);
});

test('a set-back dormer stands its own front on the slope and leaves the eave wall whole', () => {
  const start = roofed();
  const placed = placeDormer(start, [4, 1], 'lucarne');
  const project = updateDormer(placed, 'lucarne', { setback: 0.3 });
  validateProject(project);
  // The eave wall is whole again; the front stands 30 cm in from its outer face.
  const walls = top(project).walls;
  assert.equal(walls.length, 5);
  assert.deepEqual(walls.slice(0, 4), top(start).walls);
  const front = wallOf(project, 'lucarne');
  [...front.start, ...front.end].forEach((v, i) => near(v, [3.4, 0.3, 4.6, 0.3][i]));
  assert.equal(front.exterior, true);
  assert.equal(front.openings!.length, 1);
  // The footprint starts at the front's inner face and keeps its depth.
  const dormer = findDormer(project, 'lucarne')!;
  near(Math.min(dormer.start[1], dormer.end[1]), 0.4);
  near(Math.abs(dormer.end[1] - dormer.start[1]), 1.2);
  // Read back, kept by a rebuilt roof, undone by a zero setback, removed without a trace.
  const rebuilt = buildRoof(project, { type: 'gable', pitch: 45, ridge: 'auto', eave: 1.2 });
  near(wallOf(rebuilt.project, 'lucarne').start[1], 0.3);
  const cut = updateDormer(project, 'lucarne', { setback: 0 });
  assert.equal(top(cut).walls.length, 6);
  const piece = wallOf(cut, 'lucarne');
  [...piece.start, ...piece.end].forEach((v, i) => near(v, [3.4, 0, 4.6, 0][i]));
  assert.deepEqual(top(removeDormer(project, 'lucarne')).walls, top(start).walls);
  assert.throws(() => updateDormer(placed, 'lucarne', { setback: -0.1 }), /recul/);
});

test('rebuilding the roof keeps the rooms a set-back dormer front closes', () => {
  // A knee wall 1 m in, and cheeks from it to the dormer's front: a niche, and a strip behind.
  let project = updateDormer(placeDormer(roofed(), [4, 1], 'lucarne'), 'lucarne', { setback: 0.3 });
  let level = top(project);
  level = addWallChain(
    level,
    [
      [0, 1],
      [8, 1],
    ],
    false,
    0.05,
  );
  level = addWallChain(
    level,
    [
      [3.5, 1],
      [3.5, 0.3],
    ],
    false,
    0.05,
  );
  level = addWallChain(
    level,
    [
      [4.5, 1],
      [4.5, 0.3],
    ],
    false,
    0.05,
  );
  level = { ...level, rooms: level.rooms.map((r, i) => ({ ...r, name: `Pièce nommée ${i}` })) };
  project = validateProject({ ...project, levels: [level] });
  const names = (p: HouseProject) =>
    top(p)
      .rooms.map((r) => r.name)
      .sort();
  assert.equal(top(project).rooms.length, 3);
  const rebuilt = buildRoof(project, { type: 'gable', pitch: 40, ridge: 'auto', eave: 1.2 });
  assert.equal(rebuilt.dropped, 0);
  assert.deepEqual(names(rebuilt.project), names(project));
  assert.deepEqual(names(updateDormer(project, 'lucarne', { width: 1.1 })), names(project));
});

test('a thinner dormer wall keeps its footprint on its inner face', () => {
  const placed = placeDormer(roofed(), [4, 1], 'lucarne');
  const wallId = findDormer(placed, 'lucarne')!.wallId;
  const thinner: HouseProject = {
    ...placed,
    levels: placed.levels.map((l) => (l === top(placed) ? setWallThickness(l, wallId, 0.1) : l)),
  };
  // Without it, the footprint still starts at the old inner face, which validation refuses.
  assert.throws(() => validateProject(thinner), /lucarne/);
  const project = validateProject(anchorDormers(thinner, wallId));
  const dormer = findDormer(project, 'lucarne')!;
  near(Math.min(dormer.start[1], dormer.end[1]), 0.05);
  near(Math.abs(dormer.end[1] - dormer.start[1]), 1.2);
  assert.equal(anchorDormers(placed, wallId), placed);
});

test('rebuilding the roof keeps its dormers and gaps, and refits them to a new pitch', () => {
  let project = placeDormer(roofed(), [2, 1], 'lucarne-1');
  project = placeDormer(project, [6, 1], 'lucarne-2');
  project = placeRoofWindow(project, [4, 1.5], 'velux');
  const rebuilt = buildRoof(project, { type: 'gable', pitch: 40, ridge: 'auto', eave: 1.2 });
  assert.equal(rebuilt.dropped, 0);
  validateProject(rebuilt.project);
  const roof = rebuilt.project.site!.roofs![0];
  assert.equal(roof.dormers!.length, 2);
  assert.equal(roof.windows!.length, 1);
  // A gentler pitch needs a deeper dormer to clear the ceiling: 1.2 m no longer does.
  const dormer = findDormer(rebuilt.project, 'lucarne-1')!;
  near(Math.abs(dormer.end[1] - dormer.start[1]), 1.5);
  const north = top(rebuilt.project).ceilingSlopes!.find((s) => s.id === 'rampant-nord')!;
  assert.equal(north.gaps!.length, 2);
  // An eave above the ceiling drops them, and their walls join the eave wall again.
  const high = buildRoof(project, { type: 'gable', pitch: 40, ridge: 'auto', eave: 2.5 });
  assert.equal(high.dropped, 2);
  assert.equal(top(high.project).walls.length, 4);
  validateProject(high.project);
});

test('on an L, a dormer opens every piece of the slope it stands on', () => {
  const project = emptyHouse('test');
  const ground = addWallChain(
    project.levels[0],
    [
      [0, 0],
      [10, 0],
      [10, 6],
      [4, 6],
      [4, 10],
      [0, 10],
    ],
    true,
    0.2,
  );
  const settings: RoofSettings = { type: 'gable', pitch: 45, ridge: 'auto', eave: 1.2 };
  const start = buildRoof({ ...project, levels: [ground] }, settings).project;
  const level = top(start);
  const parallel = level.ceilingSlopes!.find((s) => s.id.startsWith('rampant-1-sud'))!;
  // Collinear eaves may lie entirely elsewhere or cover only one edge of the dormer.
  level.ceilingSlopes!.unshift(
    {
      ...parallel,
      id: 'other-eave',
      start: [parallel.start[0] - 20, parallel.start[1]],
      end: [parallel.end[0] - 20, parallel.end[1]],
      extent: parallel.extent!.map(([x, z]) => [x - 20, z]),
    },
    {
      ...parallel,
      id: 'partial-eave',
      start: [7.2, parallel.start[1]],
      end: [8.2, parallel.end[1]],
      extent: parallel.extent!.map(([x, z]) => [x - 40, z]),
    },
  );
  const placed = placeDormer(start, [7, 5], 'lucarne');
  validateProject(placed);
  // The main south face comes as two pieces, beside the wing and away from it.
  const south = top(placed).ceilingSlopes!.filter((s) => s.id.startsWith('rampant-1-sud'));
  assert.ok(south.length > 1);
  assert.ok(south.every((s) => s.gaps?.length === 1));
  near(ceilingHeightAt(top(placed), [7, 5.8]), 2.5);
});

test('on an upper level, the cut wall pieces get ids no other level uses', () => {
  const project = emptyHouse('test');
  const ground = addWallChain(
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
  // The second cut upstairs is named wall-6 by its own level, like this ground-floor partition.
  ground.walls.push({ id: 'wall-6', start: [4, 0], end: [4, 3], thickness: 0.1 });
  const twoLevels = addLevelOnTop({ ...project, levels: [ground] }).project;
  const settings: RoofSettings = { type: 'gable', pitch: 45, ridge: 'auto', eave: 4.2 };
  const placed = placeDormer(buildRoof(twoLevels, settings).project, [4, 1], 'lucarne');
  validateProject(placed);
  const ids = placed.levels.flatMap((l) => l.walls.map((w) => w.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('a dormer reaches back until the underside of a thick roof clears the ceiling', () => {
  const project = placeDormer(roofed({ thickness: 0.3 }), [4, 1], 'lucarne');
  const dormer = findDormer(project, 'lucarne')!;
  // At 45°, 30 cm of thickness lowers the roof underside by about 42 cm.
  near(dormer.end[1], 1.75);
  assert.throws(() => updateDormer(project, 'lucarne', { depth: 1.2 }), /au moins 153 cm/);
  validateProject(project);
});
