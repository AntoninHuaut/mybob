import type { FurnitureItem, KitchenConfiguration, KitchenSlot } from '../../model';
import { surfaceField, surfaceFromForm } from '../../surfaceField';
import { cm, control, type CategoryForm, type FormPage } from '../categoryForm';
import { CARD, numberField, removeRunRows, renumberRows } from '../runs/fields';
import { readRunChain, syncRunTotals } from '../runs/form';
import {
  advancedFields,
  extrasClick,
  extrasFields,
  islandActive,
  keepExactExtras,
  matchDrawers,
  readExtras,
  removeRunExtras,
  resetExtras,
  syncExtras,
  toggleFields,
} from './extrasForm';
import { freeSpan } from './fields';
import { isColumn } from './model';

const kitchenOf = (item: FurnitureItem): KitchenConfiguration | undefined =>
  item.kind === 'kitchen' ? item.params : undefined;

function kitchenPages(item: FurnitureItem): FormPage[] {
  const k = kitchenOf(item);
  const wallOn = Boolean(k?.wallUnits);
  const marker = 'data-kitchen-fields';
  return [
    {
      title: 'Plan de travail',
      marker,
      body: `${numberField('worktopHeight', 'Hauteur du plan', cm(k?.worktopHeight ?? 0.9), 30)}
    <label class="furniture-field furniture-tone-field">Teinte du plan<input type="color" name="worktopColor" value="${k?.worktopColor ?? '#b58d62'}"></label>
    ${surfaceField('worktopSurface', 'Matière du plan', k?.worktopSurface)}`,
    },
    {
      title: 'Équipements',
      marker,
      body: `<p class="furniture-form-note">Les positions partent du repère 0 cm du tronçon.</p>
    <div data-kitchen-slots>${(k?.slots ?? []).map((slot, i) => slotRow(slot, i, true)).join('')}</div>
    <button type="button" class="btn dressing-add-run" data-variant="outline" data-size="sm" data-kitchen-add>Ajouter un équipement</button>`,
    },
    {
      title: 'Hauts, crédence, îlot',
      marker,
      body: `<label class="furniture-lock"><input type="checkbox" class="input" name="kitchenWallUnits"${wallOn ? ' checked' : ''}> Meubles hauts</label>
    <div data-kitchen-wall-fields class="furniture-field-grid"${wallOn ? '' : ' hidden'}>${numberField('kitchenWallBottom', 'Bas des meubles hauts', cm(k?.wallUnits?.bottom ?? 1.4))}
    ${numberField('kitchenWallHeight', 'Hauteur meubles hauts', cm(k?.wallUnits?.height ?? 0.7), 10)}
    ${numberField('kitchenWallDepth', 'Profondeur meubles hauts', cm(k?.wallUnits?.depth ?? 0.35), 10)}</div>
    ${extrasFields(k)}
    <p class="furniture-form-note">La hauteur hors tout inclut les colonnes et les meubles hauts.</p>`,
    },
    {
      title: 'Façades et joues',
      marker,
      advanced: true,
      body: advancedFields(k),
    },
  ];
}
function syncKitchenWallUnits(form: HTMLFormElement): void {
  const box = control(form, 'kitchenWallUnits');
  if (!box) return;
  const island = islandActive(form);
  box.disabled = island;
  box.closest('label')!.hidden = island;
  toggleFields(form.querySelector('[data-kitchen-wall-fields]'), !island && box.checked);
}
function slotRow(slot: KitchenSlot, i: number, original = false): string {
  return `<div data-kitchen-slot data-original-slot="${original ? i : ''}" class="${CARD}"><div class="furniture-field-grid two"><label class="furniture-field">Équipement<select name="kitchenKind${i}" class="select">${(['sink', 'hob', 'oven', 'fridge'] as const).map((kind, n) => `<option value="${kind}"${slot.kind === kind ? ' selected' : ''}>${['Évier', 'Plaque', 'Colonne four', 'Colonne réfrigérateur'][n]}</option>`).join('')}</select></label>
    ${numberField(`kitchenRun${i}`, 'Tronçon', slot.run + 1, 1, 12, '')}
    ${numberField(`kitchenOffset${i}`, 'Position', cm(slot.offset))}
    ${numberField(`kitchenWidth${i}`, 'Largeur', cm(slot.width), 20)}
    <label class="furniture-field" data-kitchen-lower-door${slot.kind === 'fridge' ? '' : ' hidden'}>Hauteur porte du bas <span>cm</span><input type="number" class="input" name="kitchenLowerDoor${i}" value="${slot.lowerDoor === undefined ? '' : cm(slot.lowerDoor)}" min="10" max="1000" step="0.1" placeholder="Automatique"${slot.kind === 'fridge' ? '' : ' disabled'}></label></div>
    <div class="kitchen-slot-actions mt-2 flex items-center justify-between gap-2 text-xs"><label class="flex items-center gap-2" data-kitchen-microwave${slot.kind === 'oven' ? '' : ' hidden'}><input type="checkbox" class="input" name="kitchenMicrowave${i}"${slot.microwave ? ' checked' : ''}${slot.kind === 'oven' ? '' : ' disabled'}> Micro-ondes au-dessus du four</label>
    <button type="button" class="btn text-button" data-variant="destructive-ghost" data-size="sm" data-kitchen-remove="${i}">Retirer cet équipement</button></div></div>`;
}
function kitchenSlotClick(target: HTMLElement, form: HTMLFormElement): boolean {
  const container = form.querySelector('[data-kitchen-slots]');
  if (!container) return false;
  const run = target.closest<HTMLElement>('[data-dressing-remove]');
  if (run) {
    const removed = Number(run.dataset.dressingRemove);
    removeRunRows(container, 'kitchenRun', removed);
    removeRunExtras(form, removed);
    return true;
  }
  const slots = kitchenSlotsFromForm(new FormData(form));
  const columns = slots.filter(isColumn);
  if (extrasClick(target, form, columns)) return true;
  if (target.closest('[data-kitchen-add]')) {
    const count = container.children.length;
    const slot: KitchenSlot = { kind: 'sink', ...freeSpan(form, slots, 0.6) };
    if (count < 48) container.insertAdjacentHTML('beforeend', slotRow(slot, count));
    return true;
  }
  const remove = target.closest('[data-kitchen-remove]');
  if (!remove) return false;
  remove.closest('[data-kitchen-slot]')?.remove();
  renumberRows(container);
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
  const microwave = row?.querySelector<HTMLElement>('[data-kitchen-microwave]') ?? null;
  toggleFields(microwave, select.value === 'oven');
  const box = microwave?.querySelector('input');
  if (box && select.value !== 'oven') box.checked = false;
  toggleFields(row?.querySelector('[data-kitchen-lower-door]') ?? null, select.value === 'fridge');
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
      // Blank: the door follows the column's height.
      ...(data.get(`kitchenLowerDoor${i}`)
        ? { lowerDoor: Number(data.get(`kitchenLowerDoor${i}`)) / 100 }
        : {}),
    });
  return slots;
}

