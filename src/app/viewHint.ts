import { el } from './dom';
import { app } from './state';

/*
 * The gestures of a view, reminded at the bottom when it opens and gone with the first one
 * (`hint-done`). « Aide et commandes » keeps them all.
 */

const MOVE_KEY = /^(Key[WASDZQ]|Arrow\w+)$/;

let shownFor: string | undefined;

export function endViewHint() {
  el('#viewport').classList.add('hint-done');
}

/** Called on every accepted view; only a change of view brings the reminder back. */
export function syncViewHint() {
  if (shownFor === app.viewer.mode) return;
  shownFor = app.viewer.mode;
  el('#viewport').classList.remove('hint-done');
}

export function wireViewHint() {
  const { canvas } = app.viewer;
  canvas.addEventListener('pointerdown', endViewHint);
  canvas.addEventListener('wheel', endViewHint, { passive: true });
  document.addEventListener('keydown', (event) => {
    if (!MOVE_KEY.test(event.code) || document.querySelector('dialog[open]')) return;
    if (!(event.target as HTMLElement).closest('input, select, textarea, [role=menu]'))
      endViewHint();
  });
}
