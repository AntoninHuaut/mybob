import { userMessage } from '../errorMessage';
import type { HouseProject } from '../model/types';
import { setHidden } from '../ui/domWrites';
import { rememberFold } from '../ui/inspectorFields';
import { el } from './dom';
import { closeFurnitureEditor } from './furnitureController';
import { editableProject, planNotice, restorePlan } from './planEditBar';
import { planHistory, returnToPlan } from './planHistory';
import { borrowSidebar, returnSidebar } from './sidebarLoan';
import { app } from './state';

/** The settings one Plan tool shows for what it has selected. */
interface PlanSettings {
  /** Selector of its form, hidden while it has nothing to show. */
  panel: string;
  /** What is selected: « Revenir au départ » starts over with another one. */
  key(): string | undefined;
  /** Lets go of the selection, and leaves nothing to show. */
  close(): void;
  /** What the arrow and Escape do, when it is not to close. */
  back?(): void;
}

const sources: PlanSettings[] = [];
let shown: PlanSettings | undefined;
let start: { key: string; project: HouseProject } | undefined;
let compared: { project: HouseProject; changed: boolean } | undefined;

export const addPlanSettings = (source: PlanSettings) => sources.push(source);

const plan = ({ name: _, subproject: __, ...rest }: HouseProject) => JSON.stringify(rest);

function changedSinceStart(project: HouseProject) {
  if (!start || start.project === project) return false;
  if (compared?.project !== project)
    compared = { project, changed: plan(project) !== plan(start.project) };
  return compared.changed;
}

let queued = false;

/** Once the current change is over: an edit reloads the house, hiding and showing the forms. */
export function syncPlanSettings() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    showPlanSettings();
  });
}

/** Shows the form of the selected element in the left panel, or gives the panel back. */
function showPlanSettings() {
  const panel = el('#plan-settings');
  const next = sources.find((source) => !el(source.panel).hidden);
  const project = editableProject();
  if (!next || !project) {
    if (!shown) return;
    shown = start = compared = undefined;
    if (panel.contains(document.activeElement)) app.viewer.canvas.focus({ preventScroll: true });
    setHidden(panel, true);
    returnSidebar('plan');
    return;
  }
  const key = `${next.panel} ${project.id} ${next.key()}`;
  if (key !== start?.key) {
    start = { key, project };
    compared = undefined;
    panel.scrollTop = 0;
  }
  const opening = !shown;
  if (opening) borrowSidebar('plan');
  shown = next;
  setHidden(panel, false);
  if (opening) {
    closeFurnitureEditor();
    if (document.activeElement === document.body) app.viewer.canvas.focus({ preventScroll: true });
  }
  el('#plan-settings-title').textContent = el(next.panel).querySelector('h2')?.textContent ?? '';
  const focused = document.activeElement;
  const history = planHistory(project);
  el<HTMLButtonElement>('#plan-settings-undo').disabled = !history.undo.length;
  el<HTMLButtonElement>('#plan-settings-redo').disabled = !history.redo.length;
  setHidden(el('#plan-settings-footer'), !changedSinceStart(project));
  if (
    panel.contains(focused) &&
    ((focused as HTMLButtonElement).disabled || focused?.closest('[hidden]'))
  )
    el('#plan-settings-back').focus({ preventScroll: true });
}

/** Another use of the left panel takes over, or it is folded. */
export function closePlanSettings() {
  if (!shown) return;
  shown.close();
  showPlanSettings();
}

let answering = false;

/** Says beside the button just pressed why nothing happened. */
export function refuseInSettings(text: string) {
  const alert = answering && shown && el(shown.panel).querySelector('[role=alert]');
  if (alert) alert.textContent = text;
}

function backToStart() {
  const project = editableProject();
  if (!project || !start) return;
  try {
    returnToPlan(project, start.project);
    planNotice('Réglages de départ rétablis.');
  } catch (error) {
    planNotice(userMessage(error, 'Modification impossible.'), 'error');
  }
}

export function wirePlanSettings() {
  const panel = el('#plan-settings');
  const back = () => shown && (shown.back ?? shown.close)();
  el('#plan-settings-back').addEventListener('click', back);
  el('#plan-settings-undo').addEventListener('click', () => restorePlan('undo'));
  el('#plan-settings-redo').addEventListener('click', () => restorePlan('redo'));
  el('#plan-settings-reset').addEventListener('click', backToStart);

  // A refusal shows under the field or the button it answers.
  const putAlertBy = (event: Event) => {
    const target = event.target as HTMLElement;
    answering = true;
    // Not a microtask: those run between the listeners of one click.
    setTimeout(() => (answering = false));
    const by = event.type === 'change' ? target.closest('label') : target.closest('[data-action]');
    const alert = target.closest('.plan-inspector')?.querySelector('[role=alert]');
    if (by && alert)
      (by.closest('.plan-inspector-actions, .plan-inspector-pair') ?? by).after(alert);
  };
  panel.addEventListener('change', putAlertBy, true);
  panel.addEventListener('click', putAlertBy, true);
  panel.addEventListener('toggle', (event) => rememberFold(event.target as HTMLElement), true);

  let typedOver = '';
  panel.addEventListener('focusin', (event) => {
    typedOver = (event.target as HTMLInputElement).value ?? '';
  });
  // Applied: what Escape goes back to from now on.
  panel.addEventListener('change', (event) => {
    typedOver = (event.target as HTMLInputElement).value;
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    const field = event.target as HTMLInputElement;
    if (field.localName === 'input' && field.type !== 'checkbox' && field.value !== typedOver)
      field.value = typedOver;
    else back();
  });
  new MutationObserver(showPlanSettings).observe(el('#plan-settings-forms'), {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['hidden'],
  });
}
