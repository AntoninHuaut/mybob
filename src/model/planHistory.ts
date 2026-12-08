import type { HouseProject } from './types';

export const PLAN_HISTORY_LIMIT = 50;

export interface PlanHistory {
  undo: HouseProject[];
  redo: HouseProject[];
}

export const emptyPlanHistory = (): PlanHistory => ({ undo: [], redo: [] });

/** History after an edit made from `current`: it becomes undoable and redo is dropped. */
export const recordPlanEdit = (history: PlanHistory, current: HouseProject): PlanHistory => ({
  undo: [...history.undo.slice(-(PLAN_HISTORY_LIMIT - 1)), current],
  redo: [],
});

/** The project to show and the history once `current` has been stepped back or forward. */
export function stepPlanHistory(
  history: PlanHistory,
  direction: keyof PlanHistory,
  current: HouseProject,
): { target: HouseProject; history: PlanHistory } | undefined {
  const target = history[direction].at(-1);
  if (!target) return undefined;
  const other = direction === 'undo' ? 'redo' : 'undo';
  return {
    target,
    history: {
      ...history,
      [direction]: history[direction].slice(0, -1),
      [other]: [...history[other], current],
    },
  };
}
