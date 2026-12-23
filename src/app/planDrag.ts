import { getBuildingPlacementIssues } from '../furniture/placement';
import { footprint } from '../furniture/model';
import { userMessage } from '../errorMessage';
import { alongWall, polygonArea, wallLength } from '../model/geometry';
import { moveCorner, moveOpening, moveWall, pickPlan, type PlanSelection } from '../model/planEdit';
import { checkStairwell, hatchesOver, updateStair } from '../model/stairEdit';
import { stairFootprint } from '../model/stairGeometry';
import { levelAbove } from '../model/stairs';
import type { Level, Point2, Stair, Wall } from '../model/types';
import { GRID_STEPS_PER_METRE, snapDraftPoint } from '../model/wallDraft';
import { area, centimetresLabel, escapeHtml } from '../ui/format';
import { committedFurniture } from './furnitureController';
import { app } from './state';
import { wallGridOn } from './wallDrawing';

type Drag =
  | { kind: 'wall'; id: string; origin: Point2; normal: Point2 }
  | { kind: 'corner'; from: Point2 }
  | { kind: 'opening'; wallId: string; id: string; origin: Point2; offset: number }
  | { kind: 'stair'; id: string; origin: Point2 };

interface Preview {
  /** The level as it would be saved on release; absent while the geometry is refused. */
  level?: Level;
  /** The same edit, replayed on the stored project's level on release. */
  apply?: (level: Level) => Level;
  /** What the pointer asks for, drawn in red when refused. */
  walls: Wall[];
  opening?: { wall: Wall; offset: number; width: number };
  stair?: Stair;
  error?: string;
  furniture: { names: string[]; outlines: Point2[][] };
}

let drag: Drag | undefined;
let preview: Preview | undefined;
let pointer: Point2 | undefined;
/** The released drag's preview, kept until the plan its edit rebuilt is on screen. */
let held: string | undefined;

export const dragging = () => !!drag;

let releaseCamera: (() => void) | undefined;
function grabCamera() {
  releaseCamera?.();
  releaseCamera = app.viewer.beginGesture();
}

/**
 * A press on the selected opening drags it along its wall, on a corner drags the corner, on
 * the selected wall drags it across its axis. The camera stops panning until release.
 */
export function startDrag(at: Point2, selection: PlanSelection | undefined, tolerance: number) {
  const level = app.viewer.level;
  const hit = pickPlan(level, at, tolerance);
  if (selection?.kind === 'stair' && hit?.kind === 'stair' && hit.id === selection.id) {
    drag = { kind: 'stair', id: selection.id, origin: at };
    preview = undefined;
    grabCamera();
    return true;
  }
  if (selection?.kind === 'opening' && hit?.kind === 'opening' && hit.id === selection.id) {
    const opening = level.walls
      .find((w) => w.id === selection.wallId)
      ?.openings?.find((o) => o.id === selection.id);
    if (!opening) return false;
    drag = {
      kind: 'opening',
      wallId: selection.wallId,
      id: opening.id,
      origin: at,
      offset: opening.offset,
    };
    preview = undefined;
    grabCamera();
    return true;
  }
  const corner = level.walls
    .flatMap((w) => [w.start, w.end])
    .find((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) <= tolerance);
  if (corner) drag = { kind: 'corner', from: corner };
  else if (selection?.kind === 'wall') {
    const wall = level.walls.find((w) => w.id === selection.id);
    if (!wall || hit?.kind !== 'wall' || hit.id !== wall.id) return false;
    const length = wallLength(wall);
    const normal: Point2 = [
      -(wall.end[1] - wall.start[1]) / length,
      (wall.end[0] - wall.start[0]) / length,
    ];
    drag = { kind: 'wall', id: wall.id, origin: at, normal };
  } else return false;
  preview = undefined;
  grabCamera();
  return true;
}

