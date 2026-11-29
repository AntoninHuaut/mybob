import { userMessage } from '../errorMessage';
import { OPENING_CATALOGUE, type OpeningFamily, type OpeningType } from '../model/openingCatalogue';
import { planHint, planHintHtml, siteHint, type PlanNotice, type PlanTool } from '../ui/planHint';
import { activeButton, el, toast } from './dom';
import { fluePointer, flueToolActive, setFlueTool, syncFlueEditing } from './flueEditing';
import { planHistory, restorePlanEdit } from './planHistory';
import { findProject, isImported } from './projectLibrary';
import {
  placingOpening,
  placingStairOn,
  placingType,
  levelPanelOpen,
  selectedKind,
  selectionPointer,
  setPlacing,
  setStairTool,
  syncPlanSelection,
} from './planSelection';
import {
  roofHintState,
  roofPointer,
  roofToolActive,
  setRoofTool,
  syncRoofEditing,
} from './roofEditing';
import {
  closeSiteEdit,
  siteEditOpen,
  siteHintState,
  sitePointer,
  syncSiteEdit,
} from './siteEditing';
import { app } from './state';
import {
  render as renderWallDraft,
  startWallTool,
  stopWallTool,
  wallDraftState,
  wallGridOn,
  wallPointer,
  wallToolActive,
} from './wallDrawing';

let open = false;
let notice: PlanNotice | undefined;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let hintHtml = '';
/** Each tool reopens on the type last chosen in it. */
const lastType: Record<OpeningFamily, OpeningType> = { door: 'door', window: 'window' };

/** Only the visitor's own local projects are editable, and only in Plan. */
export function editableProject() {
  if (app.viewer.mode !== 'plan' || app.readOnlyLink || !isImported(app.current.id)) return;
  return findProject(app.current.id);
}

export const planEditBarOpen = () => open;

export function openPlanEditBar() {
  open = true;
  closeSiteEdit();
}

/** « Modifier l’extérieur » takes over: the plan bar closes on Sélection. */
export function closePlanEditBar() {
  if (!open) return;
  open = false;
  setPlanTool('select');
}

export function togglePlanEditBar() {
  if (!editableProject()) {
    toast(
      app.readOnlyLink
        ? 'Ajoutez ce projet à vos projets pour modifier son plan.'
        : 'Les exemples fournis ne se modifient pas. Créez une nouvelle maison ou importez la vôtre.',
    );
    return;
  }
  open = !open;
  if (open) closeSiteEdit();
  else setPlanTool('select');
  syncPlanEditBar();
}

export const planTool = (): PlanTool =>
  flueToolActive()
    ? 'flue'
    : wallToolActive()
      ? 'wall'
      : roofToolActive()
        ? 'roof'
        : placingStairOn()
          ? 'stair'
          : (placingOpening() ?? 'select');

/** One tool at a time takes the Plan clicks; Sélection is the resting one. */
export function setPlanTool(tool: PlanTool) {
  if (!editableProject()) return;
  notice = undefined;
  setStairTool(false);
  setFlueTool(tool === 'flue');
  setRoofTool(tool === 'roof');
  if (tool === 'wall') {
    setPlacing(undefined);
    if (!wallToolActive()) startWallTool();
  } else {
    stopWallTool();
    setPlacing(tool === 'door' || tool === 'window' ? lastType[tool] : undefined);
    if (tool === 'stair') setStairTool(true);
  }
  syncPlanEditBar();
}

/** A type button under Porte or Fenêtre: arms that tool with this type. */
export function chooseOpeningType(type: OpeningType) {
  const { family } = OPENING_CATALOGUE[type];
  lastType[family] = type;
  setPlanTool(family);
}

let cursorSet = false;

/** The Plan pointer's cursor while editing; cleared only when this module set it. */
export function setPlanCursor(cursor: string) {
  if (!cursor && !cursorSet) return;
  cursorSet = !!cursor;
  if (app.viewer.canvas.style.cursor !== cursor) app.viewer.canvas.style.cursor = cursor;
}

