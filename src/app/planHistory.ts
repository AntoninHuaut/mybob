import { commitPlanEdit } from '../model/planCommit';
import {
  emptyPlanHistory,
  recordPlanEdit,
  stepPlanHistory,
  type PlanHistory,
} from '../model/planHistory';
import { LayoutSaveWarning, type RemovedLevels } from '../furniture/layouts';
import type { PaintOverrides } from '../model/paint';
import type { HouseProject } from '../model/types';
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

/** Drops the furniture and paint of what `after` no longer has, and returns them. */
function leave(before: HouseProject, after: HouseProject): Kept {
  const removed = before.levels
    .map((level) => level.id)
    .filter((id) => !after.levels.some((level) => level.id === id));
  const { layoutSession } = app;
  let layouts: RemovedLevels | undefined;
  if (removed.length) {
    layouts = layoutSession.captureLevels(before.id, removed);
    layoutSession.removeLevels(before.id, removed);
  }
  return { layouts, paint: prunePaintForProject(after) };
}

/**
 * Shows `target` instead of `current`, gives back what the steps `from` dropped and keeps what this
 * one drops. Furniture that cannot be saved refuses the whole change.
 */
function replacePlan(
  current: HouseProject,
  target: HouseProject,
  from: HouseProject[] = [],
  levelId?: string,
) {
  const back = from.flatMap((step) => kept.get(step) ?? []);
  let dropped: Kept | undefined;
  const moveLocalData = () => {
    // Before the view loads the target: it is drawn painted.
    for (const { paint } of back) restorePaintForProject(current, paint);
    try {
      dropped = leave(current, target);
      for (const { layouts } of back)
        if (layouts) app.layoutSession.restoreLevels(current.id, layouts);
    } catch (error) {
      if (app.layoutSession.isStale(current.id) || !(error instanceof LayoutSaveWarning))
        throw error;
      throw new Error(
        'L’aménagement n’a pas pu être sauvegardé : rien n’a été changé. Exportez le projet, puis libérez de la place en supprimant un projet.',
      );
    }
  };
  savePlanProject(current, target, moveLocalData, levelId);
  if (dropped) kept.set(current, dropped);
}

/** The plan of `step` under the present names: renaming is not a plan edit. */
function underPresentNames({ name, subproject }: HouseProject, step: HouseProject): HouseProject {
  const { subproject: _, ...plan } = step;
  return { ...plan, name, ...(subproject ? { subproject } : {}) };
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
  commit(current, edited, [], levelId);
}

function commit(
  current: HouseProject,
  edited: HouseProject,
  from: HouseProject[],
  levelId?: string,
) {
  replacePlan(current, commitPlanEdit(current, edited), from, levelId);
  histories.set(current.id, recordPlanEdit(planHistory(current), current));
  recordEdit('plan');
  changed();
}

/** One undoable edit back to `start`, with what the steps since then dropped. */
export function returnToPlan(current: HouseProject, start: HouseProject) {
  const { undo } = planHistory(current);
  const since = undo.includes(start) ? undo.slice(undo.indexOf(start)) : [];
  commit(current, underPresentNames(current, start), since.reverse());
}

export function restorePlanEdit(current: HouseProject, direction: keyof PlanHistory) {
  const step = stepPlanHistory(planHistory(current), direction, current);
  if (!step) return;
  replacePlan(current, underPresentNames(current, step.target), [step.target]);
  histories.set(current.id, step.history);
  recordStep('plan', direction);
  changed();
}
