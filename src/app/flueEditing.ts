import { userMessage } from '../errorMessage';
import {
  FLUE_FIELDS,
  flueSquare,
  flueWidthOn,
  fluesThrough,
  moveFlue,
  placeFlue,
  removeFlue,
  updateFlue,
  type FlueField,
} from '../model/flue';
import { pointInOrOnPolygon } from '../model/geometry';
import { GRID_STEPS_PER_METRE } from '../model/wallDraft';
import type { HouseProject, Point2 } from '../model/types';
import type { PlanPointerKind } from '../scene/viewer';
import { setHidden } from '../ui/domWrites';
import { el } from './dom';
import {
  editableProject,
  planEditBarOpen,
  planNotice,
  setPlanCursor,
  setPlanTool,
} from './planEditBar';
import { applyPlanEdit } from './planHistory';
import { app } from './state';
import { wallGridOn } from './wallDrawing';

/** Metres shown in centimetres, to the field's 0.1 cm step without float noise. */
const cm = (metres: number) => String(Math.round(metres * 1000) / 10);

let active = false;
let selected: string | undefined;
let pressed: { x: number; y: number; draggingId?: string } | undefined;
let dragPos: Point2 | undefined;
let panelId: string | undefined;

export const flueToolActive = () => active;
export function setFlueTool(enabled: boolean) {
  active = enabled;
  if (!enabled) {
    selected = undefined;
    pressed = undefined;
    dragPos = undefined;
  }
}

/** Picks a flue visible on the displayed level, usable from Sélection as well as Conduit. */
export function pickFlueAt(at: Point2) {
  const project = editableProject();
  if (!project) return undefined;
  const level = app.viewer.level;
  return fluesThrough(project, level).find((flue) =>
    pointInOrOnPolygon(at, flueSquare(flue.position, flueWidthOn(flue, level))),
  );
}

/** Opens the Conduit tool directly on a flue picked from Sélection. */
export function selectFlueFromPlan(id: string) {
  setPlanTool('flue');
  selected = id;
  syncFlueEditing();
}

function currentProject() {
  return active && planEditBarOpen() && !app.viewer.measureMode ? editableProject() : undefined;
}

function snapFlue(at: Point2, shiftKey: boolean): Point2 {
  if (wallGridOn() && !shiftKey) {
    const step = 1 / GRID_STEPS_PER_METRE;
    return [Math.round(at[0] / step) * step, Math.round(at[1] / step) * step];
  }
  return [Math.round(at[0] * 1000) / 1000, Math.round(at[1] * 1000) / 1000];
}

function edit(change: (project: HouseProject) => HouseProject, success?: string) {
  const project = currentProject();
  if (!project) return;
  const errorBox = el('#flue-inspector').querySelector('[role=alert]');
  if (errorBox) errorBox.textContent = '';
  try {
    applyPlanEdit(project, change(project));
    if (success) planNotice(success);
  } catch (error) {
    const message = userMessage(error, 'Modification du conduit impossible.');
    if (errorBox) errorBox.textContent = message;
    planNotice(message, 'error');
  }
  syncFlueEditing();
}

export function fluePointer(type: PlanPointerKind, at: Point2, event: PointerEvent) {
  const project = currentProject();
  if (!project) return false;
  if (type === 'tap') return true;
  const level = app.viewer.level;
  if (type === 'move') {
    if (pressed?.draggingId) {
      dragPos = snapFlue(at, event.shiftKey);
      setPlanCursor('move');
      renderFlueEditing();
      return true;
    }
    const over = fluesThrough(project, level).some((flue) =>
      pointInOrOnPolygon(at, flueSquare(flue.position, flueWidthOn(flue, level))),
    );
    setPlanCursor(over ? 'move' : 'crosshair');
    return false;
  }
  if (type === 'down') {
    if (event.button !== 0) return false;
    const hit = fluesThrough(project, level).find((flue) =>
      pointInOrOnPolygon(at, flueSquare(flue.position, flueWidthOn(flue, level))),
    );
    pressed = {
      x: event.clientX,
      y: event.clientY,
      draggingId: hit && hit.id === selected ? hit.id : undefined,
    };
    return Boolean(pressed.draggingId);
  }
  if (type !== 'up') return false;
  const origin = pressed;
  const moved = dragPos;
  pressed = undefined;
  dragPos = undefined;
  if (!origin || event.button !== 0) return false;
  if (origin.draggingId && moved) {
    edit((current) => moveFlue(current, origin.draggingId!, moved), 'Conduit déplacé.');
    return true;
  }
  if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) return false;
  const hit = fluesThrough(project, level).find((flue) =>
    pointInOrOnPolygon(at, flueSquare(flue.position, flueWidthOn(flue, level))),
  );
  if (hit) {
    selected = hit.id;
    syncFlueEditing();
  } else {
    const id = crypto.randomUUID();
    selected = id;
    edit(
      (current) => placeFlue(current, level.id, snapFlue(at, event.shiftKey), id),
      'Conduit placé. Glissez-le pour le déplacer.',
    );
  }
  return true;
}

