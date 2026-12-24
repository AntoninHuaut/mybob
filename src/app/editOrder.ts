import { app } from './state';

/*
 * The plan has one history, the furniture one per level. This is the order their
 * edits were made in, so Ctrl Z takes back the last one whichever it was.
 */

/** Whose edit it was: the plan's, or the furniture session of that key. */
export type EditSource = 'plan' | (string & {});
type Direction = 'undo' | 'redo';

const orders = new Map<string, Record<Direction, EditSource[]>>();

function current() {
  let order = orders.get(app.current.id);
  if (!order) orders.set(app.current.id, (order = { undo: [], redo: [] }));
  return order;
}

/** The project's histories are gone. */
export const forgetEditOrder = (projectId: string) => orders.delete(projectId);

export function recordEdit(source: EditSource) {
  const { undo } = current();
  orders.set(app.current.id, { undo: [...undo.slice(-99), source], redo: [] });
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
