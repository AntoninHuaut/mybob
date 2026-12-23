import { ceilingHeightAt } from './ceiling';
import { pointInPolygon, polygonSignedArea } from './geometry';
import { add, STRINGER, stairFootprint, stairLayout } from './stairGeometry';
import type { StairLayout, StairSide } from './stairGeometry';
import type { Level, Point2, Stair, Wall } from './types';

/** Heights over the nosings and over a floor, as usually built; 12 cm between axes leaves 9 cm. */
export const RAILING = { height: 0.9, guardHeight: 1, spacing: 0.12, newel: 0.08, cap: 0.06 };
/** A side this close to a wall's face needs no railing. */
const WALL_GAP = 0.12;
/** Where the ceiling leaves less, nobody stands: no guard. */
const GUARD_HEADROOM = 1.1;
/** A shorter stretch, left between an arrival and the eaves, would be two newels side by side. */
const GUARD_LENGTH = 0.4;

export interface Newel {
  at: Point2;
  /** Unit vector along one of its faces. */
  along: Point2;
  bottom: number;
  top: number;
  /** The flight's lowest height there: below it, the newel stops who walks under the flight. */
  stop: number;
}

/** A handrail from one newel to the next: its top at each end, and what its balusters stand on; absent, a rail of their own over the floor. */
export interface Rail {
  from: Point2;
  to: Point2;
  top: [number, number];
  foot?: [number, number];
}

export interface Railing {
  newels: Newel[];
  rails: Rail[];
}

const gap = (a: Point2, b: Point2) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const direction = (a: Point2, b: Point2): Point2 => {
  const length = gap(a, b);
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
};

function againstWall(point: Point2, walls: Wall[]): boolean {
  return walls.some(({ start, end, thickness }) => {
    const along = direction(start, end);
    const [x, z] = [point[0] - start[0], point[1] - start[1]];
    const s = x * along[0] + z * along[1];
    const off = Math.abs(x * along[1] - z * along[0]);
    return s > -WALL_GAP && s < gap(start, end) + WALL_GAP && off < thickness / 2 + WALL_GAP;
  });
}

const railed = ({ from, to }: StairSide, walls: Wall[]) =>
  [0.2, 0.5, 0.8].some(
    (t) => !againstWall(add(from, direction(from, to), gap(from, to) * t), walls),
  );

/**
 * The railing of an open flight: along each side away from the walls, between a newel at the
 * foot, one at each turn and one at the top. The inner corner of a turn always has its newel,
 * which carries the stringers.
 */
export function stairRailing(stair: Stair, walls: Wall[]): Railing {
  const { sides, corners } = stairLayout(stair);
  const riser = stair.rise / stair.steps;
  const rail = (floor: number) => floor + riser + RAILING.height;
  type Meeting = { side: StairSide; end: 'from' | 'to' };
  type Corner = StairLayout['corners'][number];
  const nodes: { point: Point2; meetings: Meeting[]; corner?: Corner }[] = corners.map(
    (corner) => ({ point: corner.at, meetings: [], corner }),
  );
  const node = (point: Point2) => {
    const found = nodes.find((n) => gap(n.point, point) < 0.01);
    if (found) return found;
    const added = { point, meetings: [] as Meeting[] };
    nodes.push(added);
    return added;
  };
  const rails: Rail[] = [];
  for (const side of sides) {
    if (!railed(side, walls)) continue;
    node(side.from).meetings.push({ side, end: 'from' });
    node(side.to).meetings.push({ side, end: 'to' });
    const onStringer = (p: Point2) => add(p, side.out, -STRINGER.thickness / 2);
    const onNosings = (floor: number) => floor + riser + STRINGER.above;
    rails.push({
      from: onStringer(side.from),
      to: onStringer(side.to),
      top: [rail(side.low), rail(side.high)],
      foot: [onNosings(side.low), onNosings(side.high)],
    });
  }

  const newels: Newel[] = [];
  for (const { point, meetings, corner } of nodes) {
    const floors = meetings.map(({ side, end }) => (end === 'from' ? side.low : side.high));
    const outs = meetings.map(({ side }) => side.out);
    const straightOn =
      meetings.length === 2 &&
      outs[0][0] * outs[1][0] + outs[0][1] * outs[1][1] > 0.99 &&
      Math.abs(floors[0] - floors[1]) < 0.01;
    if (straightOn && !corner) continue;
    let at = point;
    if (corner) {
      for (const edge of corner.edges) at = add(at, edge, STRINGER.thickness / 2);
    } else {
      const distinct = outs.filter((v, i) => i === 0 || gap(v, outs[0]) > 0.1);
      for (const out of distinct) at = add(at, out, -STRINGER.thickness / 2);
      if (meetings.length === 1) {
        const { side, end } = meetings[0];
        const inwards = end === 'from' ? 1 : -1;
        at = add(at, direction(side.from, side.to), (inwards * RAILING.newel) / 2);
      }
    }
    const arrival = meetings.some(({ side, end }) => end === 'to' && side.high > stair.rise - 0.01);
    newels.push({
      at,
      along: corner ? corner.edges[0] : direction(meetings[0].side.from, meetings[0].side.to),
      bottom: arrival ? stair.rise - riser - STRINGER.below : 0,
      top: floors.length
        ? rail(Math.max(...floors)) + RAILING.cap
        : corner!.high + riser + STRINGER.above,
      stop: arrival ? 0 : (corner?.low ?? Math.min(...floors)),
    });
  }
  return { newels, rails };
}

