import type { FurnitureItem, FurnitureKind, FurnitureParams } from '../model';
import type { PlateTarget } from './wall-plate/controls';

/** Measurements read from a form, in metres; `params` stays undefined unless the category sets it. */
export interface FormMeasurements {
  width: number;
  depth: number;
  height: number;
  elevation?: number;
  params?: FurnitureParams;
}

/** Tells whether a control still shows its initial, rounded value. */
export type Unchanged = (name: string) => boolean;

/** Fields that get a page of their own in the settings. */
export interface FormPage {
  title: string;
  /** Attribute by which `sync` finds the fieldset around `body`. */
  marker: string;
  body: string;
}

/** What the settings of a piece need to know of the house around it. */
export interface HouseAround {
  /** What the level's wall plates can operate. */
  targets: readonly PlateTarget[];
  /** The post being linked by clicking in the house. */
  linking?: number;
}

/** The settings of one family of pieces. */
export interface CategoryForm {
  /** Fields shown above the exact dimensions, as the main way to size the piece. */
  sizeFields?(item: FurnitureItem): string;
  /** The fields come before the dimensions, which follow them. */
  leads?: boolean;
  /** Fields shown below the dimensions. */
  fields?(item: FurnitureItem, house: HouseAround): string;
  /** Fields too many for the first page of the inspector. */
  pages?(item: FurnitureItem): FormPage[];
  /** Label and initial value of the depth field, when depth means something else here. */
  depth?: { label: string; value?(item: FurnitureItem): number };
  /** Width and depth follow these fields and are never typed. */
  derivedSize?: boolean;
  /** Brings these fields in line with each other; `opened` when the form was just built. */
  sync(form: HTMLFormElement, kind: FurnitureKind, opened: boolean): void;
  /** Fills the controls the HTML cannot carry, once the settings show `item`. */
  initialize?(form: HTMLFormElement, item: FurnitureItem): void;
  /** Reacts to typing in one of the controls while `kind` is active. */
  input?(form: HTMLFormElement, name: string): void;
  /** Reacts to a committed change in one of this family's controls. */
  change?(form: HTMLFormElement, input: HTMLInputElement): void;
  /** Handles a click inside these fields; true when it did. */
  click?(target: HTMLElement, form: HTMLFormElement): boolean;
  /** Adds this family's fields, read from the form, to the measurements. */
  read?(data: FormData, measurements: FormMeasurements, kind: FurnitureKind): void;
  /**
   * Restores the stored metres behind untouched rounded controls.
   * Returns true when it settled the depth itself.
   */
  keepExact?(
    next: FurnitureItem,
    item: FurnitureItem,
    unchanged: Unchanged,
    form: HTMLFormElement,
  ): boolean;
}

export const cm = (meters: number) => Math.round(meters * 1000) / 10;
export const control = <T extends HTMLElement = HTMLInputElement>(
  form: HTMLFormElement,
  name: string,
) => form.elements.namedItem(name) as T | null;

/** Whether the visitor left this control on the rounded value it was shown with. */
export function untouched(field: HTMLInputElement | HTMLSelectElement): boolean {
  if (field.type === 'checkbox')
    return (field as HTMLInputElement).checked === (field as HTMLInputElement).defaultChecked;
  if (field.localName === 'select') {
    const options = [...(field as HTMLSelectElement).options];
    return field.value === (options.find((option) => option.defaultSelected) ?? options[0])?.value;
  }
  return field.value === (field as HTMLInputElement).defaultValue;
}
