import { ceilingHeightAt } from './ceiling';
import { pointInPolygon, polygonSignedArea } from './geometry';
import { STRINGER, stairLayout } from './stairGeometry';
import type { StairSide } from './stairGeometry';
import type { Level, Point2, Stair, Wall } from './types';

/** Heights over the nosings and over a floor, as usually built; 12 cm between axes leaves 9 cm. */
export const RAILING = { height: 0.9, guardHeight: 1, spacing: 0.12, newel: 0.08, cap: 0.06 };
/** A side this close to a wall's face needs no railing. */
const WALL_GAP = 0.12;
/** Where the ceiling leaves less, nobody stands: no guard. */
const GUARD_HEADROOM = 1.1;

export interface Newel {
  at: Point2;
  /** Unit vector along one of its faces. */
  along: Point2;
  bottom: number;
  top: number;
}

/** A handrail from one newel to the next: its top at each end, and what its balusters stand on. */
export interface Rail {
  from: Point2;
  to: Point2;
  top: [number, number];
  foot: [number, number];
}

export interface Railing {
  newels: Newel[];
  rails: Rail[];
}

const add = (p: Point2, v: Point2, k: number): Point2 => [p[0] + v[0] * k, p[1] + v[1] * k];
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
  const nodes: { point: Point2; meetings: Meeting[]; corner?: { low: number; high: number } }[] =
    [];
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
  for (const { at, low, high } of corners) Object.assign(node(at), { corner: { low, high } });

  const newels: Newel[] = [];
  for (const { point, meetings, corner } of nodes) {
    const heights = meetings.map(({ side, end }) => rail(end === 'from' ? side.low : side.high));
    const outs = meetings.map(({ side }) => side.out);
    const straightOn =
      meetings.length === 2 &&
      outs[0][0] * outs[1][0] + outs[0][1] * outs[1][1] > 0.99 &&
      Math.abs(heights[0] - heights[1]) < 0.01;
    if (straightOn && !corner) continue;
    let at = point;
    if (corner) {
      const [a, b] = corners.find((c) => gap(c.at, point) < 0.01)!.edges;
      at = add(add(at, a, STRINGER.thickness / 2), b, STRINGER.thickness / 2);
    } else {
      const distinct = outs.filter((v, i) => i === 0 || gap(v, outs[0]) > 0.1);
      for (const out of distinct) at = add(at, out, -STRINGER.thickness / 2);
      if (meetings.length === 1) {
        const { side, end } = meetings[0];
        const inwards = end === 'from' ? 1 : -1;
        at = add(at, direction(side.from, side.to), (inwards * RAILING.newel) / 2);
      }
    }
    const top = heights.length
      ? Math.max(...heights) + RAILING.cap
      : corner!.high + riser + STRINGER.above;
    const landing = meetings.some(({ side, end }) => end === 'to' && side.high > stair.rise - 0.01);
    newels.push({
      at,
      along: corner ? corners[0].edges[0] : direction(meetings[0].side.from, meetings[0].side.to),
      bottom: landing ? stair.rise - riser - STRINGER.below : 0,
      top,
    });
  }
  return { newels, rails };
}

/**
 * The guard around the stairwell an open flight comes up through, on the floor it reaches:
 * open where the flight arrives, and absent along walls and under the eaves. Heights from
 * that floor.
 */
export function stairwellGuard(level: Level, flightsBelow: Stair[], wallsBelow: Wall[]): Railing {
  const railing: Railing = { newels: [], rails: [] };
  for (const stair of flightsBelow) {
    if (!stair.open) continue;
    const { line } = stairLayout(stair);
    const [before, top] = line.slice(-2);
    const out = direction(before, top);
    const inside = add(top, out, -0.1);
    const well = level.floorVoids?.find((polygon) => pointInPolygon(inside, polygon));
    if (!well) continue;
    const own = stairRailing(stair, wallsBelow).newels.filter((n) => n.bottom > 0);
    const side = Math.sign(polygonSignedArea(well));
    const arrives = (p: Point2) => {
      const [x, z] = [p[0] - top[0], p[1] - top[1]];
      return (
        Math.abs(x * out[0] + z * out[1]) < 0.3 &&
        Math.abs(x * out[1] - z * out[0]) < stair.width / 2 + 0.01
      );
    };
    const needed = (p: Point2) =>
      !arrives(p) && !againstWall(p, level.walls) && ceilingHeightAt(level, p) > GUARD_HEADROOM;
    well.forEach((a, i) => {
      const b = well[(i + 1) % well.length];
      const along = direction(a, b);
      const outwards: Point2 = [along[1] * side, -along[0] * side];
      const at = (s: number) => add(add(a, along, s), outwards, RAILING.newel / 2);
      const length = gap(a, b);
      const count = Math.max(1, Math.round(length / 0.02));
      let start: number | undefined;
      for (let k = 0; k <= count + 1; k++) {
        const s = (length * k) / count;
        // Just inside the edge's ends: a corner belongs to both of its edges.
        const free = k <= count && needed(add(a, along, Math.min(length - 0.001, s + 0.001)));
        if (free) start ??= s;
        else if (start !== undefined) {
          const end = Math.min(length, s - length / count);
          if (end - start > 0.15) {
            const span = [
              start <= 0.001 ? -RAILING.newel / 2 : start,
              end >= length - 0.001 ? length + RAILING.newel / 2 : end,
            ];
            const [from, to] = span.map(at);
            railing.rails.push({
              from,
              to,
              top: [RAILING.guardHeight, RAILING.guardHeight],
              foot: [0, 0],
            });
            for (const p of [from, to])
              if (![...railing.newels, ...own].some((n) => gap(n.at, p) < 0.15))
                railing.newels.push({
                  at: p,
                  along,
                  bottom: 0,
                  top: RAILING.guardHeight + RAILING.cap,
                });
          }
          start = undefined;
        }
      }
    });
  }
  return railing;
}

/** The square a newel stands on. */
export function newelFootprint({ at, along }: Newel): Point2[] {
  const side: Point2 = [-along[1], along[0]];
  const half = RAILING.newel / 2;
  return [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ].map(([s, t]) => add(add(at, along, s), side, t));
}
