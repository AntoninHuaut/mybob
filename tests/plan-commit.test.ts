import assert from 'node:assert/strict';
import test from 'node:test';
import { commitPlanEdit } from '../src/model/planCommit';
import {
  emptyPlanHistory,
  recordPlanEdit,
  stepPlanHistory,
  PLAN_HISTORY_LIMIT,
} from '../src/model/planHistory';
import { moveWall } from '../src/model/planEdit';
import { findDormer, placeDormer } from '../src/model/roofDormer';
import { buildRoof } from '../src/model/roofGenerate';
import { validateProject } from '../src/model/validate';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject } from '../src/model/types';

function roofed(): HouseProject {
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
  return buildRoof(
    { ...project, levels: [ground] },
    { type: 'gable', pitch: 45, ridge: 'auto', eave: 1.2 },
  ).project;
}

test('dragging a wall that carries a dormer keeps the dormer on its inner face', () => {
  const placed = placeDormer(roofed(), [4, 1], 'lucarne');
  const wallId = findDormer(placed, 'lucarne')!.wallId;
  const level = placed.levels.at(-1)!;
  const edited: HouseProject = {
    ...placed,
    levels: placed.levels.map((l) => (l === level ? moveWall(l, wallId, 0.1) : l)),
  };
  const next = commitPlanEdit(placed, edited);
  const dormer = findDormer(next, 'lucarne')!;
  const wall = next.levels.at(-1)!.walls.find((w) => w.id === wallId)!;
  const inner = wall.start[1] + wall.thickness / 2;
  assert.ok(Math.abs(Math.min(dormer.start[1], dormer.end[1]) - inner) < 1e-6);
  validateProject(next);
});

test('a commit without any wall change leaves the project untouched', () => {
  const placed = placeDormer(roofed(), [4, 1], 'lucarne');
  assert.deepEqual(commitPlanEdit(placed, placed), placed);
});

test('history values record, undo and redo without mutating each other', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ ...emptyHouse(id) }));
  const empty = emptyPlanHistory();
  const afterB = recordPlanEdit(empty, a);
  const afterC = recordPlanEdit(afterB, b);
  assert.deepEqual(empty, { undo: [], redo: [] });
  assert.deepEqual(afterB.undo, [a]);
  const undone = stepPlanHistory(afterC, 'undo', c)!;
  assert.equal(undone.target, b);
  assert.deepEqual(undone.history, { undo: [a], redo: [c] });
  const redone = stepPlanHistory(undone.history, 'redo', b)!;
  assert.equal(redone.target, c);
  assert.deepEqual(redone.history, { undo: [a, b], redo: [] });
  assert.equal(stepPlanHistory(empty, 'undo', a), undefined);
  assert.deepEqual(afterC.undo, [a, b]);
});

test('a new edit clears redo and the undo stack stays bounded', () => {
  const project = emptyHouse('p');
  let history = emptyPlanHistory();
  for (let i = 0; i < PLAN_HISTORY_LIMIT + 5; i++) history = recordPlanEdit(history, project);
  assert.equal(history.undo.length, PLAN_HISTORY_LIMIT);
  const stepped = stepPlanHistory(history, 'undo', project)!;
  assert.equal(recordPlanEdit(stepped.history, project).redo.length, 0);
});
