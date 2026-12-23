/**
 * « Modifier le plan » and « Modifier l’extérieur » share one rule: a tool's choices live in a
 * second row under the bar (`#plan-tool-options`), the side panel only shows the selected
 * object. The row keeps its text labels when the first row turns to icons (`ui/editBarFit.ts`),
 * hugs its visible choices, and wraps if it must.
 */
import { OPENING_CATALOGUE, OPENING_TYPES, type OpeningType } from '../model/openingCatalogue';
import { VENT_LABELS } from '../model/roofGenerate';
import { BOUNDARY_TYPES, SURFACE_KINDS, type BoundaryType } from '../model/siteEdit';
import type { StairTool } from '../model/stairEdit';
import type { RoofVent, SiteSurfaceKind } from '../model/types';
import { setHidden } from './domWrites';
import type { PlanTool, SiteTool } from './planHint';

/** What a click on a roof slope places under « Toit ». */
export type RoofPlace = 'window' | 'dormer' | RoofVent['kind'];

export interface PlanToolOptionsState {
  bar?: 'plan';
  tool: PlanTool;
  openingType: OpeningType | undefined;
  stairShape: StairTool;
  roofPlace: RoofPlace;
  /** The roof choices wait for a roof: until then a click on the plan places nothing. */
  roofExists: boolean;
}

export interface SiteToolOptionsState {
  bar: 'site';
  tool: SiteTool;
  surfaceKind: SiteSurfaceKind;
  boundaryType: BoundaryType;
}

export type ToolOptionsState = PlanToolOptionsState | SiteToolOptionsState;

export type ActiveToolTarget = { bar: 'plan'; tool: PlanTool } | { bar: 'site'; tool: SiteTool };

const STAIR_SHAPES: [StairTool, string][] = [
  ['straight', 'Droit'],
  ['quarter', 'Quart tournant'],
  ['hatch', 'Trémie seule'],
];
const ROOF_PLACES: [RoofPlace, string][] = [
  ['window', 'Fenêtre de toit'],
  ['dormer', 'Lucarne'],
  ...VENT_LABELS,
];

const choices = (label: string, buttons: string) =>
  `<span class="plan-wall-types inline-flex max-w-full flex-wrap gap-0.5" role="group" aria-label="${label}">${buttons}</span>`;

/**
 * Dressing of the plan/exterior edit bars, shared with `appTemplate.ts`; the bars' buttons
 * keep their scene.css rules because the compact mode must keep overriding them.
 */
export const planEditBarClass =
  'plan-edit-bar pointer-events-auto flex max-w-full flex-none items-center gap-[3px] overflow-x-auto rounded-[var(--radius-md)] border border-[var(--line)] bg-[rgb(255,255,255,0.95)] p-1 shadow-[var(--shadow-sm)] backdrop-blur-[10px] [scrollbar-width:thin]';

/** An options group of the second row: hugs its options and wraps when needed. */
const toolOptionsGroupClass =
  'plan-edit-options inline-flex min-w-0 max-w-full flex-wrap items-center gap-[3px]';

