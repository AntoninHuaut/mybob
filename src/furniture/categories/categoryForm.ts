import type { FurnitureItem, FurnitureKind, FurnitureParams } from '../model';
import type { PlateTarget } from './wall-plate/controls';

/** Measurements read from a dialog, in metres; `params` stays undefined unless the category sets it. */
export interface FormMeasurements {
  width: number;
  depth: number;
  height: number;
  elevation?: number;
  params?: FurnitureParams;
}

/** Tells whether a control still shows its initial, rounded value. */
export type Unchanged = (name: string) => boolean;

/** Fields that get a page of their own in the inspector; the add dialog shows them in a row. */
export interface FormPage {
  title: string;
  /** Attribute by which `sync` finds the fieldset around `body`. */
  marker: string;
  body: string;
  /** Rarely needed: the add dialog folds it under « Avancé ». */
  advanced?: boolean;
}

/**
 * Fields of one family. The add dialog renders every family's once and toggles them with `sync`, so
 * native controls survive a category change; the settings render the piece's own.
 */
export interface CategoryForm {
  /** Fields shown above the exact dimensions, as the main way to size the piece. */
  sizeFields?(item: FurnitureItem): string;
  /** Fields shown below the dimensions. */
  fields?(item: FurnitureItem, targets: readonly PlateTarget[]): string;
  /** Fields too many for the first page of the inspector. */
  pages?(item: FurnitureItem): FormPage[];
  /** Label and initial value of the depth field, when depth means something else here. */
  depth?: { label: string; value?(item: FurnitureItem): number };
  /** Width and depth follow these fields and are never typed. */
  derivedSize?: boolean;
  /** Shows and enables these fields for `kind`, or hides and disables them when undefined. */
  sync(form: HTMLFormElement, kind: FurnitureKind | undefined, reset: boolean): void;
  /** Fills the controls the HTML cannot carry, once the settings show `item`. */
  initialize?(form: HTMLFormElement, item: FurnitureItem): void;
  /** Puts back a fresh preset's values when the add dialog switches category. */
  reset?(form: HTMLFormElement, preset: FurnitureItem, active: boolean): void;
  /** Reacts to typing in one of the dialog's controls while `kind` is active. */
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
