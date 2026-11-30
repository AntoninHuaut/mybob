import {
  alongWall,
  clipToOutline,
  polygonArea,
  pointInPolygon,
  polygonInsidePolygon,
  polygonsOverlap,
  wallLength,
} from './geometry';
import { minStairSteps, stairFootprint, stairLayout } from './stairGeometry';
import type { HouseProject, Level, Point2, QuarterTurn, Stair } from './types';

export { stairFootprint };

/** Comfortable defaults: 18 cm risers, 25 cm going, 90 cm clear width. */
export const STAIR_RISER = 0.18;
export const STAIR_GOING = 0.25;
export const STAIR_WIDTH = 0.9;

const same = (a: Point2[], b: Point2[]) =>
  a.length === b.length && a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < 1e-6);

function fits(level: Level, stair: Stair) {
  if (stair.steps < minStairSteps(stair.quarterTurn))
    throw new Error(`Ce tournant demande au moins ${minStairSteps(stair.quarterTurn)} marches.`);
  if (!stairFootprint(stair).every((p) => pointInPolygon(p, level.outline)))
    throw new Error('L’escalier doit rester dans le contour de la maison.');
  if (stair.rise / stair.steps > 0.25 + 1e-9)
    throw new Error('Marches trop hautes : ajoutez des marches (25 cm au plus chacune).');
  if (crossesInteriorWall(level, stair))
    throw new Error('L’escalier ne peut pas traverser un mur.');
  return stair;
}

/** Façade walls bound the outline already; partitions are checked tread by tread. */
function crossesInteriorWall(level: Level, stair: Stair) {
  const treads = stairLayout(stair).treads.map((t) => t.polygon);
  return level.walls
    .filter((w) => !w.exterior)
    .some((wall) => {
      const half = wall.thickness / 2;
      const length = wallLength(wall);
      const body = [
        alongWall(wall, 0, -half),
        alongWall(wall, length, -half),
        alongWall(wall, length, half),
        alongWall(wall, 0, half),
      ];
      return treads.some((tread) => polygonsOverlap(tread, body, WALL_GRAZE));
    });
}

/** Penetration under 3 cm is a plan drawn to the centimetre, not a flight through a wall. */
const WALL_GRAZE = 0.03;

/** How far a rotated flight may slide to find room, in metres. */
const NUDGE_REACH = 1;
const NUDGE_STEP = 0.05;

const withStairs = (level: Level, stairs: Stair[]): Level => ({ ...level, stairs });

/** What « Escalier » places: a straight flight, or one turning a quarter on balanced treads. */
export type StairShape = 'straight' | 'quarter';

/** The quarter turn a new flight takes: turning left at the top best fits the flight's room. */
export const DEFAULT_QUARTER_TURN: QuarterTurn = { kind: 'winders', side: 'left', at: 'top' };

/** A flight whose foot is at `at`, climbing `rise` towards +x with the default proportions. */
export function placeStair(
  level: Level,
  at: Point2,
  rise: number,
  id: string,
  shape: StairShape = 'straight',
  /** The level above: a foot that does not fit slides to a place whose stairwell fits too. */
  above?: Level,
  reach = NUDGE_REACH,
): Level {
  const steps = Math.ceil(rise / STAIR_RISER - 1e-9);
  const flight = (by: Point2 = [0, 0]) =>
    fits(level, {
      id,
      start: [at[0] + by[0], at[1] + by[1]],
      end: [at[0] + by[0] + steps * STAIR_GOING, at[1] + by[1]],
      width: STAIR_WIDTH,
      steps,
      rise,
      ...(shape === 'quarter' ? { quarterTurn: { ...DEFAULT_QUARTER_TURN } } : {}),
    });
  let stair: Stair;
  try {
    stair = flight();
  } catch (error) {
    const slid = slide(reach, (by) => {
      const next = flight(by);
      if (above) checkStairwell(above, next);
      return next;
    });
    if (!slid) throw error;
    stair = slid;
  }
  return withStairs(level, [...(level.stairs ?? []), stair]);
}

