import { userMessage } from '../errorMessage';
import { pointInPolygon } from '../model/geometry';
import {
  buildRoof,
  defaultEave,
  deleteRoof,
  deleteRoofWindow,
  findRoofWindow,
  inferRoofSettings,
  placeRoofWindow,
  roofWindowOutline,
  updateRoofWindow,
  type RoofSettings,
} from '../model/roofGenerate';
import type { HouseProject, Point2 } from '../model/types';
import { GRID_STEPS_PER_METRE } from '../model/wallDraft';
import type { PlanPointerKind } from '../scene/viewer';
import { RoofInspector } from '../ui/roofInspector';
import { el } from './dom';
import {
  editableProject,
  planEditBarOpen,
  planNotice,
  setPlanCursor,
  setPlanTool,
  syncPlanEditBar,
} from './planEditBar';
import { applyPlanEdit } from './planHistory';
import { app } from './state';
import { wallGridOn } from './wallDrawing';

const CLICK_PIXELS = 10;

let active = false;
let selected: string | undefined;
let pressed: [number, number] | undefined;
let drag: { id: string; origin: Point2; to?: Point2 } | undefined;
let inspector: RoofInspector | undefined;

export const roofToolActive = () => active;
const live = () => active && planEditBarOpen() && !!editableProject() && !app.viewer.measureMode;

/** Called by `setPlanTool`: « Toit » takes the Plan clicks while it is on. */
export function setRoofTool(on: boolean) {
  if (on === active) return;
  active = on;
  selected = undefined;
  drag = undefined;
}

export function roofHintState(): 'none' | 'roof' | 'window' {
  const project = editableProject();
  if (!project?.site?.roofs?.length) return 'none';
  return selected && findRoofWindow(project, selected) ? 'window' : 'roof';
}

function edit(change: (project: HouseProject) => HouseProject) {
  const project = editableProject();
  if (project) applyPlanEdit(project, change(project));
}

function rebuild(settings: RoofSettings) {
  const project = editableProject();
  if (!project) return;
  const hadRoof = !!project.site?.roofs?.length;
  const hadSite = !!project.site;
  const result = buildRoof(project, settings);
  applyPlanEdit(project, result.project);
  const notes = [
    hadRoof ? 'Toit mis à jour.' : 'Toit ajouté.',
    !hadSite ? 'Un terrain de 2 m autour de la maison le porte.' : '',
    result.dropped ? `${result.dropped} fenêtre(s) de toit ou lucarne(s) retirée(s).` : '',
    result.slopesKept ? 'Toit en plusieurs ailes : ajustez les rampants à la main.' : '',
    !hadRoof ? 'Cliquez un pan pour y placer une fenêtre de toit.' : '',
  ];
  planNotice(notes.filter(Boolean).join(' '));
}

export function wireRoofEditing() {
  inspector = new RoofInspector(el('#roof-inspector'), {
    onSettings: rebuild,
    onDeleteRoof: () => {
      edit(deleteRoof);
      selected = undefined;
      planNotice('Toit supprimé. Annuler le rétablit.');
    },
    onWindow: (id, change) => edit((p) => updateRoofWindow(p, id, change)),
    onDeleteWindow: removeWindow,
  });
}

function removeWindow() {
  const id = selected;
  if (!id) return;
  try {
    edit((p) => deleteRoofWindow(p, id));
    selected = undefined;
    planNotice('Fenêtre de toit supprimée.');
  } catch (error) {
    planNotice(userMessage(error, 'Suppression impossible.'), 'error');
  }
  syncPlanEditBar();
}

const snap = (at: Point2): Point2 => {
  if (!wallGridOn()) return at;
  const step = 1 / GRID_STEPS_PER_METRE;
  return [Math.round(at[0] / step) * step, Math.round(at[1] / step) * step];
};

