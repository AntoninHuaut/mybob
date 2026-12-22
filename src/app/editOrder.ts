import { app } from './state';

/*
 * The plan has one history, the furniture one per level and variant. This is the order their
 * edits were made in, so Ctrl Z takes back the last one whichever it was.
 */

/** Whose edit it was: the plan's, or the furniture session of that key. */
export type EditSource = 'plan' | (string & {});
type Direction = 'undo' | 'redo';

let projectId = '';
let order: Record<Direction, EditSource[]> = { undo: [], redo: [] };

function current() {
  if (app.current.id !== projectId) {
    projectId = app.current.id;
    order = { undo: [], redo: [] };
  }
  return order;
}

export function recordEdit(source: EditSource) {
  const { undo } = current();
  order = { undo: [...undo.slice(-99), source], redo: [] };
}

export function recordStep(source: EditSource, direction: Direction) {
  const steps = current();
  const at = steps[direction].lastIndexOf(source);
  if (at >= 0) steps[direction].splice(at, 1);
  steps[direction === 'undo' ? 'redo' : 'undo'].push(source);
}

/** Whether `direction` steps through the furniture of session `key` before the plan. */
export const furnitureStepsFirst = (key: string, direction: Direction) =>
  current()
    [direction].filter((source) => source === 'plan' || source === key)
    .at(-1) === key;
