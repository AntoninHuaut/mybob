import { userMessage } from '../errorMessage';
import { pointInPolygon } from '../model/geometry';
import {
  dormerOutline,
  dormerShape,
  findDormer,
  placeDormer,
  removeDormer,
  updateDormer,
} from '../model/roofDormer';
import {
  buildRoof,
  defaultEave,
  deleteRoof,
  deleteRoofVent,
  deleteRoofWindow,
  findRoofVent,
  findRoofWindow,
  DEFAULT_ROOF_OVERHANG,
  DEFAULT_ROOF_THICKNESS,
  inferRoofSettings,
  placeRoofWindow,
  putRoofVent,
  roofEnds,
  roofVentOutline,
  roofWindowOutline,
  updateRoofWindow,
  type RoofEnd,
  type RoofSettings,
} from '../model/roofGenerate';
import type { HouseProject, Point2 } from '../model/types';
import { GRID_STEPS_PER_METRE } from '../model/wallDraft';
import type { PlanPointerKind } from '../scene/viewer';
import type { PlanHintState } from '../ui/planHint';
import type { RoofPlace } from '../ui/planToolOptions';
import { RoofInspector, type DormerFields } from '../ui/roofInspector';
import { el } from './dom';
import {
  editableProject,
  planEditBarOpen,
  planNotice,
  setPlanCursor,
  setPlanTool,
  syncPlanEditing,
} from './planEditing';
import { applyPlanEdit } from './planHistory';
import { addPlanSettings } from './planSettings';
import { planTools } from './planTools';
import { app } from './state';
import { wallGridOn } from './wallDrawing';

const CLICK_PIXELS = 10;

let active = false;
/** The selected roof window, dormer or vent. */
let selected: string | undefined;
let place: RoofPlace = 'window';
let pressed: [number, number] | undefined;
let releaseCamera: (() => void) | undefined;
function grabCamera() {
  releaseCamera?.();
  releaseCamera = app.viewer.beginGesture();
}
let drag: { id: string; origin: Point2; to?: Point2 } | undefined;
let inspector: RoofInspector | undefined;

export const roofToolActive = () => active;
export const hasRoof = (project: HouseProject | undefined): project is HouseProject =>
  !!project?.site?.roofs?.length;
/** What a click on a slope places: the « Toit » choice in the row under the bar. */
export const roofPlace = () => place;
export function setRoofPlace(next: RoofPlace) {
  place = next;
  syncPlanEditing();
}
const live = () => active && planEditBarOpen() && !!editableProject() && !planTools.borrowed();

/** Called by `setPlanTool`: « Toit » takes the Plan clicks while it is on. */
export function setRoofTool(on: boolean) {
  if (on === active) return;
  active = on;
  selected = undefined;
  drag = undefined;
}

export function roofHintState(): NonNullable<PlanHintState['roof']> {
  const project = editableProject();
  if (!hasRoof(project)) return 'none';
  if (selected && findRoofWindow(project, selected)) return 'window';
  if (selected && findDormer(project, selected)) return 'dormer';
  if (selected && findRoofVent(project, selected)) return 'vent';
  return place === 'dormer' ? 'dormer-mode' : place === 'window' ? 'roof' : 'vent-mode';
}

function edit(change: (project: HouseProject) => HouseProject) {
  const project = editableProject();
  if (project) applyPlanEdit(project, change(project));
}

/** What a rebuilt roof could not carry, for its notice. */
export const droppedNote = (dropped = 0) =>
  dropped ? `${dropped} fenêtre(s), sortie(s) de toit ou lucarne(s) retirée(s).` : '';

function rebuild(settings: RoofSettings) {
  const project = editableProject();
  if (!project) return;
  const hadRoof = hasRoof(project);
  const hadSite = !!project.site;
  const result = buildRoof(project, settings);
  applyPlanEdit(project, result.project);
  const notes = [
    hadRoof ? 'Toit mis à jour.' : 'Toit ajouté.',
    !hadSite ? 'Un terrain de 2 m autour de la maison le porte.' : '',
    droppedNote(result.dropped),
    !hadRoof
      ? 'Cliquez un pan pour y placer une fenêtre de toit, ou choisissez Lucarne sous la barre.'
      : '',
  ];
  planNotice(notes.filter(Boolean).join(' '));
}

export function wireRoofEditing() {
  addPlanSettings({
    panel: '#roof-inspector',
    key: () => selected,
    close: () => setPlanTool('select'),
    // From a roof window or a dormer, back to the roof.
    back: () => {
      if (!selected) setPlanTool('select');
      selected = undefined;
      syncPlanEditing();
    },
  });
  inspector = new RoofInspector(el('#roof-inspector'), {
    onSettings: rebuild,
    onDeleteRoof: () => {
      edit(deleteRoof);
      selected = undefined;
      planNotice('Toit supprimé. Annuler le rétablit.');
    },
    onWindow: (id, change) => edit((p) => updateRoofWindow(p, id, change)),
    onDeleteWindow: removeSelected,
    onDormer: (id, change) => edit((p) => updateDormer(p, id, change)),
    onDeleteDormer: removeSelected,
    onVent: (id, kind) => edit((p) => putRoofVent(p, { ...findRoofVent(p, id)!, kind })),
    onDeleteVent: removeSelected,
  });
}