export function flueKey(event: KeyboardEvent): boolean {
  if (!currentProject()) return false;
  if (event.key === 'Escape') {
    setPlanTool('select');
    return true;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && selected) {
    edit((project) => removeFlue(project, selected!), 'Conduit supprimé.');
    return true;
  }
  return false;
}

export function syncFlueEditing() {
  const project = currentProject();
  const panel = el('#flue-inspector');
  const flue =
    project && fluesThrough(project, app.viewer.level).find((item) => item.id === selected);
  setHidden(panel, !flue);
  if (flue?.id !== panelId) {
    panelId = flue?.id;
    panel.innerHTML = flue
      ? `<div class="plan-inspector-form"><h2>Conduit</h2><p class="plan-inspector-value">Glissez le conduit sur le plan pour le déplacer.</p>${Object.entries(
          FLUE_FIELDS,
        )
          .map(
            ([field, { label, min, max }]) =>
              `<label>${label}<span class="plan-inspector-unit"><input class="input" type="number" name="${field}" min="${min * 100}" max="${max * 100}" step="0.1" value="${cm(flue[field as FlueField])}"><span>cm</span></span></label>`,
          )
          .join(
            '',
          )}<p role="alert" class="plan-inspector-error"></p><button type="button" class="btn text-button plan-inspector-danger" data-variant="destructive-ghost" data-size="sm">Supprimer le conduit (Suppr)</button></div>`
      : '';
    if (flue) {
      for (const input of panel.querySelectorAll('input'))
        input.onchange = () => {
          const field = input.name as FlueField;
          edit((current) => updateFlue(current, flue.id, field, input.valueAsNumber / 100));
          const saved = currentProject()?.flues?.find((item) => item.id === flue.id);
          if (saved && input.isConnected) input.value = cm(saved[field]);
        };
      panel.querySelector('button')!.onclick = () =>
        edit((current) => removeFlue(current, flue.id), 'Conduit supprimé.');
    }
  }
  if (flue)
    for (const input of panel.querySelectorAll('input'))
      if (input !== document.activeElement) input.value = cm(flue[input.name as FlueField]);
  renderFlueEditing();
}

export function renderFlueEditing() {
  const svg = el('#flue-draft');
  const level = app.viewer.level;
  const flues = app.viewer.mode === 'plan' ? fluesThrough(app.current, level) : [];
  svg.toggleAttribute('hidden', !flues.length);
  if (!flues.length) return;
  const projectPoint = app.viewer.projector();
  svg.innerHTML = flues
    .map((flue) => {
      const pos = pressed?.draggingId === flue.id && dragPos ? dragPos : flue.position;
      const outline = active && flue.id === selected ? 'plan-selection-outline' : 'plan-handle';
      if (flue.levelId === level.id) {
        const centre = projectPoint(pos, 0);
        const edge = projectPoint([pos[0] + flue.diameter / 2, pos[1]], 0);
        const radius = Math.max(4, Math.hypot(centre.x - edge.x, centre.y - edge.y));
        return `<circle class="${outline}" cx="${centre.x}" cy="${centre.y}" r="${radius}"/>`;
      }
      const points = flueSquare(pos, flue.casing)
        .map((point) => {
          const { x, y } = projectPoint(point, 0);
          return `${x},${y}`;
        })
        .join(' ');
      return `<polygon class="${outline}" points="${points}"/>`;
    })
    .join('');
}
