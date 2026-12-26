import { partEntry, type PlanPart } from '../furniture/catalogueEntries';
import { dialogActionsClass } from '../ui/dialogLayout';
import { userMessage } from '../errorMessage';
import { alongWall, pointInPolygon, wallLength } from '../model/geometry';
import {
  addLevelBelow,
  addLevelOnTop,
  deleteLevel,
  updateFinishes,
  updateLevel,
} from '../model/levelEdit';
import { OPENING_CATALOGUE, type OpeningFamily, type OpeningType } from '../model/openingCatalogue';
import {
  deleteStair,
  placeStair,
  proposeStair,
  stairFootprint,
  updateStair,
  type StairTool,
  deleteHatch,
  hatchIndices,
  placeHatch,
  resizeHatch,
} from '../model/stairEdit';
import {
  deleteOpening,
  deleteWall,
  joinWall,
  pickPlan,
  placeOpening,
  setOpeningType,
  setWallExterior,
  setWallHeight,
  setWallLength,
  setWallThickness,
  splitWall,
  updateOpening,
  setOpeningFinish,
  updateRoom,
  type OpeningPlacement,
  type PlanSelection,
} from '../model/planEdit';
import { roofAfterLevels } from '../model/roofGenerate';
import { stairLayout } from '../model/stairGeometry';
import { levelAbove, levelBelow } from '../model/stairs';
import type { HouseProject, Level, Opening, Point2, Wall } from '../model/types';
import { GRID_STEPS_PER_METRE, removeRoomBoundary, snapDraftPoint } from '../model/wallDraft';
import { addWallTiles, removeWallTiles, updateWallTiles } from '../model/wallTiles';
import type { PlanPointerKind } from '../scene/viewer';
import { centimetresLabel, escapeHtml } from '../ui/format';
import { planHint, planToolForKey, type PlanTool } from '../ui/planHint';
import { PlanInspector } from '../ui/planInspector';
import { activeButton, closeDialog, el, openDialog } from './dom';
import { endDrag, holdDragPreview, moveDrag, renderDrag, showDrag, startDrag } from './planDrag';
import {
  clearPlanNotice,
  editableProject,
  planEditBarOpen,
  planNotice,
  renderPlanHint,
  restorePlan,
  setPlanCursor,
  setPlanTool,
  siteEditOpen,
  syncPlanEditing,
} from './planEditing';
import { applyPlanEdit } from './planHistory';
import { clearSelectedFurniture } from './furnitureController';
import { flueTool, pickFlueAt } from './flueEditing';
import { lightTool, pickLightAt } from './lightEditing';
import { addPlanSettings } from './planSettings';
import { planTools } from './planTools';
import { forgetTracing } from './planTracing';
import { droppedNote } from './roofEditing';
import { siteEditKey } from './siteEditing';
import { app } from './state';
import { placeTypedDimension, wireTypedDimension, type DimensionPart } from './typedDimension';
import { ARROWS, dropWallDraft, screenDirection, wallGridOn } from './wallDrawing';

/** Pointer distance, in CSS pixels, within which a click still lands on a wall. */
const PICK_PIXELS = 6;
/** Pointer travel, in CSS pixels, beyond which a press is a pan: Babylon's own drag threshold. */
const CLICK_PIXELS = 10;

let selection: PlanSelection | undefined;
/** Where the selected wall was clicked, in metres from its start: « Couper » cuts there. */
let cutOffset: number | undefined;
let inspector: PlanInspector | undefined;
/** « Niveau » shows the displayed level in the panel until something is clicked. */
let levelPanel = false;
/** The opening type armed by « Porte » or « Fenêtre »: the next click on a wall places one. */
let placing: OpeningType | undefined;
/** Where the left button went down, in client pixels. */
let pressed: [number, number] | undefined;
/** What « Porte » / « Fenêtre » would do at the pointer, drawn before the click. */
let hover: OpeningPlacement | undefined;
let hoverPoint: Point2 | undefined;

/** « Escalier » armed: the next click places a flight's foot there. */
let placingStair = false;
/** The shape « Escalier » places, chosen in the catalogue; kept between uses. */
let stairShape: StairTool = 'straight';
/** The way the next flight climbs, chosen with R; the first that fits otherwise. */
let stairHeading: number | undefined;
/** Where a click would set the foot, on the grid; undefined before the pointer enters. */
let stairAim: Point2 | undefined;
function setStairTool(on: boolean) {
  placingStair = on;
  if (on) placing = undefined;
  stairTyped = '';
  stairFoot = undefined;
  stairHeading = undefined;
  stairAim = undefined;
}