/** Delete: the selected roof window or vent, or the selected dormer with its back wall. */
function removeSelected() {
  const id = selected;
  const project = editableProject();
  if (!id || !project) return;
  const [remove, notice] = findDormer(project, id)
    ? [removeDormer, 'Lucarne supprimée, avec son mur de façade.']
    : findRoofVent(project, id)
      ? [deleteRoofVent, 'Sortie de toit supprimée.']
      : [deleteRoofWindow, 'Fenêtre de toit supprimée.'];
  try {
    edit((p) => remove(p, id));
    selected = undefined;
    planNotice(notice);
  } catch (error) {
    planNotice(userMessage(error, 'Suppression impossible.'), 'error');
  }
  syncPlanEditing();
}

const snap = (at: Point2): Point2 => {
  if (!wallGridOn()) return at;
  const step = 1 / GRID_STEPS_PER_METRE;
  return [Math.round(at[0] / step) * step, Math.round(at[1] / step) * step];
};

/** The roof window, vent or dormer under a plan point, if any. */
function itemAt(project: HouseProject, at: Point2) {
  const roofs = project.site?.roofs ?? [];
  for (const window of roofs.flatMap((r) => r.windows ?? [])) {
    const outline = roofWindowOutline(roofs, window);
    if (outline && pointInPolygon(at, outline)) return window;
  }
  for (const vent of roofs.flatMap((r) => r.vents ?? [])) {
    const outline = roofVentOutline(roofs, vent);
    if (outline && pointInPolygon(at, outline)) return vent;
  }
  for (const dormer of roofs.flatMap((r) => r.dormers ?? [])) {
    const outline = dormerOutline(project, dormer);
    if (outline && pointInPolygon(at, outline)) return dormer;
  }
  return undefined;
}

export function roofPointer(type: PlanPointerKind, at: Point2, event: PointerEvent) {
  const project = editableProject();
  if (!live() || !project) return false;
  if (type === 'tap') return true;
  if (type === 'move') {
    if (drag) {
      drag.to = snap([at[0] - drag.origin[0], at[1] - drag.origin[1]]);
      renderRoofEditing();
      return true;
    }
    const hit = itemAt(project, at);
    setPlanCursor(
      hit && hit.id === selected
        ? 'move'
        : hit
          ? 'pointer'
          : project.site?.roofs
            ? 'crosshair'
            : '',
    );
    return false;
  }
  if (type === 'down') {
    pressed = event.button === 0 ? [event.clientX, event.clientY] : undefined;
    const hit = pressed && itemAt(project, at);
    if (!hit || hit.id !== selected) return false;
    drag = { id: hit.id, origin: at };
    grabCamera();
    return true;
  }
  const from = pressed;
  pressed = undefined;
  if (drag) {
    const { id, to } = drag;
    drag = undefined;
    releaseCamera?.();
    releaseCamera = undefined;
    const window = findRoofWindow(project, id);
    const vent = findRoofVent(project, id);
    const moved = ([x, z]: Point2): Point2 => [x + to![0], z + to![1]];
    if (to && Math.hypot(to[0], to[1]) > 1e-9)
      try {
        edit((p) =>
          window
            ? updateRoofWindow(p, id, { center: moved(window.center) })
            : vent
              ? putRoofVent(p, { ...vent, center: moved(vent.center) })
              : updateDormer(p, id, { move: to }),
        );
      } catch (error) {
        planNotice(userMessage(error, 'Déplacement impossible.'), 'error');
      }
    syncPlanEditing();
    return true;
  }
  const clicked =
    event.button === 0 &&
    !!from &&
    Math.hypot(event.clientX - from[0], event.clientY - from[1]) <= CLICK_PIXELS;
  if (!clicked) return false;
  const hit = itemAt(project, at);
  if (hit) selected = hit.id;
  else if (hasRoof(project)) {
    const id = crypto.randomUUID();
    try {
      if (place === 'dormer') {
        edit((p) => placeDormer(p, snap(at), id));
        planNotice(
          'Lucarne placée, avec son mur de façade et sa fenêtre. Réglez-la dans le panneau, ou glissez-la.',
        );
      } else if (place !== 'window') {
        const kind = place;
        edit((p) => putRoofVent(p, { id, kind, center: snap(at) }));
        planNotice('Sortie de toit placée. Glissez-la pour la déplacer.');
      } else {
        edit((p) => placeRoofWindow(p, snap(at), id));
        planNotice('Fenêtre de toit placée. Réglez sa taille dans le panneau, ou glissez-la.');
      }
      selected = id;
    } catch (error) {
      planNotice(
        userMessage(
          error,
          place === 'dormer'
            ? 'Lucarne impossible ici.'
            : place === 'window'
              ? 'Fenêtre de toit impossible ici.'
              : 'Sortie de toit impossible ici.',
        ),
        'error',
      );
    }
  }
  syncPlanEditing();
  return true;
}

