import type { Point2 } from './types';

/** A picture of a plan laid under the drawing: where its top-left corner stands, and its scale. */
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

/**
 * Scales the picture so that `from` and `to` are `length` metres apart; `from` stays in place.
 * A line almost along an axis is straightened with it, as a scanned page is never quite square.
 */
export function scaleTracing(
  frame: TracingFrame,
  from: Point2,
  to: Point2,
  length: number,
): TracingFrame {
  const drawn = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (!(length > 0)) throw new Error('La longueur doit être positive.');
  if (drawn < frame.metresPerPixel * 5)
    throw new Error('Ces deux points sont trop proches : prenez une cote plus longue.');
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const lean = angle - Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
  const turn = Math.abs(lean) <= STRAIGHTEN ? -lean : 0;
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
