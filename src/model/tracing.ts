import type { Point2 } from './types';

/** A picture of a plan laid over the drawing: where its top-left corner stands, and its scale. */
export interface TracingFrame {
  /** Pixels. */
  width: number;
  height: number;
  origin: Point2;
  metresPerPixel: number;
  /** Radians, positive from +x towards +z: clockwise on the plan. */
  rotation: number;
}

/** A line drawn along a side of the plan is meant straight when it leans less than this. */
const STRAIGHTEN = (6 * Math.PI) / 180;

/** The picture across `span` metres, centred on `center`: its scale is still unknown. */
export function placeTracing(
  width: number,
  height: number,
  center: Point2,
  span: number,
): TracingFrame {
  const metresPerPixel = span / Math.max(width, height);
  return {
    width,
    height,
    origin: [center[0] - (width * metresPerPixel) / 2, center[1] - (height * metresPerPixel) / 2],
    metresPerPixel,
    rotation: 0,
  };
}

/** Where a point of the picture, in pixels, stands on the plan. */
export function tracingPoint(frame: TracingFrame, [x, y]: Point2): Point2 {
  const [c, s] = [Math.cos(frame.rotation), Math.sin(frame.rotation)];
  const { origin, metresPerPixel: k } = frame;
  return [origin[0] + k * (c * x - s * y), origin[1] + k * (s * x + c * y)];
}

export function insideTracing(frame: TracingFrame, at: Point2): boolean {
  const [dx, dz] = [at[0] - frame.origin[0], at[1] - frame.origin[1]];
  const [c, s] = [Math.cos(frame.rotation), Math.sin(frame.rotation)];
  const [x, y] = [c * dx + s * dz, c * dz - s * dx].map((v) => v / frame.metresPerPixel);
  return x >= 0 && y >= 0 && x <= frame.width && y <= frame.height;
}

export const farEnoughToScale = (frame: TracingFrame, from: Point2, to: Point2) =>
  Math.hypot(to[0] - from[0], to[1] - from[1]) >= frame.metresPerPixel * 5;

/**
 * Scales the picture so that `from` and `to` are `length` metres apart; `from` stays in place.
 * A line almost along an axis is straightened with it, as a scanned page is never quite square,
 * unless it leans by no more than `aim`, the metres a click may be off.
 */
export function scaleTracing(
  frame: TracingFrame,
  from: Point2,
  to: Point2,
  length: number,
  aim = 0,
): TracingFrame {
  const drawn = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (!(length > 0)) throw new Error('La longueur doit être positive.');
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const lean = angle - Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
  const meant = Math.abs(lean) <= STRAIGHTEN && Math.abs(Math.sin(lean)) * drawn > aim;
  const turn = meant ? -lean : 0;
  const factor = length / drawn;
  const [c, s] = [Math.cos(turn) * factor, Math.sin(turn) * factor];
  const [dx, dz] = [frame.origin[0] - from[0], frame.origin[1] - from[1]];
  return {
    ...frame,
    origin: [from[0] + c * dx - s * dz, from[1] + s * dx + c * dz],
    metresPerPixel: frame.metresPerPixel * factor,
    rotation: frame.rotation + turn,
  };
}
