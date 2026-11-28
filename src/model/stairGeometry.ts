import type { Point2, QuarterTurn, Stair } from './types';

/** One tread on the plan, and the height of its top above the stair's floor. */
export interface StairTread {
  polygon: Point2[];
  top: number;
}

export interface StairLayout {
  /** The walking line: the foot, the centre of the corner square for a quarter turn, the top. */
  line: Point2[];
  footprint: Point2[];
  /** From the foot up; the last one stands at the floor of the level above. */
  treads: StairTread[];
}

/** Treads taken by the corner square: three fanned winders, or one landing. */
const CORNER_TREADS: Record<QuarterTurn['kind'], number> = { winders: 3, landing: 1 };

/** A quarter turn keeps at least one tread before and after its corner. */
export const minStairSteps = (turn: QuarterTurn | undefined) =>
  turn ? CORNER_TREADS[turn.kind] + 2 : 2;

const add = (p: Point2, v: Point2, k: number): Point2 => [p[0] + v[0] * k, p[1] + v[1] * k];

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

/**
 * Where the treads of a flight lie. A quarter turn folds the straight axis: the first
 * flight climbs along it, the corner square is as wide as the flight, and the second
 * flight leaves the square on the turning side, each tread keeping the going.
 */
export function stairLayout(stair: Stair): StairLayout {
  const { start, end, width, steps, quarterTurn: turn } = stair;
  const run = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const d: Point2 = [(end[0] - start[0]) / run, (end[1] - start[1]) / run];
  const going = run / steps;
  const riser = stair.rise / steps;
  const treads: StairTread[] = [];
  const push = (polygon: Point2[]) => treads.push({ polygon, top: riser * (treads.length + 1) });
  if (!turn) {
    for (let i = 0; i < steps; i++) push(band(add(start, d, going * i), d, going, width));
    return { line: [start, end], footprint: stairFootprint(stair), treads };
  }
  const others = steps - CORNER_TREADS[turn.kind];
  const before = turn.at === 'bottom' ? 1 : turn.at === 'top' ? others - 1 : Math.floor(others / 2);
  const after = others - before;
  // Plan x to the right, z downwards: the climber's left of d is (dz, −dx).
  const t: Point2 = turn.side === 'left' ? [d[1], -d[0]] : [-d[1], d[0]];
  const o: Point2 = [-t[0], -t[1]];
  const centre = add(start, d, before * going + width / 2);
  const exit = add(centre, t, width / 2 + after * going);
  // The corner square: Q is the inner corner the winders fan around, B the outer one.
  const q = add(add(start, d, before * going), t, width / 2);
  const a = add(q, o, width);
  const b = add(a, d, width);
  const e = add(q, d, width);
  for (let i = 0; i < before; i++) push(band(add(start, d, going * i), d, going, width));
  if (turn.kind === 'landing') push([q, a, b, e]);
  else {
    const k = Math.tan(Math.PI / 6) * width;
    push([q, a, add(a, d, k)]);
    push([q, add(a, d, k), b, add(e, o, k)]);
    push([q, add(e, o, k), e]);
  }
  const leave = add(centre, t, width / 2);
  for (let i = 0; i < after; i++) push(band(add(leave, t, going * i), t, going, width));
  return {
    line: [start, centre, exit],
    footprint: [
      add(start, o, width / 2),
      b,
      add(exit, d, width / 2),
      add(exit, d, -width / 2),
      q,
      add(start, t, width / 2),
    ],
    treads,
  };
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
