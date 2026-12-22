import type { FurnitureItem, KitchenConfiguration, KitchenSlot } from '../../model';
import { surfaceField, surfaceFromForm } from '../../surfaceField';
import { cm, control, type CategoryForm } from '../categoryForm';
import { readRunChain, syncRunTotals } from '../runs/form';
const numberField = (
  name: string,
  label: string,
  value: number,
  min = 0,
  max = 2000,
  unit = 'cm',
) =>
  `<label class="furniture-field">${label}${unit ? ` <span>${unit}</span>` : ''}<input type="number" class="input" name="${name}" value="${value}" min="${min}" max="${max}" step="0.1" required></label>`;

const kitchenOf = (item: FurnitureItem): KitchenConfiguration | undefined =>
  item.kind === 'kitchen' ? item.params : undefined;

function kitchenFields(item: FurnitureItem): string {
  const k = kitchenOf(item);
  const wallOn = Boolean(k?.wallUnits);
  return `<fieldset data-kitchen-fields class="furniture-shape-fields"><legend>Plan de travail et équipements</legend>
    ${numberField('worktopHeight', 'Hauteur du plan', cm(k?.worktopHeight ?? 0.9), 30)}
    <label class="furniture-field furniture-tone-field">Teinte du plan<input type="color" name="worktopColor" value="${k?.worktopColor ?? '#b58d62'}"></label>
    ${surfaceField('worktopSurface', 'Matière du plan', k?.worktopSurface)}
    <label class="furniture-lock"><input type="checkbox" class="input" name="kitchenWallUnits"${wallOn ? ' checked' : ''}> Meubles hauts</label>
    <div data-kitchen-wall-fields class="furniture-field-grid"${wallOn ? '' : ' hidden'}>${numberField('kitchenWallBottom', 'Bas des meubles hauts', cm(k?.wallUnits?.bottom ?? 1.4))}
    ${numberField('kitchenWallHeight', 'Hauteur meubles hauts', cm(k?.wallUnits?.height ?? 0.7), 10)}
    ${numberField('kitchenWallDepth', 'Profondeur meubles hauts', cm(k?.wallUnits?.depth ?? 0.35), 10)}</div>
    <p class="furniture-form-note">La hauteur hors tout inclut les colonnes et les meubles hauts. Les positions des équipements partent du repère 0 cm du tronçon. Pour un îlot, ajoutez une cuisine droite distincte.</p>
    <div data-kitchen-slots>${(k?.slots ?? []).map((slot, i) => slotRow(slot, i, true)).join('')}</div>
    <button type="button" class="dressing-add-run" data-kitchen-add>Ajouter un équipement</button></fieldset>`;
}
function syncKitchenWallUnits(form: HTMLFormElement): void {
  const box = form.elements.namedItem('kitchenWallUnits') as HTMLInputElement | null;
  const group = form.querySelector<HTMLElement>('[data-kitchen-wall-fields]');
  if (!box || !group) return;
  const active = box.checked;
  group.hidden = !active;
  for (const input of group.querySelectorAll<HTMLInputElement>('input')) input.disabled = !active;
}
function slotRow(slot: KitchenSlot, i: number, original = false): string {
  return `<div data-kitchen-slot data-original-slot="${original ? i : ''}" class="kitchen-slot-card mt-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface-subtle)] p-2.5"><div class="furniture-field-grid two"><label class="furniture-field">Équipement<select name="kitchenKind${i}" class="select">${(['sink', 'hob', 'oven', 'fridge'] as const).map((kind, n) => `<option value="${kind}"${slot.kind === kind ? ' selected' : ''}>${['Évier', 'Plaque', 'Colonne four', 'Colonne réfrigérateur'][n]}</option>`).join('')}</select></label>
    ${numberField(`kitchenRun${i}`, 'Tronçon', slot.run + 1, 1, 12, '')}
    ${numberField(`kitchenOffset${i}`, 'Position', cm(slot.offset))}
    ${numberField(`kitchenWidth${i}`, 'Largeur', cm(slot.width), 20)}</div>
    <div class="kitchen-slot-actions mt-2 flex items-center justify-between gap-2 text-xs"><label class="flex items-center gap-2" data-kitchen-microwave${slot.kind === 'oven' ? '' : ' hidden'}><input type="checkbox" class="input" name="kitchenMicrowave${i}"${slot.microwave ? ' checked' : ''}${slot.kind === 'oven' ? '' : ' disabled'}> Micro-ondes au-dessus du four</label>
    <button type="button" class="btn text-button" data-variant="destructive-ghost" data-size="sm" data-kitchen-remove="${i}">Retirer cet équipement</button></div></div>`;
}
function nextFreeSlot(form: HTMLFormElement): KitchenSlot {
  const existing = kitchenSlotsFromForm(new FormData(form));
  const width = 0.6;
  const runLengths: number[] = [];
  for (let i = 0; ; i++) {
    const input = form.elements.namedItem(`dressingRunLength${i}`) as HTMLInputElement | null;
    if (!input) break;
    runLengths.push(Math.max(0.6, Number(input.value) / 100 || 0.6));
  }
  for (let run = 0; run < Math.max(1, runLengths.length); run++) {
    const maxLen = runLengths[run] ?? 3.2;
    const onRun = existing.filter((s) => s.run === run).sort((a, b) => a.offset - b.offset);
    let cursor = 0;
    for (const s of onRun) {
      if (s.offset - cursor >= width - 1e-4) return { kind: 'sink', run, offset: cursor, width };
      cursor = Math.max(cursor, s.offset + s.width);
    }
    if (cursor + width <= maxLen + 1e-4) return { kind: 'sink', run, offset: cursor, width };
  }
  return { kind: 'sink', run: 0, offset: 0, width };
}
/** Field names follow the order of the rows, once some are gone. */
function renumberSlots(container: Element) {
  Array.from(container.children).forEach((row, i) =>
    row.querySelectorAll('input, select').forEach((input) => {
      const element = input as HTMLInputElement;
      element.name = element.name.replace(/\d+$/, String(i));
    }),
  );
}
/** A removed run takes its equipment along; what stands on the next ones follows its run. */
function removeRunSlots(container: Element, removed: number) {
  for (const row of Array.from(container.children)) {
    const field = row.querySelector<HTMLInputElement>('input[name^="kitchenRun"]')!;
    const run = Number(field.value) - 1;
    if (run === removed) row.remove();
    else if (run > removed) field.value = String(run);
  }
  renumberSlots(container);
}
function kitchenSlotClick(target: HTMLElement, form: HTMLFormElement): boolean {
  const container = form.querySelector('[data-kitchen-slots]');
  if (!container) return false;
  const run = target.closest<HTMLElement>('[data-dressing-remove]');
  if (run) {
    removeRunSlots(container, Number(run.dataset.dressingRemove));
    return true;
  }
  if (target.closest('[data-kitchen-add]')) {
    const count = container.children.length;
    if (count < 48) container.insertAdjacentHTML('beforeend', slotRow(nextFreeSlot(form), count));
    return true;
  }
  const remove = target.closest('[data-kitchen-remove]');
  if (!remove) return false;
  remove.closest('[data-kitchen-slot]')?.remove();
  renumberSlots(container);
  return true;
}
function initializeKitchenSlots(form: HTMLFormElement, slots: KitchenSlot[]): void {
  slots.forEach((slot, i) => {
    const select = form.elements.namedItem(`kitchenKind${i}`) as HTMLSelectElement;
    select.value = slot.kind;
    kitchenSlotChange(select);
  });
}
function kitchenSlotChange(target: HTMLElement): void {
  const select = target as HTMLSelectElement;
  if (!select.name?.startsWith('kitchenKind')) return;
  const row = select.closest('[data-kitchen-slot]');
  const label = row?.querySelector<HTMLElement>('[data-kitchen-microwave]');
  const input = label?.querySelector<HTMLInputElement>('input');
  if (!label || !input) return;
  const oven = select.value === 'oven';
  label.hidden = !oven;
  input.disabled = !oven;
  if (!oven) input.checked = false;
}
function kitchenSlotsFromForm(data: FormData): KitchenSlot[] {
  const slots: KitchenSlot[] = [];
  for (let i = 0; data.has(`kitchenKind${i}`); i++)
    slots.push({
      kind: String(data.get(`kitchenKind${i}`)) as KitchenSlot['kind'],
      run: Number(data.get(`kitchenRun${i}`)) - 1,
      offset: Number(data.get(`kitchenOffset${i}`)) / 100,
      width: Number(data.get(`kitchenWidth${i}`)) / 100,
      ...(data.get(`kitchenKind${i}`) === 'oven' && data.has(`kitchenMicrowave${i}`)
        ? { microwave: true }
        : {}),
    });
  return slots;
}

