import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder } from '../geometryContext';

export const stove: PieceBuilder = (c) => {
  const { item, w, d, h, roles, box, legs, material } = c;
  const fireplace = item.kind === 'fireplace';
  const glass = material('firebox', new Color3(0.06, 0.065, 0.07));
  const base = fireplace ? h * 0.12 : h * 0.18;
  if (fireplace) box(w, base, d, 0, base / 2, 0);
  else legs(base, w * 0.08);
  box(w * 0.98, h - base, d * 0.96, 0, (h + base) / 2, 0, fireplace ? roles.main : roles.metal);
  box(w * 0.7, h * 0.42, d * 0.045, 0, h * 0.58, d * 0.4675, glass);
  box(w * 0.18, h * 0.025, d * 0.04, w * 0.19, h * 0.39, d * 0.48, roles.metal);
  if (item.kind === 'pellet-stove')
    box(w * 0.52, h * 0.045, d * 0.03, 0, h * 0.89, d * 0.48, glass);
};