export interface StairChange {
  width?: number;
  /** A new number of steps keeps the going: the flight lengthens or shortens from its foot. */
  steps?: number;
  /** A quarter turn clockwise around the foot, or the same axis climbed the other way. */
  turn?: 'quarter' | 'reverse';
  /** A move on the plan, in metres. */
  by?: Point2;
  /** The flight's shape: `null` makes it straight again, from the same foot. */
  quarterTurn?: QuarterTurn | null;
}

const FLIPPED_AT: Record<QuarterTurn['at'], QuarterTurn['at']> = {
  bottom: 'top',
  middle: 'middle',
  top: 'bottom',
};

/**
 * Applies `change` to a flight. A rotation that does not fit slides the flight to the nearest
 * valid place within 1 m; `above` adds the stairwell check to that search.
 */
export function updateStair(level: Level, id: string, change: StairChange, above?: Level): Level {
  try {
    return reshapeStair(level, id, change);
  } catch (error) {
    if (!change.turn || change.by) throw error;
    const slid = nudged(level, id, change, above);
    if (!slid) throw error;
    return slid;
  }
}

function nudged(level: Level, id: string, change: StairChange, above?: Level) {
  return slide(NUDGE_REACH, (by) => {
    const next = reshapeStair(level, id, { ...change, by });
    if (above)
      checkStairwell(
        above,
        next.stairs!.find((s) => s.id === id)!,
      );
    return next;
  });
}

/** The first result `attempt` gives for a translation, nearest first, within `reach` metres. */
function slide<T>(reach: number, attempt: (by: Point2) => T): T | undefined {
  const steps = Math.round(reach / NUDGE_STEP);
  const offsets: Point2[] = [];
  for (let i = -steps; i <= steps; i++)
    for (let j = -steps; j <= steps; j++) {
      const by: Point2 = [i * NUDGE_STEP, j * NUDGE_STEP];
      if ((i || j) && Math.hypot(...by) <= reach + 1e-9) offsets.push(by);
    }
  offsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || a[0] - b[0] || a[1] - b[1]);
  for (const by of offsets)
    try {
      return attempt(by);
    } catch {
      // Not a valid place: try the next candidate.
    }
  return undefined;
}

function reshapeStair(level: Level, id: string, change: StairChange): Level {
  const stairs = level.stairs ?? [];
  const source = stairs.find((s) => s.id === id);
  if (!source) throw new Error('Cet escalier n’existe plus.');
  const { quarterTurn: sourceTurn, ...rest } = source;
  let quarterTurn = change.quarterTurn === undefined ? sourceTurn : change.quarterTurn;
  let { start, end } = source;
  const going: Point2 = [(end[0] - start[0]) / source.steps, (end[1] - start[1]) / source.steps];
  let { width, steps } = source;
  if (change.width !== undefined) {
    if (!(change.width >= 0.5 && change.width <= 3))
      throw new Error('La largeur doit être comprise entre 50 et 300 cm.');
    width = change.width;
  }
  if (change.steps !== undefined) {
    if (!Number.isInteger(change.steps) || change.steps < 2 || change.steps > 40)
      throw new Error('Le nombre de marches doit être compris entre 2 et 40.');
    steps = change.steps;
    end = [start[0] + going[0] * steps, start[1] + going[1] * steps];
  }
  if (change.turn === 'reverse' && quarterTurn) {
    // The same footprint climbed from its top: it turns the other way, its corner flipped.
    const line = stairLayout({ ...rest, start, end, width, steps, quarterTurn }).line;
    const [from, top] = line.slice(-2);
    const run = Math.hypot(end[0] - start[0], end[1] - start[1]);
    const back = Math.hypot(from[0] - top[0], from[1] - top[1]);
    start = top;
    end = [top[0] + ((from[0] - top[0]) / back) * run, top[1] + ((from[1] - top[1]) / back) * run];
    quarterTurn = {
      ...quarterTurn,
      side: quarterTurn.side === 'left' ? 'right' : 'left',
      at: FLIPPED_AT[quarterTurn.at],
    };
  } else if (change.turn === 'reverse') [start, end] = [end, start];
  if (change.turn === 'quarter') {
    const [dx, dz] = [end[0] - start[0], end[1] - start[1]];
    end = [start[0] - dz, start[1] + dx];
  }
  if (change.by) {
    const [x, z] = change.by;
    start = [start[0] + x, start[1] + z];
    end = [end[0] + x, end[1] + z];
  }
  const stair = fits(level, {
    ...rest,
    start,
    end,
    width,
    steps,
    ...(quarterTurn ? { quarterTurn } : {}),
  });
  return withStairs(
    level,
    stairs.map((s) => (s.id === id ? stair : s)),
  );
}

