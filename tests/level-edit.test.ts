import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FLOOR_DEPTH,
  addLevelBelow,
  addLevelOnTop,
  deleteLevel,
  updateFinishes,
  updateLevel,
  withUniqueRoomIds,
  withUniqueWallIds,
} from '../src/model/levelEdit';
import { buildRoof } from '../src/model/roofGenerate';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject } from '../src/model/types';

function house(): HouseProject {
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
  return { ...project, levels: [ground] };
}

test('a new level sits over the slab, walled like the exterior below, and validates', () => {
  const { project, levelId } = addLevelOnTop(house());
  const [ground, upper] = project.levels;
  assert.equal(upper.id, levelId);
  assert.equal(upper.name, 'Étage 1');
  assert.equal(upper.elevation, ground.ceilingHeight + FLOOR_DEPTH);
  assert.deepEqual(
    upper.walls.map((w) => [w.start, w.end, w.thickness, w.exterior]),
    ground.walls.map((w) => [w.start, w.end, w.thickness, w.exterior]),
  );
  assert.equal(upper.rooms.length, 1);
  assert.notEqual(upper.rooms[0].id, ground.rooms[0].id);
  assert.doesNotThrow(() => validateProject(project));
});

test('heights and names change with checks, and flights follow the level above', () => {
  const { project } = addLevelOnTop(house());
  const withStair = structuredClone(project);
  withStair.levels[0].stairs = [
    { id: 's', start: [1, 1], end: [1, 4], width: 0.9, steps: 16, rise: 3 },
  ];
  const raised = updateLevel(withStair, project.levels[1].id, { elevation: 3.2 });
  assert.equal(raised.levels[0].stairs![0].rise, 3.2);
  assert.throws(
    () => updateLevel(project, project.levels[1].id, { elevation: 2 }),
    /sous le plafond/,
  );
  assert.throws(() => updateLevel(project, project.levels[0].id, { name: '  ' }), /nom/);
  assert.equal(updateLevel(project, project.levels[0].id, { name: ' Rez ' }).levels[0].name, 'Rez');
  const alone = deleteLevel(withStair, project.levels[1].id);
  assert.equal(alone.levels.length, 1);
  assert.deepEqual(alone.levels[0].stairs, []);
  assert.throws(() => deleteLevel(alone, alone.levels[0].id), /au moins un niveau/);
});

test('rooms created on one level never reuse another level’s room ids', () => {
  const { project } = addLevelOnTop(house());
  const clash = structuredClone(project);
  clash.levels[1].rooms.push({ ...clash.levels[1].rooms[0], id: project.levels[0].rooms[0].id });
  const fixed = withUniqueRoomIds(project, clash);
  const ids = fixed.levels.flatMap((l) => l.rooms.map((r) => r.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(fixed.levels[0].rooms[0].id, project.levels[0].rooms[0].id);
});

test('a wall drawn on an upper level never reuses a wall id of another level', () => {
  const { project } = addLevelOnTop(house());
  const before = structuredClone(project);
  before.levels[0].walls.push({ id: 'wall-5', start: [4, 0], end: [4, 3], thickness: 0.1 });
  const drawn = structuredClone(before);
  // Each level names its new walls « wall-N » on its own: the first partition upstairs is wall-5.
  drawn.levels[1] = addWallChain(
    drawn.levels[1],
    [
      [4, 0],
      [4, 6],
    ],
    false,
    0.1,
  );
  assert.equal(drawn.levels[1].walls.at(-1)!.id, 'wall-5');
  const fixed = withUniqueWallIds(before, withUniqueRoomIds(before, drawn));
  const ids = fixed.levels.flatMap((l) => l.walls.map((w) => w.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(fixed.levels[0].walls.at(-1)!.id, 'wall-5');
  validateProject(fixed);
});

test('finishes take colours and the blond parquet, and an empty value is the default again', () => {
  const project = house();
  const painted = updateFinishes(project, {
    joineryColor: '#112233',
    floorFinish: 'blond-parquet',
  });
  assert.deepEqual(painted.finishes, { joineryColor: '#112233', floorFinish: 'blond-parquet' });
  const cleared = updateFinishes(painted, { joineryColor: '', floorFinish: '' as never });
  assert.equal('finishes' in cleared, false);
  assert.throws(() => updateFinishes(project, { wallColor: 'rouge' }), /Couleur/);
});

test('addLevelBelow creates a valid basement under the ground floor while keeping level 0 at index 0', () => {
  const { project, levelId } = addLevelBelow(house());
  validateProject(project);
  const basement = project.levels.find((l) => l.id === levelId)!;
  assert.equal(basement.name, 'Sous-sol');
  assert.equal(basement.elevation, -3);
  assert.equal(project.levels[0].elevation, 0);
});

test('lowering a ceiling to the eave of its attic drops the slopes that no longer cut it', () => {
  const { project } = buildRoof(house(), { type: 'gable', pitch: 45, ridge: 'auto', eave: 2.45 });
  assert.equal(project.levels[0].ceilingSlopes?.length, 2);
  const lowered = updateLevel(project, 'level-1', { ceilingHeight: 2.4 });
  assert.equal(lowered.levels[0].ceilingSlopes, undefined);
  validateProject(lowered);
});
