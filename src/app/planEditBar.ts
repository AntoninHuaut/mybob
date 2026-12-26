import { CEILING_LIGHT, OPENINGS, type PlanPart } from '../furniture/catalogueEntries';
import { setHidden } from '../ui/domWrites';
import { EDIT_CLEARANCE, editReserve, fitEditBar } from '../ui/editBarFit';
import { alignToolOptions, showToolOptions, tallestToolOptions } from '../ui/planToolOptions';
import type { PlanTool } from '../ui/planHint';
import { activeButton, el, toast } from './dom';
import { startEditSession, syncHistoryButtons } from './editSession';
import { openCatalogue, syncCatalogue } from './furnitureController';
import {
  dropAbandonedPiece,
  placingEntry,
  placingFurniture,
  stopPlacing,
} from './furniturePlacing';
import { lightTool } from './lightEditing';
import { passageToolActive, setPassageTool } from './passageTool';
import {
  armTool,
  editableProject,
  hintCovered,
  hostPlanEditing,
  openEditBar,
  planEditBarOpen,
  renderPlanHint,
  setPlanCursor,
  setPlanTool,
  siteEditOpen,
} from './planEditing';
import {
  armedPart,
  choosePart,
  clearPlanSelection,
  lastPart,
  planSelectionLive,
  syncSelectionScope,
} from './planSelection';
import { refuseInSettings, syncPlanSettings } from './planSettings';
import { planTools } from './planTools';
import { dropAbandonedLinking, linkingPlate } from './plateLinking';
import { hasRoof, roofPlace } from './roofEditing';
import { siteTool } from './siteEditing';
import { app } from './state';
import { setMode } from './viewChrome';
import { wallGridOn } from './wallDrawing';

/** The host the tools call back through `planEditing`; wired once, at start-up. */
export function wirePlanEditBar() {
  hostPlanEditing({ sync: syncPlanEditBar, refuse: refuseInSettings });
}

export function togglePlanEditBar() {
  if (!startEditSession('plan', () => openEditBar('plan'))) return;
  openEditBar(planEditBarOpen() ? undefined : 'plan');
  syncPlanEditBar();
}

/** A tool chosen by hand: what waits on the pointer is given up. */
export function choosePlanTool(tool: PlanTool) {
  if (placingFurniture()) stopPlacing();
  setPlanTool(tool);
}

/** « Modifier le plan » from any view, whatever held the pointer. */
export function enterPlanEdit() {
  if (placingFurniture()) stopPlacing();
  if (app.viewer.measureMode) app.viewer.setMeasureMode(false);
  if (app.viewer.goToMode) app.viewer.setGoToMode(false);
  setPassageTool(false);
  openEditBar('plan');
  if (app.viewer.mode !== 'plan') setMode('plan');
}

/** From the list, in any view: a ceiling light's settings, in the plan. */
export function editLight(id: string) {
  enterPlanEdit();
  lightTool.select(id);
}

/** A card of the catalogue: its tool takes the Plan clicks. */
export function armPlanPart(part: PlanPart) {
  if (placingFurniture()) stopPlacing();
  if (!app.viewer.level.walls.length) {
    toast('Dessinez d’abord des murs, avec Modifier le plan.');
    return;
  }
  enterPlanEdit();
  armTool(choosePart(part));
  const help = hintCovered() && planTools.hint();
  if (help) toast(help.text);
}

/** Whatever the view: the tool would wait for the return to Plan. */
export function putDownPart(closing = false) {
  if (!armedPart()) return;
  if (closing) clearPlanSelection();
  armTool('select');
}

/** The card whose tool takes the Plan clicks. */
export const cardOnPlan = () => (planSelectionLive() ? armedPart() : undefined);

/** « Ajouter », or the key of a tool the catalogue holds: its last card is chosen. */
export function addToPlan(tool?: 'door' | 'window' | 'stair' | 'light') {
  if (!tool) {
    choosePlanTool('select');
    openCatalogue(undefined, OPENINGS);
  } else openCatalogue(tool === 'light' ? CEILING_LIGHT : lastPart(tool));
}

const fittedBars = new WeakMap<HTMLElement, number>();
let barWidthWatch: ResizeObserver | undefined;

/** The first row has fixed tools. Only its available width changes while it is open. */
function fitEditBars() {
  const viewport = el('#viewport');
  if (!barWidthWatch && typeof ResizeObserver !== 'undefined') {
    barWidthWatch = new ResizeObserver(() => {
      fitEditBars();
      if (app.viewer && app.current && editableProject() && (planEditBarOpen() || siteEditOpen()))
        syncPlanReserve(true);
    });
    barWidthWatch.observe(viewport);
  }
  const width = viewport.clientWidth;
  for (const bar of [el('#plan-edit-bar'), el('#site-edit-bar')]) {
    if (bar.hidden) {
      fittedBars.delete(bar);
      continue;
    }
    if (fittedBars.get(bar) === width) continue;
    fittedBars.set(bar, width);
    fitEditBar(bar);
  }
  alignToolOptions(
    document,
    siteEditOpen() ? { bar: 'site', tool: siteTool() } : { bar: 'plan', tool: planTools.current() },
  );
}

