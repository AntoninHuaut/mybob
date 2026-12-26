import { commitPlanEdit } from '../model/planCommit';
import {
  emptyPlanHistory,
  recordPlanEdit,
  stepPlanHistory,
  type PlanHistory,
} from '../model/planHistory';
import { furnishingStorageKey, LayoutSaveWarning, type RemovedLevels } from '../furniture/layouts';
import type { PaintOverrides } from '../model/paint';
import type { HouseProject } from '../model/types';
import { validateProject } from '../model/validate';
import type { CameraView, ViewMode } from '../scene/viewer';
import { recordEdit, recordStep } from './editOrder';
import { assertProjectsUnchanged, importedProjects, saveImported } from './projectStore';
import { paintStorageKey, prunePaintForProject, restorePaintForProject } from './roomPaint';
import { app } from './state';

// One history per Project id, so renaming a project keeps it.
const histories = new Map<string, PlanHistory>();

interface PlanHistoryHost {
  show(
    projectId: string,
    levelId: string,
    keep: { mode: ViewMode; exterior: boolean; camera?: CameraView },
  ): void;
  /** Saving reloads the view before the history entry exists: the edit bar refreshes afterwards. */
  changed(): void;
}
let host: PlanHistoryHost = { show() {}, changed() {} };

export function hostPlanHistory(historyHost: PlanHistoryHost) {
  host = historyHost;
}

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
  saveAndShow(current, target, moveLocalData, levelId);
  if (dropped) kept.set(current, dropped);
}

/**
 * Saves a geometry edit and shows it. `moveLocalData` brings the furniture and paint stored apart
 * in line with it: when it, the save or the display throws, everything is put back.
 */
function saveAndShow(
  before: HouseProject,
  after: HouseProject,
  moveLocalData: () => void,
  showLevel?: string,
) {
  assertProjectsUnchanged();
  const { viewer, layoutSession } = app;
  if (app.readOnlyLink || before.id !== app.current.id || !importedProjects().includes(before))
    throw new Error('Le projet a changé. Rouvrez le plan.');
  validateProject(after);
  const shownLevel = viewer.level.id;
  const view = showLevel ? undefined : viewer.planView();
  const in3d = !showLevel && viewer.mode === 'overview';
  const keep = in3d
    ? { mode: 'overview' as const, exterior: false, camera: viewer.cameraView() }
    : { mode: 'plan' as const, exterior: false };
  const furniture = layoutSession.capture(before.id);
  let undo: (() => void) | undefined;
  try {
    undo = saveImported(
      importedProjects().map((project) => (project === before ? after : project)),
      [furnishingStorageKey(before.id), paintStorageKey(before.id)],
      moveLocalData,
    );
    host.show(after.id, showLevel ?? shownLevel, keep);
    if (view) viewer.restorePlanView(view);
  } catch (error) {
    undo?.();
    layoutSession.restore(before.id, furniture);
    if (undo) host.show(before.id, shownLevel, keep);
    throw error;
  }
}

/** The plan of `step` under the present names: renaming is not a plan edit. */
function underPresentNames({ name, subproject }: HouseProject, step: HouseProject): HouseProject {
  const { subproject: _, ...plan } = step;
  return { ...plan, name, ...(subproject ? { subproject } : {}) };
}

export function forgetPlanHistory(projectId: string) {
  histories.delete(projectId);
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
  host.changed();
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
  host.changed();
}
