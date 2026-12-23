import {
  alongWall,
  pointInPolygon,
  polygonInsidePolygon,
  polygonOverlapArea,
  polygonsOverlap,
  wallLength,
} from './geometry';
import { deriveRooms } from './roomDerivation';
import { minStairSteps, stairFootprint, stairLayout } from './stairGeometry';
import type { HouseProject, Level, Point2, QuarterTurn, Stair } from './types';

export { stairFootprint };

/** Comfortable defaults: 18 cm risers, 25 cm going, 90 cm clear width. */
export const STAIR_RISER = 0.18;
export const STAIR_GOING = 0.25;
export const STAIR_WIDTH = 0.9;
/** The goings a length may give, from a steep cellar flight to a gentle one. */
const MIN_GOING = 0.15;
const MAX_GOING = 0.4;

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
      return treads.some((tread) => polygonsOverlap(tread, body));
    });
}

/** How far a rotated flight may slide to find room, in metres. */
const NUDGE_REACH = 1;
const NUDGE_STEP = 0.05;

const withStairs = (level: Level, stairs: Stair[]): Level => ({ ...level, stairs });

/** What « Escalier » places: a straight flight, or one turning a quarter on balanced treads. */
export type StairShape = 'straight' | 'quarter';
/** « Escalier »'s choices: a flight, or a hatch through the floor with no flight under it. */
export type StairTool = StairShape | 'hatch';

/** The quarter turn a new flight takes: turning left at the top best fits the flight's room. */
export const DEFAULT_QUARTER_TURN: QuarterTurn = { kind: 'winders', side: 'left', at: 'top' };

/** Unit steps of the four ways a new flight may climb, clockwise on the plan from +x. */
const HEADINGS: Point2[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/** A flight of the default proportions, its foot at `at`, `heading` quarter turns from +x. */
function newStair(at: Point2, rise: number, id: string, shape: StairShape, heading: number): Stair {
  const steps = Math.ceil(rise / STAIR_RISER - 1e-9);
  const [dx, dz] = HEADINGS[heading];
  return {
    id,
    start: at,
    end: [at[0] + dx * steps * STAIR_GOING, at[1] + dz * steps * STAIR_GOING],
    width: STAIR_WIDTH,
    steps,
    rise,
    ...(shape === 'quarter' ? { quarterTurn: { ...DEFAULT_QUARTER_TURN } } : {}),
  };
}

/** A flight whose foot is at `at`, climbing `rise` towards +x unless a `heading` turns it. */
export function placeStair(
  level: Level,
  at: Point2,
  rise: number,
  id: string,
  shape: StairShape = 'straight',
  heading = 0,
): Level {
  const stair = fits(level, newStair(at, rise, id, shape, heading));
  return withStairs(level, [...(level.stairs ?? []), stair]);
}

/**
 * The flight « Escalier » would place with its foot at `at`, and why it cannot stand there if
 * so. Without a `heading`, the first of the four ways that fits both levels.
 */
export function proposeStair(
  level: Level,
  above: Level,
  at: Point2,
  shape: StairShape,
  heading?: number,
): { stair: Stair; heading: number; error?: unknown } {
  const ways = heading === undefined ? HEADINGS.map((_, way) => way) : [heading];
  const rise = above.elevation - level.elevation;
  const proposals = ways.map((way) => {
    const stair = newStair(at, rise, 'preview', shape, way);
    try {
      checkStairwell(above, fits(level, stair), hatchesOver(above, level));
      return { stair, heading: way };
    } catch (error) {
      return { stair, heading: way, error };
    }
  });
  return proposals.find((proposal) => !proposal.error) ?? proposals[0];
}

export interface StairChange {
  width?: number;
  /** A new number of steps keeps the going: the flight lengthens or shortens from its foot. */
  steps?: number;
  /** The run from the foot, in metres: the steps keep their number, the going follows. */
  length?: number;
  /** A quarter turn clockwise around the foot, or the same axis climbed the other way. */
  turn?: 'quarter' | 'reverse';
  /** A move on the plan, in metres. */
  by?: Point2;
  /** The flight's shape: `null` makes it straight again, from the same foot. */
  quarterTurn?: QuarterTurn | null;
  /** Wooden boards with room below, or solid down to the floor. */
  open?: boolean;
}

const FLIPPED_AT: Record<QuarterTurn['at'], QuarterTurn['at']> = {
  bottom: 'top',
  middle: 'middle',
  top: 'bottom',
  both: 'both',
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
  const steps = Math.round(NUDGE_REACH / NUDGE_STEP);
  const offsets: Point2[] = [];
  for (let i = -steps; i <= steps; i++)
    for (let j = -steps; j <= steps; j++) {
      const by: Point2 = [i * NUDGE_STEP, j * NUDGE_STEP];
      if (i || j) if (Math.hypot(...by) <= NUDGE_REACH + 1e-9) offsets.push(by);
    }
  offsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || a[0] - b[0] || a[1] - b[1]);
  for (const by of offsets)
    try {
      const next = reshapeStair(level, id, { ...change, by });
      if (above)
        checkStairwell(
          above,
          next.stairs!.find((s) => s.id === id)!,
          hatchesOver(above, level),
        );
      return next;
    } catch {
      // Not a valid place: try the next candidate.
    }
  return undefined;
}