export function refitEditBars() {
  fitEditBars();
  if (!app.viewer || !app.current) return;
  if (editableProject() && (planEditBarOpen() || siteEditOpen())) syncPlanReserve(true);
}

let planReserveKey = 'off';

/**
 * The plan is framed clear of the edit stack and floating left panel/pill when an edit bar
 * opens or closes. The left panel's column is kept whether it is open or not: settings open there
 * on every selection, and the camera must not jump.
 */
function syncPlanReserve(editing: boolean) {
  const desktop = matchMedia('(min-width: 761px)').matches;
  // Same limit as the short edit stack in `feedback.css`, which moves the hint to the bottom.
  const short = matchMedia('(max-height: 500px)').matches;
  const sceneRect = el('#scene').getBoundingClientRect();
  // On a phone, settings take the bottom of the screen: the plan goes above them.
  const covered =
    !desktop && el('.workspace').classList.contains('inspecting')
      ? el('#project-sidebar').offsetHeight
      : 0;
  const nextKey = editing
    ? `${short}|${desktop ? 'wide' : `mobile ${covered}`}|${Math.round(sceneRect.width)}x${Math.round(sceneRect.height)}`
    : 'off';
  if (nextKey === planReserveKey) return;
  planReserveKey = nextKey;
  if (!editing) {
    app.viewer.setPlanReserve(undefined);
    return;
  }
  const stack = el('.plan-edit-stack').getBoundingClientRect();
  const bar = el(siteEditOpen() ? '#site-edit-bar' : '#plan-edit-bar').getBoundingClientRect();
  const hint = el('#plan-hint');
  const hintHeight = hint.hidden ? 0 : hint.getBoundingClientRect().height;
  const sidebar = el('#project-sidebar');
  const left = desktop ? sidebar.offsetLeft + sidebar.offsetWidth + EDIT_CLEARANCE : 0;
  const views = el('.view-switch').getBoundingClientRect();
  const nav = desktop || short ? 0 : Math.max(0, sceneRect.bottom - views.top);
  app.viewer.setPlanReserve(
    editReserve({
      barBottom: bar.bottom - sceneRect.top,
      stackRight: sceneRect.right - stack.right,
      optionsHeight: tallestToolOptions(document),
      hintHeight,
      left,
      narrow: !desktop,
      short,
      covered,
      nav,
    }),
  );
}

let marked: string | undefined;

export function syncPlanEditBar() {
  syncSelectionScope();
  const project = editableProject();
  setHidden(el('#tool-plan-edit'), app.viewer.mode === 'walk');
  activeButton('#tool-plan-edit', !!project && planEditBarOpen());
  setHidden(el('#plan-edit-bar'), !project || !planEditBarOpen());
  el('#viewport').classList.toggle(
    'plan-editing',
    !!project && (planEditBarOpen() || siteEditOpen()),
  );
  const tool = planTools.current();
  dropAbandonedPiece();
  dropAbandonedLinking();
  const onPointer = placingEntry() ?? cardOnPlan();
  if (onPointer !== marked) {
    marked = onPointer;
    syncCatalogue();
  }
  activeButton('#plan-add', !!onPointer);
  activeButton('#select-tool', (tool === 'select' || tool === 'light') && !onPointer);
  for (const { button, pressed } of planTools.buttons()) activeButton(button, pressed);
  if (!project || !(planEditBarOpen() || siteEditOpen())) {
    setHidden(el('#plan-tool-options'), true);
  } else if (planEditBarOpen()) {
    showToolOptions(document, {
      tool,
      roofPlace: roofPlace(),
      roofExists: hasRoof(project),
    });
  }
  activeButton('#wall-grid', wallGridOn());
  const inHouse = placingFurniture() || linkingPlate();
  app.viewer.planPointer =
    project || inHouse || passageToolActive() ? planTools.pointer() : undefined;
  app.viewer.pointerIn3d = inHouse;
  if (!inHouse && (!project || !(planEditBarOpen() || siteEditOpen()))) setPlanCursor('');
  planTools.sync();
  syncPlanSettings();
  fitEditBars();
  renderPlanHint();
  syncPlanReserve(!!project && (planEditBarOpen() || siteEditOpen()));
  if (!project) return;
  const { walls } = app.viewer.level;
  el<HTMLButtonElement>('#roof-tool').disabled = !walls.length;
  el<HTMLButtonElement>('#flue-tool').disabled = !walls.length;
  syncHistoryButtons(project, 'plan');
}
