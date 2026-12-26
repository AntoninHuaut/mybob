import { mountWalkStick } from '../ui/walkStick';
import { el } from './dom';
import { app } from './state';
import { endViewHint } from './viewHint';

/*
 * The visit under a finger: `touch-walk` on the viewport shows the stick, turns the prompts
 * into buttons and swaps the mouse texts. A phone or a tablet has it from the start; a
 * computer with a touch screen follows the last pointer pressed in the visit.
 */

const touchOnly = () =>
  matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;

let releaseStick: (() => void) | undefined;

export function touchWalkActive(): boolean {
  return el('#viewport').classList.contains('touch-walk');
}

function setTouchWalk(active: boolean) {
  el('#viewport').classList.toggle('touch-walk', active);
  app.viewer.setTouchWalk(active);
  if (!active) releaseWalkStick();
}

/** Leaving the visit hides the stick, whose thumb may still be down. */
export function releaseWalkStick() {
  releaseStick?.();
}

export function wireTouchWalk() {
  const { viewer } = app;
  setTouchWalk(touchOnly());
  viewer.canvas.addEventListener('pointerdown', (event) => {
    if (viewer.mode !== 'walk') return;
    const active = event.pointerType === 'touch' || touchOnly();
    if (active !== touchWalkActive()) setTouchWalk(active);
  });
  releaseStick = mountWalkStick(el('#walk-stick'), (axes) => {
    viewer.setWalkStick(axes);
    // The reminder has served once the visitor walks.
    if (axes) endViewHint();
  });
  el('#door-prompt').addEventListener('click', () => viewer.useAhead());
  el('#stair-prompt').addEventListener('click', () => viewer.useAhead());
  el('#furniture-edit-prompt').addEventListener('click', () => viewer.editFurnitureAhead());
}