/** Redraws the run diagram with the equipment slots. */
const drawSlots = (form: HTMLFormElement) =>
  syncRunTotals(form, true, kitchenSlotsFromForm(new FormData(form)));

/** Worktop, wall units and equipment; the run chain itself comes from the runs form. */
export const kitchenForm: CategoryForm = {
  pages: kitchenPages,
  sync(form, kind) {
    const pages = form.querySelectorAll<HTMLFieldSetElement>('[data-kitchen-fields]');
    if (!pages.length) return;
    const active = kind !== undefined;
    for (const fields of pages) {
      fields.hidden = !active;
      fields.disabled = !active || form.dataset.geometryLocked === 'true';
    }
    if (!active) return;
    syncExtras(form);
    syncKitchenWallUnits(form);
    drawSlots(form);
  },
  initialize: (form, item) => initializeKitchenSlots(form, kitchenOf(item)?.slots ?? []),
  reset(form) {
    const wallBox = control(form, 'kitchenWallUnits');
    if (wallBox) wallBox.checked = false;
    form.querySelector<HTMLElement>('[data-kitchen-slots]')?.replaceChildren();
    resetExtras(form);
  },
  change(form, input) {
    kitchenSlotChange(input);
    matchDrawers(form, input.name);
    if (!input.name?.startsWith('kitchen')) return;
    syncExtras(form);
    syncKitchenWallUnits(form);
    drawSlots(form);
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
      ...readExtras(data),
    };
  },
  keepExact(next, item, unchanged, form) {
    const k = kitchenOf(next),
      before = kitchenOf(item);
    // A locked piece keeps its own parameters: nothing was read.
    if (!k || !before || k === before) return false;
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
      if (!old) return;
      if (unchanged(`kitchenOffset${i}`)) slot.offset = old.offset;
      if (unchanged(`kitchenWidth${i}`)) slot.width = old.width;
      if (slot.lowerDoor !== undefined && unchanged(`kitchenLowerDoor${i}`))
        slot.lowerDoor = old.lowerDoor;
    });
    keepExactExtras(k, before, unchanged, form);
    return false;
  },
};
