import { userMessage } from '../errorMessage';
import { OPENING_CATALOGUE, type OpeningFamily, type OpeningType } from '../model/openingCatalogue';
import { setHidden } from '../ui/domWrites';
import { EDIT_CLEARANCE, editReserve, fitEditBar } from '../ui/editBarFit';
import { alignToolOptions, showToolOptions, tallestToolOptions } from '../ui/planToolOptions';
import { planHint, planHintHtml, siteHint, type PlanNotice, type PlanTool } from '../ui/planHint';
import { activeButton, el } from './dom';
import { flueTool } from './flueEditing';
import { lightTool } from './lightEditing';
import { startEditSession, syncHistoryButtons } from './editSession';
import { planHistory, restorePlanEdit } from './planHistory';
import { findProject, isImported } from './projectLibrary';
import {
  placingOpening,
  placingStairOn,
  placingStairShape,
  placingType,
  levelPanelOpen,
  selectedKind,
  setPlacing,
  setStairTool,
  stairFootState,
} from './planSelection';
import { roofHintState, hasRoof, roofPlace, roofToolActive, setRoofTool } from './roofEditing';
import { closeSiteEdit, siteEditOpen, siteHintState, siteTool } from './siteEditing';
import { dropAbandonedPiece, placingFurniture } from './furniturePlacing';
import { planTools } from './planTools';
import { setTracingTool, tracingStep, tracingToolActive } from './planTracing';
import { app } from './state';
import {
  startWallTool,
  stopWallTool,
  wallDraftState,
  wallGridOn,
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
  if (
    !app.viewer ||
    !app.current ||
    app.viewer.mode !== 'plan' ||
    app.readOnlyLink ||
    !isImported(app.current.id)
  )
    return;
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
  if (!startEditSession('plan', openPlanEditBar)) return;
  open = !open;
  if (open) closeSiteEdit();
  else setPlanTool('select');
  syncPlanEditBar();
}

export const planTool = (): PlanTool =>
  tracingToolActive()
    ? 'trace'
    : flueTool.active
      ? 'flue'
      : lightTool.active
        ? 'light'
        : wallToolActive()
          ? 'wall'
          : roofToolActive()
            ? 'roof'
            : placingStairOn()
              ? 'stair'
              : (placingOpening() ?? 'select');

/** A Plan or exterior tool other than Sélection is on: the keys are its own. */
export const drawingToolArmed = () =>
  !!editableProject() &&
  !app.viewer.measureMode &&
  (siteEditOpen() ? siteTool() !== 'select' : open && planTool() !== 'select');

/** One tool at a time takes the Plan clicks; Sélection is the resting one. */
export function setPlanTool(tool: PlanTool) {
  if (!editableProject()) return;
  notice = undefined;
  setStairTool(false);
  flueTool.setActive(tool === 'flue');
  lightTool.setActive(tool === 'light');
  setRoofTool(tool === 'roof');
  setTracingTool(tool === 'trace');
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

export function clearPlanNotice() {
  if (!notice) return;
  notice = undefined;
  clearTimeout(noticeTimer);
  renderPlanHint();
}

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
  setHidden(hint, !live);
  const scene = el('#scene');
  const description = app.viewer.measureMode ? 'measure-instructions' : live ? 'plan-hint' : null;
  if (description) scene.setAttribute('aria-describedby', description);
  else scene.removeAttribute('aria-describedby');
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
          tracing: tracingStep(),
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
    barWidthWatch = new ResizeObserver(() => {
      fitEditBars();
      if (app.viewer && app.current && editableProject() && (open || siteEditOpen()))
        syncPlanReserve(true);
    });
    barWidthWatch.observe(viewport);
  }
  const width = viewport.clientWidth;
  const collapsed = el('.workspace').classList.contains('sidebar-collapsed') ? 1 : 0;
  for (const bar of [el('#plan-edit-bar'), el('#site-edit-bar')]) {
    const shown = [...bar.querySelectorAll<HTMLElement>('button, .plan-edit-options')]
      .map((item) => (item.hidden ? 0 : 1))
      .join('');
    const key = `${width}|${collapsed}|${bar.hidden}|${shown}`;
    if (fittedBars.get(bar) === key) continue;
    fittedBars.set(bar, key);
    fitEditBar(bar);
  }
  alignToolOptions(
    document,
    siteEditOpen() ? { bar: 'site', tool: siteTool() } : { bar: 'plan', tool: planTool() },
  );
}

