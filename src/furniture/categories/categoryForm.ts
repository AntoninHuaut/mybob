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

/**
 * Dialog fields of one family. Every family's fields are rendered once in the add and edit
 * dialogs and toggled by `sync`, so native controls survive a category change.
 */
export interface CategoryForm {
  /** Fields shown above the exact dimensions, as the main way to size the piece. */
  sizeFields?(item: FurnitureItem): string;
  /** Fields shown below the dimensions. */
  fields?(item: FurnitureItem, targets: readonly PlateTarget[]): string;
  /** Label and initial value of the depth field, when depth means something else here. */
  depth?: { label: string; value?(item: FurnitureItem): number };
  /** Width and depth follow these fields and are never typed. */
  derivedSize?: boolean;
  /** Shows and enables these fields for `kind`, or hides and disables them when undefined. */
  sync(form: HTMLFormElement, kind: FurnitureKind | undefined, reset: boolean): void;
  /** Fills the controls the HTML cannot carry, once the edit dialog shows `item`. */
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
