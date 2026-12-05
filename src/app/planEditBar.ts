import { userMessage } from '../errorMessage';
import { OPENING_CATALOGUE, type OpeningFamily, type OpeningType } from '../model/openingCatalogue';
import { fitEditBar } from '../ui/editBarFit';
import { showToolOptions, tallestToolOptions } from '../ui/planToolOptions';
import { planHint, planHintHtml, siteHint, type PlanNotice, type PlanTool } from '../ui/planHint';
import { activeButton, el, toast } from './dom';
import { fluePointer, flueToolActive, setFlueTool, syncFlueEditing } from './flueEditing';
import { planHistory, restorePlanEdit } from './planHistory';
import { findProject, isImported, promptDuplicateDemo } from './projectLibrary';
import {
  placingOpening,
  placingStairOn,
  placingStairShape,
  placingType,
  levelPanelOpen,
  selectedKind,
  selectionPointer,
  setPlacing,
  setStairTool,
  stairFootState,
  syncPlanSelection,
} from './planSelection';
import {
  roofHintState,
  hasRoof,
  roofPlace,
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
  const owned = !app.readOnlyLink && isImported(app.current.id);
  if (!owned) {
    if (app.readOnlyLink) toast('Ajoutez ce projet à vos projets pour modifier son plan.');
    else
      promptDuplicateDemo('plan', () => {
        open = true;
        closeSiteEdit();
        app.viewer.setMode('plan');
      });
    return;
  }
  if (app.viewer.mode !== 'plan') {
    open = true;
    closeSiteEdit();
    app.viewer.setMode('plan');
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
          stairFoot: stairFootState(),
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

const fittedBars = new WeakMap<HTMLElement, string>();
let barWidthWatch: ResizeObserver | undefined;

/**
 * Labels or icons, from the room each open bar has: refitted when the viewport resizes (the
 * window, the sidebar) or when a tool shows or hides its options, not on every sync.
 */
function fitEditBars() {
  const viewport = el('#viewport');
  if (!barWidthWatch && typeof ResizeObserver !== 'undefined') {
    barWidthWatch = new ResizeObserver(() => fitEditBars());
    barWidthWatch.observe(viewport);
  }
  const width = viewport.clientWidth;
  for (const bar of [el('#plan-edit-bar'), el('#site-edit-bar')]) {
    const shown = [...bar.querySelectorAll<HTMLElement>('button, .plan-edit-options')]
      .map((item) => (item.hidden ? 0 : 1))
      .join('');
    const key = `${width}|${bar.hidden}|${shown}`;
    if (fittedBars.get(bar) === key) continue;
    fittedBars.set(bar, key);
    fitEditBar(bar);
  }
}

/** Width of a side panel, `.plan-inspector` in `scene.css`: the column the plan keeps clear. */
const PANEL_WIDTH = 260;
/** Room for a two-line hint, measured at opening while the hint may still be one line. */
const HINT_BAND = 60;
const CLEARANCE = 12;
/** Gap between the stack's rows, `.plan-edit-stack` in `scene.css`. */
const STACK_GAP = 6;
/** One row of 40 px option buttons in `.plan-tool-options`: the least band kept for it. */
const OPTIONS_ROW_MIN = 52;
let planReserved = false;

/**
 * The plan is framed clear of the edit stack once, when an edit bar opens or closes: never
 * when a panel opens or a tool changes, so the camera does not jump on every selection. The
 * reservation is the band of the bar, its options row and its hint, and the column of the
 * side panel below it.
 */
function syncPlanReserve(editing: boolean) {
  if (editing === planReserved) return;
  planReserved = editing;
  if (!editing) {
    app.viewer.setPlanReserve(undefined);
    return;
  }
  const canvas = el('#scene').getBoundingClientRect();
  const stack = el('.plan-edit-stack').getBoundingClientRect();
  const bar = el(siteEditOpen() ? '#site-edit-bar' : '#plan-edit-bar').getBoundingClientRect();
  const hint = el('#plan-hint');
  const hintHeight = hint.hidden ? 0 : hint.getBoundingClientRect().height;
  // The plan bar's tools show a row of options or not: the band of the tallest one, wrapped
  // in a narrow window, is kept either way, so switching tools never reframes the plan. The
  // exterior bar keeps it too: switching between the two bars keeps the same framing.
  const optionsBand = STACK_GAP + Math.max(tallestToolOptions(document), OPTIONS_ROW_MIN);
  const panelLeft = stack.right - Math.min(PANEL_WIDTH, stack.width);
  app.viewer.setPlanReserve({
    top: Math.round(
      bar.bottom -
        canvas.top +
        optionsBand +
        STACK_GAP +
        Math.max(hintHeight, HINT_BAND) +
        CLEARANCE,
    ),
    right: Math.round(canvas.right - panelLeft + CLEARANCE),
  });
}

export function syncPlanEditBar() {
  const project = editableProject();
  el('#tool-plan-edit').hidden = app.viewer.mode === 'walk';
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
  el('#plan-tool-options').hidden = !project || !open;
  if (project && open)
    showToolOptions(document, {
      tool,
      openingType: placingType(),
      stairShape: placingStairShape(),
      roofPlace: roofPlace(),
      roofExists: hasRoof(project),
    });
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
  fitEditBars();
  renderWallDraft();
  syncPlanSelection();
  syncRoofEditing();
  syncFlueEditing();
  renderPlanHint();
  syncPlanReserve(!!project && (open || siteEditOpen()));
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
