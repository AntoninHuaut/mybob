import { userMessage } from '../errorMessage';
import { polygonArea } from '../model/geometry';
import {
  BOUNDARY_TYPES,
  SURFACE_KINDS,
  addBoundary,
  addSurface,
  boundaryThickness,
  deleteBoundary,
  deleteSurface,
  moveSitePoint,
  pickSite,
  setPlot,
  sitePoints,
  updateBoundary,
  updatePlot,
  updateSurface,
  type BoundaryType,
  type SiteSelection,
} from '../model/siteEdit';
import type { HouseProject, Point2, SiteSurfaceKind } from '../model/types';
import { GRID_STEPS_PER_METRE } from '../model/wallDraft';
import type { PlanPointerKind } from '../scene/viewer';
import { setHidden } from '../ui/domWrites';
import { area, centimetresLabel, escapeHtml } from '../ui/format';
import { siteToolForKey, type SiteHintState, type SiteTool } from '../ui/planHint';
import { showToolOptions } from '../ui/planToolOptions';
import { SiteInspector } from '../ui/siteInspector';
import { activeButton, el } from './dom';
import { startEditSession, syncHistoryButtons } from './editSession';
import { findProject } from './projectLibrary';
import {
  editableProject,
  openEditBar,
  planNotice,
  renderPlanHint,
  restorePlan,
  setPlanCursor,
  siteEditOpen,
  syncPlanEditing,
  takeClicks,
} from './planEditing';
import { clearSelectedFurniture } from './furnitureController';
import { applyPlanEdit } from './planHistory';
import { addPlanSettings } from './planSettings';
import { planTools } from './planTools';
import { app } from './state';
import { ARROWS, screenDirection } from './wallDrawing';

/** Pointer distance, in CSS pixels, within which a click lands on a line or a point. */
const PICK_PIXELS = 8;
/** Pointer distance, in CSS pixels, within which a corner attracts the point being drawn. */
const SNAP_PIXELS = 12;
/** Pointer travel, in CSS pixels, beyond which a press is a pan. */
const CLICK_PIXELS = 10;

let tool: SiteTool = 'select';
let surfaceKind: SiteSurfaceKind = 'gravel';
let boundaryType: BoundaryType = 'hedge';
/** The outline or line being drawn. */
let points: Point2[] = [];
let cursor: Point2 | undefined;
/** A distance typed in centimetres, and a first point moved from a corner by typed distances. */
let typed = '';
let pending: Point2 | undefined;
let selection: SiteSelection | undefined;
let pressed: [number, number] | undefined;
/** A point of the selected element being dragged, and where it would land. */
let releaseCamera: (() => void) | undefined;
function grabCamera() {
  releaseCamera?.();
  releaseCamera = app.viewer.beginGesture();
}
let drag: { index: number; to?: Point2 } | undefined;
let inspector: SiteInspector | undefined;

export const siteTool = () => tool;
const live = () => siteEditOpen() && !!editableProject() && !planTools.borrowed();

/** Back to Sélection, the outline begun given up. */
export function restSiteTool() {
  tool = 'select';
  points = [];
}

export function toggleSiteEdit() {
  const enter = () => {
    points = [];
    selection = undefined;
    openEditBar('site');
    tool = !findProject(app.current.id)?.site ? 'plot' : 'select';
    if (tool !== 'select') takeClicks();
  };
  if (!startEditSession('site', enter)) return;
  const open = !siteEditOpen();
  points = [];
  selection = undefined;
  // Leaving « Modifier le plan » puts every tool down, this bar's too.
  openEditBar(open ? 'site' : undefined);
  tool = open && !editableProject()!.site ? 'plot' : 'select';
  if (tool !== 'select') takeClicks();
  syncPlanEditing();
}

export function setSiteTool(next: SiteTool) {
  const project = editableProject();
  if (!project || !siteEditOpen()) return;
  if (next !== 'select' && next !== 'plot' && !project.site) {
    planNotice('Dessinez d’abord le terrain avec l’outil Terrain.', 'error');
    return;
  }
  if (next !== 'select') takeClicks();
  tool = next;
  points = [];
  syncPlanEditing();
}

export function chooseSurfaceKind(kind: SiteSurfaceKind) {
  surfaceKind = kind;
  setSiteTool('surface');
}

