import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import { boardData, legData, type Point3 } from '../shapes';
import { DESK_DRAWERS, deskParams, legRadius, LIFT, tableTop } from './model';

/** Four round legs, tapering and leaning out to the corners of the footprint. */
function taperedLegs(c: PieceContext, top: number) {
  const { w, d, item, roles, shape } = c;
  const radius = legRadius(item);
  const at = (sx: number, sz: number, y: number, inset: number): Point3 => [
    sx * (w / 2 - radius - inset),
    y,
    sz * (d / 2 - radius - inset),
  ];
  // Legs match a wooden top; any other finish keeps the plain wooden feet.
  const mat = item.surface === 'wood' ? roles.main : roles.wood;
  const lean = Math.min(0.04, Math.min(w, d) * 0.06);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      shape(
        legData(at(sx, sz, 0, radius * 0.4), at(sx, sz, top, lean), radius, 12, radius * 0.6),
        mat,
      );
}

const board = (c: PieceContext, top: number, radius: number) =>
  c.shape(boardData(c.w, top, c.d, radius, 0.005), c.roles.main, 0, c.h - top / 2);

export const table: PieceBuilder = (c) => {
  const { w, d, h, box } = c;
  const top = tableTop(h);
  taperedLegs(c, h - top);
  board(c, top, Math.min(0.05, Math.min(w, d) * 0.12));
  // Frame under the top, set back from its edge.
  const inset = Math.min(w, d) * 0.12;
  const rail = Math.min(0.045, h * 0.07);
  const y = h - top - rail / 2;
  for (const side of [-1, 1]) {
    box(w - 2 * inset, rail, 0.018, 0, y, side * (d / 2 - inset));
    box(0.018, rail, d - 2 * inset, side * (w / 2 - inset), y, 0);
  }
};

/** Two telescopic columns on long feet, joined under the top, and the height control. */
function liftBase(c: PieceContext, top: number) {
  const { w, d, h, material, shape, box } = c;
  const frame = material('frame', new Color3(0.05, 0.05, 0.05));
  const x = w / 2 - LIFT.inset(w);
  const { foot, column } = LIFT;
  for (const side of [-1, 1]) {
    shape(
      boardData(foot.width, foot.height, d * foot.reach, 0.02),
      frame,
      side * x,
      foot.height / 2,
    );
    const split = foot.height + (top - foot.height) * 0.52;
    box(
      column.width,
      split - foot.height,
      column.depth,
      side * x,
      (split + foot.height) / 2,
      0,
      frame,
    );
    box(
      column.width - 0.012,
      top - split,
      column.depth - 0.012,
      side * x,
      (top + split) / 2,
      0,
      frame,
    );
    box(0.05, 0.02, d * 0.75, side * x, top - 0.01, 0, frame);
  }
  for (const side of [-1, 1]) box(2 * x, 0.025, 0.03, 0, top - 0.0125, side * 0.06, frame);
  const control = material('screen', new Color3(0.1, 0.11, 0.12));
  box(Math.min(0.12, w * 0.1), 0.016, 0.03, w * 0.36, h - (h - top) - 0.008, d / 2 - 0.03, control);
}

export const desk: PieceBuilder = (c) => {
  const { item, w, d, h, box, roles } = c;
  const { base, drawers } = deskParams(item);
  const top = tableTop(h);
  if (base === 'lift') liftBase(c, h - top);
  else taperedLegs(c, h - top);
  board(c, top, Math.min(0.02, Math.min(w, d) * 0.1));
  if (!drawers) return;
  const unit = DESK_DRAWERS(item);
  const front = 0.014;
  const height = unit.top - unit.bottom;
  const x = (unit.left + unit.right) / 2;
  const width = unit.right - unit.left;
  box(width, height, 2 * unit.reach - front, x, (unit.top + unit.bottom) / 2, -front / 2);
  for (const row of [0, 1]) {
    const y = unit.bottom + (height * (row + 0.5)) / 2;
    box(width - 0.004, height / 2 - 0.004, front - 0.002, x, y, unit.reach - front / 2);
    box(width * 0.35, 0.01, 0.012, x, y + height * 0.12, unit.reach + 0.004, roles.metal);
  }
};