export function moveDrag(at: Point2, event: PointerEvent, tolerance: number) {
  if (!drag) return;
  pointer = at;
  const level = app.viewer.level;
  let apply: (level: Level) => Level;
  let walls: Wall[] = [];
  let opening: Preview['opening'];
  let stair: Stair | undefined;
  const grid = wallGridOn() && !event.shiftKey;
  const snap = (value: number) =>
    grid ? Math.round(value * GRID_STEPS_PER_METRE) / GRID_STEPS_PER_METRE : value;
  if (drag.kind === 'stair') {
    const { id, origin } = drag;
    const by: Point2 = [snap(at[0] - origin[0]), snap(at[1] - origin[1])];
    const source = level.stairs?.find((item) => item.id === id);
    if (source)
      stair = {
        ...source,
        start: [source.start[0] + by[0], source.start[1] + by[1]],
        end: [source.end[0] + by[0], source.end[1] + by[1]],
      };
    apply = (l) => updateStair(l, id, { by });
  } else if (drag.kind === 'opening') {
    const { wallId, id, origin } = drag;
    const wall = level.walls.find((w) => w.id === wallId)!;
    const source = wall.openings!.find((o) => o.id === id)!;
    const length = wallLength(wall);
    const along =
      ((at[0] - origin[0]) * (wall.end[0] - wall.start[0]) +
        (at[1] - origin[1]) * (wall.end[1] - wall.start[1])) /
      length;
    const offset = snap(drag.offset + along);
    opening = { wall, offset, width: source.width };
    apply = (l) => moveOpening(l, wallId, id, offset);
  } else if (drag.kind === 'wall') {
    const { id, origin, normal } = drag;
    const raw = (at[0] - origin[0]) * normal[0] + (at[1] - origin[1]) * normal[1];
    const delta = snap(raw);
    const shift = (p: Point2): Point2 => [p[0] + normal[0] * delta, p[1] + normal[1] * delta];
    walls = level.walls
      .filter((w) => w.id === id)
      .map((w) => ({ ...w, start: shift(w.start), end: shift(w.end) }));
    apply = (l) => moveWall(l, id, delta);
  } else {
    const { from } = drag;
    const touching = (w: Wall) =>
      [w.start, w.end].some((p) => p[0] === from[0] && p[1] === from[1]);
    const to = snapDraftPoint(
      level.walls.filter((w) => !touching(w)),
      at,
      { angle: false, grid, tolerance },
    ).point;
    const follow = (p: Point2) => (p[0] === from[0] && p[1] === from[1] ? to : p);
    walls = level.walls
      .filter(touching)
      .map((w) => ({ ...w, start: follow(w.start), end: follow(w.end) }));
    apply = (l) => moveCorner(l, from, to);
  }
  try {
    const next = apply(level);
    const upper = stair && levelAbove(app.current, level);
    if (stair && upper) checkStairwell(upper, stair, hatchesOver(upper, level));
    const furniture = opening ? none() : blockedFurniture(next);
    preview = { level: next, apply, walls, opening, stair, furniture };
  } catch (error) {
    const message = userMessage(error, 'Déplacement impossible.');
    preview = { walls, opening, stair, error: message, furniture: none() };
  }
  const svg = document.querySelector<SVGSVGElement>('#plan-selection');
  if (svg) {
    showDrag(svg, dragSvg());
    svg.dataset.dragState = preview.level ? 'valid' : 'invalid';
    svg.dataset.previewLatencyMs = (performance.now() - event.timeStamp).toFixed(1);
  }
}

/**
 * Keeps the preview, and the picture under it, on screen until the rebuilt plan has drawn:
 * saving the edit reloads the whole scene. Call before `endDrag`; `redraw` replaces the
 * preview with the overlay of the new plan, and the returned function does it at once.
 */
export function holdDragPreview(redraw: () => void): () => void {
  if (!preview?.apply) return () => {};
  held = dragSvg();
  return app.viewer.holdImage(() => {
    held = undefined;
    redraw();
  });
}

/** Ends the drag: the edit of the last preview, if it was valid, is the one to save. */
export function endDrag(): Pick<Preview, 'apply' | 'error'> | undefined {
  if (!drag) return;
  const result = preview;
  drag = undefined;
  preview = undefined;
  releaseCamera?.();
  releaseCamera = undefined;
  return result;
}

const none = () => ({ names: [], outlines: [] });