/** Redraws the run diagram with the equipment slots. */
const drawSlots = (form: HTMLFormElement) =>
  syncRunTotals(form, true, kitchenSlotsFromForm(new FormData(form)));

/** Worktop, wall units and equipment; the run chain itself comes from the runs form. */
export const kitchenForm: CategoryForm = {
  fields: kitchenFields,
  sync(form, kind) {
    const fields = form.querySelector<HTMLFieldSetElement>('[data-kitchen-fields]');
    if (!fields) return;
    const active = kind !== undefined;
    fields.hidden = !active;
    fields.disabled = !active || form.dataset.geometryLocked === 'true';
    if (!active) return;
    syncKitchenWallUnits(form);
    drawSlots(form);
  },
  initialize: (form, item) => initializeKitchenSlots(form, kitchenOf(item)?.slots ?? []),
  reset(form) {
    const wallBox = control(form, 'kitchenWallUnits');
    if (wallBox) wallBox.checked = false;
    form.querySelector<HTMLElement>('[data-kitchen-slots]')?.replaceChildren();
  },
  change(form, input) {
    kitchenSlotChange(input);
    if (input.name === 'kitchenWallUnits') syncKitchenWallUnits(form);
    if (input.name?.startsWith('kitchen')) drawSlots(form);
  },
  click: kitchenSlotClick,
  read(data, measurements) {
    measurements.params = {
      ...readRunChain(data),
      worktopHeight: Number(data.get('worktopHeight')) / 100,
      worktopColor: String(data.get('worktopColor')),
      ...(surfaceFromForm(data.get('worktopSurface'))
        ? { worktopSurface: surfaceFromForm(data.get('worktopSurface')) }
        : {}),
      slots: kitchenSlotsFromForm(data),
      ...(data.has('kitchenWallUnits')
        ? {
            wallUnits: {
              bottom: Number(data.get('kitchenWallBottom')) / 100,
              height: Number(data.get('kitchenWallHeight')) / 100,
              depth: Number(data.get('kitchenWallDepth')) / 100,
            },
          }
        : {}),
    };
  },
  keepExact(next, item, unchanged, form) {
    const k = kitchenOf(next),
      before = kitchenOf(item);
    if (!k || !before) return false;
    if (unchanged('worktopHeight')) k.worktopHeight = before.worktopHeight;
    if (unchanged('worktopColor')) k.worktopColor = before.worktopColor;
    if (k.wallUnits && before.wallUnits) {
      for (const [key, field] of [
        ['bottom', 'kitchenWallBottom'],
        ['height', 'kitchenWallHeight'],
        ['depth', 'kitchenWallDepth'],
      ] as const)
        if (unchanged(field)) k.wallUnits[key] = before.wallUnits[key];
    }
    k.slots.forEach((slot, i) => {
      const field = control(form, `kitchenOffset${i}`)!;
      const originalIndex = field.closest<HTMLElement>('[data-kitchen-slot]')?.dataset.originalSlot;
      const old =
        originalIndex !== undefined && originalIndex !== ''
          ? before.slots[Number(originalIndex)]
          : undefined;
      if (!old || old.kind !== slot.kind) return;
      if (unchanged(`kitchenOffset${i}`)) slot.offset = old.offset;
      if (unchanged(`kitchenWidth${i}`)) slot.width = old.width;
    });
    return false;
  },
};