/**
 * « Escalier » placed exactly: from the corner or wall point under the pointer, each typed
 * distance and arrow moves the foot; Entrée sets the flight there.
 */
let stairTyped = '';
let stairFoot: Point2 | undefined;
let stairHover: Point2 | undefined;

function stairFootKey(event: KeyboardEvent): boolean {
  const key = event.key;
  if (/^[0-9]$/.test(key) || ((key === '.' || key === ',') && !stairTyped.includes('.'))) {
    if (!stairFoot && !stairHover) return false;
    stairTyped += key === ',' ? '.' : key;
  } else if (key === 'Backspace' && stairTyped) stairTyped = stairTyped.slice(0, -1);
  else if (key in ARROWS && stairTyped) {
    const from = stairFoot ?? stairHover!;
    const [dx, dz] = screenDirection(from, ARROWS[key]);
    const length = Number(stairTyped) / 100;
    stairFoot = [from[0] + dx * length, from[1] + dz * length];
    stairTyped = '';
  } else if (key === 'Enter' && stairFoot && !stairTyped) {
    confirmStair();
  } else if (key === 'Escape' && (stairFoot || stairTyped)) {
    stairFoot = undefined;
    stairTyped = '';
  } else return false;
  renderPlanSelection();
  renderPlanHint();
  return true;
}

/** Places the flight where its preview stands: at the typed foot, or under the pointer. */
function confirmStair(at?: Point2) {
  const foot = stairFoot;
  if (!foot && !at) return;
  stairFoot = undefined;
  stairTyped = '';
  placeStairAt(foot ?? at!, !!foot);
}

/** Each tool reopens on the type last chosen in it. */
const lastType: Record<OpeningFamily, OpeningType> = { door: 'door', window: 'window' };

/** A card of the catalogue is the next one its tool places; returns that tool. */
export function choosePart(part: PlanPart): PlanTool {
  if ('stair' in part) {
    stairShape = part.stair;
    return 'stair';
  }
  const { family } = OPENING_CATALOGUE[part.opening];
  lastType[family] = part.opening;
  return family;
}

/** The card a tool places when chosen by its key. */
export const lastPart = (tool: 'door' | 'window' | 'stair') =>
  partEntry(tool === 'stair' ? { stair: stairShape } : { opening: lastType[tool] });

/** The card the next click places, whatever the view. */
export const armedPart = () =>
  placingStair ? partEntry({ stair: stairShape }) : placing && partEntry({ opening: placing });

/** Sélection, or one of the tools that place a part from the catalogue. */
export function armPlacing(tool: PlanTool) {
  setStairTool(tool === 'stair');
  setPlacing(tool === 'door' || tool === 'window' ? lastType[tool] : undefined);
}
export const armedPlacing = (): PlanTool | undefined =>
  placingStair ? 'stair' : placing && OPENING_CATALOGUE[placing].family;

export const selectionHint = () =>
  planHint({
    tool: armedPlacing() ?? 'select',
    walls: app.viewer.level.walls.length,
    selection: selectedKind(),
    openingNoun: placing && OPENING_CATALOGUE[placing].noun,
    stairFoot: placingStair ? { typing: !!stairTyped, foot: !!stairFoot } : undefined,
  });

/** A piece of furniture was selected: keys act on one selection at a time. */
export function clearPlanSelection() {
  if (planTools.keepsSelection()) setPlanTool('select');
  if (!selection && !levelPanel) return;
  selection = undefined;
  levelPanel = false;
  syncPlanSelection();
}
const selectedKind = () =>
  planSelectionLive() ? (selection?.kind ?? (levelPanel ? 'level' : undefined)) : undefined;

/** « Niveau »: the panel shows the displayed level; a click on the plan leaves it. */
export function showLevelPanel() {
  const wasOpen = levelPanelOpen();
  host.choose('select');
  selection = undefined;
  levelPanel = !wasOpen;
  syncPlanEditing();
}
const levelPanelOpen = () => levelPanel && planSelectionLive();

function setPlacing(type: OpeningType | undefined) {
  placing = type;
  if (type) placingStair = false;
}

/** The flight « Escalier » would place with its foot at `foot`, if there is a level above. */
function stairProposal(foot: Point2) {
  const project = editableProject();
  const level = app.viewer.level;
  const above = project && levelAbove(project, level);
  if (!above || stairShape === 'hatch') return;
  return proposeStair(level, above, foot, stairShape, stairHeading);
}

/** R while « Escalier » is armed: the next flight climbs a quarter turn further. */
function turnNextStair() {
  const foot = stairFoot ?? stairAim;
  const shown = stairHeading ?? (foot && stairProposal(foot)?.heading) ?? 0;
  stairHeading = (shown + 1) % 4;
  renderPlanSelection();
}