function reshapeStair(level: Level, id: string, change: StairChange): Level {
  const stairs = level.stairs ?? [];
  const source = stairs.find((s) => s.id === id);
  if (!source) throw new Error('Cet escalier n’existe plus.');
  const { quarterTurn: sourceTurn, open: sourceOpen, ...rest } = source;
  const open = change.open ?? sourceOpen;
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
  if (change.length !== undefined) {
    const going = change.length / steps;
    if (!(going >= MIN_GOING && going <= MAX_GOING))
      throw new Error(
        `Le giron doit rester entre ${MIN_GOING * 100} et ${MAX_GOING * 100} cm : changez le nombre de marches.`,
      );
    const run = Math.hypot(end[0] - start[0], end[1] - start[1]);
    end = [
      start[0] + ((end[0] - start[0]) / run) * change.length,
      start[1] + ((end[1] - start[1]) / run) * change.length,
    ];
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
    ...(open ? { open } : {}),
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

/** Whether the flight stands under one of `hatches`: it goes through it as it is. */
const under = (hatches: Point2[][], stair: Stair) =>
  hatches.some((hatch) => polygonOverlapArea(stairFootprint(stair), hatch) > 1e-4);

/** Whether a flight of `below` standing under a hatch of `above` arrives beside it. */
export function missesHatch(above: Level, below: Level, stair: Stair) {
  const hatches = hatchesOver(above, below);
  const top = stairLayout(stair).treads.at(-1)!.polygon;
  const middle: Point2 = [
    top.reduce((sum, p) => sum + p[0], 0) / top.length,
    top.reduce((sum, p) => sum + p[1], 0) / top.length,
  ];
  return under(hatches, stair) && !hatches.some((hatch) => pointInPolygon(middle, hatch));
}

/** The stairwell a flight cuts in `above` must stay inside that level's outline. */
export function checkStairwell(above: Level, stair: Stair, hatches: Point2[][]) {
  if (under(hatches, stair)) return;
  if (!polygonInsidePolygon(stairFootprint(stair), above.outline))
    throw new Error('La trémie doit rester dans le contour du niveau supérieur.');
}

/**
 * The level above each flight carries its stairwell: a flight added, moved, resized or
 * removed takes its void along, and voids drawn by hand stay as they are. A flight under
 * one of those cuts none of its own.
 */
export function withStairVoids(previous: HouseProject, next: HouseProject): HouseProject {
  const order = [...next.levels].sort((a, b) => a.elevation - b.elevation);
  const footprints = (project: HouseProject, levelId: string) =>
    (project.levels.find((l) => l.id === levelId)?.stairs ?? []).map(stairFootprint);
  let changed = false;
  const levels = next.levels.map((level) => {
    const below = order[order.indexOf(level) - 1];
    if (!below) return level;
    const before = footprints(previous, below.id);
    const kept = (level.floorVoids ?? []).filter((v) => !before.some((f) => same(f, v)));
    const cutting = (next.levels.find((l) => l.id === below.id)?.stairs ?? []).filter(
      (stair) => !under(kept, stair),
    );
    for (const stair of cutting) checkStairwell(level, stair, kept);
    const after = cutting.map(stairFootprint);
    const voids = [...kept, ...after.filter((f) => !kept.some((v) => same(f, v)))];
    const current = level.floorVoids ?? [];
    if (voids.length === current.length && voids.every((v, i) => same(v, current[i]))) return level;
    changed = true;
    return withVoidRooms({ ...level, floorVoids: voids });
  });
  return changed ? { ...next, levels } : next;
}

/** A new hatch's side, in metres. */
const HATCH_SIZE = 0.8;

const rectangle = ([x, z]: Point2, width: number, depth: number): Point2[] => [
  [x, z],
  [x + width, z],
  [x + width, z + depth],
  [x, z + depth],
];

function withHatch(level: Level, index: number, polygon: Point2[] | undefined): Level {
  const voids = [...(level.floorVoids ?? [])];
  if (polygon) {
    if (!polygonInsidePolygon(polygon, level.outline))
      throw new Error('La trémie doit rester dans le contour du niveau.');
    if (voids.some((v, i) => i !== index && polygonOverlapArea(v, polygon) > 1e-4))
      throw new Error('La trémie chevauche une autre trémie.');
    if (index < voids.length) voids[index] = polygon;
    else voids.push(polygon);
  } else voids.splice(index, 1);
  const { floorVoids: _, ...rest } = level;
  return withVoidRooms(voids.length ? { ...rest, floorVoids: voids } : rest);
}

/** The rooms again once the floor's voids changed: a well over a void is no room. */
const withVoidRooms = (level: Level): Level => ({
  ...level,
  rooms: deriveRooms(level.walls, level.rooms, level),
});

/** A hatch: a rectangular void in this level's floor, its north-west corner at `corner`. */
export function placeHatch(level: Level, corner: Point2): Level {
  return withHatch(
    level,
    (level.floorVoids ?? []).length,
    rectangle(corner, HATCH_SIZE, HATCH_SIZE),
  );
}

/** True when `polygon` is an axis-aligned rectangle (in either CW or CCW winding). */
export function isAxisAlignedRectangle(polygon: readonly Point2[]): boolean {
  if (polygon.length !== 4) return false;
  const eps = 1e-6;
  const xs = polygon.map((p) => p[0]);
  const zs = polygon.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  if (maxX - minX <= eps || maxZ - minZ <= eps) return false;
  let horizontal = 0;
  let vertical = 0;
  for (let i = 0; i < 4; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % 4];
    const dx = Math.abs(b[0] - a[0]);
    const dz = Math.abs(b[1] - a[1]);
    const isH = dz <= eps && dx > eps;
    const isV = dx <= eps && dz > eps;
    if (!isH && !isV) return false;
    if (isH) horizontal += 1;
    else vertical += 1;
  }
  return horizontal === 2 && vertical === 2;
}

/** A hatch's new width or depth, from its north-west corner. */
export function resizeHatch(
  level: Level,
  index: number,
  change: { width?: number; depth?: number },
): Level {
  const polygon = level.floorVoids?.[index];
  if (!polygon) throw new Error('Cette trémie n’existe plus.');
  if (!isAxisAlignedRectangle(polygon))
    throw new Error(
      'Seule une trémie rectangulaire alignée sur les axes peut être redimensionnée.',
    );
  const xs = polygon.map((p) => p[0]);
  const zs = polygon.map((p) => p[1]);
  const width = change.width ?? Math.max(...xs) - Math.min(...xs);
  const depth = change.depth ?? Math.max(...zs) - Math.min(...zs);
  if (!(width >= 0.3 && width <= 10 && depth >= 0.3 && depth <= 10))
    throw new Error('La trémie mesure entre 30 cm et 10 m de côté.');
  return withHatch(level, index, rectangle([Math.min(...xs), Math.min(...zs)], width, depth));
}

export function deleteHatch(level: Level, index: number): Level {
  return withHatch(level, index, undefined);
}

/** The hatches of `level`, which a flight of `below` may come through. */
export const hatchesOver = (level: Level, below: Level): Point2[][] =>
  hatchIndices(level, below).map((i) => level.floorVoids![i]);

/** Which of `level`'s floor voids are hatches: those no flight of `below` cuts. */
export function hatchIndices(level: Level, below?: Level): number[] {
  const wells = (below?.stairs ?? []).map(stairFootprint);
  return (level.floorVoids ?? []).flatMap((v, i) => (wells.some((w) => same(w, v)) ? [] : [i]));
}
