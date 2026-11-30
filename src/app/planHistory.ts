import type { HouseProject } from '../model/types';
import { withUniqueRoomIds, withUniqueWallIds } from '../model/levelEdit';
import { withStairVoids } from '../model/stairEdit';
import { withRoomViewpoints } from '../model/roomViewpoint';
import { savePlanProject } from './projectLibrary';

interface History {
  undo: HouseProject[];
  redo: HouseProject[];
}
const histories = new WeakMap<HouseProject, History>();
// Saving reloads the view before the history entry exists: the edit bar refreshes afterwards.
let changed = () => {};

export function watchPlanHistory(listener: () => void) {
  changed = listener;
}

export function planHistory(project: HouseProject) {
  return histories.get(project) ?? { undo: [], redo: [] };
}

/** Saves one undoable plan edit; `levelId` shows another level afterwards (a new or remaining one). */
export function applyPlanEdit(current: HouseProject, edited: HouseProject, levelId?: string) {
  const unique = withUniqueWallIds(current, withUniqueRoomIds(current, edited));
  const voided = withStairVoids(current, unique);
  // A new ceiling or height changes where each room can be visited from.
  const next = {
    ...voided,
    levels: voided.levels.map((level) =>
      current.levels.includes(level) ? level : withRoomViewpoints(level),
    ),
  };
  savePlanProject(current, next, levelId);
  rememberPlanEdit(current, next);
}

export function rememberPlanEdit(current: HouseProject, next: HouseProject) {
  const history = planHistory(current);
  histories.delete(current);
  histories.set(next, { undo: [...history.undo.slice(-49), current], redo: [] });
  changed();
}

export function restorePlanEdit(current: HouseProject, direction: keyof History) {
  const history = planHistory(current);
  const target = history[direction].at(-1);
  if (!target) return;
  savePlanProject(current, target);
  const other = direction === 'undo' ? 'redo' : 'undo';
  histories.delete(current);
  histories.set(target, {
    ...history,
    [direction]: history[direction].slice(0, -1),
    [other]: [...history[other], current],
  });
  changed();
}
