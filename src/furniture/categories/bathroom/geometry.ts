import type { PieceBuilder } from '../geometryContext';

export const toilet: PieceBuilder = (c) => {
  const { w, d, h, roles, box } = c;
  box(w * 0.5, h * 0.3, d * 0.35, 0, h * 0.15, -d * 0.1);
  box(w, h * 0.22, d * 0.6, 0, h * 0.41, d * 0.1);
  box(w * 0.98, h * 0.05, d * 0.55, 0, h * 0.545, d * 0.12, roles.pale);
  box(w, h * 0.42, d * 0.24, 0, h * 0.72, -d * 0.36);
  box(w * 0.2, h * 0.02, d * 0.06, 0, h * 0.94, -d * 0.36, roles.metal);
};

export const bathtub: PieceBuilder = (c) => {
  const { w, d, h, roles, box } = c;
  box(w * 0.9, h * 0.12, d * 0.8, 0, h * 0.06, 0, roles.pale);
  box(w, h, d * 0.1, 0, h / 2, -d * 0.45);
  box(w, h, d * 0.1, 0, h / 2, d * 0.45);
  for (const sx of [-1, 1]) box(w * 0.05, h, d * 0.8, sx * w * 0.475, h / 2, 0);
  box(0.04, h * 0.18, 0.04, 0, h * 0.91, -d * 0.42, roles.metal);
};

export const vanity: PieceBuilder = (c) => {
  const { w, d, h, roles, box } = c;
  box(w, h * 0.82, d * 0.95, 0, h * 0.41, -d * 0.025);
  for (const side of [-1, 1]) {
    box(w * 0.48, h * 0.76, d * 0.02, side * w * 0.245, h * 0.41, d * 0.46);
    box(
      Math.min(0.02, w * 0.03),
      Math.min(0.16, h * 0.18),
      Math.min(0.02, d * 0.03),
      side * w * 0.06,
      h * 0.5,
      d * 0.475,
      roles.metal,
    );
  }
  box(w * 0.72, h * 0.1, d * 0.66, 0, h * 0.87, d * 0.02, roles.pale);
  box(0.035, h * 0.12, 0.035, 0, h * 0.93, -d * 0.18, roles.metal);
};
