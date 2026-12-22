import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Point2 } from '../../../model/types';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import {
  closingRing,
  legData,
  loftData,
  ringAt,
  softBoxData,
  superellipse,
  tubeData,
  type Point3,
} from '../shapes';

/** One padded shell: a seat whose rim climbs from the front edge to the top of the back. */
function seatShell(c: PieceContext, bottom: number, top: number) {
  const { w, d, h, roles, shape } = c;
  const pad = top - bottom;
  const outline = superellipse(w / 2, d / 2, 4, 28);
  const rim = ([, z]: Point2) => {
    const t = Math.max(0, Math.min(1, (-z / (d / 2) - 0.15) / 0.8));
    return top + (h - top) * t * t * (3 - 2 * t);
  };
  // `lean` keeps the back's foot forward of its top, so the back tilts.
  const ring = (scale: number, y: (base: number) => number, lean = scale): Point3[] =>
    outline.map((p) => [p[0] * scale, y(rim(p)), p[1] * (p[1] < 0 ? lean : scale)]);
  const flat = (scale: number, y: number) =>
    ringAt(
      ring(scale, () => 0).map((p) => [p[0], p[2]]),
      y,
    );
  const under = flat(0.6, bottom);
  const seat = flat(0.62, top - pad * 0.12);
  shape(
    loftData([
      closingRing(under),
      under,
      flat(0.86, bottom + pad * 0.3),
      ring(0.97, () => top - pad * 0.4, 0.93),
      ring(1, (y) => y - pad * 0.18),
      ring(0.97, (y) => y),
      ring(0.91, (y) => y - pad * 0.1),
      ring(0.85, (y) => top + (y - top) * 0.25 - pad * 0.02, 0.83),
      seat,
      closingRing(seat, top - pad * 0.16),
    ]),
    roles.cloth,
  );
}

/** Four round legs spreading from under the seat to the footprint corners. */
function splayedLegs(c: PieceContext, top: number, radius: number, mat: PBRMaterial, inset = 0.6) {
  const foot = (sx: number, sz: number, y: number): Point3 => {
    const t = inset + (1 - inset) * (1 - y / top);
    return [sx * (c.w / 2 - radius) * t, y, sz * (c.d / 2 - radius) * t];
  };
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) c.shape(legData(foot(sx, sz, 0), foot(sx, sz, top), radius), mat);
  return foot;
}

export const chair: PieceBuilder = (c) => {
  const { w, d, h, roles } = c;
  seatShell(c, h * 0.44, h * 0.53);
  splayedLegs(c, h * 0.46, Math.min(w, d) * 0.035, roles.wood);
};

export const stool: PieceBuilder = (c) => {
  const { w, d, h, material, shape } = c;
  // Counter stool: thin black legs and footrest under a bucket seat in the item's colour.
  const frame = material('frame', new Color3(0.05, 0.05, 0.05));
  const radius = Math.min(w, d) * 0.025;
  seatShell(c, h * 0.62, h * 0.71);
  const foot = splayedLegs(c, h * 0.65, radius, frame);
  const rest = h * 0.28;
  const corners = [foot(-1, -1, rest), foot(1, -1, rest), foot(1, 1, rest), foot(-1, 1, rest)];
  corners.forEach((corner, i) =>
    shape(tubeData([corner, corners[(i + 1) % 4]], radius * 0.8, 8), frame),
  );
};

export const ottoman: PieceBuilder = (c) => {
  const { w, d, h, roles, shape, legs } = c;
  legs(h * 0.12);
  shape(softBoxData(w, h * 0.63, d, { radius: 0.03, crown: 0 }), roles.cloth, 0, h * 0.435);
  const pad = softBoxData(w, h * 0.27, d, { radius: 0.05, crown: 0.012, steps: 2 });
  shape(pad, roles.soft, 0, h * 0.865);
};
