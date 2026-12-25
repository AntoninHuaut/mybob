import type { FurnitureItem, FurnitureKind } from '../model';
import type {
  CategoryForm,
  FormMeasurements,
  FormPage,
  HouseAround,
  Unchanged,
} from './categoryForm';
import { bedForm } from './bed/form';
import { cubeShelfForm } from './cube-shelf/form';
import { kitchenForm } from './kitchen/form';
import { baysForm } from './runs/baysForm';
import { runsForm } from './runs/form';
import { showerForm } from './shower/form';
import { sofaForm } from './sofa/form';
import { deskForm } from './tables/form';
import { tvForm } from './tv/form';
import { wallPlateForm } from './wall-plate/form';

/** Settings of each category, in display order; most categories have none. */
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
  'fiat-500e': [],
  'ford-fiesta': [],
  tree: [],
  conifer: [],
  shrub: [],
  'vegetable-bed': [],
  'garden-shed': [],
  'flower-bed': [],
  custom: [],
};

const active = (kind: string) => CATEGORY_FORMS[kind as FurnitureKind] ?? [];

const pageFieldset = ({ title, marker, body }: FormPage) =>
  `<fieldset ${marker} class="furniture-shape-fields"><legend>${title}</legend>${body}</fieldset>`;

/** The fields of the item's own category: those of the first page, and the pages behind it. */
export function categoryPages(item: FurnitureItem, house: HouseAround) {
  const forms = active(item.kind);
  const fieldsOf = (some: readonly CategoryForm[]) =>
    some.map((form) => form.fields?.(item, house) ?? '').join('');
  return {
    size: forms.map((form) => form.sizeFields?.(item) ?? '').join(''),
    lead: fieldsOf(forms.filter((form) => form.leads)),
    fields: fieldsOf(forms.filter((form) => !form.leads)),
    pages: forms
      .flatMap((form) => form.pages?.(item) ?? [])
      .map((page) => ({ title: page.title, html: pageFieldset(page) })),
  };
}

export const depthField = (kind: string) =>
  active(kind).find((form) => form.depth)?.depth ?? { label: 'Profondeur' };
export const sizeIsDerived = (kind: string) => active(kind).some((form) => form.derivedSize);

/** Brings the category's fields in line with each other; `opened` when the form was just built. */
export function syncCategoryFields(form: HTMLFormElement, kind: FurnitureKind, opened = false) {
  for (const family of active(kind)) family.sync(form, kind, opened);
}

export function initializeCategoryFields(form: HTMLFormElement, item: FurnitureItem) {
  for (const family of active(item.kind)) family.initialize?.(form, item);
}

export function categoryInput(form: HTMLFormElement, kind: string, name: string) {
  for (const family of active(kind)) family.input?.(form, name);
}

export function categoryChange(form: HTMLFormElement, kind: string, input: HTMLInputElement) {
  for (const family of active(kind)) family.change?.(form, input);
}

/** A click handled by the active fields refreshes them, so totals and diagrams follow. */
export function categoryClick(target: HTMLElement, form: HTMLFormElement, kind: FurnitureKind) {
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
