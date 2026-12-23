import type { KitchenConfiguration, KitchenFront } from '../../model';
import { surfaceField, surfaceFromForm } from '../../surfaceField';
import { cm, control, type Unchanged } from '../categoryForm';
import { freeSpan, numberField, removeRunRows, renumberRows } from '../runs/fields';
import { readRunChain } from '../runs/form';
import { cornerDepth } from '../runs/model';
import { ISLAND_LEG, MAX_DRAWERS, MAX_FRONTS, WORKTOP_THICKNESS } from './model';

const CARD =
  'kitchen-slot-card mt-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface-subtle)] p-2.5';
const DEFAULT_SPLASHBACK = 0.1;

const checkbox = (name: string, label: string, checked: boolean) =>
  `<label class="furniture-lock"><input type="checkbox" class="input" name="${name}"${checked ? ' checked' : ''}> ${label}</label>`;
const select = (name: string, label: string, options: [string, string][], value: string) =>
  `<label class="furniture-field">${label}<select name="${name}" class="select">${options.map(([key, text]) => `<option value="${key}"${key === value ? ' selected' : ''}>${text}</option>`).join('')}</select></label>`;

const splashRow = (height: number, i: number, original = false) =>
  `<div data-kitchen-splash-run data-original="${original ? i : ''}">${numberField(`kitchenSplashHeight${i}`, `Hauteur, tronçon ${i + 1}`, cm(height), 0, 300)}</div>`;

/** Splashback and island: the everyday settings. */
export function extrasFields(k?: KitchenConfiguration): string {
  const s = k?.splashback;
  const island = k?.island;
  const heights = s?.heights ?? (k?.runs ?? [{}]).map(() => DEFAULT_SPLASHBACK);
  return `${checkbox('kitchenSplashback', 'Crédence', Boolean(s))}
    <div data-kitchen-splashback><div class="furniture-field-grid" data-kitchen-splash-runs>${heights.map((height, i) => splashRow(height, i, Boolean(s))).join('')}</div>
    <div class="furniture-field-grid two">${numberField('kitchenSplashThickness', 'Épaisseur de la crédence', cm(s?.thickness ?? 0.02), 0.5, 10)}
    <label class="furniture-field furniture-tone-field">Teinte de la crédence<input type="color" name="kitchenSplashColor" value="${s?.color ?? k?.worktopColor ?? '#b58d62'}"></label></div>
    ${surfaceField('kitchenSplashSurface', 'Matière de la crédence', s?.surface)}
    ${checkbox('kitchenSplashHob', 'Plus haute derrière la plaque', Boolean(s?.hob))}
    <div class="furniture-field-grid two" data-kitchen-splash-hob>${numberField('kitchenSplashHobHeight', 'Hauteur derrière la plaque', cm(s?.hob?.height ?? 0.6), 1, 300)}
    ${numberField('kitchenSplashHobWidth', 'Largeur derrière la plaque', cm(s?.hob?.width ?? 0.9), 10, 500)}</div></div>
    ${checkbox('kitchenIsland', 'Îlot', Boolean(island))}
    <p class="furniture-form-note" data-kitchen-island-note>Un îlot tient en un seul tronçon.</p>
    <div data-kitchen-island><div class="furniture-field-grid two">${numberField('kitchenOverhangStart', 'Débord du plan côté 0 cm', cm(island?.overhang.start ?? 0), 0, 300)}
    ${numberField('kitchenOverhangEnd', 'Débord à l’autre bout', cm(island?.overhang.end ?? 0.3), 0, 300)}</div></div>`;
}

const PANELS: [string, string][] = [
  ['', 'Sans joue'],
  ['front', 'Comme les façades'],
  ['worktop', 'Comme le plan'],
];

