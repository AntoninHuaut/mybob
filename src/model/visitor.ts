import { ceilingHeightAt } from './ceiling';
import { distanceToPolygonBoundary, groundElevationAt, pointInPolygon } from './geometry';
import { stairFootprint } from './stairGeometry';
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
  return slide(step, allowed);
}

/** The whole step if allowed, else the one of its axes that is: along an edge, not into it. */
function slide(step: Point2, allowed: (dx: number, dz: number) => boolean): Point2 {
  if (allowed(step[0], step[1])) return step;
  if (step[0] && allowed(step[0], 0)) return [step[0], 0];
  if (step[1] && allowed(0, step[1])) return [0, step[1]];
  return [0, 0];
}

/** Feet higher than this above the floor, on a flight: leaving its side would be a fall. */
const RAISED = 0.25;

/** Over a flight of the level, or leaning on its edge. */
export function onFlight(level: Level, point: Point2) {
  return (level.stairs ?? []).some((stair) => {
    const footprint = stairFootprint(stair);
    return (
      pointInPolygon(point, footprint) ||
      distanceToPolygonBoundary(point, footprint) <= VISITOR_RADIUS
    );
  });
}

/**
 * The part of a horizontal step that cannot end in a fall around stairs: nobody walks into
 * a floor void, such as a stairwell, and a visitor raised on a flight stays on it until back
 * near the floor. `feet` is their height above the floor. The body's leading edge is
 * sampled along the step and along each of its axes (the collider can turn a step into
 * either one); a visitor already in a void can leave it.
 */
export function stairStep(level: Level, from: Point2, step: Point2, feet: number): Point2 {
  const voids = (level.floorVoids ?? []).filter((hole) => !pointInPolygon(from, hole));
  const raisedOn =
    feet > RAISED
      ? (level.stairs ?? []).map(stairFootprint).filter((f) => pointInPolygon(from, f))
      : [];
  if (!voids.length && !raisedOn.length) return step;
  const clear = (dx: number, dz: number) => {
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) return true;
    const reach = (length + VISITOR_RADIUS) / length;
    const target: Point2 = [from[0] + dx * reach, from[1] + dz * reach];
    return (
      !voids.some((hole) => pointInPolygon(target, hole)) &&
      (!raisedOn.length || raisedOn.some((f) => pointInPolygon(target, f)))
    );
  };
  return slide(step, (dx, dz) => clear(dx, dz) && clear(dx, 0) && clear(0, dz));
}
