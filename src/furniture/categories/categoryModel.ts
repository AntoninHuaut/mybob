import type { Point2, RoomFloorFinish } from '../../model/types';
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
  /** Colour of a new piece, when the neutral default would look wrong. */
  color?: string;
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

/** What a params codec writes into a share link; the link's packer satisfies it. */
export interface ParamsWriter {
  u(value: number): void;
  mm(value: number): void;
  b(value: boolean): void;
  color(hex: string): void;
  oneOf<T extends string>(list: readonly T[], value: T): void;
  optOneOf<T extends string>(list: readonly T[], value: T | undefined): void;
}
/** What a params codec reads from a share link; a malformed value ends in `fail`. */
export interface ParamsReader {
  u(): number;
  mm(): number;
  b(): boolean;
  color(): string;
  count(max: number): number;
  oneOf<T extends string>(list: readonly T[]): T;
  optOneOf<T extends string>(list: readonly T[]): T | undefined;
  fail(message: string): never;
}
/** Wire form of one category's parameters in a share link, declared next to its schema. */
export interface ParamsCodec<P> {
  pack(writer: ParamsWriter, params: P): void;
  unpack(reader: ParamsReader): P;
}
/** A codec for parameters an item may omit: a presence flag, then the parameters. */
export const optionalCodec = <P>(codec: ParamsCodec<P>): ParamsCodec<P | undefined> => ({
  pack(writer, params) {
    writer.b(params !== undefined);
    if (params !== undefined) codec.pack(writer, params);
  },
  unpack: (reader) => (reader.b() ? codec.unpack(reader) : undefined),
});
/** Erases a category's parameter type so the registry can hold every codec. */
export const anyParamsCodec = <P>(codec: ParamsCodec<P>) =>
  codec as unknown as ParamsCodec<FurnitureParams | undefined>;

/**
 * Parameters added to a category once links of it were shared: written at the end of a link, and
 * only for the pieces that use them, so every earlier link keeps its bytes.
 */
export interface ParamsExtras<P> {
  used(params: P | undefined): boolean;
  pack(writer: ParamsWriter, params: P): void;
  /** The parameters completed with the extras; `params` is what the codec read. */
  unpack(reader: ParamsReader, params: P | undefined): P;
}
/** Erases a category's parameter type, like `anyParamsCodec`. */
export const anyParamsExtras = <P>(extras: ParamsExtras<P>) =>
  extras as unknown as ParamsExtras<FurnitureParams>;

/** Pure data rules of one family of categories; no DOM or Babylon here. */
export interface CategoryModel {
  presets: Partial<Record<FurnitureKind, FurniturePreset>>;
  /** Surface maps to prepare alongside the room floors. */
  floorFinish?(item: FurnitureItem): RoomFloorFinish | undefined;
  /** Share-link wire of the parameters, for a family whose items carry any. */
  codec?: ParamsCodec<FurnitureParams | undefined>;
  extras?: ParamsExtras<FurnitureParams>;
  /** Checks the parameters of an item of this family. */
  validate?(item: FurnitureItem): void;
  /** Fills this family's defaults on a new item of one of its categories. */
  complete?(item: FurnitureItem, input: FurnitureInput): void;
  /** Convex occupied pieces, when they differ from the bounding rectangle. */
  footprintParts?(item: FurnitureItem): Point2[][] | undefined;
  /** Solid sub-volumes, when the piece is not one full-height block. */
  solidVolumes?(item: FurnitureItem): SolidVolume[] | undefined;
  /** Other pieces may be placed under its overhanging parts, clear of the solid ones. */
  shelters?: boolean;
  /** Seen from above it is round: its contact shadow is too. */
  round?: boolean;
  /** Foliage: « Matière » would change nothing, so it is not offered. */
  fixedSurface?: boolean;
  /** Volumes that can block a window, when open parts of the piece cannot. */
  windowVolumes?(item: FurnitureItem): SolidVolume[];
}