export function chooseBoundaryType(type: BoundaryType) {
  boundaryType = type;
  setSiteTool('boundary');
}

/** A piece of furniture was selected: keys act on one selection at a time. */
export function clearSiteSelection() {
  if (!siteEditOpen() || !selection) return;
  selection = undefined;
  syncPlanEditing();
}

export function wireSiteEditing() {
  addPlanSettings({
    panel: '#site-inspector',
    key: () => JSON.stringify(selection),
    close: clearSiteSelection,
  });
  inspector = new SiteInspector(el('#site-inspector'), {
    onPlot: (change) => edit((p) => updatePlot(p, change)),
    onSurface: (id, change) => edit((p) => updateSurface(p, id, change)),
    onBoundary: (id, change) => edit((p) => updateBoundary(p, id, change)),
    onDelete: removeSelection,
  });
}

/** One undoable edit of the project; a refusal throws with its French message. */
function edit(change: (project: HouseProject) => HouseProject) {
  const project = editableProject();
  if (project) applyPlanEdit(project, change(project));
}

const typeLabel = () =>
  tool === 'surface'
    ? SURFACE_KINDS[surfaceKind]
    : tool === 'boundary'
      ? BOUNDARY_TYPES[boundaryType].label
      : undefined;

export function siteHintState(): SiteHintState {
  return {
    tool,
    plot: !!editableProject()?.site,
    points: points.length,
    target: cursor && points.length ? clickTarget(cursor) : undefined,
    selection: selection?.kind,
    typeLabel: typeLabel(),
    gate: tool === 'boundary' && gateTool(),
    typing: !!typed,
    pending: !!pending,
  };
}

const near = (a: Point2, b: Point2, tolerance: number) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]) <= tolerance;

/** What a click at `at` does to the drawing: close the outline, end the line, or add a point. */
function clickTarget(at: Point2): 'close' | 'end' | undefined {
  if (tool === 'boundary')
    return points.length >= 2 && near(at, points.at(-1)!, 1e-9) ? 'end' : undefined;
  return points.length >= 3 && near(at, points[0], 1e-9) ? 'close' : undefined;
}

/** Corners of the plot, the house and the drawing attract the pointer; otherwise the 5 cm grid. */
function snap(at: Point2, free: boolean): Point2 {
  const tolerance = SNAP_PIXELS * app.viewer.planMetresPerPixel();
  const site = editableProject()?.site;
  const corners = [
    ...points,
    ...(site?.boundary ?? []),
    ...app.viewer.level.outline,
    ...(site?.surfaces ?? []).flatMap((s) => s.polygon),
    ...(site?.boundaries ?? []).flatMap((l) => l.points),
  ];
  let best: Point2 | undefined;
  for (const p of corners)
    if (
      near(p, at, tolerance) &&
      (!best || near(p, at, Math.hypot(best[0] - at[0], best[1] - at[1])))
    )
      best = p;
  if (best) return best;
  if (free) return at;
  let snapped: Point2 = at;
  const prev = points.at(-1);
  if (prev && tool !== 'select') {
    const dx = at[0] - prev[0],
      dz = at[1] - prev[1];
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) {
      const a = Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const proj = dx * Math.cos(a) + dz * Math.sin(a);
      if (proj > 0) snapped = [prev[0] + proj * Math.cos(a), prev[1] + proj * Math.sin(a)];
    }
  }
  const step = 1 / GRID_STEPS_PER_METRE;
  return [Math.round(snapped[0] / step) * step, Math.round(snapped[1] / step) * step];
}

function addPoint(at: Point2) {
  const target = clickTarget(at);
  if (target) return commit();
  if (points.length && near(at, points.at(-1)!, 1e-9)) return;
  points.push(at);
  if (tool === 'boundary' && gateTool() && points.length === 2) commit();
}

const gateTool = () => BOUNDARY_TYPES[boundaryType].kind === 'gate';