/** Furniture of every arrangement that a moved wall now crosses: listed, never moved. */
function blockedFurniture(next: Level): Preview['furniture'] {
  const project = app.current;
  const level = app.viewer.level;
  const changed = next.walls.filter((w) => !level.walls.includes(w));
  if (!changed.length) return none();
  const probe = { ...next, walls: changed };
  const book = app.layoutSession.book(project.id);
  const names: string[] = [];
  const outlines: Point2[][] = [];
  for (const variant of book.variants) {
    const items =
      variant.id === book.activeId ? committedFurniture() : (variant.levels[level.id] ?? []);
    for (const item of items) {
      if (!getBuildingPlacementIssues(item, probe).some((issue) => issue.code === 'wall')) continue;
      names.push(book.variants.length > 1 ? `${variant.name} · ${item.name}` : item.name);
      if (variant.id === book.activeId) outlines.push(footprint(item));
    }
  }
  return { names, outlines };
}

function dragSvg() {
  if (!preview) return '';
  const project = app.viewer.projector();
  const points = (polygon: Point2[]) =>
    polygon
      .map((p) => {
        const q = project(p, 0);
        return `${q.x.toFixed(1)},${q.y.toFixed(1)}`;
      })
      .join(' ');
  const valid = !!preview.level;
  let html = '';
  if (preview.level) {
    const before = new Map(app.viewer.level.rooms.map((r) => [r.id, r.polygon]));
    for (const room of preview.level.rooms) {
      if (before.get(room.id) === room.polygon) continue;
      html += `<polygon class="plan-drag-room" points="${points(room.polygon)}"/>`;
      const q = project(room.label, 0);
      html += `<text class="plan-drag-area" data-room="${escapeHtml(room.id)}" x="${q.x.toFixed(1)}" y="${q.y.toFixed(1)}">${escapeHtml(room.name)} · ${area(polygonArea(room.polygon))}</text>`;
    }
  }
  for (const outline of preview.furniture.outlines)
    html += `<polygon class="plan-drag-furniture" points="${points(outline)}"/>`;
  if (preview.stair)
    html += `<polygon class="plan-drag-wall plan-drag-stair${valid ? '' : ' invalid'}" points="${points(stairFootprint(preview.stair))}"/>`;
  for (const wall of preview.walls) {
    const length = wallLength(wall);
    if (!(length > 0)) continue;
    const half = wall.thickness / 2;
    const outline = [
      alongWall(wall, 0, -half),
      alongWall(wall, length, -half),
      alongWall(wall, length, half),
      alongWall(wall, 0, half),
    ];
    html += `<polygon class="plan-drag-wall${valid ? '' : ' invalid'}" points="${points(outline)}"/>`;
  }
  if (preview.opening) {
    const { wall, offset, width } = preview.opening;
    const half = wall.thickness / 2 + 0.03;
    const outline = [
      alongWall(wall, offset, -half),
      alongWall(wall, offset + width, -half),
      alongWall(wall, offset + width, half),
      alongWall(wall, offset, half),
    ];
    html += `<polygon class="plan-drag-wall${valid ? '' : ' invalid'}" points="${points(outline)}"/>`;
    const q = project(alongWall(wall, offset + width / 2, half + 0.25), 0);
    const rest = wallLength(wall) - offset - width;
    html += `<text id="plan-drag-distances" class="plan-drag-area" x="${q.x.toFixed(1)}" y="${q.y.toFixed(1)}">${centimetresLabel(offset)} · ${centimetresLabel(rest)}</text>`;
  }
  const message =
    preview.error ??
    (preview.furniture.names.length
      ? `Meubles gênés : ${preview.furniture.names.join(', ')}`
      : undefined);
  if (message && pointer) {
    const q = project(pointer, 0);
    html += `<text id="plan-drag-message" class="plan-drag-message${valid ? ' warning' : ''}" x="${(q.x + 14).toFixed(1)}" y="${(q.y - 14).toFixed(1)}">${escapeHtml(message)}</text>`;
  }
  return html;
}

export function showDrag(svg: SVGSVGElement, markup: string) {
  svg.innerHTML = markup;
  svg.removeAttribute('hidden');
  const message = svg.querySelector<SVGTextElement>('#plan-drag-message');
  if (!message) return;
  const box = message.getBBox();
  const dx = Math.max(8 - box.x, Math.min(0, svg.clientWidth - 8 - box.x - box.width));
  const dy = Math.max(8 - box.y, Math.min(0, svg.clientHeight - 8 - box.y - box.height));
  if (dx || dy) message.setAttribute('transform', `translate(${dx} ${dy})`);
}

/** What the overlay shows instead of the selection: the drag, or the one just released. */
export function renderDrag() {
  if (held !== undefined && !preview) return held;
  return drag ? dragSvg() : undefined;
}