/** A short confirmation or refusal shown in place of the hint, near where the visitor looks. */
export function planNotice(text: string, tone: PlanNotice['tone'] = 'success') {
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
  const project = editableProject();
  if (!project || !planHistory(project)[direction].length) return;
  try {
    restorePlanEdit(project, direction);
    planNotice(direction === 'undo' ? 'Modification annulée.' : 'Modification rétablie.');
  } catch (error) {
    planNotice(userMessage(error, 'Modification impossible.'), 'error');
  }
}

/** Written only when its text changes: the wall tool calls it on every pointer move. */
export function renderPlanHint() {
  const hint = el('#plan-hint');
  const live = !!editableProject() && (open || siteEditOpen()) && !app.viewer.measureMode;
  if (hint.hidden !== !live) hint.hidden = !live;
  if (!live) return;
  const html = planHintHtml(
    siteEditOpen()
      ? siteHint(siteHintState())
      : planHint({
          tool: planTool(),
          walls: app.viewer.level.walls.length,
          selection: selectedKind(),
          openingNoun: placingType() && OPENING_CATALOGUE[placingType()!].noun,
          roof: roofToolActive() ? roofHintState() : undefined,
          ...wallDraftState(),
        }),
    notice,
  );
  if (html !== hintHtml || hint.innerHTML !== html) {
    hintHtml = html;
    hint.innerHTML = html;
  }
  hint.dataset.tone = notice?.tone ?? 'hint';
  hint.setAttribute('role', notice?.tone === 'error' ? 'alert' : 'status');
}

export function syncPlanEditBar() {
  const project = editableProject();
  el('#tool-plan-edit').hidden = app.viewer.mode !== 'plan';
  activeButton('#tool-plan-edit', !!project && open);
  el('#plan-edit-bar').hidden = !project || !open;
  el('#viewport').classList.toggle('plan-editing', !!project && (open || siteEditOpen()));
  const tool = planTool();
  activeButton('#select-tool', tool === 'select');
  activeButton('#wall-tool', tool === 'wall');
  activeButton('#place-door', tool === 'door');
  activeButton('#place-window', tool === 'window');
  activeButton('#level-panel', levelPanelOpen());
  activeButton('#place-stair', tool === 'stair');
  activeButton('#flue-tool', tool === 'flue');
  activeButton('#roof-tool', tool === 'roof');
  el('#wall-options').hidden = tool !== 'wall';
  el('#opening-options').hidden = tool !== 'door' && tool !== 'window';
  for (const button of el('#opening-options').querySelectorAll<HTMLButtonElement>(
    '[data-opening-type]',
  )) {
    button.hidden = button.dataset.family !== tool;
    button.setAttribute('aria-pressed', String(button.dataset.openingType === placingType()));
  }
  activeButton('#wall-grid', wallGridOn());
  app.viewer.planPointer = !project
    ? undefined
    : open
      ? tool === 'wall'
        ? wallPointer
        : tool === 'roof'
          ? roofPointer
          : tool === 'flue'
            ? fluePointer
            : selectionPointer
      : siteEditOpen()
        ? sitePointer
        : undefined;
  if (!project || (!open && !siteEditOpen())) setPlanCursor('');
  syncSiteEdit();
  renderWallDraft();
  syncPlanSelection();
  syncRoofEditing();
  syncFlueEditing();
  renderPlanHint();
  if (!project) return;
  const { walls } = app.viewer.level;
  const history = planHistory(project);
  for (const kind of ['door', 'window', 'stair'] as const)
    el<HTMLButtonElement>(`#place-${kind}`).disabled = !walls.length;
  el<HTMLButtonElement>('#roof-tool').disabled = !walls.length;
  el<HTMLButtonElement>('#flue-tool').disabled = !walls.length;
  el<HTMLButtonElement>('#undo-plan').disabled = !history.undo.length;
  el<HTMLButtonElement>('#redo-plan').disabled = !history.redo.length;
}
