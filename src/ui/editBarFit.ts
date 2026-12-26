/**
 * Edit bars (« Modifier le plan », « Modifier l’extérieur ») keep one row of tools. When their
 * labels do not fit the room the bar actually has, every tool shows its icon and key chip
 * only, and the full label moves to `title` and `aria-label`. The shared options row
 * (`ui/planToolOptions.ts`) is not fitted: it keeps its text labels.
 */

function restore(button: HTMLElement, name: 'title' | 'aria-label', value: string) {
  if (value) button.setAttribute(name, value);
  else button.removeAttribute(name);
}

export function setEditBarCompact(bar: HTMLElement, compact: boolean) {
  bar.classList.toggle('compact', compact);
  for (const button of bar.querySelectorAll<HTMLButtonElement>('button')) {
    const label = button.querySelector('.plan-edit-label')?.textContent?.trim();
    if (!label) continue;
    // The attributes of the labelled bar, kept once to come back to.
    if (button.dataset.wideTitle === undefined) {
      button.dataset.wideTitle = button.getAttribute('title') ?? '';
      button.dataset.wideLabel = button.getAttribute('aria-label') ?? '';
    }
    const title = button.dataset.wideTitle,
      name = button.dataset.wideLabel ?? '';
    if (!compact) {
      restore(button, 'title', title);
      restore(button, 'aria-label', name);
      continue;
    }
    button.setAttribute(
      'title',
      !title ? label : title.startsWith(label) ? title : `${label} - ${title}`,
    );
    button.setAttribute('aria-label', name || label);
  }
}

/**
 * Labels when they fit, compact otherwise. The labelled width is measured first, so a bar
 * that has room again gets its labels back. Both measures happen before the next paint.
 */
export function fitEditBar(bar: HTMLElement) {
  if (bar.hidden) return;
  if (bar.ownerDocument.defaultView?.matchMedia('(max-width: 760px)').matches) {
    setEditBarCompact(bar, true);
    return;
  }
  setEditBarCompact(bar, false);
  if (bar.scrollWidth > bar.clientWidth) setEditBarCompact(bar, true);
}

/** Room for a two-line hint, measured at opening while the hint may still be one line. */
const HINT_BAND = 60;
export const EDIT_CLEARANCE = 12;
/** Gap between the stack's rows, `.plan-edit-stack` in `scene.css`. */
const STACK_GAP = 6;
/** One row of 40 px option buttons in `.plan-tool-options`: the least band kept for it. */
const OPTIONS_ROW_MIN = 52;

/**
 * Edges of the canvas the plan keeps clear while editing. The tallest options row is reserved
 * whatever the tool, so that switching tools or bars never reframes the plan. A phone cannot
 * spare every band: settings open over the plan and, on a short screen, so do the options.
 */
export function editReserve(layout: {
  barBottom: number;
  /** Distance from the right edge of the canvas to the edit stack. */
  stackRight: number;
  optionsHeight: number;
  hintHeight: number;
  left: number;
  narrow: boolean;
  short: boolean;
  /** Height taken at the bottom by the settings on a phone, which hide the hint. */
  covered?: number;
  /** Height of the views at the bottom of an upright phone. */
  nav?: number;
}) {
  const { barBottom, stackRight, hintHeight, left, narrow, short, covered, nav } = layout;
  const options = STACK_GAP + Math.max(layout.optionsHeight, OPTIONS_ROW_MIN);
  const hint = STACK_GAP + Math.max(hintHeight, HINT_BAND);
  return {
    top: Math.round(barBottom + (short || covered ? 0 : options + hint) + EDIT_CLEARANCE),
    right: Math.round((narrow || short ? 0 : stackRight) + EDIT_CLEARANCE),
    ...(covered
      ? { bottom: covered + EDIT_CLEARANCE }
      : short
        ? { bottom: Math.round(hintHeight + 2 * EDIT_CLEARANCE) }
        : nav
          ? { bottom: Math.round(nav + EDIT_CLEARANCE) }
          : {}),
    ...(left > 0 ? { left } : {}),
  };
}