/** The row hugs its visible options, wraps if needed (`ui/editBarFit.ts`), and centers under the active tool. */
const toolOptionsRowClass =
  'plan-edit-bar plan-tool-options pointer-events-auto flex w-fit max-w-full flex-none items-center gap-[3px] overflow-x-visible rounded-[var(--radius-md)] border border-[var(--line)] bg-[rgb(255,255,255,0.95)] p-1 shadow-[var(--shadow-sm)] backdrop-blur-[10px] flex-wrap [scrollbar-width:thin]';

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
  const surfaces = Object.entries(SURFACE_KINDS)
    .map(
      ([kind, label]) =>
        `<button type="button" data-surface="${kind}" aria-pressed="false">${label}</button>`,
    )
    .join('');
  const boundaries = Object.entries(BOUNDARY_TYPES)
    .map(
      ([type, { label }]) =>
        `<button type="button" data-boundary="${type}" aria-pressed="false">${label}</button>`,
    )
    .join('');
  return (
    `<div id="plan-tool-options" class="${toolOptionsRowClass}" role="toolbar" aria-label="Options de l’outil" hidden>` +
    `<span id="wall-options" class="${toolOptionsGroupClass}" hidden>${walls}<label class="${toolOptionsLabelClass}">Épaisseur <span class="${toolOptionsUnitClass}"><input id="wall-thickness" class="input" type="number" min="1" max="100" step="1" value="20"><span>cm</span></span></label><button type="button" id="wall-grid" aria-pressed="true" title="Aimanter les angles à une grille de 5 cm">Grille 5 cm</button></span>` +
    `<span id="opening-options" class="${toolOptionsGroupClass}" hidden>${choices('Type d’ouverture', openings)}</span>` +
    `<span id="stair-options" class="${toolOptionsGroupClass}" hidden><span class="${toolOptionsLeadClass}">Forme :</span>${choices('Forme de l’escalier', stairs)}</span>` +
    `<span id="roof-options" class="${toolOptionsGroupClass}" hidden><span class="${toolOptionsLeadClass}">Un clic sur un pan place :</span>${choices('Un clic sur un pan place', roofs)}</span>` +
    `<span id="trace-options" class="${toolOptionsGroupClass}" hidden><input id="trace-file" type="file" accept="image/*" aria-label="Image du plan à tracer" hidden><button type="button" id="trace-choose">Choisir une image…</button><button type="button" id="trace-scale" aria-pressed="false" title="Deux clics sur une cote connue, puis sa longueur">Mettre à l’échelle</button><form id="trace-length" class="inline-flex items-center gap-1" novalidate hidden><label class="${toolOptionsLabelClass}">Longueur réelle <span class="${toolOptionsUnitClass}"><input class="input" type="number" min="1" step="1"><span>cm</span></span></label><button type="submit">Valider</button></form><button type="button" id="trace-show" aria-pressed="true">Afficher</button><label id="trace-opacity-field" class="${toolOptionsLabelClass}">Opacité <input id="trace-opacity" type="range" min="10" max="100" step="5" value="60"></label><button type="button" id="trace-remove">Retirer</button></span>` +
    `<span id="surface-options" class="${toolOptionsGroupClass}" hidden>${choices('Type de surface', surfaces)}</span>` +
    `<span id="boundary-options" class="${toolOptionsGroupClass}" hidden>${choices('Type de limite', boundaries)}</span>` +
    `</div>`
  );
}

const GROUPS = [
  'wall-options',
  'opening-options',
  'stair-options',
  'roof-options',
  'trace-options',
  'surface-options',
  'boundary-options',
];

/**
 * Height of the tallest group as the row would show it, in pixels: each is shown alone and
 * measured, then the row is put back, all before the next paint. A narrow window wraps a
 * group onto two lines; the plan reserve keeps room for that.
 */
export function tallestToolOptions(root: ParentNode): number {
  const row = root.querySelector<HTMLElement>('#plan-tool-options')!;
  const groups = GROUPS.map((id) => root.querySelector<HTMLElement>(`#${id}`)!);
  const was = {
    row: Boolean(row.hidden),
    marginRight: row.style.marginRight,
    groups: groups.map((group) => Boolean(group.hidden)),
  };
  const openings = [...root.querySelectorAll<HTMLElement>('[data-opening-type]')];
  const openingsWere = openings.map((button) => Boolean(button.hidden));
  row.style.marginRight = '';
  setHidden(row, false);
  let tallest = 0;
  for (const shown of groups) {
    for (const group of groups) setHidden(group, group !== shown);
    // Porte shows the most types: measure the opening group with all of them.
    if (shown.id === 'opening-options')
      for (const button of openings) setHidden(button, button.dataset.family !== 'door');
    tallest = Math.max(tallest, row.getBoundingClientRect().height);
  }
  setHidden(row, was.row);
  row.style.marginRight = was.marginRight;
  groups.forEach((group, i) => setHidden(group, was.groups[i]));
  openings.forEach((button, i) => setHidden(button, openingsWere[i]));
  return tallest;
}