export function deleteStair(level: Level, id: string): Level {
  return withStairs(
    level,
    (level.stairs ?? []).filter((s) => s.id !== id),
  );
}

/** The flight under a plan point, if any. */
export function stairAt(level: Level, at: Point2): Stair | undefined {
  return (level.stairs ?? []).find((s) => pointInPolygon(at, stairFootprint(s)));
}

/** A flight poking out of the level above by less than this share still gets its stairwell, cut. */
const MIN_STAIRWELL_SHARE = 0.75;

/** The opening a flight cuts in `above`: its footprint, cut at that level's outline, or nothing. */
export function stairwell(above: Level, stair: Stair): Point2[] | undefined {
  const footprint = stairFootprint(stair);
  if (polygonInsidePolygon(footprint, above.outline)) return footprint;
  const cut = clipToOutline(footprint, above.outline);
  if (
    cut.length >= 3 &&
    Math.abs(polygonArea(cut)) >= MIN_STAIRWELL_SHARE * Math.abs(polygonArea(footprint)) &&
    polygonInsidePolygon(cut, above.outline)
  )
    return cut;
  return undefined;
}

/** The stairwell a flight cuts in `above` must stay inside that level's outline. */
export function checkStairwell(above: Level, stair: Stair) {
  if (!stairwell(above, stair))
    throw new Error('La trémie doit rester dans le contour du niveau supérieur.');
}

/**
 * The level above each flight carries its stairwell: a flight added, moved, resized or
 * removed takes its void along, and voids drawn by hand stay as they are.
 */
export function withStairVoids(previous: HouseProject, next: HouseProject): HouseProject {
  const order = [...next.levels].sort((a, b) => a.elevation - b.elevation);
  const wells = (project: HouseProject, upperId: string, lowerId: string) => {
    const upper = project.levels.find((l) => l.id === upperId);
    return (project.levels.find((l) => l.id === lowerId)?.stairs ?? []).flatMap((stair) => {
      const well = upper && stairwell(upper, stair);
      return well ? [well] : [];
    });
  };
  let changed = false;
  const levels = next.levels.map((level) => {
    const below = order[order.indexOf(level) - 1];
    if (!below) return level;
    const before = wells(previous, level.id, below.id);
    for (const stair of next.levels.find((l) => l.id === below.id)?.stairs ?? [])
      checkStairwell(level, stair);
    const after = wells(next, level.id, below.id);
    const kept = (level.floorVoids ?? []).filter((v) => !before.some((f) => same(f, v)));
    const voids = [...kept, ...after.filter((f) => !kept.some((v) => same(f, v)))];
    const current = level.floorVoids ?? [];
    if (voids.length === current.length && voids.every((v, i) => same(v, current[i]))) return level;
    changed = true;
    return { ...level, floorVoids: voids };
  });
  return changed ? { ...next, levels } : next;
}
