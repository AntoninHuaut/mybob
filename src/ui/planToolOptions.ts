/**
 * « Modifier le plan » keeps one rule: a tool's choices live in a second row under the bar
 * (`#plan-tool-options`), the side panel only shows the selected object. The row keeps its
 * text labels when the first row turns to icons (`ui/editBarFit.ts`), and wraps if it must.
 */
import { OPENING_CATALOGUE, OPENING_TYPES, type OpeningType } from '../model/openingCatalogue';
import type { StairShape } from '../model/stairEdit';
import type { PlanTool } from './planHint';

/** What a click on a roof slope places under « Toit ». */
export type RoofPlace = 'window' | 'dormer';

export interface ToolOptionsState {
  tool: PlanTool;
  openingType: OpeningType | undefined;
  stairShape: StairShape;
  roofPlace: RoofPlace;
  /** The roof choices wait for a roof: until then a click on the plan places nothing. */
  roofExists: boolean;
}

const STAIR_SHAPES: [StairShape, string][] = [
  ['straight', 'Droit'],
  ['quarter', 'Quart tournant'],
];
const ROOF_PLACES: [RoofPlace, string][] = [
  ['window', 'Fenêtre de toit'],
  ['dormer', 'Lucarne'],
];

const choices = (label: string, buttons: string) =>
  `<span class="plan-wall-types" role="group" aria-label="${label}">${buttons}</span>`;

/** The second row's markup, one group per tool that has something to choose. */
export function toolOptionsHtml(): string {
  const openings = OPENING_TYPES.map(
    (type) =>
      `<button type="button" data-opening-type="${type}" data-family="${OPENING_CATALOGUE[type].family}" aria-pressed="false">${OPENING_CATALOGUE[type].label}</button>`,
  ).join('');
  const walls = choices(
    'Type de mur',
    `<button type="button" id="wall-exterior" data-thickness="20" aria-pressed="true">Mur extérieur 20 cm</button><button type="button" id="wall-partition" data-thickness="10" aria-pressed="false">Cloison 10 cm</button>`,
  );
  const stairs = STAIR_SHAPES.map(
    ([shape, label]) =>
      `<button type="button" data-stair-shape="${shape}" aria-pressed="false">${label}</button>`,
  ).join('');
  const roofs = ROOF_PLACES.map(
    ([place, label]) =>
      `<button type="button" data-roof-place="${place}" aria-pressed="false">${label}</button>`,
  ).join('');
  return (
    `<div id="plan-tool-options" class="plan-edit-bar plan-tool-options" role="toolbar" aria-label="Options de l’outil" hidden>` +
    `<span id="wall-options" class="plan-edit-options" hidden>${walls}<label>Épaisseur <span class="plan-edit-unit"><input id="wall-thickness" type="number" min="1" max="100" step="1" value="20"><span>cm</span></span></label><button type="button" id="wall-grid" aria-pressed="true" title="Aimanter les angles à une grille de 5 cm">Grille 5 cm</button></span>` +
    `<span id="opening-options" class="plan-edit-options" hidden>${choices('Type d’ouverture', openings)}</span>` +
    `<span id="stair-options" class="plan-edit-options" hidden><span class="plan-edit-lead">Forme :</span>${choices('Forme de l’escalier', stairs)}</span>` +
    `<span id="roof-options" class="plan-edit-options" hidden><span class="plan-edit-lead">Un clic sur un pan place :</span>${choices('Un clic sur un pan place', roofs)}</span>` +
    `</div>`
  );
}

const pressed = (button: Element, on: boolean) => button.setAttribute('aria-pressed', String(on));

/** Shows the active tool's group, or hides the row for a tool with nothing to choose. */
export function showToolOptions(root: ParentNode, state: ToolOptionsState) {
  const { tool } = state;
  const group = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!;
  const groups: Record<string, boolean> = {
    'wall-options': tool === 'wall',
    'opening-options': tool === 'door' || tool === 'window',
    'stair-options': tool === 'stair',
    'roof-options': tool === 'roof',
  };
  for (const [id, shown] of Object.entries(groups))
    if (group(id).hidden === shown) group(id).hidden = !shown;
  const row = group('plan-tool-options');
  const any = Object.values(groups).some(Boolean);
  if (row.hidden === any) row.hidden = !any;
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-opening-type]')) {
    button.hidden = button.dataset.family !== tool;
    pressed(button, button.dataset.openingType === state.openingType);
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-stair-shape]'))
    pressed(button, button.dataset.stairShape === state.stairShape);
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-roof-place]')) {
    pressed(button, button.dataset.roofPlace === state.roofPlace);
    button.disabled = !state.roofExists;
    if (state.roofExists) button.removeAttribute('title');
    else button.title = 'Ajoutez d’abord un toit dans le panneau.';
  }
}
