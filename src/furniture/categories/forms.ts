import { minFurnitureDimension, type FurnitureItem, type FurnitureKind } from '../model';
import type { CategoryForm, FormMeasurements, FormPage, Unchanged } from './categoryForm';
import { bedForm } from './bed/form';
import { cubeShelfForm } from './cube-shelf/form';
import { kitchenForm } from './kitchen/form';
import { baysForm } from './runs/baysForm';
import { runsForm } from './runs/form';
import { showerForm } from './shower/form';
import { sofaForm } from './sofa/form';
import { deskForm } from './tables/form';
import { tvForm } from './tv/form';
import type { PlateTarget } from './wall-plate/controls';
import { wallPlateForm } from './wall-plate/form';

/** Dialog fields of each category, in display order; most categories have none. */
export const CATEGORY_FORMS: Record<FurnitureKind, readonly CategoryForm[]> = {
  tv: [tvForm],
  sofa: [sofaForm],
  dressing: [runsForm, baysForm],
  kitchen: [runsForm, kitchenForm],
  shower: [showerForm],
  table: [],
  desk: [deskForm],
  'coffee-table': [],
  'side-table': [],
  chair: [],
  stool: [],
  bed: [bedForm],
  ottoman: [],
  wardrobe: [],
  cabinet: [],
  'tv-stand': [],
  bookcase: [],
  toilet: [],
  bathtub: [],
  vanity: [],
  'wood-stove': [],
  'pellet-stove': [],
  fireplace: [],
  'washing-machine': [],
  dryer: [],
  'heat-pump': [],
  'heat-pump-outdoor': [],
  'water-softener': [],
  'electrical-panel': [],
  'wall-plate': [wallPlateForm],
  'wall-light': [],
  'office-chair': [],
  'cube-shelf': [cubeShelfForm],
  turntable: [],
  hood: [],
  custom: [],
};

/** Each family once, in display order. */
const FORMS: readonly CategoryForm[] = [...new Set(Object.values(CATEGORY_FORMS).flat())];
const active = (kind: string) => CATEGORY_FORMS[kind as FurnitureKind] ?? [];

export const categorySizeFields = (item: FurnitureItem) =>
  FORMS.map((form) => form.sizeFields?.(item) ?? '').join('');
const pageFieldset = ({ title, marker, body }: FormPage) =>
  `<fieldset ${marker} class="furniture-shape-fields"><legend>${title}</legend>${body}</fieldset>`;
const foldedFieldset = ({ marker, body }: FormPage) =>
  `<fieldset ${marker} class="furniture-shape-fields"><details><summary class="min-h-9 cursor-pointer px-0 py-2 text-[13px] font-[550]">Avancé</summary>${body}</details></fieldset>`;
/** `targets` is what the level's wall plates can operate. */
export const categoryFields = (item: FurnitureItem, targets: readonly PlateTarget[]) =>
  FORMS.map(
    (form) =>
      (form.fields?.(item, targets) ?? '') +
      (form.pages?.(item) ?? [])
        .map((page) => (page.advanced ? foldedFieldset(page) : pageFieldset(page)))
        .join(''),
  ).join('');

/** The fields of the item's own category: those of the first page, and the pages behind it. */
export function categoryPages(item: FurnitureItem, targets: readonly PlateTarget[]) {
  const forms = active(item.kind);
  return {
    size: forms.map((form) => form.sizeFields?.(item) ?? '').join(''),
    fields: forms.map((form) => form.fields?.(item, targets) ?? '').join(''),
    pages: forms
      .flatMap((form) => form.pages?.(item) ?? [])
      .map((page) => ({ title: page.title, html: pageFieldset(page) })),
  };
}

export const depthField = (kind: string) =>
  active(kind).find((form) => form.depth)?.depth ?? { label: 'Profondeur' };
export const sizeIsDerived = (kind: string) => active(kind).some((form) => form.derivedSize);

/** Shows the active category's fields, hides the others, and relabels the dimensions. */
export function syncCategoryFields(form: HTMLFormElement, kind: string, reset = false) {
  const owners = active(kind);
  for (const family of FORMS)
    family.sync(form, owners.includes(family) ? (kind as FurnitureKind) : undefined, reset);
  const label = form.querySelector<HTMLElement>('[data-depth-label]');
  if (label) label.textContent = depthField(kind).label;
  const minCm = String(minFurnitureDimension(kind as FurnitureKind) * 100);
  for (const name of ['width', 'depth', 'height']) {
    const input = form.elements.namedItem(name) as HTMLInputElement | null;
    if (input) input.min = minCm;
  }
}

export function initializeCategoryFields(form: HTMLFormElement, item: FurnitureItem) {
  for (const family of active(item.kind)) family.initialize?.(form, item);
}

/** The add dialog switched to `preset.kind`: every family starts over from its defaults. */
export function resetCategoryFields(form: HTMLFormElement, preset: FurnitureItem) {
  const owners = active(preset.kind);
  for (const family of FORMS) family.reset?.(form, preset, owners.includes(family));
}

export function categoryInput(form: HTMLFormElement, kind: string, name: string) {
  for (const family of active(kind)) family.input?.(form, name);
}

export function categoryChange(form: HTMLFormElement, input: HTMLInputElement) {
  for (const family of FORMS) family.change?.(form, input);
}

/** A click handled by the active fields refreshes them, so totals and diagrams follow. */
export function categoryClick(target: HTMLElement, form: HTMLFormElement, kind: string) {
  // Every family sees the click: removing a run also concerns the equipment standing on it.
  const handled = active(kind).filter((family) => family.click?.(target, form));
  if (!handled.length) return false;
  syncCategoryFields(form, kind);
  return true;
}

export function readCategoryFields(
  data: FormData,
  measurements: FormMeasurements,
  kind: FurnitureKind,
) {
  for (const family of active(kind)) family.read?.(data, measurements, kind);
}

/** Restores exact metres behind untouched controls; true when a family settled the depth. */
export function keepExactCategoryFields(
  next: FurnitureItem,
  item: FurnitureItem,
  unchanged: Unchanged,
  form: HTMLFormElement,
) {
  let depthKept = false;
  for (const family of active(item.kind))
    depthKept = family.keepExact?.(next, item, unchanged, form) || depthKept;
  return depthKept;
}
