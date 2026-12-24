import { commitPlanEdit } from '../model/planCommit';
import {
  emptyPlanHistory,
  recordPlanEdit,
  stepPlanHistory,
  type PlanHistory,
} from '../model/planHistory';
import { userMessage } from '../errorMessage';
import type { RemovedLevels } from '../furniture/layouts';
import type { PaintOverrides } from '../model/paint';
import type { HouseProject } from '../model/types';
import { toast } from './dom';
import { recordEdit, recordStep } from './editOrder';
import { savePlanProject } from './projectLibrary';
import { prunePaintForProject, restorePaintForProject } from './roomPaint';
import { app } from './state';

// One history per Project id, so renaming a project keeps it.
const histories = new Map<string, PlanHistory>();
// Saving reloads the view before the history entry exists: the edit bar refreshes afterwards.
let changed = () => {};

/** What the plan does not carry and a step away from it dropped, given back on returning to it. */
interface Kept {
  layouts?: RemovedLevels;
  paint: PaintOverrides;
}
const kept = new WeakMap<HouseProject, Kept>();

/** Drops the furniture and paint of what `after` no longer has, keeping them for `before`. */
function leave(before: HouseProject, after: HouseProject) {
  const removed = before.levels
    .map((level) => level.id)
    .filter((id) => !after.levels.some((level) => level.id === id));
  const { layoutSession } = app;
  let layouts: RemovedLevels | undefined;
  try {
    if (removed.length) {
      layouts = layoutSession.captureLevels(before.id, removed);
      layoutSession.removeLevels(before.id, removed);
    }
  } catch (error) {
    toast(userMessage(error, 'Aménagement non sauvegardé.'));
  }
  kept.set(before, { layouts, paint: prunePaintForProject(after) });
}

export function forgetPlanHistory(projectId: string) {
  histories.delete(projectId);
}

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
  leave(current, next);
  histories.set(current.id, recordPlanEdit(planHistory(current), current));
  recordEdit('plan');
  changed();
}

/** One undoable edit back to `start`, with what the steps since then dropped. */
export function returnToPlan(current: HouseProject, start: HouseProject) {
  const { undo } = planHistory(current);
  const since = undo.includes(start) ? undo.slice(undo.indexOf(start)) : [];
  const lost = since.flatMap((step) => kept.get(step) ?? []).reverse();
  for (const { paint } of lost) restorePaintForProject(current, paint);
  const { name, subproject } = current;
  const { subproject: _, ...plan } = start;
  applyPlanEdit(current, { ...plan, name, ...(subproject ? { subproject } : {}) });
  try {
    for (const { layouts } of lost)
      if (layouts) app.layoutSession.restoreLevels(current.id, layouts);
  } catch (error) {
    toast(userMessage(error, 'Aménagement non sauvegardé.'));
  }
}

export function restorePlanEdit(current: HouseProject, direction: keyof PlanHistory) {
  const step = stepPlanHistory(planHistory(current), direction, current);
  if (!step) return;
  const back = kept.get(step.target);
  // Before the view loads the target: it is drawn painted.
  if (back) restorePaintForProject(current, back.paint);
  // Renaming is not a plan edit: the plan goes back, not the names.
  const { name, subproject } = current;
  const { subproject: _, ...plan } = step.target;
  const target: HouseProject = { ...plan, name, ...(subproject ? { subproject } : {}) };
  savePlanProject(current, target);
  leave(current, target);
  try {
    if (back?.layouts) app.layoutSession.restoreLevels(current.id, back.layouts);
  } catch (error) {
    toast(userMessage(error, 'Aménagement non sauvegardé.'));
  }
  histories.set(current.id, step.history);
  recordStep('plan', direction);
  changed();
}
