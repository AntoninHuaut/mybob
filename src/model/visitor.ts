import { ceilingHeightAt } from './ceiling';
import { distanceToPolygonBoundary, groundElevationAt, pointInPolygon } from './geometry';
import { stairFootprint, stairLayout, stairUnderside } from './stairGeometry';
import type { Level, Point2, ProjectSite, Stair } from './types';

export const VISITOR_RADIUS = 0.17;
export const VISITOR_CLEARANCE = VISITOR_RADIUS + 0.025;

/** Gap kept between the eyes and a sloping ceiling, in metres. */
export const HEAD_CLEARANCE = 0.05;

/** Highest riser taken in one step; a tread further up is passed under, or stops the visitor. */
export const STEP_UP = 0.45;

/** The body collides up to 1.60 m, whatever the eye height: lower boards would lift it. */
const BODY_CLEARANCE = 1.65;

/** Rounding slack so a move along an eave keeps its clearance. */
const CLEARANCE_EPSILON = 1e-6;

/** Ceiling height above the ground under `point`, in metres. */
export function headroomAt(level: Level, site: ProjectSite | undefined, point: Point2): number {
  return level.elevation + ceilingHeightAt(level, point) - groundElevationAt(level, site, point);
}

/** The tread of an open flight over `point`, when a visitor coming from `from` is under it. */
function treadOverhead(stair: Stair, from: Point2, point: Point2, feet: number) {
  if (!stair.open) return undefined;
  const { treads } = stairLayout(stair);
  const treadAt = (p: Point2) => treads.find(({ polygon }) => pointInPolygon(p, polygon));
  const current = treadAt(from);
  if (current && Math.abs(current.top - feet) <= STEP_UP) return undefined;
  const next = treadAt(point);
  return next && next.top - feet > STEP_UP ? next : undefined;
}

/** Max distance ahead of a flight's top edge cleared as a bent approach under a slope. */
const APPROACH_MAX = 3;
const APPROACH_STEP = 0.05;

/**
 * Whether `point` lies on a flight going down from `level`, or in the bent approach strip
 * linking its top edge to standing headroom when the flight arrives under a sloping ceiling.
 */
function inDescentPassage(
  level: Level,
  site: ProjectSite | undefined,
  flightsBelow: Stair[],
  needed: number,
  point: Point2,
): boolean {
  for (const stair of flightsBelow) {
    const { line, footprint } = stairLayout(stair);
    if (
      pointInPolygon(point, footprint) ||
      distanceToPolygonBoundary(point, footprint) <= VISITOR_RADIUS
    )
      return true;
    const [beforeTop, top] = line.slice(-2);
    const run = Math.hypot(top[0] - beforeTop[0], top[1] - beforeTop[1]);
    if (run <= 1e-6 || headroomAt(level, site, top) >= needed) continue;
    const out: Point2 = [(top[0] - beforeTop[0]) / run, (top[1] - beforeTop[1]) / run];
    const [x, z] = [point[0] - top[0], point[1] - top[1]];
    const along = x * out[0] + z * out[1];
    const across = Math.abs(x * out[1] - z * out[0]);
    if (along < 0 || across > stair.width / 2 + VISITOR_RADIUS) continue;
    let reach = 0;
    for (let d = APPROACH_STEP; d <= APPROACH_MAX; d += APPROACH_STEP) {
      reach = d;
      const sample: Point2 = [top[0] + out[0] * d, top[1] + out[1] * d];
      if (!pointInPolygon(sample, level.outline) || headroomAt(level, site, sample) >= needed)
        break;
    }
    if (along <= reach + VISITOR_RADIUS) return true;
  }
  return false;
}

/**
 * The part of a horizontal step a visitor of `eyeHeight` may take under sloping ceilings
 * and open flights. `feet` is their height above the floor.
 * The body's leading edge (`VISITOR_RADIUS` ahead) is sampled, not only its centre. A move
 * that would lower the headroom below the eyes is refused; a diagonal one keeps the axis
 * that does not, so the visitor slides along the eave. Moving towards more headroom always
 * passes, so a visitor already too low can leave. Flights in `flightsBelow` arriving under a
 * slope keep their footprint and approach strip passable so the visitor can bend and walk down.
 */
export function headroomStep(
  level: Level,
  site: ProjectSite | undefined,
  from: Point2,
  step: Point2,
  eyeHeight: number,
  feet = 0,
  flightsBelow: Stair[] = [],
): Point2 {
  const flights = (level.stairs ?? []).filter((stair) => stair.open);
  if (!level.ceilingSlopes?.length && !flights.length) return step;
  const needed = eyeHeight + HEAD_CLEARANCE;
  const underFlights = (points: Point2[]) =>
    Math.min(
      ...flights.flatMap((stair) =>
        points.map((point) => {
          const tread = treadOverhead(stair, from, point, feet);
          return tread ? stairUnderside(stair, tread) - feet : Infinity;
        }),
      ),
    );
  const allowed = (dx: number, dz: number) => {
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) return true;
    const reach = (length + VISITOR_RADIUS) / length;
    const target: Point2 = [from[0] + dx * reach, from[1] + dz * reach];
    if (!pointInPolygon(target, level.outline)) return true;
    const clearance = headroomAt(level, site, target);
    const here = () =>
      headroomAt(level, site, [
        from[0] + (dx / length) * VISITOR_RADIUS,
        from[1] + (dz / length) * VISITOR_RADIUS,
      ]);
    if (
      clearance < needed &&
      clearance < here() - CLEARANCE_EPSILON &&
      !inDescentPassage(level, site, flightsBelow, needed, target)
    )
      return false;
    // Boards may be low on one side only: the body's width is sampled too.
    const shoulders = [-VISITOR_RADIUS, 0, VISITOR_RADIUS].map((r): Point2 => [
      target[0] - (dz / length) * r,
      target[1] + (dx / length) * r,
    ]);
    const boards = underFlights(shoulders);
    return boards >= Math.max(needed, BODY_CLEARANCE) || boards >= underFlights([from]);
  };
  return slide(step, allowed);
}

