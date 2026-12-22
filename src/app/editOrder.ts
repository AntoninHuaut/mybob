import { app } from './state';

/*
 * The plan and the furniture each have their history. This is the order their edits were made
 * in, so Ctrl Z takes back the last one whichever it was.
 */

export type EditKind = 'plan' | 'furniture';
type Direction = 'undo' | 'redo';

let projectId = '';
let order: Record<Direction, EditKind[]> = { undo: [], redo: [] };

function current() {
  if (app.current.id !== projectId) {
    projectId = app.current.id;
    order = { undo: [], redo: [] };
  }
  return order;
}

export function recordEdit(kind: EditKind) {
  const { undo } = current();
  order = { undo: [...undo.slice(-99), kind], redo: [] };
}

export function recordStep(kind: EditKind, direction: Direction) {
  const steps = current();
  const at = steps[direction].lastIndexOf(kind);
  if (at >= 0) steps[direction].splice(at, 1);
  steps[direction === 'undo' ? 'redo' : 'undo'].push(kind);
}

/** The kind of edit `direction` should step through first. */
export const nextStep = (direction: Direction): EditKind | undefined => current()[direction].at(-1);