/** The roof window under a plan point, if any. */
function windowAt(project: HouseProject, at: Point2) {
  const roofs = project.site?.roofs ?? [];
  for (const window of roofs.flatMap((r) => r.windows ?? [])) {
    const outline = roofWindowOutline(roofs, window);
    if (outline && pointInPolygon(at, outline)) return window;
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
    const hit = windowAt(project, at);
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
    const hit = pressed && windowAt(project, at);
    if (!hit || hit.id !== selected) return false;
    drag = { id: hit.id, origin: at };
    app.viewer.orbit.detachControl();
    return true;
  }
  const from = pressed;
  pressed = undefined;
  if (drag) {
    const { id, to } = drag;
    drag = undefined;
    app.viewer.orbit.attachControl(app.viewer.canvas, true);
    const window = findRoofWindow(project, id);
    if (to && window && Math.hypot(to[0], to[1]) > 1e-9)
      try {
        edit((p) =>
          updateRoofWindow(p, id, {
            center: [window.center[0] + to[0], window.center[1] + to[1]],
          }),
        );
      } catch (error) {
        planNotice(userMessage(error, 'Déplacement impossible.'), 'error');
      }
    syncPlanEditBar();
    return true;
  }
  const clicked =
    event.button === 0 &&
    !!from &&
    Math.hypot(event.clientX - from[0], event.clientY - from[1]) <= CLICK_PIXELS;
  if (!clicked) return false;
  const hit = windowAt(project, at);
  if (hit) selected = hit.id;
  else if (project.site?.roofs?.length) {
    const id = crypto.randomUUID();
    try {
      edit((p) => placeRoofWindow(p, snap(at), id));
      selected = id;
      planNotice('Fenêtre de toit placée. Réglez sa taille dans le panneau, ou glissez-la.');
    } catch (error) {
      planNotice(userMessage(error, 'Fenêtre de toit impossible ici.'), 'error');
    }
  }
  syncPlanEditBar();
  return true;
}

/** Escape and Delete while « Toit » is on; true when used. */
export function roofKey(event: KeyboardEvent): boolean {
  if (!live()) return false;
  if (event.key === 'Escape') {
    if (selected) {
      selected = undefined;
      syncPlanEditBar();
    } else setPlanTool('select');
    return true;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && selected) {
    if (!event.repeat) removeWindow();
    return true;
  }
  return false;
}

/** Called by `syncPlanEditBar`: the roof panel and the overlay. */
export function syncRoofEditing() {
  const project = editableProject();
  const on = live() && !!project;
  if (!on || !project) {
    inspector?.show(undefined);
    renderRoofEditing();
    return;
  }
  const window = selected ? findRoofWindow(project, selected) : undefined;
  if (!window) selected = undefined;
  const settings = inferRoofSettings(project.site);
  const roofs = project.site?.roofs ?? [];
  inspector?.show(
    window
      ? { kind: 'window', window }
      : {
          kind: 'roof',
          exists: !!settings,
          settings: settings ?? {
            type: 'gable',
            pitch: 40,
            ridge: 'auto',
            eave: defaultEave(project),
          },
          wings: roofs.length,
          // The attic slopes are only derived under a one-wing roof.
          slopesKept: !!settings && roofs.length > 1 && settings.eave < defaultEave(project) - 1e-6,
        },
  );
  renderRoofEditing();
}

/** The roof seen from above: each wing's faces, its windows and the selected one. */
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
  const roofs = project.site?.roofs ?? [];
  let html = '';
  for (const roof of roofs)
    for (const face of roof.faces)
      html += `<polygon class="roof-face" points="${list(face.map((i) => [roof.vertices[i][0], roof.vertices[i][2]] as Point2))}"/>`;
  for (const window of roofs.flatMap((r) => r.windows ?? [])) {
    let outline = roofWindowOutline(roofs, window);
    if (!outline) continue;
    if (drag?.to && drag.id === window.id)
      outline = outline.map(([x, z]) => [x + drag!.to![0], z + drag!.to![1]]);
    html += `<polygon class="roof-window${window.id === selected ? ' selected' : ''}" points="${list(outline)}"/>`;
  }
  if (svg.innerHTML !== html) svg.innerHTML = html;
}
