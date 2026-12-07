import type { PieceBuilder } from '../geometryContext';

export const bookcase: PieceBuilder = (c) => {
  const { w, d, h, box } = c;
  const panel = Math.min(w, d, h) * 0.06;
  for (const sx of [-1, 1]) box(panel, h, d, sx * (w / 2 - panel / 2), h / 2, 0);
  box(w - 2 * panel, h, panel, 0, h / 2, -d / 2 + panel / 2);
  for (let shelf = 0; shelf <= 4; shelf++)
    box(w - 2 * panel, panel, d - panel, 0, panel / 2 + (shelf * (h - panel)) / 4, panel / 2);
};

export const tvStand: PieceBuilder = (c) => {
  const { w, d, h, roles, box, legs } = c;
  const panel = Math.min(w, d, h) * 0.08;
  const innerH = h * 0.88 - 2 * panel;
  const bodyY = h * 0.56;
  const doorGap = Math.min(0.002, innerH * 0.05);
  const handleD = Math.min(0.015, panel * 0.5);
  const doorW = w / 3 - 1.5 * panel - 2 * doorGap;
  const doorH = innerH - 2 * doorGap;
  legs(h * 0.12);
  for (const y of [h * 0.12 + panel / 2, h - panel / 2]) box(w, panel, d, 0, y, 0);
  for (const sx of [-1, 1]) box(panel, innerH, d, sx * (w / 2 - panel / 2), bodyY, 0);
  box(w - 2 * panel, innerH, panel, 0, bodyY, -d / 2 + panel / 2);
  for (const sx of [-1, 1]) box(panel, innerH, d - panel, (sx * w) / 6, bodyY, panel / 2);
  box(w / 3 - panel, panel, d - panel, 0, bodyY, panel / 2);
  for (const sx of [-1, 1]) {
    const cx = sx * (w / 3 - panel / 4);
    box(doorW, doorH, panel, cx, bodyY, d / 2 - handleD - panel / 2);
    box(
      Math.min(w * 0.08, doorW * 0.5),
      Math.min(0.018, panel * 0.6),
      handleD,
      cx,
      h * 0.7,
      d / 2 - handleD / 2,
      roles.metal,
    );
  }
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