function commit() {
  if (points.length < (tool === 'boundary' ? 2 : 3)) return;
  const drawn = points;
  points = [];
  const id = crypto.randomUUID();
  try {
    if (tool === 'plot') {
      edit((p) => setPlot(p, drawn));
      tool = 'select';
      selection = { kind: 'plot' };
      planNotice(
        'Terrain dessiné. Ajoutez surfaces et limites, ou réglez les couleurs de la maison dans le panneau.',
      );
    } else if (tool === 'surface') {
      edit((p) => addSurface(p, surfaceKind, drawn, id));
      selection = { kind: 'surface', id };
      planNotice(
        `${SURFACE_KINDS[surfaceKind]} : surface ajoutée. Dessinez-en une autre, ou Échap.`,
      );
    } else if (tool === 'boundary') {
      edit((p) => addBoundary(p, boundaryType, drawn, id));
      selection = { kind: 'boundary', id };
      planNotice(
        `${BOUNDARY_TYPES[boundaryType].label} : limite ajoutée. Tracez-en une autre, ou Échap.`,
      );
    }
  } catch (error) {
    // The drawing stays, to move on from its last point; a gate waits for its second post again.
    points = tool === 'boundary' && gateTool() ? drawn.slice(0, 1) : drawn;
    planNotice(userMessage(error, 'Tracé impossible ici.'), 'error');
  }
  syncPlanEditing();
}

function removeSelection() {
  const target = selection;
  if (!target || target.kind === 'plot') return;
  try {
    edit((p) =>
      target.kind === 'surface' ? deleteSurface(p, target.id) : deleteBoundary(p, target.id),
    );
    selection = undefined;
    planNotice(target.kind === 'surface' ? 'Surface supprimée.' : 'Limite supprimée.');
  } catch (error) {
    planNotice(userMessage(error, 'Suppression impossible.'), 'error');
  }
  syncPlanEditing();
}

/** The point of the selected element under the pointer, if any. */
function pointAt(at: Point2, tolerance: number) {
  const list = selection && sitePoints(editableProject()?.site, selection);
  const index = list?.findIndex((p) => near(p, at, tolerance)) ?? -1;
  return index >= 0 ? index : undefined;
}

