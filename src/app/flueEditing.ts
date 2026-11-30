import { userMessage } from '../errorMessage';
import {
  FLUE_FIELDS,
  flueSquare,
  flueWidthOn,
  fluesThrough,
  placeFlue,
  removeFlue,
  updateFlue,
  type FlueField,
} from '../model/flue';
import { pointInOrOnPolygon } from '../model/geometry';
import type { HouseProject, Point2 } from '../model/types';
import type { PlanPointerKind } from '../scene/viewer';
import { el } from './dom';
import { editableProject, planEditBarOpen, planNotice, setPlanTool } from './planEditBar';
import { applyPlanEdit } from './planHistory';
import { app } from './state';

/** Metres shown in centimetres, to the field's 0.1 cm step without float noise. */
const cm = (metres: number) => String(Math.round(metres * 1000) / 10);

let active = false;
let selected: string | undefined;
let pressed: Point2 | undefined;
let panelId: string | undefined;

export const flueToolActive = () => active;
export function setFlueTool(enabled: boolean) {
  active = enabled;
  if (!enabled) selected = undefined;
}

function currentProject() {
  return active && planEditBarOpen() && !app.viewer.measureMode ? editableProject() : undefined;
}

function edit(change: (project: HouseProject) => HouseProject) {
  const project = currentProject();
  if (!project) return;
  try {
    applyPlanEdit(project, change(project));
  } catch (error) {
    planNotice(userMessage(error, 'Modification du conduit impossible.'), 'error');
  }
  syncFlueEditing();
}

export function fluePointer(type: PlanPointerKind, at: Point2, event: PointerEvent) {
  const project = currentProject();
  if (!project) return false;
  if (type === 'tap') return true;
  if (type === 'down') pressed = event.button === 0 ? [event.clientX, event.clientY] : undefined;
  if (type !== 'up') return false;
  const origin = pressed;
  pressed = undefined;
  if (
    !origin ||
    event.button !== 0 ||
    Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) > 5
  )
    return false;
  const level = app.viewer.level;
  const hit = fluesThrough(project, level).find((flue) =>
    pointInOrOnPolygon(at, flueSquare(flue.position, flueWidthOn(flue, level))),
  );
  if (hit) {
    selected = hit.id;
    syncFlueEditing();
  } else {
    const id = crypto.randomUUID();
    selected = id;
    edit((current) =>
      placeFlue(
        current,
        level.id,
        at.map((value) => Math.round(value * 1000) / 1000) as Point2,
        id,
      ),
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
  if (event.key === 'Delete' && selected) {
    edit((project) => removeFlue(project, selected!));
    return true;
  }
  return false;
}

export function syncFlueEditing() {
  const project = currentProject();
  const panel = el('#flue-inspector');
  const flue =
    project && fluesThrough(project, app.viewer.level).find((item) => item.id === selected);
  panel.hidden = !flue;
  if (flue?.id !== panelId) {
    panelId = flue?.id;
    panel.innerHTML = flue
      ? `<div class="plan-inspector-form"><h2>Conduit</h2>${Object.entries(FLUE_FIELDS)
          .map(
            ([field, { label, min, max }]) =>
              `<label>${label}<span class="plan-inspector-unit"><input type="number" name="${field}" min="${min * 100}" max="${max * 100}" step="0.1" value="${cm(flue[field as FlueField])}"> cm</span></label>`,
          )
          .join('')}<button type="button" class="text-button">Supprimer le conduit</button></div>`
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
        edit((current) => removeFlue(current, flue.id));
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
      const outline = active && flue.id === selected ? 'plan-selection-outline' : 'plan-handle';
      if (flue.levelId === level.id) {
        const centre = projectPoint(flue.position, 0);
        const edge = projectPoint([flue.position[0] + flue.diameter / 2, flue.position[1]], 0);
        const radius = Math.max(4, Math.hypot(centre.x - edge.x, centre.y - edge.y));
        return `<circle class="${outline}" cx="${centre.x}" cy="${centre.y}" r="${radius}"/>`;
      }
      const points = flueSquare(flue.position, flue.casing)
        .map((point) => {
          const { x, y } = projectPoint(point, 0);
          return `${x},${y}`;
        })
        .join(' ');
      return `<polygon class="${outline}" points="${points}"/>`;
    })
    .join('');
}
