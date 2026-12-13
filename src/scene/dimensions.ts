import type { Point2 } from '../model/types';
import { bounds } from '../model/geometry';

export const OVERALL_DIMENSION_COLOR = '#4b5853';

/**
 * Overall width and depth exterior dimension chains with witness legs and 45° tick slashes
 * in the plan's XZ frame.
 */
export function overallDimensionPolylines(outline: Point2[]): Point2[][] {
  const b = bounds(outline);
  const tick = 0.1;
  const overshoot = 0.12;
  const zLine = b.maxZ + 0.6;
  const xLine = b.maxX + 0.6;
  return [
    [
      [b.minX - overshoot, zLine],
      [b.maxX + overshoot, zLine],
    ],
    [
      [b.minX, b.maxZ + 0.25],
      [b.minX, b.maxZ + 0.72],
    ],
    [
      [b.maxX, b.maxZ + 0.25],
      [b.maxX, b.maxZ + 0.72],
    ],
    [
      [b.minX - tick, zLine - tick],
      [b.minX + tick, zLine + tick],
    ],
    [
      [b.maxX - tick, zLine - tick],
      [b.maxX + tick, zLine + tick],
    ],
    [
      [xLine, b.minZ - overshoot],
      [xLine, b.maxZ + overshoot],
    ],
    [
      [b.maxX + 0.25, b.minZ],
      [b.maxX + 0.72, b.minZ],
    ],
    [
      [b.maxX + 0.25, b.maxZ],
      [b.maxX + 0.72, b.maxZ],
    ],
    [
      [xLine - tick, b.minZ - tick],
      [xLine + tick, b.minZ + tick],
    ],
    [
      [xLine - tick, b.maxZ - tick],
      [xLine + tick, b.maxZ + tick],
    ],
  ];
}
