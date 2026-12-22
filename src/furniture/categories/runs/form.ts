import { icon } from '../../../ui/icons';
import type { DressingRun, FurnitureItem, KitchenSlot } from '../../model';
import { cm, control, type CategoryForm } from '../categoryForm';
import { dressingDiagram } from './diagram';
import { baysFit, dressingBounds, runChainOf } from './model';

/** Reads the run rows of a dressing form, whatever the field source. */
export function readDressingRuns(read: (name: string) => string | null): DressingRun[] {
  const runs: DressingRun[] = [];
  for (let index = 0; read(`dressingRunLength${index}`) !== null; index++) {
    const length = Number(read(`dressingRunLength${index}`)) / 100;
    const turn = read(`dressingRunTurn${index}`) ?? 'end';
    runs.push({
      length: Number.isFinite(length) && length > 0 ? length : 0.6,
      ...(turn === 'left' || turn === 'right' ? { turn } : {}),
    });
  }
  return runs.length ? runs : [{ length: 1.8 }];
}

function dressingRunRow(run: DressingRun, index: number, count: number) {
  const last = index === count - 1;
  return `<div class="dressing-run grid items-end gap-2 [grid-template-columns:20px_minmax(0,1fr)_minmax(0,1fr)_30px]" data-dressing-run="${index}"><span class="dressing-run-index grid h-[var(--control-height)] place-items-center text-xs tabular-nums text-[var(--muted-foreground)]">${index + 1}</span><label class="furniture-field mt-0 items-end self-stretch [grid-template-rows:minmax(1.4em,1fr)_auto]">Longueur <span>cm</span><input name="dressingRunLength${index}" class="input" data-exact-length="${run.length}" type="number" min="20" max="2000" step="0.1" value="${cm(run.length)}" required></label><label class="furniture-field mt-0 items-end self-stretch [grid-template-rows:minmax(1.4em,1fr)_auto]">Ensuite<select name="dressingRunTurn${index}" class="select"${last ? ' disabled' : ''}><option value="end"${!run.turn ? ' selected' : ''}>Fin</option><option value="left"${run.turn === 'left' ? ' selected' : ''}>Angle à gauche</option><option value="right"${run.turn === 'right' ? ' selected' : ''}>Angle à droite</option></select></label>${count > 1 ? `<button type="button" class="btn dressing-remove-run" data-variant="destructive-ghost" data-size="icon-sm" data-dressing-remove="${index}" aria-label="Retirer le tronçon ${index + 1}" title="Retirer ce tronçon">${icon('close', 14)}</button>` : ''}</div>`;
}
function dressingFields(item: FurnitureItem) {
  return `<fieldset class="furniture-shape-fields" data-dressing-fields${item.locked ? ' disabled' : ''}><legend>${item.kind === 'kitchen' ? 'Tronçons de la cuisine' : 'Tronçons du dressing'}</legend><label class="furniture-field">Profondeur <span>cm</span><input name="dressingRunDepth" class="input" type="number" min="20" max="2000" step="0.1" value="${cm(runChainOf(item)?.runDepth ?? 0.6)}"></label><div class="dressing-runs mt-2.5 grid gap-2" data-dressing-runs></div><button type="button" class="dressing-add-run" data-dressing-add>Ajouter un tronçon</button><p class="furniture-form-note">Chaque tronçon longe un mur ; l’angle part à gauche ou à droite en avançant. Les tronçons partagent leur angle et gardent la même profondeur.</p><div class="shape-diagram mt-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] p-2 max-[480px]:p-[5px] [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-h-[170px] [&>svg]:w-full" data-dressing-diagram></div></fieldset>`;
}
export function readRunsFromForm(form: HTMLFormElement): DressingRun[] {
  return readDressingRuns(
    (name) => (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? null,
  ).map((run, index) => {
    // Before its rows are drawn (a type chosen sends input before change), the default run.
    const input = form.elements.namedItem(`dressingRunLength${index}`) as HTMLInputElement | null;
    return input?.dataset.exactLength && input.value === input.defaultValue
      ? { ...run, length: Number(input.dataset.exactLength) }
      : run;
  });
}
/** Renders the run rows and sets each corner select explicitly. */
function applyRuns(form: HTMLFormElement, runs: DressingRun[]) {
  const container = form.querySelector<HTMLElement>('[data-dressing-runs]');
  if (!container) return;
  container.innerHTML = runs.map((run, index) => dressingRunRow(run, index, runs.length)).join('');
  runs.forEach((run, index) => {
    const select = control<HTMLSelectElement>(form, `dressingRunTurn${index}`);
    if (select) select.value = run.turn ?? 'end';
  });
}
/** Overall width and depth follow the runs, so they are shown but never typed. */
export function syncRunTotals(form: HTMLFormElement, kitchen: boolean, slots?: KitchenSlot[]) {
  const runDepth = Number(control(form, 'dressingRunDepth')?.value);
  const depth = Number.isFinite(runDepth) && runDepth > 0 ? runDepth / 100 : 0.6;
  const runs = readRunsFromForm(form);
  const bounds = dressingBounds(depth, runs);
  const width = control(form, 'width');
  const overall = control(form, 'depth');
  if (width) width.value = String(cm(bounds.width));
  if (overall) overall.value = String(cm(bounds.depth));
  const diagram = form.querySelector<HTMLElement>('[data-dressing-diagram]');
  if (diagram)
    diagram.innerHTML = dressingDiagram(depth, runs, {
      kind: kitchen ? 'kitchen' : 'dressing',
      slots,
    });
}
/** Overall size of the chain typed in the form, in metres. */
export function readRunChain(data: FormData) {
  const runDepth = Number(data.get('dressingRunDepth')) / 100;
  const runs = readDressingRuns((name) => (data.has(name) ? String(data.get(name)) : null));
  return { runDepth, runs };
}

/** Run chain shared by the dressing and the kitchen; the kitchen adds its own fields. */
export const runsForm: CategoryForm = {
  fields: dressingFields,
  depth: { label: 'Profondeur hors tout' },
  derivedSize: true,
  sync(form, kind) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-dressing-fields]');
    if (!fields) return;
    const active = kind !== undefined;
    const legend = fields.querySelector('legend');
    if (legend)
      legend.textContent = kind === 'kitchen' ? 'Tronçons de la cuisine' : 'Tronçons du dressing';
    const locked = form.dataset.geometryLocked === 'true';
    fields.hidden = !active;
    fields.disabled = !active || locked;
    for (const name of ['width', 'depth']) {
      const input = control(form, name);
      if (input) input.disabled = locked || active;
    }
    if (active) syncRunTotals(form, kind === 'kitchen');
  },
  initialize(form, item) {
    applyRuns(form, runChainOf(item)?.runs ?? [{ length: item.width }]);
  },
  reset(form, preset) {
    // A fresh chain starts as a single run matching the preset width.
    control(form, 'dressingRunDepth')!.value = String(cm(runChainOf(preset)?.runDepth ?? 0.6));
    applyRuns(form, runChainOf(preset)?.runs ?? [{ length: preset.width }]);
  },
  /** Adding or removing a run rebuilds only the run rows, never the whole form. */
  click(target, form) {
    if (target.closest('[data-dressing-add]')) {
      const runs = readRunsFromForm(form);
      if (runs.length >= 12) return true;
      const last = runs[runs.length - 1];
      runs[runs.length - 1] = { ...last, turn: last.turn ?? 'right' };
      runs.push({ length: 1.2 });
      applyRuns(form, runs);
      return true;
    }
    const remove = target.closest<HTMLElement>('[data-dressing-remove]');
    if (!remove) return false;
    const runs = readRunsFromForm(form);
    if (runs.length <= 1) return true;
    runs.splice(Number(remove.dataset.dressingRemove), 1);
    delete runs[runs.length - 1].turn;
    applyRuns(form, runs);
    return true;
  },
  read(data, measurements, kind) {
    // Overall width and depth are derived from the runs, never typed directly.
    const { runDepth, runs } = readRunChain(data);
    const bounds = dressingBounds(Number.isFinite(runDepth) && runDepth > 0 ? runDepth : 0.6, runs);
    measurements.width = bounds.width;
    measurements.depth = bounds.depth;
    if (kind === 'dressing') measurements.params = { runDepth, runs };
  },
  keepExact(next, item, unchanged, form) {
    const chain = runChainOf(next);
    if (!chain) return false;
    const originalChain = runChainOf(item);
    chain.runs = readRunsFromForm(form);
    if (originalChain && unchanged('dressingRunDepth')) chain.runDepth = originalChain.runDepth;
    const bounds = dressingBounds(chain.runDepth, chain.runs);
    next.width = bounds.width;
    next.depth = bounds.depth;
    if (next.kind === 'dressing' && next.params && item.kind === 'dressing' && item.params?.bays) {
      const { runs, bays } = item.params;
      const kept = { ...next.params, bays };
      const sameChain =
        runs.length === kept.runs.length && runs.every((run, i) => run.turn === kept.runs[i].turn);
      // The popup does not show the bays: a chain they no longer fit gives the plain frames back.
      if (sameChain && baysFit(next, kept)) next.params = kept;
    }
    return true;
  },
};