function placeStairAt(at: Point2, exact = false) {
  if (stairShape === 'hatch') {
    placeHatchAt(exact ? at : snapped(at));
    return;
  }
  const id = crypto.randomUUID();
  const shape = stairShape;
  const foot = exact ? at : snapped(at);
  const proposal = stairProposal(foot);
  if (!proposal) {
    planNotice('Ajoutez d’abord un étage au-dessus de ce niveau, avec le bouton Niveau.', 'error');
    return;
  }
  try {
    if (proposal.error) throw proposal.error;
    edit((level) => placeStair(level, foot, proposal.stair.rise, id, shape, proposal.heading));
    setPlanTool('select');
    selection = { kind: 'stair', id };
    syncPlanEditing();
    planNotice(
      'Escalier posé, trémie comprise. Réglez sa largeur, ses marches et son sens dans le panneau.',
    );
  } catch (error) {
    planNotice(userMessage(error, 'Escalier impossible ici.'), 'error');
  }
}

const snapped = (at: Point2): Point2 => {
  const step = openingStep();
  return step ? [Math.round(at[0] / step) * step, Math.round(at[1] / step) * step] : at;
};

/** « Trémie seule »: a hatch whose north-west corner is at `corner`. */
function placeHatchAt(corner: Point2) {
  try {
    let index = 0;
    edit((level) => {
      index = (level.floorVoids ?? []).length;
      return placeHatch(level, corner);
    });
    setPlanTool('select');
    selection = { kind: 'hatch', index };
    syncPlanEditing();
    planNotice('Trémie posée. Réglez sa largeur et sa profondeur dans le panneau.');
  } catch (error) {
    planNotice(userMessage(error, 'Trémie impossible ici.'), 'error');
  }
}

/** The displayed level's hatches: its floor voids no flight below cuts. */
const hatches = () => {
  const project = editableProject();
  const level = app.viewer.level;
  return hatchIndices(level, project && levelBelow(project, level));
};

const openingStep = () => (wallGridOn() ? 1 / GRID_STEPS_PER_METRE : undefined);

function place(type: OpeningType, at: Point2, tolerance: number) {
  const id = crypto.randomUUID();
  hover = undefined;
  try {
    let wallId = '';
    edit((level) => {
      const placed = placeOpening(level, type, at, tolerance, id, openingStep());
      if ('error' in placed) throw new Error(placed.error);
      wallId = placed.wallId;
      return placed.level;
    });
    // The tool stays armed to place several in a row; its panel shows the last one.
    selection = { kind: 'opening', wallId, id };
    const { label } = OPENING_CATALOGUE[type];
    planNotice(
      type === 'passage'
        ? 'Passage placé. Cliquez un autre mur pour en placer un autre, ou Échap pour le déplacer.'
        : `${label} placée. Cliquez un autre mur pour en placer une autre, ou Échap pour la déplacer.`,
    );
  } catch (error) {
    planNotice(userMessage(error, 'Ouverture impossible ici.'), 'error');
  }
  syncPlanEditing();
}

/** Previews « Porte » / « Fenêtre » under the pointer and shows what can be dragged. */
function hoverAt(at: Point2, tolerance: number) {
  const level = app.viewer.level;
  hoverPoint = at;
  hover = placing
    ? placeOpening(level, placing, at, tolerance, 'apercu', openingStep())
    : undefined;
  let cursor = '';
  if (placing) cursor = hover && 'error' in hover && hover.wallId ? 'not-allowed' : 'crosshair';
  else {
    const hit = pickPlan(level, at, tolerance);
    const corner = level.walls
      .flatMap((w) => [w.start, w.end])
      .some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) <= tolerance);
    const onSelection =
      !!hit &&
      !!selection &&
      hit.kind !== 'room' &&
      JSON.stringify(hit) === JSON.stringify(selection);
    cursor = corner || onSelection ? 'move' : hit ? 'pointer' : '';
  }
  setPlanCursor(cursor);
  // The outlines only follow the pointer while it carries something to place.
  if (placing || placingStair) renderPlanSelection();
}

/** Selecting is on in Plan with the edit bar open, unless a drawing tool takes the clicks. */
export const planSelectionLive = () =>
  !!editableProject() && planEditBarOpen() && !planTools.drawingActive() && !app.viewer.measureMode;

/** What the page does with a tool picked by its key, or with « Niveau ». */
interface SelectionHost {
  choose(tool: PlanTool): void;
  /** Opens the catalogue on the tool's last card. */
  add(tool: 'door' | 'window' | 'stair' | 'light'): void;
}
let host: SelectionHost;

