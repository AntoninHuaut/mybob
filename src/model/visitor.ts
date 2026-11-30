import { ceilingHeightAt } from './ceiling';
import { groundElevationAt, pointInPolygon } from './geometry';
import type { Level, Point2, ProjectSite } from './types';

export const VISITOR_RADIUS = 0.17;
export const VISITOR_CLEARANCE = VISITOR_RADIUS + 0.025;

/** Gap kept between the eyes and a sloping ceiling, in metres. */
export const HEAD_CLEARANCE = 0.05;

/** Rounding slack so a move along an eave keeps its clearance. */
const CLEARANCE_EPSILON = 1e-6;

/** Ceiling height above the ground under `point`, in metres. */
export function headroomAt(level: Level, site: ProjectSite | undefined, point: Point2): number {
  return level.elevation + ceilingHeightAt(level, point) - groundElevationAt(level, site, point);
}

/**
 * The part of a horizontal step a visitor of `eyeHeight` may take under sloping ceilings.
 * The body's leading edge (`VISITOR_RADIUS` ahead) is sampled, not only its centre. A move
 * that would lower the headroom below the eyes is refused; a diagonal one keeps the axis
 * that does not, so the visitor slides along the eave. Moving towards more headroom always
 * passes, so a visitor already too low can leave.
 */
export function headroomStep(
  level: Level,
  site: ProjectSite | undefined,
  from: Point2,
  step: Point2,
  eyeHeight: number,
): Point2 {
  if (!level.ceilingSlopes?.length) return step;
  const needed = eyeHeight + HEAD_CLEARANCE;
  const allowed = (dx: number, dz: number) => {
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) return true;
    const reach = (length + VISITOR_RADIUS) / length;
    const target: Point2 = [from[0] + dx * reach, from[1] + dz * reach];
    if (!pointInPolygon(target, level.outline)) return true;
    const clearance = headroomAt(level, site, target);
    if (clearance >= needed) return true;
    const here = headroomAt(level, site, [
      from[0] + (dx / length) * VISITOR_RADIUS,
      from[1] + (dz / length) * VISITOR_RADIUS,
    ]);
    return clearance >= here - CLEARANCE_EPSILON;
  };
  if (allowed(step[0], step[1])) return step;
  if (step[0] && allowed(step[0], 0)) return [step[0], 0];
  if (step[1] && allowed(0, step[1])) return [0, step[1]];
  return [0, 0];
}