/** Fronts, exact heights, end panels and legs, folded until a kitchen uses them. */
export function advancedFields(k?: KitchenConfiguration): string {
  const island = k?.island;
  const used = Boolean(k?.fronts || island || k?.worktopThickness !== undefined);
  return `<details class="mt-2.5" data-kitchen-advanced${used ? ' open' : ''}><summary class="min-h-9 cursor-pointer px-0 py-2 text-[13px] font-[550]">Avancé</summary>
    ${numberField('kitchenThickness', 'Épaisseur du plan', cm(k?.worktopThickness ?? WORKTOP_THICKNESS), 1, 15)}
    <div data-kitchen-island-advanced><div class="furniture-field-grid two">${select('kitchenPanelStart', 'Joue côté 0 cm', PANELS, island?.panels.start ?? '')}
    ${select('kitchenPanelEnd', 'Joue à l’autre bout', PANELS, island?.panels.end ?? '')}</div>
    ${checkbox('kitchenLegs', `Pieds sous les débords de ${cm(ISLAND_LEG.overhang)} cm et plus`, island?.legs ?? true)}</div>
    <p class="furniture-form-note">Sans module, les façades se répartissent seules. Un module fixe la place et la largeur d’une porte ou d’une pile de tiroirs ; le tiroir du haut prend la hauteur que les autres laissent.</p>
    <div data-kitchen-fronts>${(k?.fronts ?? []).map((front, i) => frontRow(front, i, true)).join('')}</div>
    <button type="button" class="dressing-add-run" data-kitchen-front-add>Ajouter un module de façade</button></details>`;
}

const heightsText = (heights?: number[]) =>
  (heights ?? []).map((height) => String(cm(height)).replace('.', ',')).join(' ; ');
/** Heights in centimetres apart by spaces or semicolons, with a decimal comma or point. */
const readHeights = (text: string) =>
  text
    .split(/[;\s]+/)
    .filter(Boolean)
    .map((part) => Number(part.replace(',', '.')) / 100);

function frontRow(front: KitchenFront, i: number, original = false): string {
  return `<div data-kitchen-front data-original="${original ? i : ''}" class="${CARD}"><div class="furniture-field-grid two">${select(
    `kitchenFrontKind${i}`,
    'Module',
    [
      ['door', 'Porte'],
      ['drawers', 'Tiroirs ou coulissant'],
    ],
    front.kind,
  )}
    ${numberField(`kitchenFrontRun${i}`, 'Tronçon', front.run + 1, 1, 12, '')}
    ${numberField(`kitchenFrontOffset${i}`, 'Position', cm(front.offset))}
    ${numberField(`kitchenFrontWidth${i}`, 'Largeur', cm(front.width), 10, 500)}</div>
    <div class="furniture-field-grid two" data-kitchen-drawers>${numberField(`kitchenFrontDrawers${i}`, 'Nombre de tiroirs', front.drawers ?? 3, 1, MAX_DRAWERS, '')}
    <label class="furniture-field">Hauteurs de bas en haut <span>cm</span><input type="text" class="input" name="kitchenFrontHeights${i}" value="${heightsText(front.heights)}" placeholder="Automatiques" inputmode="decimal" pattern="[0-9.,;\\s]*" title="Une hauteur par tiroir, par exemple 40 ; 30"></label></div>
    <div class="kitchen-slot-actions mt-2 flex items-center justify-between gap-2 text-xs"><label class="flex items-center gap-2" data-kitchen-back><input type="checkbox" class="input" name="kitchenFrontBack${i}"${front.back ? ' checked' : ''}> Au dos de l’îlot</label>
    <button type="button" class="btn text-button" data-variant="destructive-ghost" data-size="sm" data-kitchen-front-remove>Retirer ce module</button></div></div>`;
}