export function wirePlanSelection(selectionHost: SelectionHost) {
  host = selectionHost;
  addPlanSettings({
    panel: '#plan-inspector',
    key: () => (selection ? JSON.stringify(selection) : `level ${app.viewer.level.id}`),
    close: () => {
      clearPlanSelection();
      syncPlanEditing();
    },
  });
  inspector = new PlanInspector(el('#plan-inspector'), {
    onWall: (id, change) =>
      edit((level) =>
        change.height !== undefined
          ? setWallHeight(level, id, change.height ?? undefined)
          : change.exterior !== undefined
            ? setWallExterior(level, id, change.exterior)
            : change.length !== undefined
              ? setWallLength(level, id, change.length)
              : setWallThickness(level, id, change.thickness!),
      ),
    onRoom: (id, change) => edit((level) => updateRoom(level, id, change)),
    onAddTiles: (wallId) => edit((level) => addWallTiles(level, wallId)),
    onTiles: (at, zone, roomId) => edit((level) => updateWallTiles(level, at, zone, roomId)),
    onDeleteTiles: (at) => edit((level) => removeWallTiles(level, at)),
    onOpening: (wallId, id, change) => edit((level) => updateOpening(level, wallId, id, change)),
    onOpeningFinish: (wallId, id, change) =>
      edit((level) => setOpeningFinish(level, wallId, id, change)),
    onType: (wallId, id, type) => edit((level) => setOpeningType(level, wallId, id, type)),
    onDelete: removeSelection,
    onHatch: (index, change) => edit((level) => resizeHatch(level, index, change)),
    onLevel: (change) => {
      const project = editableProject();
      if (project) applyPlanEdit(project, updateLevel(project, app.viewer.level.id, change));
    },
    onFinishes: (change) => {
      const project = editableProject();
      if (project) applyPlanEdit(project, updateFinishes(project, change));
    },
    onAddLevel: () => {
      const project = editableProject();
      if (!project) return;
      const added = addLevelOnTop(project);
      const { project: next, roof, dropped } = roofAfterLevels(project, added.project);
      forgetTracing(project.id, added.levelId);
      applyPlanEdit(project, next, added.levelId);
      planNotice(
        [
          'Étage ajouté, avec les murs extérieurs du niveau du dessous.',
          roof ? 'Le toit est remonté au-dessus.' : '',
          droppedNote(dropped),
        ]
          .filter(Boolean)
          .join(' '),
      );
    },
    onAddBasement: () => {
      const project = editableProject();
      if (!project) return;
      const added = addLevelBelow(project);
      forgetTracing(project.id, added.levelId);
      applyPlanEdit(project, added.project, added.levelId);
      planNotice('Sous-sol ajouté sous la maison.');
    },
    onDeleteLevel: () => {
      const project = editableProject();
      if (!project) return;
      const doomed = app.viewer.level;
      if (project.levels.length < 2) {
        planNotice('La maison doit conserver au moins un niveau.', 'error');
        return;
      }
      const fluesCount = (project.flues ?? []).filter((f) => f.levelId === doomed.id).length;
      const flights = (house: HouseProject) =>
        house.levels.reduce((n, l) => n + (l.stairs?.length ?? 0), 0);
      const stairsCount = flights(project) - flights(deleteLevel(project, doomed.id));
      const { roof } = roofAfterLevels(project, deleteLevel(project, doomed.id));
      const roofNote =
        roof === 'rebuilt'
          ? ' Le toit descendra sur les murs du niveau du dessous.'
          : roof === 'removed'
            ? ' Le toit, qui couvrait ce niveau, sera retiré.'
            : '';
      const extra = [
        fluesCount ? `${fluesCount} conduit${fluesCount > 1 ? 's' : ''}` : '',
        stairsCount ? 'les escaliers reliés à ce niveau' : '',
      ]
        .filter(Boolean)
        .join(' et ');
      openDialog(
        'SUPPRIMER CE NIVEAU',
        `<h2>Supprimer « ${escapeHtml(doomed.name)} » ?</h2><p>Ce niveau, ses murs, ses pièces${extra ? ` ainsi que ${extra}` : ''} seront supprimés.${roofNote} Vous pourrez revenir en arrière avec Annuler.</p><div class="${dialogActionsClass}"><button type="button" class="btn text-button" data-variant="outline" id="cancel-delete-level">Annuler</button><button type="button" class="btn danger-button" data-variant="destructive" id="confirm-delete-level">Supprimer ce niveau</button></div>`,
      );
      el('#cancel-delete-level').addEventListener('click', closeDialog);
      el('#confirm-delete-level').addEventListener('click', () => {
        closeDialog();
        const current = editableProject();
        if (!current) return;
        try {
          const { project: next, dropped } = roofAfterLevels(
            current,
            deleteLevel(current, doomed.id),
          );
          applyPlanEdit(current, next, next.levels[0].id);
          planNotice(
            ['Niveau supprimé.', droppedNote(dropped), 'Annuler le rétablit.']
              .filter(Boolean)
              .join(' '),
          );
        } catch (error) {
          planNotice(userMessage(error, 'Suppression impossible.'), 'error');
        }
      });
    },
    onStair: (id, change) =>
      edit((level) => updateStair(level, id, change, levelAbove(app.current, level))),
    onSplit: () => {
      const target = selection;
      if (target?.kind !== 'wall' || cutOffset === undefined) return;
      const offset = cutOffset;
      edit((level) => splitWall(level, target.id, offset));
    },
    onJoin: () => {
      const target = selection;
      if (target?.kind !== 'wall') return;
      edit((level) => joinWall(level, target.id));
      planNotice('Murs réunis.');
    },
  });
  wireTypedDimension((part, metres) => {
    const target = selection;
    if (target?.kind === 'wall') edit((level) => setWallLength(level, target.id, metres));
    if (target?.kind !== 'opening') return;
    const change =
      part === 'width'
        ? { width: metres }
        : ({ reference: part === 'after' ? 'end' : 'start', distance: metres } as const);
    edit((level) => updateOpening(level, target.wallId, target.id, change));
  });
}