const PLAN_TOOL_BUTTONS: Partial<Record<PlanTool, string>> = {
  wall: '#wall-tool',
  door: '#place-door',
  window: '#place-window',
  stair: '#place-stair',
  roof: '#roof-tool',
  trace: '#trace-tool',
};

const SITE_TOOL_BUTTONS: Partial<Record<SiteTool, string>> = {
  surface: '#site-surface',
  boundary: '#site-boundary',
};

/** Centers the tool-options pill horizontally under the active tool button, clamped to the stack and bar edges. */
export function alignToolOptions(root: ParentNode, target: ActiveToolTarget): void {
  const row = root.querySelector<HTMLElement>('#plan-tool-options');
  if (!row) return;
  row.style.marginRight = '';
  const bar = root.querySelector<HTMLElement>(
    target.bar === 'site' ? '#site-edit-bar' : '#plan-edit-bar',
  );
  const stack = root.querySelector<HTMLElement>('.plan-edit-stack');
  const buttonId =
    target.bar === 'site' ? SITE_TOOL_BUTTONS[target.tool] : PLAN_TOOL_BUTTONS[target.tool];
  const button = buttonId ? root.querySelector<HTMLElement>(buttonId) : null;
  if (row.hidden || !bar || bar.hidden || !stack || !button) return;
  const stackRect = stack.getBoundingClientRect();
  const barRect = bar.getBoundingClientRect();
  const btnRect = button.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  if (rowRect.width <= 0 || btnRect.width <= 0 || stackRect.width <= 0) return;
  const btnCenter = (btnRect.left + btnRect.right) / 2;
  const desiredRight = btnCenter + rowRect.width / 2;
  const rawMarginRight = stackRect.right - desiredRight;
  const minLeft =
    rowRect.width <= barRect.width ? Math.max(stackRect.left, barRect.left) : stackRect.left;
  const maxMarginRight = Math.max(0, stackRect.right - minLeft - rowRect.width);
  const marginRight = Math.round(Math.max(0, Math.min(maxMarginRight, rawMarginRight)));
  row.style.marginRight = marginRight > 0 ? `${marginRight}px` : '';
}

const pressed = (button: Element, on: boolean) => button.setAttribute('aria-pressed', String(on));

/** Shows the active tool's group, or hides the row for a tool with nothing to choose. */
export function showToolOptions(root: ParentNode, state: ToolOptionsState) {
  const group = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!;
  const groups: Record<string, boolean> =
    state.bar === 'site'
      ? {
          'wall-options': false,
          'opening-options': false,
          'stair-options': false,
          'roof-options': false,
          'trace-options': false,
          'surface-options': state.tool === 'surface',
          'boundary-options': state.tool === 'boundary',
        }
      : {
          'wall-options': state.tool === 'wall',
          'opening-options': state.tool === 'door' || state.tool === 'window',
          'stair-options': state.tool === 'stair',
          'roof-options': state.tool === 'roof',
          'trace-options': state.tool === 'trace',
          'surface-options': false,
          'boundary-options': false,
        };
  for (const [id, shown] of Object.entries(groups)) setHidden(group(id), !shown);
  const row = group('plan-tool-options');
  const any = Object.values(groups).some(Boolean);
  setHidden(row, !any);
  if (state.bar === 'site') {
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-surface]'))
      pressed(button, button.dataset.surface === state.surfaceKind);
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-boundary]'))
      pressed(button, button.dataset.boundary === state.boundaryType);
    return;
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-opening-type]')) {
    setHidden(button, button.dataset.family !== state.tool);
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
