import { commitPlanEdit } from '../model/planCommit';
import {
  emptyPlanHistory,
  recordPlanEdit,
  stepPlanHistory,
  type PlanHistory,
} from '../model/planHistory';
import type { HouseProject } from '../model/types';
import { savePlanProject } from './projectLibrary';
import { prunePaintForProject } from './roomPaint';

// One history per Project id, so renaming a project keeps it.
const histories = new Map<string, PlanHistory>();
// Saving reloads the view before the history entry exists: the edit bar refreshes afterwards.
let changed = () => {};

export function watchPlanHistory(listener: () => void) {
  changed = listener;
}

export function planHistory(project: HouseProject): PlanHistory {
  return histories.get(project.id) ?? emptyPlanHistory();
}

/** Saves one undoable plan edit; `levelId` shows another level afterwards (a new or remaining one). */
export function applyPlanEdit(current: HouseProject, edited: HouseProject, levelId?: string) {
  const next = commitPlanEdit(current, edited);
  savePlanProject(current, next, levelId);
  prunePaintForProject(next);
  histories.set(current.id, recordPlanEdit(planHistory(current), current));
  changed();
}

export function restorePlanEdit(current: HouseProject, direction: keyof PlanHistory) {
  const step = stepPlanHistory(planHistory(current), direction, current);
  if (!step) return;
  savePlanProject(current, step.target);
  histories.set(current.id, step.history);
  changed();
}