/** One undoable plan edit of the displayed level; a refusal throws with its French message. */
function edit(change: (level: Level) => Level) {
  const project = editableProject();
  if (!project) return;
  const levelId = app.viewer.level.id;
  applyPlanEdit(project, {
    ...project,
    levels: project.levels.map((level) => (level.id === levelId ? change(level) : level)),
  });
}

function removeSelection() {
  const target = selection;
  if (!target || target.kind === 'room') return;
  try {
    edit((level) =>
      target.kind === 'wall'
        ? deleteWall(level, target.id)
        : target.kind === 'stair'
          ? deleteStair(level, target.id)
          : target.kind === 'boundary'
            ? removeRoomBoundary(level, target.id)
            : target.kind === 'hatch'
              ? deleteHatch(level, target.index)
              : deleteOpening(level, target.wallId, target.id),
    );
    selection = undefined;
    syncPlanSelection();
    planNotice(
      target.kind === 'wall'
        ? 'Mur supprimé.'
        : target.kind === 'stair'
          ? 'Escalier supprimé, avec sa trémie.'
          : target.kind === 'boundary'
            ? 'Séparation supprimée : les deux pièces n’en font plus qu’une.'
            : target.kind === 'hatch'
              ? 'Trémie supprimée.'
              : 'Ouverture supprimée.',
    );
  } catch (error) {
    planNotice(userMessage(error, 'Suppression impossible.'), 'error');
  }
}

// A click is a left press released within CLICK_PIXELS, not Babylon's tap (see ARCHITECTURE).
export function selectionPointer(type: PlanPointerKind, at: Point2, event: PointerEvent) {
  const tolerance = PICK_PIXELS * app.viewer.planMetresPerPixel();
  if (type === 'down') clearPlanNotice();
  if (type === 'down') pressed = event.button === 0 ? [event.clientX, event.clientY] : undefined;
  if (type === 'up') {
    const from = pressed;
    pressed = undefined;
    const release = holdDragPreview(renderPlanSelection);
    const result = endDrag();
    if (event.type === 'pointercancel') {
      release();
      syncPlanSelection();
      return true;
    }
    if (result?.error) {
      planNotice(result.error, 'error');
      syncPlanSelection();
      return true;
    }
    const apply = result?.apply;
    if (apply) {
      try {
        edit(apply);
      } catch (error) {
        release();
        planNotice(userMessage(error, 'Déplacement impossible.'), 'error');
      }
      syncPlanSelection();
      return true;
    }
    const clicked =
      event.button === 0 &&
      !!from &&
      Math.hypot(event.clientX - from[0], event.clientY - from[1]) <= CLICK_PIXELS;
    if (!clicked) return false;
    if (planSelectionLive()) levelPanel = false;
  }
  if (type === 'move') {
    if (placingStair) {
      stairHover = snapDraftPoint(app.viewer.level.walls, at, {
        angle: false,
        grid: false,
        tolerance,
      }).point;
      stairAim = snapped(at);
    }
    moveDrag(at, event, tolerance);
    if (planSelectionLive()) hoverAt(at, tolerance);
    return false;
  }
  if (!planSelectionLive()) return false;
  // The click was handled on up: its tap must not reach the viewer's own handling.
  if (type === 'tap') return true;
  if (placing) {
    if (type === 'up') place(placing, at, tolerance);
    return type === 'up';
  }
  if (placingStair) {
    if (type === 'up') confirmStair(at);
    return type === 'up';
  }
  if (type === 'down') return startDrag(at, selection, tolerance);
  selection = pickPlan(app.viewer.level, at, tolerance, hatches());
  if (selection) clearSelectedFurniture();
  if (!selection || selection.kind === 'room') {
    for (const [tool, picked] of [
      [flueTool, pickFlueAt(at)],
      [lightTool, pickLightAt(at)],
    ] as const) {
      if (!picked) continue;
      selection = undefined;
      tool.select(picked.id);
      return true;
    }
  }
  const wall =
    selection?.kind === 'wall' &&
    app.viewer.level.walls.find((w) => selection?.kind === 'wall' && w.id === selection.id);
  cutOffset = wall
    ? Math.round(
        (at[0] - wall.start[0]) * ((wall.end[0] - wall.start[0]) / wallLength(wall)) * 100 +
          (at[1] - wall.start[1]) * ((wall.end[1] - wall.start[1]) / wallLength(wall)) * 100,
      ) / 100
    : undefined;
  syncPlanSelection();
  return !!selection;
}

