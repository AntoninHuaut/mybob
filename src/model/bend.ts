import type { HouseProject, Level, Point2 } from './types';
import { ceilingHeightAt, roofWindowWells } from './ceiling';
import { pointInPolygon } from './geometry';
import { levelAbove } from './stairs';

/** More than `HEAD_CLEARANCE`: a bent view passes the edges of wells, its near corners 8 cm away. */
export const EYE_CLEARANCE = 0.1;
/** Within a head's radius the lowest ceiling counts whole; further out, less by the metre. */
const HEAD_RADIUS = 0.1;
const ALLOWANCE_PER_METRE = 2.5;
const SAMPLE_REACH = 0.4;
const SAMPLE_STEP = 0.025;
const DIRECTIONS = Array.from({ length: 8 }, (_, i): Point2 => [
  Math.cos((i * Math.PI) / 4),
  Math.sin((i * Math.PI) / 4),
]);

/**
 * How far a visitor on `level` must lower their eyes, standing at height `eye` (absolute) over
 * a point. Only a stair leads the eyes above a slope: everywhere `headroomStep` lets them
 * walk, this is 0. In a stairwell, the ceiling is the level above's.
 */
export function visitBend(
  project: HouseProject,
  level: Level,
): (point: Point2, eye: number) => number {
  const above = levelAbove(project, level);
  const ceilingsOf = (target: Level | undefined) => {
    if (!target?.ceilingSlopes?.length) return undefined;
    const { cutouts, surfaces } = roofWindowWells(project, target);
    const inside = (point: Point2) => pointInPolygon(point, target.outline);
    const slope = (point: Point2) =>
      inside(point) ? target.elevation + ceilingHeightAt(target, point) : Infinity;
    const withWells = (point: Point2) =>
      cutouts.reduce(
        (height, cutout, i) =>
          pointInPolygon(point, cutout)
            ? Math.max(height, target.elevation + surfaces[i](...point))
            : height,
        slope(point),
      );
    return { slope, withWells };
  };
  const own = ceilingsOf(level);
  const upper = ceilingsOf(above);
  return (point, eye) => {
    const climbing =
      above !== undefined &&
      (eye > above.elevation || !!above.floorVoids?.some((hole) => pointInPolygon(point, hole)));
    const ceilings = climbing ? upper : own;
    if (!ceilings || ceilings.slope(point) >= eye) return 0;
    let highest = ceilings.withWells(point);
    for (const [dx, dz] of DIRECTIONS)
      for (let d = SAMPLE_STEP; d <= SAMPLE_REACH; d += SAMPLE_STEP)
        highest = Math.min(
          highest,
          ceilings.withWells([point[0] + dx * d, point[1] + dz * d]) +
            ALLOWANCE_PER_METRE * Math.max(0, d - HEAD_RADIUS),
        );
    return Math.max(0, eye + EYE_CLEARANCE - highest);
  };
}
