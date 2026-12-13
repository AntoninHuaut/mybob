import { escapeHtml } from './format';

/*
 * The field builders the plan, roof and site inspectors share: a centimetre value without
 * its unit (the input carries it), select options that escape both value and label, and a
 * centimetre input with its unit. `extra` appends raw attributes such as min or max.
 */

/** Centimetres to the millimetre for an editable field; the stored metres stay exact until edited. */
export const centimetresValue = (metres: number) => String(Number((metres * 100).toFixed(1)));

export const options = (entries: [string, string][], current: string) =>
  entries
    .map(
      ([value, label]) =>
        `<option value="${escapeHtml(value)}"${value === current ? ' selected' : ''}>${escapeHtml(label)}</option>`,
    )
    .join('');

export const cmField = (name: string, label: string, metres: number | undefined, extra = '') =>
  `<label>${label}<span class="plan-inspector-unit"><input name="${name}" class="input" type="number" step="1"${extra} value="${metres === undefined ? '' : centimetresValue(metres)}"><span>cm</span></span></label>`;
