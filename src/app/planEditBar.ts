import { passageToolActive } from './passageTool';
import { userMessage } from '../errorMessage';
import { CEILING_LIGHT, OPENINGS, partEntry, type PlanPart } from '../furniture/catalogueEntries';
import { OPENING_CATALOGUE, type OpeningFamily, type OpeningType } from '../model/openingCatalogue';
import { setHidden } from '../ui/domWrites';
import { EDIT_CLEARANCE, editReserve, fitEditBar } from '../ui/editBarFit';
import { alignToolOptions, showToolOptions, tallestToolOptions } from '../ui/planToolOptions';
import {
  planHint,
  planHintHtml,
  siteHint,
  type PlanHintState,
  type PlanNotice,
  type PlanTool,
} from '../ui/planHint';
import { activeButton, el, toast } from './dom';
import { flueTool } from './flueEditing';
import { lightTool } from './lightEditing';
import { startEditSession, syncHistoryButtons } from './editSession';
import { planHistory, restorePlanEdit } from './planHistory';
import { findProject, isImported } from './projectLibrary';
import {
  clearPlanSelection,
  placingOpening,
  placingStairOn,
  placingStairShape,
  placingType,
  planSelectionLive,
  selectedKind,
  setPlacing,
  setStairShape,
  setStairTool,
  stairFootState,
  syncSelectionScope,
} from './planSelection';
import { roofHintState, hasRoof, roofPlace, roofToolActive, setRoofTool } from './roofEditing';
import { closeSiteEdit, siteEditOpen, siteHintState, siteTool } from './siteEditing';
import { openCatalogue, syncCatalogue } from './furnitureController';
import {
  dropAbandonedPiece,
  placingEntry,
  placingFurniture,
  stopPlacing,
} from './furniturePlacing';
import { setPassageTool } from './passageTool';
import { dropAbandonedLinking, linkingPlate } from './plateLinking';
import { refuseInSettings, syncPlanSettings } from './planSettings';
import { planTools } from './planTools';
import { setTracingTool, tracingStep, tracingToolActive } from './planTracing';
import { app } from './state';
import { setMode } from './viewChrome';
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

/** Only the visitor's own local projects have a plan to change. */
export function ownedProject() {
  if (!app.viewer || !app.current || app.readOnlyLink || !isImported(app.current.id)) return;
  return findProject(app.current.id);
}

/** The project the Plan tools work on: they only do in Plan. */
export const editableProject = () => (app.viewer?.mode === 'plan' ? ownedProject() : undefined);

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
  if (editableProject()) armTool(tool);
}

/** A tool chosen by hand: what waits on the pointer is given up. */
export function choosePlanTool(tool: PlanTool) {
  if (placingFurniture()) stopPlacing();
  setPlanTool(tool);
}