/** How far before a flight's top edge, and beside its clear lane, a visitor is led into it. */
const LEAD_IN = 0.7;
const LEAD_ASIDE = 0.35;

/**
 * A step heading down a flight from beside its clear lane, turned towards that lane: the end
 * of a wall or a newel post at the top edge would otherwise hold the visitor there.
 */
export function leadIntoFlight(from: Point2, step: Point2, flightsBelow: Stair[]): Point2 {
  const length = Math.hypot(step[0], step[1]);
  for (const stair of flightsBelow) {
    const [beforeTop, top] = stairLayout(stair).line.slice(-2);
    const run = Math.hypot(top[0] - beforeTop[0], top[1] - beforeTop[1]);
    if (run <= 1e-6) continue;
    const down: Point2 = [(beforeTop[0] - top[0]) / run, (beforeTop[1] - top[1]) / run];
    const [x, z] = [from[0] - top[0], from[1] - top[1]];
    const before = -(x * down[0] + z * down[1]);
    const across = x * down[1] - z * down[0];
    const aside = Math.abs(across) - Math.max(0, stair.width / 2 - VISITOR_CLEARANCE);
    const ahead = step[0] * down[0] + step[1] * down[1];
    if (before < -LEAD_IN || before > LEAD_IN || aside <= 0 || aside > LEAD_ASIDE) continue;
    if (ahead < length / 2) continue;
    const back = -Math.sign(across) * Math.min(aside, length);
    return [down[0] * ahead + down[1] * back, down[1] * ahead - down[0] * back];
  }
  return step;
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

/** Behind the foot of a flight, across its width: where it is walked on and off. */
function behindFoot(stair: Stair, point: Point2) {
  const [foot, next] = stairLayout(stair).line;
  const length = Math.hypot(next[0] - foot[0], next[1] - foot[1]);
  const d: Point2 = [(next[0] - foot[0]) / length, (next[1] - foot[1]) / length];
  const [x, z] = [point[0] - foot[0], point[1] - foot[1]];
  return x * d[0] + z * d[1] <= 0 && Math.abs(x * d[1] - z * d[0]) <= stair.width / 2;
}

/**
 * The part of a horizontal step that cannot end in a fall around stairs: nobody walks into
 * a hole (a floor void with none of the level's own treads over it, such as a stairwell, or
 * only those of an open flight they are under),
 * and a visitor raised on a flight stays on it until back near the floor, or steps off
 * behind its foot: the collider rests on the next tread's edge there. `feet` is their height
 * above the floor. The body's leading edge is sampled along the step and along each of its
 * axes (the collider can turn a step into either one); a visitor already over a hole can
 * leave it. `flightsBelow` climb to this level through its voids: walked down, they are no
 * hole, and a visitor lowered on one stays on it until back near the floor.
 */
export function stairStep(
  level: Level,
  from: Point2,
  step: Point2,
  feet: number,
  flightsBelow: Stair[] = [],
): Point2 {
  const footprints = (stairs: Stair[]) =>
    stairs.map((stair) => ({ stair, footprint: stairFootprint(stair) }));
  const flights = footprints(level.stairs ?? []);
  const descents = footprints(flightsBelow);
  const onTreads = (point: Point2) =>
    descents.some((f) => pointInPolygon(point, f.footprint)) ||
    flights.some(
      (f) => pointInPolygon(point, f.footprint) && !treadOverhead(f.stair, from, point, feet),
    );
  const hole = (point: Point2) =>
    (level.floorVoids ?? []).some((polygon) => pointInPolygon(point, polygon)) && !onTreads(point);
  const guardHoles = !!level.floorVoids?.length && !hole(from);
  const raisedOn = feet > RAISED ? flights.filter((f) => pointInPolygon(from, f.footprint)) : [];
  const loweredOn = feet < -RAISED ? descents.filter((f) => pointInPolygon(from, f.footprint)) : [];
  if (!guardHoles && !raisedOn.length && !loweredOn.length) return step;
  const clear = (dx: number, dz: number) => {
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) return true;
    const reach = (length + VISITOR_RADIUS) / length;
    const target: Point2 = [from[0] + dx * reach, from[1] + dz * reach];
    return (
      !(guardHoles && hole(target)) &&
      (!raisedOn.length ||
        raisedOn.some((f) => pointInPolygon(target, f.footprint) || behindFoot(f.stair, target))) &&
      (!loweredOn.length || loweredOn.some((f) => pointInPolygon(target, f.footprint)))
    );
  };
  return slide(step, (dx, dz) => clear(dx, dz) && clear(dx, 0) && clear(0, dz));
}
