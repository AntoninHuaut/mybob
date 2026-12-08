import type { Point2 } from '../../model/types';
import type { FurnitureInput, FurnitureItem, FurnitureKind, FurnitureParams } from '../model';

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
  /** Parameters of a new piece of this category, when it has defaults. */
  params?: FurnitureParams;
  /** Extra actions offered on a selected piece of this category. */
  actions?: readonly CategoryAction[];
  /** Smallest accepted dimension and its message, when it differs from 5 cm. */
  minDimension?: { size: number; message: string };
}

/** A solid part of a piece, heights relative to the piece's base. */
export interface SolidVolume {
  polygon: Point2[];
  bottom: number;
  top: number;
}

/** Pure data rules of one family of categories; no DOM or Babylon here. */
export interface CategoryModel {
  presets: Partial<Record<FurnitureKind, FurniturePreset>>;
  /** Checks the parameters of an item of this family. */
  validate?(item: FurnitureItem): void;
  /** Fills this family's defaults on a new item of one of its categories. */
  complete?(item: FurnitureItem, input: FurnitureInput): void;
  /** Convex occupied pieces, when they differ from the bounding rectangle. */
  footprintParts?(item: FurnitureItem): Point2[][] | undefined;
  /** Solid sub-volumes, when the piece is not one full-height block. */
  solidVolumes?(item: FurnitureItem): SolidVolume[] | undefined;
  /** Volumes that can block a window, when open parts of the piece cannot. */
  windowVolumes?(item: FurnitureItem): SolidVolume[];
}