const NEED_WALLS: PlanTool[] = ['door', 'window', 'stair', 'flue', 'light', 'roof'];
const toolDisabled = (tool: PlanTool) =>
  NEED_WALLS.includes(tool) && !app.viewer.level.walls.length;

/** Tool keys, Delete, Esc and plan undo/redo while the edit bar is open; true when used. */
export function planSelectionKey(event: KeyboardEvent): boolean {
  if (siteEditOpen()) return siteEditKey(event);
  if (!editableProject() || !planEditBarOpen()) return false;
  const shortcut = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey && (shortcut === 'z' || shortcut === 'y')) {
    restorePlan(shortcut === 'y' || event.shiftKey ? 'redo' : 'undo');
    return true;
  }
  if (
    placingStair &&
    stairShape !== 'hatch' &&
    shortcut === 'r' &&
    !(event.ctrlKey || event.metaKey || event.altKey)
  ) {
    turnNextStair();
    return true;
  }
  const tool = planToolForKey(event);
  if (tool && !app.viewer.measureMode && !toolDisabled(tool)) {
    if (event.repeat) return true;
    if (tool === 'door' || tool === 'window' || tool === 'stair' || tool === 'light')
      host.add(tool);
    else host.choose(tool);
    return true;
  }
  if (planTools.key(event)) return true;
  if (placingStair && stairFootKey(event)) return true;
  if ((placing || placingStair) && event.key === 'Escape') {
    setPlanTool('select');
    return true;
  }
  if (levelPanel && !selection && event.key === 'Escape' && planSelectionLive()) {
    levelPanel = false;
    syncPlanSelection();
    return true;
  }
  if (!selection || !planSelectionLive()) return false;
  if (event.key === 'Escape') {
    selection = undefined;
    syncPlanSelection();
    return true;
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (!event.repeat) removeSelection();
    return true;
  }
  return false;
}

let scope = '';

export function syncSelectionScope() {
  // A plan edit reloads the project, passing through states where editing is off: the
  // selection and an armed « Porte » / « Fenêtre » survive as long as their level does.
  const current = `${app.current?.id}/${app.viewer.level.id}`;
  if (current !== scope) {
    scope = current;
    flueTool.setActive(false);
    lightTool.setActive(false);
    dropWallDraft();
    selection = undefined;
    pressed = hover = hoverPoint = undefined;
    endDrag();
    setPlacing(undefined);
    setStairTool(false);
  }
}

export function syncPlanSelection() {
  if (!inspector) return;
  if (!planEditBarOpen() || planTools.drawingActive()) {
    selection = undefined;
    placing = undefined;
    placingStair = false;
    levelPanel = false;
  }
  const armed = !!placing || placingStair;
  if (armed) levelPanel = false;
  activeButton('#level-panel', levelPanelOpen());
  const live = planSelectionLive();
  if (live && levelPanel && !selection)
    inspector.showLevel(app.viewer.level, editableProject()?.finishes);
  else
    inspector.show(
      live ? app.viewer.level : undefined,
      // While something is on the pointer, the left panel is the catalogue's.
      live && !armed ? selection : undefined,
      levelAbove(app.current, app.viewer.level),
    );
  // The selected element may have gone with an undo.
  if (
    live &&
    selection &&
    (armed ? !selectionOutline(app.viewer.level, selection) : el('#plan-inspector').hidden)
  )
    selection = undefined;
  renderPlanSelection();
  renderPlanHint();
}