/** Whatever the view: the switch to Plan may take a moment. */
export function armTool(tool: PlanTool) {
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

/** « Modifier le plan » from any view, whatever held the pointer. */
export function enterPlanEdit() {
  if (placingFurniture()) stopPlacing();
  if (app.viewer.measureMode) app.viewer.setMeasureMode(false);
  if (app.viewer.goToMode) app.viewer.setGoToMode(false);
  setPassageTool(false);
  openPlanEditBar();
  if (app.viewer.mode !== 'plan') setMode('plan');
}

/** A card of the catalogue: its tool takes the Plan clicks. */
export function armPlanPart(part: PlanPart) {
  if (placingFurniture()) stopPlacing();
  if (!app.viewer.level.walls.length) {
    toast('Dessinez d’abord des murs, avec Modifier le plan.');
    return;
  }
  enterPlanEdit();
  if ('stair' in part) {
    setStairShape(part.stair);
    armTool('stair');
  } else {
    const { family } = OPENING_CATALOGUE[part.opening];
    lastType[family] = part.opening;
    armTool(family);
  }
  if (hintCovered()) toast(planHint(hintState()).text);
}

/** Whatever the view: the tool would wait for the return to Plan. */
export function putDownPart(closing = false) {
  if (!placingType() && !placingStairOn()) return;
  if (closing) clearPlanSelection();
  armTool('select');
}

/** The card whose tool takes the Plan clicks. */
export function armedPart(): string | undefined {
  if (!planSelectionLive()) return;
  if (placingStairOn()) return partEntry({ stair: placingStairShape() });
  const opening = placingType();
  return opening && partEntry({ opening });
}

/** « Ajouter », or the key of a tool the catalogue holds: its last card is chosen. */
export function addToPlan(tool?: 'door' | 'window' | 'stair' | 'light') {
  if (!tool) {
    choosePlanTool('select');
    openCatalogue(undefined, OPENINGS);
  } else
    openCatalogue(
      tool === 'light'
        ? CEILING_LIGHT
        : partEntry(
            tool === 'stair' ? { stair: placingStairShape() } : { opening: lastType[tool] },
          ),
    );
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
const hintCovered = () =>
  el('.workspace').classList.contains('inspecting') && !matchMedia('(min-width: 761px)').matches;

export function planNotice(text: string, tone: PlanNotice['tone'] = 'success') {
  if (tone === 'error') refuseInSettings(text);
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
  (open || siteEditOpen()) &&
  !app.viewer.measureMode &&
  !placingFurniture() &&
  !linkingPlate();

const hintState = (): PlanHintState => ({
  tool: planTool(),
  walls: app.viewer.level.walls.length,
  selection: selectedKind(),
  openingNoun: placingType() && OPENING_CATALOGUE[placingType()!].noun,
  roof: roofToolActive() ? roofHintState() : undefined,
  stairFoot: stairFootState(),
  tracing: tracingStep(),
  ...wallDraftState(),
});

/** Written only when its text changes: the wall tool calls it on every pointer move. */
export function renderPlanHint() {
  const hint = el('#plan-hint');
  const live = planHintLive();
  setHidden(hint, !live);
  const scene = el('#scene');
  const description = app.viewer.measureMode ? 'measure-instructions' : live ? 'plan-hint' : null;
  if (description) scene.setAttribute('aria-describedby', description);
  else scene.removeAttribute('aria-describedby');
  if (!live) return;
  const html = planHintHtml(
    siteEditOpen() ? siteHint(siteHintState()) : planHint(hintState()),
    notice,
  );
  if (html !== hintHtml || hint.innerHTML !== html) {
    hintHtml = html;
    hint.innerHTML = html;
  }
  hint.dataset.tone = notice?.tone ?? 'hint';
  hint.setAttribute('role', notice?.tone === 'error' ? 'alert' : 'status');
}

const fittedBars = new WeakMap<HTMLElement, number>();
let barWidthWatch: ResizeObserver | undefined;

/** The first row has fixed tools. Only its available width changes while it is open. */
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
  activeButton('#tool-plan-edit', !!project && open);
  setHidden(el('#plan-edit-bar'), !project || !open);
  el('#viewport').classList.toggle('plan-editing', !!project && (open || siteEditOpen()));
  const tool = planTool();
  dropAbandonedPiece();
  dropAbandonedLinking();
  const onPointer = placingEntry() ?? armedPart();
  if (onPointer !== marked) {
    marked = onPointer;
    syncCatalogue();
  }
  activeButton('#plan-add', !!onPointer);
  activeButton('#select-tool', (tool === 'select' || tool === 'light') && !onPointer);
  activeButton('#wall-tool', tool === 'wall');
  activeButton('#flue-tool', tool === 'flue');
  activeButton('#roof-tool', tool === 'roof');
  activeButton('#trace-tool', tool === 'trace');
  if (!project || (!open && !siteEditOpen())) {
    setHidden(el('#plan-tool-options'), true);
  } else if (open) {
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
  if (!inHouse && (!project || (!open && !siteEditOpen()))) setPlanCursor('');
  planTools.sync();
  syncPlanSettings();
  fitEditBars();
  renderPlanHint();
  syncPlanReserve(!!project && (open || siteEditOpen()));
  if (!project) return;
  const { walls } = app.viewer.level;
  el<HTMLButtonElement>('#roof-tool').disabled = !walls.length;
  el<HTMLButtonElement>('#flue-tool').disabled = !walls.length;
  syncHistoryButtons(project, 'plan');
}
