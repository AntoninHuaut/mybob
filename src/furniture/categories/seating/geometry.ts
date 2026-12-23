import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Point2 } from '../../../model/types';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import { OFFICE_CHAIR } from './model';
import {
  closingRing,
  legData,
  loftData,
  ringAt,
  latheData,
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

/** Padded seat and curved back on a gas lift, armrests, and a five-star base on castors. */
export const officeChair: PieceBuilder = (c) => {
  const { w, d, h, roles, material, shape, cylinder } = c;
  const frame = material('frame', new Color3(0.05, 0.05, 0.05));
  const { seatTop, armTop, arms, backWidth } = OFFICE_CHAIR;
  const seat = h * seatTop;
  const pad = Math.min(0.09, h * 0.08);
  // Base: castors, tapered arms rising to the hub, then the gas lift.
  const caster = Math.min(0.055, h * 0.05);
  const reach = Math.min(w, d) / 2 - caster * 0.62;
  const hub = caster + h * 0.05;
  const wheel = latheData(
    [
      [0, 0],
      [caster / 2, 0],
      [caster / 2, caster * 0.32],
      [0, caster * 0.32],
    ].reverse() as [number, number][],
    14,
    [1, 2],
  );
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + Math.PI / 2;
    const [x, z] = [Math.cos(angle), Math.sin(angle)];
    const at = (r: number, y: number): Point3 => [x * r, y, z * r];
    shape(
      tubeData([at(0.02, hub), at(reach * 0.55, hub - 0.012), at(reach, caster + 0.012)], 0.016, 8),
      frame,
    );
    for (const side of [-1, 1])
      shape(wheel, frame, x * reach, caster / 2, z * reach + side * caster * 0.22 - caster * 0.16);
  }
  cylinder(0.07, h * 0.06, 0, hub, 0, frame);
  cylinder(0.05, (seat - hub) * 0.5, 0, hub + (seat - hub) * 0.25, 0, frame);
  cylinder(0.028, seat - hub - pad, 0, (seat - pad + hub) / 2, 0, roles.chrome);
  shape(softBoxData(w * 0.34, 0.035, d * 0.36, { radius: 0.012 }), frame, 0, seat - pad - 0.012, 0);
  // Seat: rounded in plan, its front edge falling away under the knees.
  const outline = superellipse(w * 0.37, d * 0.35, 4.5, 32, d * 0.06);
  const fall = ([, z]: Point2) => {
    const t = Math.max(0, z / (d * 0.41) - 0.55) / 0.45;
    return -pad * 0.35 * t * t;
  };
  const ring = (scale: number, y: number): Point3[] =>
    outline.map((p) => [p[0] * scale, y + fall(p), d * 0.06 + (p[1] - d * 0.06) * scale]);
  const [under, crown] = [ring(0.86, seat - pad), ring(0.6, seat - pad * 0.02)];
  shape(
    loftData([
      closingRing(under),
      under,
      ring(0.98, seat - pad * 0.78),
      ring(1, seat - pad * 0.45),
      ring(0.97, seat - pad * 0.14),
      ring(0.88, seat),
      crown,
      closingRing(crown, seat - pad * 0.05),
    ]),
    roles.cloth,
  );
  // Back: a padded panel rising in rings, a lumbar bulge below, leaning and wrapping round the sitter.
  const [low, high] = [seat + h * 0.035, h];
  const thickness = Math.min(0.055, d * 0.085);
  const lean = (t: number) => d * (0.05 * Math.sin(t * Math.PI) - 0.29 - 0.1 * t * t);
  const backRing = (t: number, scale: number, y = low + (high - low) * t): Point3[] =>
    superellipse((w * backWidth * scale) / 2, (thickness * scale) / 2, 3, 24).map(([x, z]) => {
      const wrap = (0.03 * d * x * x) / (w * 0.3) ** 2;
      return [x, y, lean(t) + z + wrap];
    });
  const rounded = [0, 0.05, 0.18, 0.35, 0.52, 0.7, 0.86, 0.96, 1].map((t, i) =>
    backRing(t, [0.72, 0.9, 0.97, 1, 1, 0.98, 0.93, 0.84, 0.68][i]),
  );
  shape(
    loftData([closingRing(rounded[0]), ...rounded, closingRing(rounded[rounded.length - 1])]),
    roles.cloth,
  );
  // Spine joining the back to the mechanism.
  shape(
    tubeData(
      [
        [0, seat - pad * 0.9, -d * 0.12],
        [0, seat - pad * 0.7, -d * 0.34],
        [0, seat + h * 0.05, -d * 0.36],
        [0, seat + h * 0.2, lean(0.35) - thickness / 2],
      ],
      0.018,
      8,
    ),
    frame,
  );
  const armX = w / 2 - 0.035;
  const [from, to] = [d * arms.back, d * arms.front];
  for (const s of [-1, 1]) {
    const x = s * armX;
    const rest = softBoxData(0.07, 0.026, to - from, { radius: 0.012, crown: 0 });
    shape(rest, frame, x, h * armTop - 0.013, (from + to) / 2);
    const post: Point3[] = [
      [s * w * 0.2, seat - pad - 0.004, -d * 0.04],
      [x - s * 0.012, seat - pad + 0.002, -d * 0.04],
      [x, seat, -d * 0.05],
      [x, h * armTop - 0.02, -d * 0.06],
    ];
    shape(tubeData(post, 0.014, 8), frame);
  }
};