/** Outlines the selection over the canvas; called again whenever the camera moves. */
export function renderPlanSelection() {
  const svg = document.querySelector<SVGSVGElement>('#plan-selection');
  if (!svg) return;
  const dragged = renderDrag();
  if (dragged !== undefined) {
    showDrag(svg, dragged);
    return;
  }
  delete svg.dataset.dragState;
  const live = planSelectionLive();
  svg.toggleAttribute('hidden', !live);
  if (!live) {
    if (svg.innerHTML) svg.innerHTML = '';
    placeTypedDimension();
    return;
  }
  const level = app.viewer.level;
  const project = app.viewer.projector();
  const xy = (p: Point2) => {
    const q = project(p, 0);
    return [q.x.toFixed(1), q.y.toFixed(1)] as const;
  };
  const points = (polygon: Point2[]) => polygon.map((p) => xy(p).join(',')).join(' ');
  const ghostMessage = ([x, y]: readonly [string, string], message?: string) =>
    `<text id="plan-ghost-message" class="plan-drag-message" x="${(Number(x) + 14).toFixed(1)}" y="${(Number(y) - 14).toFixed(1)}">${escapeHtml(message)}</text>`;
  let html = '';
  // Every corner can be dragged with Sélection: it shows as a handle.
  if (!placing) {
    const corners = new Map<string, Point2>();
    for (const w of level.walls) for (const p of [w.start, w.end]) corners.set(p.join(','), p);
    for (const p of corners.values()) {
      const [x, y] = xy(p);
      html += `<rect class="plan-handle" x="${(Number(x) - 4).toFixed(1)}" y="${(Number(y) - 4).toFixed(1)}" width="8" height="8"/>`;
    }
  }
  const target = selection;
  const outline = target && selectionOutline(level, target);
  if (target && outline) {
    html += `<polygon class="plan-selection-outline ${target.kind}" points="${points(outline)}"/>`;
    const wallId =
      target.kind === 'wall' ? target.id : target.kind === 'opening' ? target.wallId : '';
    const wall = level.walls.find((w) => w.id === wallId);
    if (wall && target.kind === 'wall') {
      html += dimensions(level, wall, undefined, xy, true);
      if (cutOffset !== undefined) {
        const half = wall.thickness / 2 + 0.05;
        const [a, b] = [alongWall(wall, cutOffset, -half), alongWall(wall, cutOffset, half)].map(
          xy,
        );
        html += `<line class="plan-selection-cut" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
      }
    }
    const opening =
      wall && target.kind === 'opening'
        ? wall.openings?.find((o) => o.id === target.id)
        : undefined;
    if (wall && opening) {
      html += dimensions(level, wall, opening, xy, true);
      const [sx, sy] = xy(wall.start);
      const [ex, ey] = xy(wall.end);
      html += `<text class="plan-wall-end-label" x="${sx}" y="${(Number(sy) - 8).toFixed(1)}">Début</text><text class="plan-wall-end-label" x="${ex}" y="${(Number(ey) - 8).toFixed(1)}">Fin</text>`;
    }
  }
  if (placing && hover && hoverPoint) {
    if ('opening' in hover) {
      const wall = hover.level.walls.find((w) => w.id === hover!.wallId)!;
      const { offset, width } = hover.opening;
      const half = wall.thickness / 2 + 0.03;
      const ghost = [
        alongWall(wall, offset, -half),
        alongWall(wall, offset + width, -half),
        alongWall(wall, offset + width, half),
        alongWall(wall, offset, half),
      ];
      html += `<polygon class="plan-ghost" points="${points(ghost)}"/>`;
      html += dimensions(level, wall, hover.opening, xy);
    } else if (hover.wallId) {
      html += ghostMessage(xy(hoverPoint), hover.error);
    }
  }
  const proposal =
    placingStair && (stairFoot ?? stairAim) && stairProposal((stairFoot ?? stairAim)!);
  if (proposal) {
    const { stair, error } = proposal;
    const { line, footprint } = stairLayout(stair);
    const [x, y] = xy(stair.start);
    html += `<polygon id="plan-stair-preview" class="plan-drag-wall plan-drag-stair${error ? ' invalid' : ''}" points="${points(footprint)}"/>`;
    html += `<polyline class="plan-stair-way" points="${points(line)}"/><circle class="plan-stair-way" cx="${x}" cy="${y}" r="3"/>`;
    if (error) html += ghostMessage([x, y], userMessage(error, 'Escalier impossible ici.'));
  }
  if (placingStair && (stairFoot || (stairTyped && stairHover))) {
    const pt = stairFoot ?? stairHover!;
    const [x, y] = xy(pt);
    if (stairFoot)
      html += `<circle id="plan-stair-foot" class="plan-handle" cx="${x}" cy="${y}" r="6"/>`;
    if (stairTyped)
      html += `<text id="plan-stair-typed" class="wall-draft-length typed" x="${(Number(x) + 14).toFixed(1)}" y="${(Number(y) - 12).toFixed(1)}">${escapeHtml(stairTyped.replace('.', ','))} cm</text>`;
  }
  if (svg.innerHTML !== html) svg.innerHTML = html;
  placeTypedDimension();
}

/**
 * Chain of dimensions along a wall, on its side away from the rooms when it has one: the
 * whole length, or the gaps around an opening and its width. `typed`: a click edits them.
 */
function dimensions(
  level: Level,
  wall: Wall,
  opening: Opening | undefined,
  xy: (p: Point2) => readonly [string, string],
  typed = false,
) {
  const length = wallLength(wall);
  const gap = wall.thickness / 2 + 0.3;
  const middle = alongWall(wall, length / 2, gap);
  const side = level.rooms.some((r) => pointInPolygon(middle, r.polygon)) ? -gap : gap;
  const parts: [DimensionPart, number, number][] = opening
    ? [
        ['before', 0, opening.offset],
        ['width', opening.offset, opening.offset + opening.width],
        ['after', opening.offset + opening.width, length],
      ]
    : [['length', 0, length]];
  let html = '';
  for (const [part, from, to] of parts) {
    if (to - from < 0.01) continue;
    const [a, b] = [alongWall(wall, from, side), alongWall(wall, to, side)].map(xy);
    const [ta, tb] = [alongWall(wall, from, side * 0.6), alongWall(wall, to, side * 0.6)].map(xy);
    const mid = xy(alongWall(wall, (from + to) / 2, side));
    const label = xy(alongWall(wall, (from + to) / 2, side * 1.45));
    // Beside a vertical line the text starts at the line instead of straddling it.
    const [dx, dy] = [Number(label[0]) - Number(mid[0]), Number(label[1]) - Number(mid[1])];
    const anchor = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'start' : 'end') : 'middle';
    const at = anchor === 'middle' ? label : [Number(mid[0]) + Math.sign(dx) * 6, Number(mid[1])];
    const text = centimetresLabel(to - from);
    const width = text.length * 7 + 12;
    const left =
      Number(at[0]) - (anchor === 'middle' ? width / 2 : anchor === 'end' ? width - 6 : 6);
    html +=
      `<path class="plan-dimension" d="M${a.join(',')}L${b.join(',')}M${ta.join(',')}L${a.join(',')}M${tb.join(',')}L${b.join(',')}"/>` +
      `<g${typed ? ` class="plan-dimension-typed" data-dimension="${part}" data-metres="${to - from}"` : ''}>` +
      `<rect class="plan-dimension-hit" x="${left.toFixed(1)}" y="${(Number(at[1]) - 12).toFixed(1)}" width="${width}" height="24" rx="4"/>` +
      `<text class="plan-dimension-label" text-anchor="${anchor}" x="${at[0]}" y="${at[1]}">${text}</text></g>`;
  }
  return html;
}

function selectionOutline(level: Level, target: PlanSelection): Point2[] | undefined {
  if (target.kind === 'room') return level.rooms.find((r) => r.id === target.id)?.polygon;
  if (target.kind === 'stair') {
    const stair = level.stairs?.find((s) => s.id === target.id);
    return stair && stairFootprint(stair);
  }
  if (target.kind === 'hatch') return level.floorVoids?.[target.index];
  if (target.kind === 'boundary') {
    const boundary = level.roomBoundaries?.find((b) => b.id === target.id);
    if (!boundary) return;
    const line = { ...boundary, thickness: 0.04 };
    const half = line.thickness / 2;
    return [
      alongWall(line, 0, -half),
      alongWall(line, wallLength(line), -half),
      alongWall(line, wallLength(line), half),
      alongWall(line, 0, half),
    ];
  }
  const wall = level.walls.find(
    (w) => w.id === (target.kind === 'wall' ? target.id : target.wallId),
  );
  if (!wall) return;
  const opening =
    target.kind === 'opening' ? wall.openings?.find((o) => o.id === target.id) : undefined;
  if (target.kind === 'opening' && !opening) return;
  const [from, to] = opening
    ? [opening.offset, opening.offset + opening.width]
    : [0, wallLength(wall)];
  const half = wall.thickness / 2;
  return [
    alongWall(wall, from, -half),
    alongWall(wall, to, -half),
    alongWall(wall, to, half),
    alongWall(wall, from, half),
  ];
}
