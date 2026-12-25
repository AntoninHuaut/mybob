import type { LightGap } from './lightPortals';
import { OUTSIDE_ZONE, type RoomZones } from './roomZones';
import type { Point2 } from './types';

/** Cells along each side of the grid. */
export const LAMP_CELLS = 32;
/** How far around the plan the cells stay small; the outer ones go on without end. */
const AROUND = 8;
/** How far a gap's soft edge reaches past the gap itself: the radius of the lamp. */
export const LAMP_RADIUS = 0.13;
/** A pixel takes the cell of a point up to this far from it, off the surface it lies on. */
export const BESIDE_SURFACE = 0.06;

/** [first column, first row, last column, last row] */
type Span = [number, number, number, number];

/** A coarse grid over the plan and its surroundings, to know which lamps can light a place. */
export interface LampCells {
  origin: Point2;
  /** Size of a cell. */
  size: Point2;
  /** The cells each zone covers. */
  spans: Map<number, Span>;
}

/** `lit` is the plan with each wall square given to a zone, as the shader reads it. */
export function lampCells(zones: RoomZones, lit: Uint8Array): LampCells {
  const { step, width, height } = zones;
  const origin: Point2 = [zones.origin[0] - AROUND, zones.origin[1] - AROUND];
  const size: Point2 = [
    (width * step + 2 * AROUND) / LAMP_CELLS,
    (height * step + 2 * AROUND) / LAMP_CELLS,
  ];
  const spans = new Map<number, Span>();
  lit.forEach((zone, at) => {
    const column = Math.floor((AROUND + ((at % width) + 0.5) * step) / size[0]);
    const row = Math.floor((AROUND + (Math.floor(at / width) + 0.5) * step) / size[1]);
    const span = spans.get(zone);
    if (!span) spans.set(zone, [column, row, column, row]);
    else {
      span[0] = Math.min(span[0], column);
      span[1] = Math.min(span[1], row);
      span[2] = Math.max(span[2], column);
      span[3] = Math.max(span[3], row);
    }
  });
  // A square is read at its centre above, and may spill into the next cell.
  for (const span of spans.values()) {
    span[0] = Math.max(0, span[0] - 1);
    span[1] = Math.max(0, span[1] - 1);
    span[2] = Math.min(LAMP_CELLS - 1, span[2] + 1);
    span[3] = Math.min(LAMP_CELLS - 1, span[3] + 1);
  }
  spans.set(OUTSIDE_ZONE, [0, 0, LAMP_CELLS - 1, LAMP_CELLS - 1]);
  return { origin, size, spans };
}

/** Far enough for any plot: the outer cells hold all that lies beyond the grid. */
const ENDLESS = 1e4;

/** The corners of a cell, with the margin a pixel may be off it. */
export function cellCorners({ origin, size }: LampCells, column: number, row: number): Point2[] {
  const side = (axis: 0 | 1, at: number): Point2 => [
    at === 0 ? -ENDLESS : origin[axis] + at * size[axis] - BESIDE_SURFACE,
    at === LAMP_CELLS - 1 ? ENDLESS : origin[axis] + (at + 1) * size[axis] + BESIDE_SURFACE,
  ];
  const [[x0, x1], [z0, z1]] = [side(0, column), side(1, row)];
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
}

/** Whether a cell comes within `reach` of a lamp. */
export function withinReach([x, z]: Point2, reach: number, corners: Point2[]): boolean {
  const [[x0, z0], , [x1, z1]] = corners;
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) < reach;
}

/**
 * The test for whether a lamp's light through `gap` may reach a cell. It never misses a lit cell,
 * and may keep a dark one: it only compares the cell with the beam's three sides, on the plan.
 */
export function beamReaches(lamp: Point2, { a, b }: LightGap): (corners: Point2[]) => boolean {
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uz] = [(b[0] - a[0]) / width, (b[1] - a[1]) / width];
  const from: Point2 = [a[0] - ux * LAMP_RADIUS, a[1] - uz * LAMP_RADIUS];
  const to: Point2 = [b[0] + ux * LAMP_RADIUS, b[1] + uz * LAMP_RADIUS];
  /** Positive on the side of `inside`. */
  const halfPlane = (p: Point2, q: Point2, inside: Point2) => {
    const value = ([x, z]: Point2) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]);
    const sign = Math.sign(value(inside));
    return (point: Point2) => value(point) * sign;
  };
  const toLamp = halfPlane(from, to, lamp);
  // A lamp in the gap's own plane sends light everywhere past it.
  const sides =
    toLamp(lamp) < 0.01
      ? []
      : [(point: Point2) => -toLamp(point), halfPlane(lamp, from, to), halfPlane(lamp, to, from)];
  return (corners) => sides.every((side) => corners.some((corner) => side(corner) >= 0));
}