/** Shows a group of fields and enables them, or hides them and leaves them out of the form data. */
export function toggleFields(group: HTMLElement | null, active: boolean) {
  if (!group) return;
  group.hidden = !active;
  for (const field of group.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'))
    field.disabled = !active;
}

const runCount = (form: HTMLFormElement) =>
  Math.max(1, form.querySelectorAll('[data-dressing-run]').length);
export const islandActive = (form: HTMLFormElement) =>
  runCount(form) === 1 && Boolean(control(form, 'kitchenIsland')?.checked);

/** The worktop past an island's units, where nothing stands. */
export function overhangs(form: HTMLFormElement) {
  const overhang = (name: string) => {
    const field = control(form, name);
    return field && !field.disabled ? Number(field.value) / 100 || 0 : 0;
  };
  return { start: overhang('kitchenOverhangStart'), end: overhang('kitchenOverhangEnd') };
}

export function syncExtras(form: HTMLFormElement) {
  const find = (name: string) => form.querySelector<HTMLElement>(`[data-kitchen-${name}]`);
  const rows = find('splash-runs');
  const box = control(form, 'kitchenIsland');
  if (!rows || !box) return;
  const runs = runCount(form);
  while (rows.children.length > runs) rows.lastElementChild!.remove();
  while (rows.children.length < runs)
    rows.insertAdjacentHTML('beforeend', splashRow(DEFAULT_SPLASHBACK, rows.children.length));

  const island = islandActive(form);
  box.disabled = runs > 1;
  find('island-note')!.hidden = runs === 1;
  toggleFields(find('island'), island);
  toggleFields(find('island-advanced'), island);

  // An island has neither wall units nor a splashback: there is no wall behind it.
  const splashback = control(form, 'kitchenSplashback')!;
  splashback.disabled = island;
  splashback.closest('label')!.hidden = island;
  const splashed = !island && splashback.checked;
  toggleFields(find('splashback'), splashed);
  toggleFields(find('splash-hob'), splashed && Boolean(control(form, 'kitchenSplashHob')?.checked));
  for (const row of form.querySelectorAll<HTMLElement>('[data-kitchen-front]')) {
    const kind = row.querySelector<HTMLSelectElement>('select')!.value;
    toggleFields(row.querySelector('[data-kitchen-drawers]'), kind === 'drawers');
    // A module on the back waits, out of sight, for the island to come back.
    row.querySelector<HTMLElement>('[data-kitchen-back]')!.hidden = !island;
    row.hidden =
      !island && row.querySelector<HTMLInputElement>('[name^="kitchenFrontBack"]')!.checked;
  }
}

export function resetExtras(form: HTMLFormElement) {
  for (const name of ['kitchenSplashback', 'kitchenSplashHob', 'kitchenIsland'])
    control(form, name)!.checked = false;
  control(form, 'kitchenThickness')!.value = String(cm(WORKTOP_THICKNESS));
  form.querySelector('[data-kitchen-fronts]')?.replaceChildren();
}

/** A removed run takes its modules and its splashback height along. */
export function removeRunExtras(form: HTMLFormElement, removed: number) {
  const splash = form.querySelector('[data-kitchen-splash-runs]')!;
  splash.children[removed]?.remove();
  renumberRows(splash);
  splash.querySelectorAll('label').forEach((label, i) => {
    label.firstChild!.textContent = `Hauteur, tronçon ${i + 1} `;
  });
  removeRunRows(form.querySelector('[data-kitchen-fronts]')!, 'kitchenFrontRun', removed);
}

export function extrasClick(
  target: HTMLElement,
  form: HTMLFormElement,
  columns: { run: number; offset: number; width: number }[],
): boolean {
  const container = form.querySelector('[data-kitchen-fronts]');
  if (!container) return false;
  if (target.closest('[data-kitchen-front-add]')) {
    const i = container.children.length;
    if (i >= MAX_FRONTS) return true;
    const { runDepth, runs } = readRunChain(new FormData(form));
    const corners = runs.map((_, run) => ({
      run,
      offset: 0,
      width: cornerDepth({ runDepth, runs }, run),
    }));
    const placed = readFronts(new FormData(form)).filter(({ back }) => !back);
    const taken = [...corners, ...placed, ...columns];
    const span = freeSpan(form, taken, 0.6, overhangs(form));
    container.insertAdjacentHTML('beforeend', frontRow({ kind: 'drawers', ...span }, i));
    return true;
  }
  if (!target.closest('[data-kitchen-front-remove]')) return false;
  target.closest('[data-kitchen-front]')?.remove();
  renumberRows(container);
  return true;
}

function readFronts(data: FormData): KitchenFront[] {
  const fronts: KitchenFront[] = [];
  const text = (name: string) => String(data.get(`${name}${fronts.length}`) ?? '');
  const metres = (name: string) => Number(text(name)) / 100;
  while (data.has(`kitchenFrontKind${fronts.length}`)) {
    const heights = readHeights(text('kitchenFrontHeights'));
    const stacked = text('kitchenFrontKind') === 'drawers';
    fronts.push({
      run: Number(text('kitchenFrontRun')) - 1,
      offset: metres('kitchenFrontOffset'),
      width: metres('kitchenFrontWidth'),
      kind: stacked ? 'drawers' : 'door',
      ...(stacked ? { drawers: Number(text('kitchenFrontDrawers')) } : {}),
      ...(stacked && heights.length ? { heights } : {}),
      ...(data.has(`kitchenFrontBack${fronts.length}`) ? { back: true as const } : {}),
    });
  }
  return fronts;
}

export function readExtras(data: FormData): Partial<KitchenConfiguration> {
  const metres = (name: string) => Number(data.get(name)) / 100;
  const extras: Partial<KitchenConfiguration> = {};
  if (cm(metres('kitchenThickness')) !== cm(WORKTOP_THICKNESS))
    extras.worktopThickness = metres('kitchenThickness');
  if (data.has('kitchenSplashback')) {
    const heights: number[] = [];
    while (data.has(`kitchenSplashHeight${heights.length}`))
      heights.push(metres(`kitchenSplashHeight${heights.length}`));
    const surface = surfaceFromForm(data.get('kitchenSplashSurface'));
    extras.splashback = {
      heights,
      ...(data.has('kitchenSplashHob')
        ? {
            hob: {
              height: metres('kitchenSplashHobHeight'),
              width: metres('kitchenSplashHobWidth'),
            },
          }
        : {}),
      thickness: metres('kitchenSplashThickness'),
      color: String(data.get('kitchenSplashColor')),
      ...(surface ? { surface } : {}),
    };
  }
  if (data.has('kitchenIsland')) {
    const finish = (name: string): 'front' | 'worktop' | undefined => {
      const value = data.get(name);
      return value === 'front' || value === 'worktop' ? value : undefined;
    };
    const [start, end] = [finish('kitchenPanelStart'), finish('kitchenPanelEnd')];
    extras.island = {
      overhang: { start: metres('kitchenOverhangStart'), end: metres('kitchenOverhangEnd') },
      panels: { ...(start ? { start } : {}), ...(end ? { end } : {}) },
      legs: data.has('kitchenLegs'),
    };
  }
  const fronts = readFronts(data).filter(({ back }) => !back || extras.island);
  if (fronts.length) extras.fronts = fronts;
  return extras;
}

/** Puts back the stored metres behind the rounded controls left alone. */
export function keepExactExtras(
  k: KitchenConfiguration,
  before: KitchenConfiguration,
  unchanged: Unchanged,
  form: HTMLFormElement,
) {
  if (unchanged('kitchenThickness') && before.worktopThickness !== undefined)
    k.worktopThickness = before.worktopThickness;
  const [s, old] = [k.splashback, before.splashback];
  if (s && old) {
    form.querySelectorAll<HTMLElement>('[data-kitchen-splash-run]').forEach((row, i) => {
      const { original } = row.dataset;
      if (original && unchanged(`kitchenSplashHeight${i}`))
        s.heights[i] = old.heights[Number(original)];
    });
    if (unchanged('kitchenSplashThickness')) s.thickness = old.thickness;
    if (unchanged('kitchenSplashColor')) s.color = old.color;
    if (s.hob && old.hob) {
      if (unchanged('kitchenSplashHobHeight')) s.hob.height = old.hob.height;
      if (unchanged('kitchenSplashHobWidth')) s.hob.width = old.hob.width;
    }
  }
  if (k.island && before.island) {
    if (unchanged('kitchenOverhangStart')) k.island.overhang.start = before.island.overhang.start;
    if (unchanged('kitchenOverhangEnd')) k.island.overhang.end = before.island.overhang.end;
  }
  const rows = [...form.querySelectorAll<HTMLElement>('[data-kitchen-front]')];
  const saved = rows.filter((row) => !row.hidden);
  rows.forEach((row, i) => {
    const front = k.fronts?.[saved.indexOf(row)];
    const stored = row.dataset.original ? before.fronts?.[Number(row.dataset.original)] : undefined;
    if (!front || !stored) return;
    if (unchanged(`kitchenFrontOffset${i}`)) front.offset = stored.offset;
    if (unchanged(`kitchenFrontWidth${i}`)) front.width = stored.width;
    if (front.heights && stored.heights && unchanged(`kitchenFrontHeights${i}`))
      front.heights = stored.heights;
  });
}
