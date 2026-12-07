import type { PieceBuilder } from '../geometryContext';

export const table: PieceBuilder = (c) => {
  const { item, w, d, h, box, legs } = c;
  const top = Math.min(h * 0.1, 0.07);
  legs(h - top);
  box(w, top, d, 0, h - top / 2, 0);
  if (item.kind === 'desk') box(w * 0.3, h * 0.27, d * 0.8, w * 0.32, h * 0.78, 0);
};
