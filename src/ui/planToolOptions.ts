/**
 * « Modifier le plan » keeps one rule: a tool's choices live in a second row under the bar
 * (`#plan-tool-options`), the side panel only shows the selected object. The row keeps its
 * text labels when the first row turns to icons (`ui/editBarFit.ts`), and wraps if it must.
 */
import { OPENING_CATALOGUE, OPENING_TYPES, type OpeningType } from '../model/openingCatalogue';
import type { StairTool } from '../model/stairEdit';
import type { PlanTool } from './planHint';

/** What a click on a roof slope places under « Toit ». */
export type RoofPlace = 'window' | 'dormer';

export interface ToolOptionsState {
  tool: PlanTool;
  openingType: OpeningType | undefined;
  stairShape: StairTool;
  roofPlace: RoofPlace;
  /** The roof choices wait for a roof: until then a click on the plan places nothing. */
  roofExists: boolean;
}

const STAIR_SHAPES: [StairTool, string][] = [
  ['straight', 'Droit'],
  ['quarter', 'Quart tournant'],
  ['hatch', 'Trémie seule'],
];
const ROOF_PLACES: [RoofPlace, string][] = [
  ['window', 'Fenêtre de toit'],
  ['dormer', 'Lucarne'],
];

const choices = (label: string, buttons: string) =>
  `<span class="plan-wall-types inline-flex max-w-full flex-wrap gap-0.5" role="group" aria-label="${label}">${buttons}</span>`;

/**
 * Dressing of the plan/exterior edit bars, shared with `appTemplate.ts`; the bars' buttons
 * keep their scene.css rules because the compact mode must keep overriding them.
 */
export const planEditBarClass =
  'plan-edit-bar pointer-events-auto flex max-w-full flex-none items-center gap-[3px] overflow-x-auto rounded-[var(--radius-md)] border border-[var(--line)] bg-[rgb(255,255,255,0.95)] p-1 shadow-[var(--shadow-sm)] backdrop-blur-[10px] [scrollbar-width:thin]';

/** An options group of the second row: it wraps instead of scrolling, without the bar's border. */
const toolOptionsGroupClass =
  'plan-edit-options inline-flex grow basis-auto min-w-0 max-w-full flex-wrap items-center gap-[3px]';

/** The row as wide as the bar, wrapping rather than scrolling (`ui/editBarFit.ts`). */
const toolOptionsRowClass =
  'plan-edit-bar plan-tool-options pointer-events-auto flex max-w-full flex-none items-center gap-[3px] overflow-x-visible rounded-[var(--radius-md)] border border-[var(--line)] bg-[rgb(255,255,255,0.95)] p-1 shadow-[var(--shadow-sm)] backdrop-blur-[10px] self-stretch flex-wrap [scrollbar-width:thin]';

/** The option fields' dressing, migrated from scene.css. */
const toolOptionsLabelClass =
  'inline-flex items-center gap-[5px] whitespace-nowrap text-[13px] text-[var(--ink)]';
const toolOptionsLeadClass =
  'plan-edit-lead whitespace-nowrap pl-1.5 pr-1 text-[13px] text-[var(--muted-foreground)]';
const toolOptionsUnitClass = 'plan-edit-unit inline-flex items-center gap-1';

/** The second row's markup, one group per tool that has something to choose. */
export function toolOptionsHtml(): string {
  const openings = OPENING_TYPES.map(
    (type) =>
      `<button type="button" data-opening-type="${type}" data-family="${OPENING_CATALOGUE[type].family}" aria-pressed="false">${OPENING_CATALOGUE[type].label}</button>`,
  ).join('');
  const walls = choices(
    'Type de mur',
    `<button type="button" id="wall-exterior" data-thickness="20" aria-pressed="true">Mur extérieur 20 cm</button><button type="button" id="wall-partition" data-thickness="10" aria-pressed="false">Cloison 10 cm</button><button type="button" id="wall-boundary" aria-pressed="false" title="Sépare deux pièces sans mur, comme une cuisine ouverte">Séparation</button>`,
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
    `<div id="plan-tool-options" class="${toolOptionsRowClass}" role="toolbar" aria-label="Options de l’outil" hidden>` +
    `<span id="wall-options" class="${toolOptionsGroupClass}" hidden>${walls}<label class="${toolOptionsLabelClass}">Épaisseur <span class="${toolOptionsUnitClass}"><input id="wall-thickness" class="input" type="number" min="1" max="100" step="1" value="20"><span>cm</span></span></label><button type="button" id="wall-grid" aria-pressed="true" title="Aimanter les angles à une grille de 5 cm">Grille 5 cm</button></span>` +
    `<span id="opening-options" class="${toolOptionsGroupClass}" hidden>${choices('Type d’ouverture', openings)}</span>` +
    `<span id="stair-options" class="${toolOptionsGroupClass}" hidden><span class="${toolOptionsLeadClass}">Forme :</span>${choices('Forme de l’escalier', stairs)}</span>` +
    `<span id="roof-options" class="${toolOptionsGroupClass}" hidden><span class="${toolOptionsLeadClass}">Un clic sur un pan place :</span>${choices('Un clic sur un pan place', roofs)}</span>` +
    `</div>`
  );
}

const GROUPS = ['wall-options', 'opening-options', 'stair-options', 'roof-options'];

/**
 * Height of the tallest group as the row would show it, in pixels: each is shown alone and
 * measured, then the row is put back, all before the next paint. A narrow window wraps a
 * group onto two lines; the plan reserve keeps room for that.
 */
export function tallestToolOptions(root: ParentNode): number {
  const row = root.querySelector<HTMLElement>('#plan-tool-options')!;
  const groups = GROUPS.map((id) => root.querySelector<HTMLElement>(`#${id}`)!);
  const was = { row: row.hidden, groups: groups.map((group) => group.hidden) };
  const openings = [...root.querySelectorAll<HTMLElement>('[data-opening-type]')];
  const openingsWere = openings.map((button) => button.hidden);
  row.hidden = false;
  let tallest = 0;
  for (const shown of groups) {
    for (const group of groups) group.hidden = group !== shown;
    // Porte shows the most types: measure the opening group with all of them.
    if (shown.id === 'opening-options')
      for (const button of openings) button.hidden = button.dataset.family !== 'door';
    tallest = Math.max(tallest, row.getBoundingClientRect().height);
  }
  row.hidden = was.row;
  groups.forEach((group, i) => (group.hidden = was.groups[i]));
  openings.forEach((button, i) => (button.hidden = openingsWere[i]));
  return tallest;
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
