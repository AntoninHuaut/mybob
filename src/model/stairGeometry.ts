import type { Point2, QuarterTurn, Stair } from './types';

/** One tread on the plan, and the height of its top above the stair's floor. */
export interface StairTread {
  polygon: Point2[];
  top: number;
}

/** An edge of the flight along its climb: `low` and `high`, the floor reached at each end. */
export interface StairSide {
  from: Point2;
  to: Point2;
  /** Unit vector away from the flight. */
  out: Point2;
  low: number;
  high: number;
}

export interface StairLayout {
  /** The walking line: the foot, the centre of each corner square, the top. */
  line: Point2[];
  footprint: Point2[];
  /** From the foot up; the last one stands at the floor of the level above. */
  treads: StairTread[];
  sides: StairSide[];
  /** The inner corner of each turn, the two unit edges of its square there, and the heights it joins. */
  corners: { at: Point2; edges: [Point2, Point2]; low: number; high: number }[];
}

/** An open flight: boards this thick, between stringers this much above the nosings and below the boards. */
export const OPEN_TREAD = 0.04;
export const STRINGER = { thickness: 0.035, above: 0.03, below: 0.06 };

/** The lowest point of a flight over a tread: the floor, or the stringers' underside. */
export const stairUnderside = (stair: Stair, { top }: StairTread) =>
  stair.open ? Math.max(0, top - stair.rise / stair.steps - STRINGER.below) : 0;

/** Treads taken by the corner square: three fanned winders, or one landing. */
const CORNER_TREADS: Record<QuarterTurn['kind'], number> = { winders: 3, landing: 1 };

/** A flight keeps at least one tread before, between and after its corners. */
export const minStairSteps = (turn: QuarterTurn | undefined) =>
  !turn ? 2 : turn.at === 'both' ? 2 * CORNER_TREADS[turn.kind] + 3 : CORNER_TREADS[turn.kind] + 2;

export const add = (p: Point2, v: Point2, k: number): Point2 => [p[0] + v[0] * k, p[1] + v[1] * k];

/** A rectangle `width` wide, centred on the segment from `from` along `along` for `length`. */
function band(from: Point2, along: Point2, length: number, width: number): Point2[] {
  const side: Point2 = [-along[1], along[0]];
  const to = add(from, along, length);
  return [
    add(from, side, width / 2),
    add(to, side, width / 2),
    add(to, side, -width / 2),
    add(from, side, -width / 2),
  ];
}

/** Treads of each straight part of a flight: before, between and after its corners. */
function flightLegs(steps: number, turn: QuarterTurn | undefined): number[] {
  if (!turn) return [steps];
  if (turn.at === 'both') {
    const others = steps - 2 * CORNER_TREADS[turn.kind];
    const between = others % 2 ? 1 : 2;
    return [(others - between) / 2, between, (others - between) / 2];
  }
  const others = steps - CORNER_TREADS[turn.kind];
  const before = turn.at === 'bottom' ? 1 : turn.at === 'top' ? others - 1 : Math.floor(others / 2);
  return [before, others - before];
}

/**
 * Where the treads of a flight lie. A quarter turn folds the straight axis: a flight climbs
 * along it, the corner square is as wide as the flight, and the next flight leaves the square
 * on the turning side, each tread keeping the going. Turning twice makes a U.
 */
export function stairLayout(stair: Stair): StairLayout {
  const { start, end, width, steps, quarterTurn: turn } = stair;
  const run = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const going = run / steps;
  const riser = stair.rise / steps;
  const treads: StairTread[] = [];
  const sides: StairSide[] = [];
  const corners: StairLayout['corners'] = [];
  const push = (polygon: Point2[]) => treads.push({ polygon, top: riser * (treads.length + 1) });
  let d: Point2 = [(end[0] - start[0]) / run, (end[1] - start[1]) / run];
  // Plan x to the right, z downwards: the climber's left of d is (dz, −dx).
  const turned = (v: Point2): Point2 => (turn?.side === 'left' ? [v[1], -v[0]] : [-v[1], v[0]]);
  let at = start;
  const line = [start];
  const back = (v: Point2): Point2 => [-v[0], -v[1]];
  const inner = [add(start, turned(d), width / 2)];
  const outer = [add(start, turned(d), -width / 2)];
  flightLegs(steps, turn).forEach((count, leg) => {
    if (leg) {
      const t = turned(d);
      // The corner square: Q is the inner corner the winders fan around, B the outer one.
      const q = add(at, t, width / 2);
      const a = add(q, t, -width);
      const b = add(a, d, width);
      const e = add(q, d, width);
      const low = riser * treads.length;
      if (turn!.kind === 'landing') push([q, a, b, e]);
      else {
        const k = Math.tan(Math.PI / 6) * width;
        push([q, a, add(a, d, k)]);
        push([q, add(a, d, k), b, add(e, t, -k)]);
        push([q, add(e, t, -k), e]);
      }
      const high = riser * treads.length;
      // A landing is level: its sides stay at the floor it is reached from.
      const [half, last] = turn!.kind === 'landing' ? [low, low] : [(low + high) / 2, high];
      sides.push({ from: a, to: b, out: back(t), low, high: half });
      sides.push({ from: b, to: e, out: d, low: half, high: last });
      corners.push({ at: q, edges: [d, back(t)], low, high });
      const centre = add(at, d, width / 2);
      line.push(centre);
      inner.push(q);
      outer.push(b);
      at = add(centre, t, width / 2);
      d = t;
    }
    const foot = at;
    const low = riser * treads.length;
    for (let i = 0; i < count; i++) push(band(add(at, d, going * i), d, going, width));
    at = add(at, d, going * count);
    const high = riser * treads.length;
    for (const out of [turned(d), back(turned(d))])
      sides.push({ from: add(foot, out, width / 2), to: add(at, out, width / 2), out, low, high });
  });
  inner.push(add(at, turned(d), width / 2));
  outer.push(add(at, turned(d), -width / 2));
  return { line: [...line, at], footprint: [...outer, ...inner.reverse()], treads, sides, corners };
}

/** The flight's outline on the plan: what it covers, and the stairwell above it. */
export function stairFootprint(stair: Stair): Point2[] {
  if (stair.quarterTurn) return stairLayout(stair).footprint;
  const dx = stair.end[0] - stair.start[0],
    dz = stair.end[1] - stair.start[1];
  const length = Math.hypot(dx, dz);
  const [nx, nz] = [(-dz / length) * (stair.width / 2), (dx / length) * (stair.width / 2)];
  return [
    [stair.start[0] + nx, stair.start[1] + nz],
    [stair.end[0] + nx, stair.end[1] + nz],
    [stair.end[0] - nx, stair.end[1] - nz],
    [stair.start[0] - nx, stair.start[1] - nz],
  ];
}

/** The point halfway along the walking line. */
export function stairMidpoint(stair: Stair): Point2 {
  const line = stairLayout(stair).line;
  if (line.length === 2) return [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2];
  const lengths = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  let left = lengths.reduce((sum, l) => sum + l, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]) {
      const f = left / lengths[i];
      return [
        line[i][0] + (line[i + 1][0] - line[i][0]) * f,
        line[i][1] + (line[i + 1][1] - line[i][1]) * f,
      ];
    }
    left -= lengths[i];
  }
  return line[line.length - 1];
}

/** The length of the walking line. */
export function stairWalkLength(stair: Stair): number {
  const line = stairLayout(stair).line;
  return line
    .slice(1)
    .reduce((sum, p, i) => sum + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);
}
