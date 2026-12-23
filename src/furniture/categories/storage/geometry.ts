import type { PieceBuilder, PieceContext } from '../geometryContext';
import { boardData, legData, type Point3 } from '../shapes';

export const bookcase: PieceBuilder = (c) => {
  const { w, d, h, box } = c;
  const panel = Math.min(w, d, h) * 0.06;
  for (const sx of [-1, 1]) box(panel, h, d, sx * (w / 2 - panel / 2), h / 2, 0);
  box(w - 2 * panel, h, panel, 0, h / 2, -d / 2 + panel / 2);
  for (let shelf = 0; shelf <= 4; shelf++)
    box(w - 2 * panel, panel, d - panel, 0, panel / 2 + (shelf * (h - panel)) / 4, panel / 2);
};

/** Short round legs, tapering and leaning out, matching a wooden body. */
function taperedFeet(c: PieceContext, top: number) {
  const { w, d, item, roles, shape } = c;
  const radius = Math.min(0.02, Math.min(w, d) * 0.08);
  const mat = item.surface === 'wood' ? roles.main : roles.wood;
  const at = (sx: number, sz: number, y: number, inset: number): Point3 => [
    sx * (w / 2 - inset),
    y,
    sz * (d / 2 - inset),
  ];
  const inset = Math.min(0.06, Math.min(w, d) * 0.2);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      shape(
        legData(at(sx, sz, 0, inset * 0.6), at(sx, sz, top, inset), radius, 12, radius * 0.65),
        mat,
      );
}

/** A front standing 2 mm clear all round, with a slim bar handle near its top edge. */
function drawerFront(
  c: PieceContext,
  [x, y, z]: Point3,
  width: number,
  height: number,
  thickness: number,
) {
  const { box, roles } = c;
  box(width - 0.004, height - 0.004, thickness, x, y, z - thickness / 2);
  const reach = Math.min(0.012, c.d * 0.03);
  const bar = Math.min(0.01, height * 0.1);
  box(Math.min(0.16, width * 0.4), bar, reach, x, y + height * 0.3, z + reach / 2, roles.metal);
}

export const tvStand: PieceBuilder = (c) => {
  const { w, d, h, box, shape } = c;
  const panel = Math.min(0.022, Math.min(w, d, h) * 0.08);
  const foot = h * 0.22;
  const handle = Math.min(0.012, d * 0.03);
  const front = d / 2 - handle;
  const [low, high] = [foot + panel, h - panel];
  const inner = high - low;
  const middle = (low + high) / 2;
  taperedFeet(c, foot);
  shape(boardData(w, panel, d, 0.006, 0.003), undefined, 0, h - panel / 2);
  box(w, panel, d - handle, 0, foot + panel / 2, -handle / 2);
  for (const side of [-1, 1]) {
    box(panel, inner, d - handle, side * (w / 2 - panel / 2), middle, -handle / 2);
    box(panel, inner, d - handle - 0.02, (side * w) / 6, middle, -handle / 2 - 0.01);
  }
  box(w - 2 * panel, inner, 0.008, 0, middle, -d / 2 + 0.008);
  // Drawers on both sides of an open niche with a shelf.
  box(w / 3 - panel, panel * 0.8, d - handle - 0.06, 0, middle, -handle / 2 - 0.02);
  const width = w / 3 - 1.5 * panel;
  for (const side of [-1, 1])
    for (const row of [0, 1])
      drawerFront(
        c,
        [side * (w / 2 - panel - width / 2), low + (inner * (row + 0.5)) / 2, front],
        width,
        inner / 2,
        Math.min(0.018, d * 0.08),
      );
};

/** Chest of drawers: rows of fronts about 22 cm high, in two columns when it is wide. */
export const drawerChest: PieceBuilder = (c) => {
  const { w, d, h, box, shape } = c;
  const panel = Math.min(0.022, Math.min(w, d, h) * 0.06);
  const foot = Math.min(0.14, h * 0.16);
  const handle = Math.min(0.012, d * 0.03);
  const thickness = Math.min(0.018, d * 0.08);
  const front = d / 2 - handle;
  const [low, high] = [foot + panel, h - panel];
  taperedFeet(c, foot);
  shape(boardData(w, panel, d, 0.006, 0.003), undefined, 0, h - panel / 2);
  box(w, panel, d - handle, 0, foot + panel / 2, -handle / 2);
  for (const side of [-1, 1])
    box(panel, high - low, d - handle, side * (w / 2 - panel / 2), (low + high) / 2, -handle / 2);
  // The body stops behind the fronts: the joints between them read as shadows.
  const body = d - handle - thickness - 0.008;
  box(w - 2 * panel, high - low, body, 0, (low + high) / 2, -d / 2 + body / 2);
  const columns = w > 1.1 ? 2 : 1;
  const rows = Math.max(2, Math.min(6, Math.round((high - low) / 0.22)));
  const [width, height] = [(w - 2 * panel) / columns, (high - low) / rows];
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++)
      drawerFront(
        c,
        [(column + 0.5 - columns / 2) * width, low + (row + 0.5) * height, front],
        width,
        height,
        thickness,
      );
};

export const wardrobe: PieceBuilder = (c) => {
  const { w, d, h, roles, box } = c;
  box(w, h, d * 0.95, 0, h / 2, -d * 0.025);
  for (const side of [-1, 1]) {
    box(w * 0.492, h * 0.97, d * 0.015, side * w * 0.25, h * 0.5, d * 0.46);
    box(
      Math.min(0.025, w * 0.03),
      Math.min(0.2, h * 0.2),
      Math.min(0.025, d * 0.025),
      side * w * 0.055,
      h * 0.56,
      d * 0.485,
      roles.metal,
    );
  }
};