export function refitEditBars() {
  fitEditBars();
  if (!app.viewer || !app.current) return;
  if (editableProject() && (open || siteEditOpen())) syncPlanReserve(true);
}

let planReserveKey = 'off';

/**
 * The plan is framed clear of the edit stack and floating left panel/pill when an edit bar
 * opens, closes, or the sidebar toggles: never when a panel opens or a tool changes, so the
 * camera does not jump on every selection.
 */
function syncPlanReserve(editing: boolean) {
  const desktop = matchMedia('(min-width: 761px)').matches;
  // Same limit as the short edit stack in `feedback.css`, which moves the hint to the bottom.
  const short = matchMedia('(max-height: 500px)').matches;
  const collapsed = el('.workspace').classList.contains('sidebar-collapsed');
  const sceneRect = el('#scene').getBoundingClientRect();
  const nextKey = editing
    ? `${short}|${desktop ? (collapsed ? 'pill' : 'open') : 'mobile'}|${Math.round(sceneRect.width)}x${Math.round(sceneRect.height)}`
    : 'off';
  if (nextKey === planReserveKey) return;
  planReserveKey = nextKey;
  if (!editing) {
    app.viewer.setPlanReserve(undefined);
    return;
  }
  const canvas = el('#scene').getBoundingClientRect();
  const stack = el('.plan-edit-stack').getBoundingClientRect();
  const bar = el(siteEditOpen() ? '#site-edit-bar' : '#plan-edit-bar').getBoundingClientRect();
  const hint = el('#plan-hint');
  const hintHeight = hint.hidden ? 0 : hint.getBoundingClientRect().height;
  const sidebar = el('#project-sidebar');
  const left = desktop
    ? collapsed
      ? 74
      : Math.max(
          74,
          14 + sidebar.offsetWidth + EDIT_CLEARANCE,
          Math.round(sidebar.getBoundingClientRect().right - canvas.left + EDIT_CLEARANCE),
        )
    : 0;
  app.viewer.setPlanReserve(
    editReserve({
      barBottom: bar.bottom - canvas.top,
      stackRight: canvas.right - stack.right,
      stackWidth: stack.width,
      optionsHeight: tallestToolOptions(document),
      hintHeight,
      left,
      narrow: !desktop,
      short,
    }),
  );
}

export function syncPlanEditBar() {
  const project = editableProject();
  setHidden(el('#tool-plan-edit'), app.viewer.mode === 'walk');
  activeButton('#tool-plan-edit', !!project && open);
  setHidden(el('#plan-edit-bar'), !project || !open);
  el('#viewport').classList.toggle('plan-editing', !!project && (open || siteEditOpen()));
  const tool = planTool();
  activeButton('#select-tool', tool === 'select');
  activeButton('#wall-tool', tool === 'wall');
  activeButton('#place-door', tool === 'door');
  activeButton('#place-window', tool === 'window');
  activeButton('#level-panel', levelPanelOpen());
  activeButton('#place-stair', tool === 'stair');
  activeButton('#flue-tool', tool === 'flue');
  activeButton('#light-tool', tool === 'light');
  activeButton('#roof-tool', tool === 'roof');
  activeButton('#trace-tool', tool === 'trace');
  if (!project || (!open && !siteEditOpen())) {
    setHidden(el('#plan-tool-options'), true);
  } else if (open) {
    showToolOptions(document, {
      tool,
      openingType: placingType(),
      stairShape: placingStairShape(),
      roofPlace: roofPlace(),
      roofExists: hasRoof(project),
    });
  }
  activeButton('#wall-grid', wallGridOn());
  dropAbandonedPiece();
  app.viewer.planPointer = project || placingFurniture() ? planTools.pointer() : undefined;
  app.viewer.pointerIn3d = placingFurniture();
  if (!project || (!open && !siteEditOpen())) setPlanCursor('');
  planTools.sync();
  fitEditBars();
  renderPlanHint();
  syncPlanReserve(!!project && (open || siteEditOpen()));
  if (!project) return;
  const { walls } = app.viewer.level;
  for (const kind of ['door', 'window', 'stair'] as const)
    el<HTMLButtonElement>(`#place-${kind}`).disabled = !walls.length;
  el<HTMLButtonElement>('#roof-tool').disabled = !walls.length;
  el<HTMLButtonElement>('#flue-tool').disabled = !walls.length;
  el<HTMLButtonElement>('#light-tool').disabled = !walls.length;
  syncHistoryButtons(project, 'plan');
}
