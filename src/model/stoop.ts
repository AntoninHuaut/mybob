import type { HouseProject, Level, Point2 } from './types';
import { ceilingHeightAt, roofWindowWells } from './ceiling';
import { pointInPolygon } from './geometry';
import { levelAbove } from './stairs';

/** Kept between the eyes and a ceiling, in metres: the view's near corners reach 8 cm away. */
export const EYE_CLEARANCE = 0.1;
/** Within a head's radius the eyes stand under the lowest ceiling; further out they rise with distance. */
const HEAD_RADIUS = 0.1;
const RISE = 2.5;
const REACH = 0.4;
const STEP = 0.025;
const DIRECTIONS = Array.from({ length: 8 }, (_, i): Point2 => [
  Math.cos((i * Math.PI) / 4),
  Math.sin((i * Math.PI) / 4),
]);

/**
 * How far a visitor on `level` must lower their eyes, standing at height `eye` (absolute) over
 * a point: under a slope a stair leads to, the head would go through. In a stairwell, the
 * ceiling is the next floor's.
 */
export function visitStoop(
  project: HouseProject,
  level: Level,
): (point: Point2, eye: number) => number {
  const above = levelAbove(project, level);
  const ceilingOf = (space: Level | undefined) => {
    if (!space?.ceilingSlopes?.length) return undefined;
    const { cutouts, surfaces } = roofWindowWells(project, space);
    return (point: Point2) => {
      if (!pointInPolygon(point, space.outline)) return Infinity;
      const wells = surfaces.filter((_, i) => pointInPolygon(point, cutouts[i]));
      return (
        space.elevation +
        Math.max(ceilingHeightAt(space, point), ...wells.map((surface) => surface(...point)))
      );
    };
  };
  const own = ceilingOf(level);
  const upper = ceilingOf(above);
  return (point, eye) => {
    const inStairwell = above?.floorVoids?.some((hole) => pointInPolygon(point, hole));
    const ceiling = inStairwell ? upper : own;
    if (!ceiling) return 0;
    let highest = ceiling(point);
    for (const [dx, dz] of DIRECTIONS)
      for (let d = STEP; d <= REACH; d += STEP)
        highest = Math.min(
          highest,
          ceiling([point[0] + dx * d, point[1] + dz * d]) + RISE * Math.max(0, d - HEAD_RADIUS),
        );
    return Math.max(0, eye + EYE_CLEARANCE - highest);
  };
}
