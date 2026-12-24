import {
  DEFAULT_STACK_COLOR,
  FLUE_FIELDS,
  flueSquare,
  flueWidthOn,
  fluesThrough,
  moveFlue,
  placeFlue,
  removeFlue,
  setStackColor,
  updateFlue,
  type FlueField,
} from '../model/flue';
import { pointInOrOnPolygon } from '../model/geometry';
import type { HouseProject, Level, Point2 } from '../model/types';
import { setHidden } from '../ui/domWrites';
import { optionalColor, syncOptionalColor } from '../ui/inspectorFields';
import { el } from './dom';
import { editableProject } from './planEditBar';
import { PointTool } from './pointTool';
import { app } from './state';

/** Metres shown in centimetres, to the field's 0.1 cm step without float noise. */
const cm = (metres: number) => String(Math.round(metres * 1000) / 10);

let panelId: string | undefined;

const flueAt = (project: HouseProject, level: Level, at: Point2) =>
  fluesThrough(project, level).find((flue) =>
    pointInOrOnPolygon(at, flueSquare(flue.position, flueWidthOn(flue, level))),
  );

export const flueTool = new PointTool({
  tool: 'flue',
  panel: '#flue-inspector',
  hit: flueAt,
  place: placeFlue,
  move: moveFlue,
  remove: removeFlue,
  notices: {
    placed: 'Conduit placé. Glissez-le pour le déplacer.',
    moved: 'Conduit déplacé.',
    removed: 'Conduit supprimé.',
    failed: 'Modification du conduit impossible.',
  },
  sync: syncFlueEditing,
  render: renderFlueEditing,
});

/** Picks a flue visible on the displayed level, usable from Sélection as well as Conduit. */
export function pickFlueAt(at: Point2) {
  const project = editableProject();
  return project && flueAt(project, app.viewer.level, at);
}

export function syncFlueEditing() {
  const project = flueTool.project();
  const panel = el('#flue-inspector');
  const flue =
    project &&
    fluesThrough(project, app.viewer.level).find((item) => item.id === flueTool.selected);
  setHidden(panel, !flue);
  if (flue?.id !== panelId) {
    panelId = flue?.id;
    panel.innerHTML = flue
      ? `<div class="plan-inspector-form"><h2>Conduit</h2><div class="plan-inspector-card"><p class="plan-inspector-value">Glissez le conduit sur le plan pour le déplacer.</p>${Object.entries(
          FLUE_FIELDS,
        )
          .map(
            ([field, { label, min, max }]) =>
              `<label>${label}<span class="plan-inspector-unit"><input class="input" type="number" name="${field}" min="${min * 100}" max="${max * 100}" step="0.1" value="${cm(flue[field as FlueField])}"><span>cm</span></span></label>`,
          )
          .join('')}${optionalColor(
          'stackColor',
          'Souche d’une autre couleur',
          flue.stackColor,
          DEFAULT_STACK_COLOR,
        )}</div><p role="alert" class="plan-inspector-error"></p><button type="button" class="btn text-button plan-inspector-danger" data-variant="destructive-ghost" data-size="sm">Supprimer le conduit (Suppr)</button></div>`
      : '';
    if (flue) {
      for (const input of panel.querySelectorAll<HTMLInputElement>('input[type=number]'))
        input.onchange = () => {
          const field = input.name as FlueField;
          flueTool.edit((current) =>
            updateFlue(current, flue.id, field, input.valueAsNumber / 100),
          );
          const saved = flueTool.project()?.flues?.find((item) => item.id === flue.id);
          if (saved && input.isConnected) input.value = cm(saved[field]);
        };
      const own = panel.querySelector<HTMLInputElement>('[name="stackColor:own"]')!;
      const color = panel.querySelector<HTMLInputElement>('[name="stackColor"]')!;
      own.onchange = color.onchange = () =>
        flueTool.edit((current) =>
          setStackColor(current, flue.id, own.checked ? color.value : undefined),
        );
      panel.querySelector('button')!.onclick = () => flueTool.remove(flue.id);
    }
  }
  if (flue) {
    for (const input of panel.querySelectorAll<HTMLInputElement>('input[type=number]'))
      if (input !== document.activeElement) input.value = cm(flue[input.name as FlueField]);
    syncOptionalColor(panel, 'stackColor', flue.stackColor, DEFAULT_STACK_COLOR);
  }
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
      const pos = flueTool.drawnAt(flue);
      const outline =
        flueTool.active && flue.id === flueTool.selected ? 'plan-selection-outline' : 'plan-handle';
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
