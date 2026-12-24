import { defaultGroutColor } from '../model/paint';
import type { RoomFloorFinish } from '../model/types';
import { setHidden } from './domWrites';
import { escapeHtml } from './format';

/*
 * The field builders the plan, roof and site inspectors share: a centimetre value without
 * its unit (the input carries it), select options that escape both value and label, and a
 * centimetre input with its unit. `extra` appends raw attributes such as min or max.
 */

/** Centimetres to the millimetre for an editable field; the stored metres stay exact until edited. */
export const centimetresValue = (metres: number) => String(Number((metres * 100).toFixed(1)));

/** Leave typing alone during a refresh, but restore even the focused field after a refusal. */
export function fieldWriter(root: HTMLElement, force = false) {
  return (name: string, value: string) => {
    const field = root.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
    if (field && (force || field !== document.activeElement) && field.value !== value)
      field.value = value;
  };
}

export const options = (entries: [string, string][], current: string) =>
  entries
    .map(
      ([value, label]) =>
        `<option value="${escapeHtml(value)}"${value === current ? ' selected' : ''}>${escapeHtml(label)}</option>`,
    )
    .join('');

/**
 * Hides a form, and empties it once the current change is over: an edit reloads the house, which
 * hides the form and shows it again at once, with the control and the focus the visitor is using.
 */
export function putAway(root: HTMLElement, forget: () => void) {
  setHidden(root, true);
  queueMicrotask(() => {
    if (!root.hidden) return;
    root.innerHTML = '';
    forget();
  });
}

/** Folds left open, by title: the next element of the same type opens on them too. */
const openFolds = new Set<string>();

export function rememberFold(details: HTMLElement) {
  const title = details.dataset.fold;
  if (!title) return;
  if ((details as HTMLDetailsElement).open) openFolds.add(title);
  else openFolds.delete(title);
}

/** Settings that are rarely needed, one press away. */
export const fold = (title: string, body: string) =>
  body &&
  `<details data-fold="${title}"${openFolds.has(title) ? ' open' : ''}><summary>${title}</summary>${body}</details>`;

export const pair = (...fields: string[]) =>
  `<div class="plan-inspector-pair">${fields.join('')}</div>`;

export const cmField = (name: string, label: string, metres: number | undefined, extra = '') =>
  `<label>${label}<span class="plan-inspector-unit"><input name="${name}" class="input" type="number" step="1"${extra} value="${metres === undefined ? '' : centimetresValue(metres)}"><span>cm</span></span></label>`;

/** A ticked box gives the element its own colour; unticked, `fallback` applies again. */
export const optionalColor = (
  name: string,
  label: string,
  color: string | undefined,
  fallback: string,
) =>
  `<label class="plan-inspector-check"><input name="${name}:own" class="input" type="checkbox"${color ? ' checked' : ''}> ${label}</label>` +
  `<label data-color="${name}"${color ? '' : ' hidden'}>Couleur<input name="${name}" type="color" value="${color ?? fallback}" aria-label="${label} : couleur"></label>`;

export function syncOptionalColor(
  root: HTMLElement,
  name: string,
  color: string | undefined,
  fallback: string,
) {
  const own = root.querySelector<HTMLInputElement>(`[name="${name}:own"]`);
  const input = root.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!own || !input) return;
  own.checked = color !== undefined;
  if (input !== document.activeElement) input.value = color ?? fallback;
  setHidden(root.querySelector<HTMLElement>(`[data-color="${name}"]`)!, !color);
}

type TileLook = Pick<RoomFloorFinish, 'color' | 'surface' | 'groutColor'>;

/** Sheen and joint of tiles, on a floor or a wall. */
export const tileLookFields = (prefix: string, tiles: TileLook) =>
  `<label>Finition<select name="${prefix}surface" class="select" data-size="sm">${options(
    [
      ['satin', 'Satinée'],
      ['mineral', 'Mat minéral'],
    ],
    tiles.surface ?? 'satin',
  )}</select></label>` +
  optionalColor(
    `${prefix}groutColor`,
    'Joint d’une autre couleur',
    tiles.groutColor,
    defaultGroutColor(tiles.color),
  );

export function syncTileLook(root: HTMLElement, prefix: string, tiles: TileLook) {
  const surface = root.querySelector<HTMLSelectElement>(`[name="${prefix}surface"]`);
  if (surface && surface !== document.activeElement) surface.value = tiles.surface ?? 'satin';
  syncOptionalColor(root, `${prefix}groutColor`, tiles.groutColor, defaultGroutColor(tiles.color));
}

/** `tiles` after a change of one of its look fields, named without their prefix. */
export function withTileLook<T extends TileLook>(
  tiles: T,
  name: string,
  field: HTMLInputElement | HTMLSelectElement,
): T {
  const next = { ...tiles };
  if (name === 'surface') {
    if (field.value === 'mineral') next.surface = 'mineral';
    else delete next.surface;
  } else if (name === 'groutColor:own' && !(field as HTMLInputElement).checked)
    delete next.groutColor;
  else next.groutColor = name === 'groutColor' ? field.value : defaultGroutColor(tiles.color);
  return next;
}
