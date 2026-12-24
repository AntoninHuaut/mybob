import { LIGHT_RADIUS, lightAt, moveLight, removeLight } from '../model/light';
import type { Point2 } from '../model/types';
import { setHidden } from '../ui/domWrites';
import { CEILING_LIGHT } from '../furniture/catalogueEntries';
import { el } from './dom';
import { placingEntry } from './furniturePlacing';
import { editableProject, enterPlanEdit, planEditBarOpen } from './planEditBar';
import { PointTool } from './pointTool';
import { app } from './state';

export const lightTool = new PointTool({
  tool: 'light',
  panel: '#light-inspector',
  hit: (_project, level, at) => lightAt(level, at),
  move: moveLight,
  remove: removeLight,
  notices: {
    moved: 'Plafonnier déplacé.',
    removed: 'Plafonnier supprimé.',
    failed: 'Modification du plafonnier impossible.',
  },
  sync: syncLightEditing,
  render: renderLightEditing,
});

/** Picks a light of the displayed level from Sélection. */
export const pickLightAt = (at: Point2) =>
  editableProject() && planEditBarOpen() ? lightAt(app.viewer.level, at) : undefined;

/** From the list, in any view: its settings, in the plan. */
export function editLight(id: string) {
  enterPlanEdit();
  lightTool.select(id);
}

export function syncLightEditing() {
  const panel = el('#light-inspector');
  const light =
    lightTool.project() && app.viewer.level.lights.find(({ id }) => id === lightTool.selected);
  setHidden(panel, !light);
  if (light && !panel.innerHTML) {
    panel.innerHTML =
      '<div class="plan-inspector-form"><h2>Plafonnier</h2><div class="plan-inspector-card"><p class="plan-inspector-value">Glissez-le sur le plan pour le déplacer.</p></div><p role="alert" class="plan-inspector-error"></p><button type="button" class="btn text-button plan-inspector-danger" data-variant="destructive-ghost" data-size="sm">Supprimer le plafonnier (Suppr)</button></div>';
    panel.querySelector('button')!.onclick = () => lightTool.remove(lightTool.selected!);
  }
  renderLightEditing();
}

/** The lights as an electrical plan draws them, a crossed circle, while the plan is edited. */
export function renderLightEditing() {
  const svg = el('#light-draft');
  const hanging = placingEntry() === CEILING_LIGHT;
  const shown =
    app.viewer.mode === 'plan' && (hanging || (planEditBarOpen() && !!editableProject()));
  const lights = shown ? app.viewer.level.lights : [];
  svg.toggleAttribute('hidden', !lights.length);
  if (!lights.length) return;
  const projectPoint = app.viewer.projector();
  svg.innerHTML = lights
    .map((light) => {
      const at = lightTool.drawnAt(light);
      const { x, y } = projectPoint(at, 0);
      const edge = projectPoint([at[0] + LIGHT_RADIUS, at[1]], 0);
      const radius = Math.max(6, Math.hypot(edge.x - x, edge.y - y));
      const arm = radius * Math.SQRT1_2;
      const outline = light.id === lightTool.selected ? 'plan-selection-outline' : 'plan-handle';
      return `<circle class="${outline}" cx="${x}" cy="${y}" r="${radius}"/><path class="plan-light-cross" d="M${x - arm} ${y - arm}L${x + arm} ${y + arm}M${x + arm} ${y - arm}L${x - arm} ${y + arm}"/>`;
    })
    .join('');
}