/** Whether `p` lies across the way on or off a flight, at the end `at` of its line, walked along `way`. */
function across(p: Point2, at: Point2, way: Point2, width: number): boolean {
  const [x, z] = [p[0] - at[0], p[1] - at[1]];
  return (
    Math.abs(x * way[0] + z * way[1]) < 0.35 && Math.abs(x * way[1] - z * way[0]) < width / 2 - 0.01
  );
}

/**
 * The guard around each stairwell an open flight comes up through, on the floor it reaches:
 * open where a flight arrives or leaves, and absent along walls and under the eaves. Heights
 * from that floor.
 */
export function stairwellGuard(level: Level, flightsBelow: Stair[], wallsBelow: Wall[]): Railing {
  const railing: Railing = { newels: [], rails: [] };
  const arrivals = flightsBelow.map((stair) => {
    const [before, at] = stairLayout(stair).line.slice(-2);
    return { stair, at, way: direction(before, at) };
  });
  const leaving = (level.stairs ?? []).map((stair) => {
    const [at, next] = stairLayout(stair).line;
    return { stair, at, way: direction(at, next) };
  });
  const own = flightsBelow
    .filter((stair) => stair.open)
    .flatMap((stair) => stairRailing(stair, wallsBelow).newels.filter((n) => n.bottom > 0));
  const needed = (p: Point2) =>
    ![...arrivals, ...leaving].some(({ stair, at, way }) => across(p, at, way, stair.width)) &&
    !leaving.some(({ stair }) => pointInPolygon(p, stairFootprint(stair))) &&
    !againstWall(p, level.walls) &&
    ceilingHeightAt(level, p) > GUARD_HEADROOM;
  for (const well of level.floorVoids ?? []) {
    const opened = arrivals.some(
      ({ stair, at, way }) => stair.open && pointInPolygon(add(at, way, -0.3), well),
    );
    if (!opened) continue;
    const winding = Math.sign(polygonSignedArea(well));
    const edges = well.map((a, i) => {
      const b = well[(i + 1) % well.length];
      return { a, along: direction(a, b), length: gap(a, b) };
    });
    const half = RAILING.newel / 2;
    edges.forEach(({ a, along, length }, i) => {
      const outwards: Point2 = [along[1] * winding, -along[0] * winding];
      const at = (s: number) => add(add(a, along, s), outwards, half);
      // Where the well turns inwards, the guard of the next edge is met before the corner.
      const beyond = (first: Point2, second: Point2) =>
        (first[0] * second[1] - first[1] * second[0]) * winding > 0 ? half : -half;
      const before = edges[(i + edges.length - 1) % edges.length].along;
      const after = edges[(i + 1) % edges.length].along;
      const count = Math.max(1, Math.round(length / 0.02));
      const free = Array.from({ length: count }, (_, k) =>
        needed(add(a, along, (length * (k + 0.5)) / count)),
      );
      for (let k = 0; k < count; k++) {
        if (!free[k] || free[k - 1]) continue;
        const stop = free.indexOf(false, k);
        const last = stop < 0 ? count : stop;
        const from = at(k ? (length * k) / count : -beyond(before, along));
        const to = at(last < count ? (length * last) / count : length + beyond(along, after));
        if (gap(from, to) < GUARD_LENGTH) continue;
        railing.rails.push({ from, to, top: [RAILING.guardHeight, RAILING.guardHeight] });
        for (const p of [from, to])
          if (![...railing.newels, ...own].some((n) => gap(n.at, p) < 0.15))
            railing.newels.push({
              at: p,
              along,
              bottom: 0,
              top: RAILING.guardHeight + RAILING.cap,
              stop: 0,
            });
      }
    });
  }
  return railing;
}

/** A square of `size` centred on `at`, such as a newel's. */
export function squareFootprint(
  { at, along }: Pick<Newel, 'at' | 'along'>,
  size = RAILING.newel,
): Point2[] {
  const side: Point2 = [-along[1], along[0]];
  const half = size / 2;
  return [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ].map(([s, t]) => add(add(at, along, s), side, t));
}