/** Escape and Delete while « Toit » is on; true when used. */
export function roofKey(event: KeyboardEvent): boolean {
  if (!live()) return false;
  if (event.key === 'Escape') {
    if (selected) {
      selected = undefined;
      syncPlanEditing();
    } else setPlanTool('select');
    return true;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && selected) {
    if (!event.repeat) removeSelected();
    return true;
  }
  return false;
}

function dormerFields(project: HouseProject, id: string): DormerFields | undefined {
  const dormer = findDormer(project, id);
  if (!dormer) return undefined;
  const shape = dormerShape(project, dormer);
  return {
    id,
    width: shape.width,
    depth: shape.depth!,
    setback: shape.setback ?? 0,
    ...(shape.slope !== undefined
      ? { pitch: Math.round((Math.atan(shape.slope) * 1800) / Math.PI) / 10 }
      : {}),
    window: !!shape.openings?.length,
  };
}

/** Called by `syncPlanEditing`: the roof panel and the overlay. */
export function syncRoofEditing() {
  const project = editableProject();
  const on = live() && !!project;
  if (!on || !project) {
    inspector?.show(undefined);
    renderRoofEditing();
    return;
  }
  const window = selected ? findRoofWindow(project, selected) : undefined;
  const dormer = selected && !window ? dormerFields(project, selected) : undefined;
  const vent = selected ? findRoofVent(project, selected) : undefined;
  if (!window && !dormer && !vent) selected = undefined;
  const top = project.levels.reduce((a, b) => (a.elevation > b.elevation ? a : b));
  const settings = inferRoofSettings(project.site, top.outline);
  const roofs = project.site?.roofs ?? [];
  const shown: RoofSettings = settings ?? {
    type: 'gable',
    pitch: 40,
    ridge: 'auto',
    eave: defaultEave(project),
    ...DEFAULT_ROOF_OVERHANG,
    thickness: DEFAULT_ROOF_THICKNESS,
  };
  let ends: RoofEnd[] = [];
  try {
    ends = roofEnds(top.outline, shown);
  } catch {
    // An outline the generator refuses has no ends to choose; « Ajouter un toit » says why.
  }
  inspector?.show(
    window
      ? { kind: 'window', window }
      : dormer
        ? { kind: 'dormer', dormer }
        : vent
          ? { kind: 'vent', vent }
          : {
              kind: 'roof',
              exists: !!settings,
              ceiling: defaultEave(project),
              settings: shown,
              wings: roofs.length,
              ends,
            },
  );
  renderRoofEditing();
}

/** The roof seen from above: each wing's faces, its windows, vents and dormers, and the selected one. */
export function renderRoofEditing() {
  const svg = document.querySelector<SVGSVGElement>('#roof-draft');
  if (!svg) return;
  const on = live();
  svg.toggleAttribute('hidden', !on);
  const project = editableProject();
  if (!on || !project) {
    if (svg.innerHTML) svg.innerHTML = '';
    return;
  }
  const projector = app.viewer.projector();
  const list = (points: Point2[]) =>
    points
      .map((p) => {
        const q = projector(p, 0);
        return `${q.x.toFixed(1)},${q.y.toFixed(1)}`;
      })
      .join(' ');
  const dragged = (id: string, outline: Point2[]) =>
    drag?.to && drag.id === id
      ? outline.map(([x, z]) => [x + drag!.to![0], z + drag!.to![1]] as Point2)
      : outline;
  const roofs = project.site?.roofs ?? [];
  let html = '';
  for (const roof of roofs)
    for (const face of roof.faces)
      html += `<polygon class="roof-face" points="${list(face.map((i) => [roof.vertices[i][0], roof.vertices[i][2]] as Point2))}"/>`;
  for (const dormer of roofs.flatMap((r) => r.dormers ?? [])) {
    const outline = dormerOutline(project, dormer);
    if (!outline) continue;
    html += `<polygon class="roof-dormer${dormer.id === selected ? ' selected' : ''}" points="${list(dragged(dormer.id, outline))}"/>`;
  }
  for (const window of roofs.flatMap((r) => r.windows ?? [])) {
    const outline = roofWindowOutline(roofs, window);
    if (!outline) continue;
    html += `<polygon class="roof-window${window.id === selected ? ' selected' : ''}" points="${list(dragged(window.id, outline))}"/>`;
  }
  for (const vent of roofs.flatMap((r) => r.vents ?? [])) {
    const outline = roofVentOutline(roofs, vent);
    if (!outline) continue;
    html += `<polygon class="roof-window${vent.id === selected ? ' selected' : ''}" points="${list(dragged(vent.id, outline))}"/>`;
  }
  if (svg.innerHTML !== html) svg.innerHTML = html;
}
