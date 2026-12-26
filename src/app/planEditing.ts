import { userMessage } from '../errorMessage';
import { setHidden } from '../ui/domWrites';
import { planHintHtml, type PlanNotice, type PlanTool } from '../ui/planHint';
import { el, toast } from './dom';
import { planHistory, restorePlanEdit } from './planHistory';
import { planTools } from './planTools';
import { findProject, isImported } from './projectLibrary';
import { app } from './state';

/*
 * What a Plan or exterior tool needs around it: the project it may change, the bar it belongs to,
 * the armed tool, the pointer's cursor and the line of help. It imports no tool: they reach each
 * other through `planTools`.
 */

type EditBar = 'plan' | 'site';

/** The one edit bar open: « Modifier le plan » or « Modifier l’extérieur ». */
let bar: EditBar | undefined;
let notice: PlanNotice | undefined;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let hintHtml = '';

interface PlanEditingHost {
  /** Brings the bars, the panels and the pointer in line with the state. */
  sync(): void;
  /** Another tool lost the clicks: its button and its bar follow. */
  syncTools(): void;
  /** Says a refusal beside the setting it answers, when one was just changed. */
  refuse(text: string): void;
}
let host: PlanEditingHost = { sync() {}, syncTools() {}, refuse() {} };

export function hostPlanEditing(editingHost: PlanEditingHost) {
  host = editingHost;
}

export const syncPlanEditing = () => host.sync();

/** Only the visitor's own local projects have a plan to change. */
export function ownedProject() {
  if (!app.viewer || !app.current || app.readOnlyLink || !isImported(app.current.id)) return;
  return findProject(app.current.id);
}

/** The project the Plan tools work on: they only do in Plan. */
export const editableProject = () => (app.viewer?.mode === 'plan' ? ownedProject() : undefined);

export const planEditBarOpen = () => bar === 'plan';
export const siteEditOpen = () => bar === 'site';

/** Opens a bar in place of the other, or closes both; the plan bar closes on Sélection. */
export function openEditBar(next: EditBar | undefined) {
  const leavesPlan = bar === 'plan' && next !== 'plan';
  bar = next;
  if (leavesPlan) setPlanTool('select');
}

/** A Plan or exterior tool other than Sélection is on: the keys are its own. */
export const drawingToolArmed = () =>
  !!editableProject() &&
  !app.viewer.measureMode &&
  (bar === 'site' ? !planTools.isResting('site') : !!bar && planTools.current() !== 'select');

/** One tool at a time takes the Plan clicks; Sélection is the resting one. */
export function setPlanTool(tool: PlanTool) {
  if (editableProject()) armTool(tool);
}

/** Before a tool starts: any other that had the next click ends. */
export function takeClicks(name?: string): boolean {
  const ended = planTools.take(name);
  if (ended) host.syncTools();
  return ended;
}

/** Whatever the view: the switch to Plan may take a moment. */
export function armTool(tool: PlanTool) {
  if (tool !== 'select') takeClicks();
  notice = undefined;
  planTools.arm(tool);
  syncPlanEditing();
}

let cursorSet = false;

/** The Plan pointer's cursor while editing; cleared only when this module set it. */
export function setPlanCursor(cursor: string) {
  if (!cursor && !cursorSet) return;
  cursorSet = !!cursor;
  if (app.viewer.canvas.style.cursor !== cursor) app.viewer.canvas.style.cursor = cursor;
}

export function clearPlanNotice() {
  if (!notice) return;
  notice = undefined;
  clearTimeout(noticeTimer);
  renderPlanHint();
}

/** On a phone, the open left panel hides the hint. */
export const hintCovered = () =>
  el('.workspace').classList.contains('inspecting') && !matchMedia('(min-width: 761px)').matches;

export function planNotice(text: string, tone: PlanNotice['tone'] = 'success') {
  if (tone === 'error') host.refuse(text);
  if (!planHintLive() || hintCovered()) {
    toast(text);
    return;
  }
  notice = { text, tone };
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(
    () => {
      notice = undefined;
      renderPlanHint();
    },
    tone === 'error' ? 6000 : 4000,
  );
  renderPlanHint();
}

export function restorePlan(direction: 'undo' | 'redo') {
  const project = ownedProject();
  if (!project || !planHistory(project)[direction].length) return false;
  try {
    restorePlanEdit(project, direction);
    planNotice(direction === 'undo' ? 'Modification annulée.' : 'Modification rétablie.');
  } catch (error) {
    planNotice(userMessage(error, 'Modification impossible.'), 'error');
  }
  return true;
}

const planHintLive = () =>
  !!editableProject() &&
  !!bar &&
  !app.viewer.measureMode &&
  !planTools.isActive('placing') &&
  !planTools.isActive('linking');

/** Written only when its text changes: the wall tool calls it on every pointer move. */
export function renderPlanHint() {
  const hint = el('#plan-hint');
  const live = planHintLive();
  setHidden(hint, !live);
  const scene = el('#scene');
  const description = app.viewer.measureMode ? 'measure-instructions' : live ? 'plan-hint' : null;
  if (description) scene.setAttribute('aria-describedby', description);
  else scene.removeAttribute('aria-describedby');
  const help = live && planTools.hint();
  if (!help) return;
  const html = planHintHtml(help, notice);
  if (html !== hintHtml || hint.innerHTML !== html) {
    hintHtml = html;
    hint.innerHTML = html;
  }
  hint.dataset.tone = notice?.tone ?? 'hint';
  hint.setAttribute('role', notice?.tone === 'error' ? 'alert' : 'status');
}
