import type { Point2 } from '../../model/types';
import type { FurnitureInput, FurnitureItem, FurnitureKind } from '../model';

/** Seat chairs around a table, or stand a TV on a TV unit. */
export type CategoryAction = 'table-chairs' | 'add-tv';

export interface FurniturePreset {
  name: string;
  /** Category name in the type menu. */
  label: string;
  width: number;
  depth: number;
  height: number;
  elevation?: number;
  tvDiagonalInches?: number;
  /** Extra actions offered on a selected piece of this category. */
  actions?: readonly CategoryAction[];
  /** Smallest accepted dimension and its message, when it differs from 5 cm. */
  minDimension?: { size: number; message: string };
}

export type CategoryField =
  | 'sofa'
  | 'dressing'
  | 'kitchen'
  | 'showerTray'
  | 'showerPanels'
  | 'showerPanelSpans'
  | 'tvDiagonalInches';

/** A solid part of a piece, heights relative to the piece's base. */
export interface SolidVolume {
  polygon: Point2[];
  bottom: number;
  top: number;
}

/** Pure data rules of one family of categories; no DOM or Babylon here. */
export interface CategoryModel {
  presets: Partial<Record<FurnitureKind, FurniturePreset>>;
  /** Optional item fields that only this family's categories may carry. */
  fields?: readonly CategoryField[];
  /** Checks the optional fields this family owns; `owner` is false when another category carries them. */
  validate?(item: FurnitureItem, owner: boolean): void;
  /** Fills this family's defaults on a new item of one of its categories. */
  complete?(item: FurnitureItem, input: FurnitureInput): void;
  /** Convex occupied pieces, when they differ from the bounding rectangle. */
  footprintParts?(item: FurnitureItem): Point2[][] | undefined;
  /** Solid sub-volumes, when the piece is not one full-height block. */
  solidVolumes?(item: FurnitureItem): SolidVolume[] | undefined;
  /** Volumes that can block a window, when open parts of the piece cannot. */
  windowVolumes?(item: FurnitureItem): SolidVolume[];
}