// A click is a left press released within CLICK_PIXELS, as with « Modifier le plan ».
export function sitePointer(type: PlanPointerKind, at: Point2, event: PointerEvent) {
  if (!live()) return false;
  const tolerance = PICK_PIXELS * app.viewer.planMetresPerPixel();
  if (type === 'move') {
    if (drag) {
      drag.to = snap(at, event.shiftKey);
      renderSiteEdit();
      return true;
    }
    cursor = tool === 'select' ? undefined : snap(at, event.shiftKey);
    setPlanCursor(
      tool !== 'select' ? 'crosshair' : pointAt(at, tolerance) !== undefined ? 'move' : '',
    );
    renderSiteEdit();
    renderPlanHint();
    return false;
  }
  if (type === 'tap') return true;
  if (type === 'down') {
    pressed = event.button === 0 ? [event.clientX, event.clientY] : undefined;
    const index = tool === 'select' && pressed ? pointAt(at, tolerance) : undefined;
    if (index === undefined) return false;
    drag = { index };
    grabCamera();
    return true;
  }
  const from = pressed;
  pressed = undefined;
  if (drag) {
    const { index, to } = drag;
    drag = undefined;
    releaseCamera?.();
    releaseCamera = undefined;
    const target = selection;
    if (to && target)
      try {
        edit((p) => moveSitePoint(p, target, index, to));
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
  if (tool !== 'select') {
    addPoint(snap(at, event.shiftKey));
    syncPlanEditing();
    return true;
  }
  selection = pickSite(editableProject()?.site, at, tolerance);
  if (selection) clearSelectedFurniture();
  syncPlanEditing();
  return !!selection;
}

/** Tool keys, drawing keys, Delete, Esc and undo/redo while the exterior bar is open. */
export function siteEditKey(event: KeyboardEvent): boolean {
  if (!editableProject()) return false;
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
    restorePlan(key === 'y' || event.shiftKey ? 'redo' : 'undo');
    return true;
  }
  if (!live()) return false;
  if (tool !== 'select' && typedKey(event)) {
    syncPlanEditing();
    return true;
  }
  if (points.length) {
    if (event.key === 'Escape') points = [];
    else if (event.key === 'Backspace') points.pop();
    else if (event.key === 'Enter') commit();
    else return false;
    syncPlanEditing();
    return true;
  }
  const next = siteToolForKey(event);
  if (next) {
    if (!event.repeat) setSiteTool(next);
    return true;
  }
  if (event.key === 'Escape' && tool !== 'select') {
    setSiteTool('select');
    return true;
  }
  if (!selection) return false;
  if (event.key === 'Escape') {
    selection = undefined;
    syncPlanEditing();
    return true;
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (!event.repeat) removeSelection();
    return true;
  }
  return false;
}

/**
 * Typed distances, as with the walls: after a point an arrow places the next one that far.
 * Before the first, or with Shift for a slanted side, each arrow moves a pending point (from
 * the corner under the pointer, or the last point) and Entrée sets it.
 */
function typedKey(event: KeyboardEvent): boolean {
  const key = event.key;
  if (/^[0-9]$/.test(key) || ((key === '.' || key === ',') && !typed.includes('.'))) {
    if (!points.length && !pending && !cursor) return false;
    typed += key === ',' ? '.' : key;
  } else if (key === 'Backspace' && typed) typed = typed.slice(0, -1);
  else if (key in ARROWS && typed) {
    const from = pending ?? points.at(-1) ?? cursor!;
    const [dx, dz] = screenDirection(from, ARROWS[key]);
    const length = Number(typed) / 100;
    const next: Point2 = [from[0] + dx * length, from[1] + dz * length];
    typed = '';
    if (points.length && !event.shiftKey) {
      pending = undefined;
      addPoint(next);
    } else pending = next;
  } else if (key === 'Enter' && pending && !typed) {
    addPoint(pending);
    pending = undefined;
  } else if (key === 'Escape' && (typed || pending)) {
    typed = '';
    pending = undefined;
  } else return false;
  return true;
}

/** Called by `syncPlanEditing`: the bar, its type buttons and the panel. */
let scope = '';

export function syncSiteEdit() {
  const project = editableProject();
  const on = !!project && siteEditOpen();
  // A plan edit reloads the same project: the selection survives it, not a project change.
  if (app.current?.id !== scope) {
    scope = app.current?.id ?? '';
    selection = undefined;
    points = [];
  }
  setHidden(el('#tool-site-edit'), app.viewer.mode === 'walk');
  activeButton('#tool-site-edit', on);
  setHidden(el('#site-edit-bar'), !on);
  if (!on || tool === 'select') {
    typed = '';
    pending = undefined;
  }
  if (!on) {
    points = [];
    drag = undefined;
  }
  for (const name of ['select', 'plot', 'surface', 'boundary'] as const)
    activeButton(`#site-${name}`, tool === name);
  if (on) {
    showToolOptions(document, { bar: 'site', tool, surfaceKind, boundaryType });
  }
  for (const name of ['surface', 'boundary'])
    el<HTMLButtonElement>(`#site-${name}`).disabled = !project?.site;
  if (project) syncHistoryButtons(project, 'site');
  inspector?.show(on ? project.site : undefined, on ? selection : undefined);
  // The selected element may have gone with an undo.
  if (on && selection && el('#site-inspector').hidden) selection = undefined;
  renderSiteEdit();
}

const SURFACE_CLASS: Record<SiteSurfaceKind, string> = {
  gravel: 'gravel',
  path: 'path',
  terrace: 'terrace',
  lawn: 'lawn',
};

/** The plot, surfaces, limits and the drawing over the canvas; called again when the camera moves. */
export function renderSiteEdit() {
  const svg = document.querySelector<SVGSVGElement>('#site-draft');
  if (!svg) return;
  const on = live();
  svg.toggleAttribute('hidden', !on);
  if (!on) {
    if (svg.innerHTML) svg.innerHTML = '';
    return;
  }
  const site = editableProject()?.site;
  const project = app.viewer.projector();
  const xy = (p: Point2) => {
    const q = project(p, 0);
    return `${q.x.toFixed(1)},${q.y.toFixed(1)}`;
  };
  const list = (polygon: Point2[]) => polygon.map(xy).join(' ');
  const pixels = 1 / app.viewer.planMetresPerPixel();
  const moved = (owner: SiteSelection, polygon: Point2[]) =>
    drag?.to && selection && JSON.stringify(selection) === JSON.stringify(owner)
      ? polygon.map((p, i) => (i === drag!.index ? drag!.to! : p))
      : polygon;
  let html = '';
  if (site) {
    html += `<polygon class="site-plot" points="${list(moved({ kind: 'plot' }, site.boundary))}"/>`;
    for (const surface of site.surfaces ?? [])
      html += `<polygon class="site-surface ${SURFACE_CLASS[surface.kind]}" data-surface-id="${escapeHtml(surface.id)}" points="${list(moved({ kind: 'surface', id: surface.id }, surface.polygon))}"/>`;
    for (const line of site.boundaries ?? [])
      html += `<polyline class="site-boundary ${line.kind}" data-boundary-id="${escapeHtml(line.id)}" stroke-width="${Math.max(2, boundaryThickness(line) * pixels).toFixed(1)}" points="${list(moved({ kind: 'boundary', id: line.id }, line.points))}"/>`;
  }
  const selected = selection && sitePoints(site, selection);
  if (selection && selected) {
    const shape = moved(selection, selected);
    html +=
      selection.kind === 'boundary'
        ? `<polyline class="site-selection" points="${list(shape)}"/>`
        : `<polygon class="site-selection" points="${list(shape)}"/>`;
    for (const p of shape) {
      const [x, y] = xy(p).split(',').map(Number);
      html += `<rect class="plan-handle" x="${(x - 4).toFixed(1)}" y="${(y - 4).toFixed(1)}" width="8" height="8"/>`;
    }
    if (drag?.to) html += sizeLabel(shape, selection.kind === 'boundary', xy);
  }
  if (points.length || cursor) {
    const chain = cursor && tool !== 'select' ? [...points, cursor] : points;
    const target = cursor && points.length ? clickTarget(cursor) : undefined;
    if (tool !== 'boundary' && chain.length >= 3)
      html += `<polygon class="wall-draft-fill" points="${list(chain)}"/>`;
    if (chain.length >= 2) html += `<polyline class="site-draft-line" points="${list(chain)}"/>`;
    for (const p of points) {
      const [x, y] = xy(p).split(',');
      html += `<circle class="wall-draft-corner" cx="${x}" cy="${y}" r="4"/>`;
    }
    if (pending) {
      const [x, y] = xy(pending).split(',');
      html += `<circle id="site-draft-pending" class="wall-draft-corner" cx="${x}" cy="${y}" r="6"/>`;
    }
    if (cursor && tool !== 'select') {
      const [x, y] = xy(cursor).split(',').map(Number);
      html += `<circle class="wall-draft-snap${target ? ' close' : ''}" cx="${x}" cy="${y}" r="7"/>`;
      const label =
        target === 'close' ? 'Fermer le contour' : target === 'end' ? 'Terminer ici' : '';
      if (label)
        html += `<text id="site-draft-target" class="wall-draft-target" x="${(x + 12).toFixed(1)}" y="${(y - 12).toFixed(1)}">${label}</text>`;
      const last = points.at(-1);
      if (typed) {
        const anchor = pending ?? cursor;
        const [tx, ty] = xy(anchor).split(',').map(Number);
        html += `<text id="site-draft-typed" class="wall-draft-length typed" x="${(tx + 12).toFixed(1)}" y="${(ty - 14).toFixed(1)}">${escapeHtml(typed.replace('.', ','))} cm</text>`;
      } else if (last && !target) {
        const middle = project([(last[0] + cursor[0]) / 2, (last[1] + cursor[1]) / 2], 0);
        html += `<text id="site-draft-length" class="wall-draft-length" x="${middle.x.toFixed(1)}" y="${(middle.y - 10).toFixed(1)}">${centimetresLabel(Math.hypot(cursor[0] - last[0], cursor[1] - last[1]))}</text>`;
      }
    }
  }
  if (svg.innerHTML !== html) svg.innerHTML = html;
}

/** While a point is dragged: the shape's area, or the line's length. */
function sizeLabel(shape: Point2[], line: boolean, xy: (p: Point2) => string) {
  const [x, y] = xy(drag!.to!).split(',').map(Number);
  const text = line
    ? centimetresLabel(
        shape.reduce(
          (sum, p, i) => (i ? sum + Math.hypot(p[0] - shape[i - 1][0], p[1] - shape[i - 1][1]) : 0),
          0,
        ),
      )
    : area(polygonArea(shape));
  return `<text class="plan-drag-area" x="${(x + 18).toFixed(1)}" y="${(y - 14).toFixed(1)}">${text}</text>`;
}
