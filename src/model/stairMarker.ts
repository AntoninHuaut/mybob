import type { Point2, Stair } from './types';
import { stairLayout } from './stairGeometry';

/** Length of an arrow's barbs, along its shaft, in metres. */
export const ARROW = 0.2;

/** How far behind the foot « Monte » stands, clear of the first tread. */
const FOOT_LABEL = 0.25;

/** An arrowhead at `tip`, its barbs trailing back along the way from `from`. */
export function arrowHead(from: Point2, tip: Point2, size: number): Point2[] {
  const length = Math.hypot(tip[0] - from[0], tip[1] - from[1]);
  const d: Point2 = [(tip[0] - from[0]) / length, (tip[1] - from[1]) / length];
  const barb = (side: 1 | -1): Point2 => [
    tip[0] - d[0] * size - side * d[1] * size * 0.55,
    tip[1] - d[1] * size + side * d[0] * size * 0.55,
  ];
  return [barb(1), tip, barb(-1)];
}

/**
 * The conventional plan symbol of a flight: its walking line with an arrow pointing up the
 * climb, and where « Monte » stands behind the foot.
 */
export function stairMarker(stair: Stair): { lines: Point2[][]; label: Point2 } {
  const { line } = stairLayout(stair);
  const lengthOf = (a: Point2, b: Point2) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [beforeTip, tip] = line.slice(-2);
  const [foot, next] = line;
  const first = lengthOf(foot, next);
  return {
    lines: [line, arrowHead(beforeTip, tip, Math.min(ARROW, lengthOf(beforeTip, tip) / 2))],
    label: [
      foot[0] - ((next[0] - foot[0]) / first) * FOOT_LABEL,
      foot[1] - ((next[1] - foot[1]) / first) * FOOT_LABEL,
    ],
  };
}
