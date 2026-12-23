import { userMessage } from '../errorMessage';
import { centimetresValue } from '../ui/inspectorFields';
import { el } from './dom';
import { planNotice } from './planEditBar';
import { app } from './state';

/** A dimension of the selection's chain: the wall's length, or an opening's gaps and width. */
export type DimensionPart = 'length' | 'before' | 'width' | 'after';

let editing: DimensionPart | undefined;
/** The value first shown: left alone, the stored measure keeps its exact value. */
let shown = '';

const form = () => el<HTMLFormElement>('#plan-dimension-form');
const field = () => form().querySelector('input')!;

/** Clicking a dimension of the overlay replaces it with a field: Entrée applies, Échap leaves. */
export function wireTypedDimension(apply: (part: DimensionPart, metres: number) => void) {
  el('#plan-selection').addEventListener('click', (event) => {
    const label = (event.target as Element).closest<SVGElement>('[data-dimension]');
    if (!label) return;
    editing = label.dataset.dimension as DimensionPart;
    shown = centimetresValue(Number(label.dataset.metres));
    field().value = shown;
    placeTypedDimension();
    field().select();
  });
  // The label lies over the canvas, which zooms the plan.
  el('#plan-selection').addEventListener('wheel', (event) => {
    event.preventDefault();
    app.viewer.canvas.dispatchEvent(new WheelEvent('wheel', event));
  });
  form().addEventListener('submit', (event) => {
    event.preventDefault();
    const [part, value] = [editing, field().value];
    if (!part || value === shown) return close();
    try {
      if (!value) throw new Error('Tapez une longueur en centimètres.');
      apply(part, Number(value) / 100);
      close();
    } catch (error) {
      planNotice(userMessage(error, 'Mesure impossible.'), 'error');
      field().select();
    }
  });
  field().addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close();
  });
  // Leaving the window blurs the field but keeps it the active element: it stays open.
  field().addEventListener('blur', () => document.activeElement !== field() && close());
}

function close() {
  if (!editing) return;
  editing = undefined;
  const focused = document.activeElement === field();
  form().hidden = true;
  if (focused) el('#scene').focus({ preventScroll: true });
}

/** Keeps the field over its dimension as the camera moves; it goes with the dimension. */
export function placeTypedDimension() {
  if (!editing) return;
  const hit = document.querySelector(
    `#plan-selection:not([hidden]) [data-dimension=${editing}] rect`,
  );
  if (!hit) return close();
  const middle = (at: string, size: string) =>
    `${Number(hit.getAttribute(at)) + Number(hit.getAttribute(size)) / 2}px`;
  form().style.left = middle('x', 'width');
  form().style.top = middle('y', 'height');
  form().hidden = false;
}
