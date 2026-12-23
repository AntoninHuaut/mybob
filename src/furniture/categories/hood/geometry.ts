import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder } from '../geometryContext';
import { boardData } from '../shapes';
import { hoodParts } from './model';

/** T-shaped wall hood: a flat canopy with its filters and lights below, a square duct cover above. */
export const hood: PieceBuilder = (c) => {
  const { item, w, d, h, roles, material, box, shape } = c;
  const { canopy, duct } = hoodParts(item);
  const lip = Math.min(0.006, canopy * 0.2);
  shape(
    boardData(w, canopy - lip, d - 0.002, 0.008, 0.003),
    roles.main,
    0,
    (canopy + lip) / 2,
    -0.001,
  );
  box(duct.width, h - canopy, duct.depth, 0, (h + canopy) / 2, (duct.depth - d) / 2, roles.main);
  for (const side of [-1, 1])
    box(w * 0.36, lip, d * 0.6, side * w * 0.19, lip / 2, -d * 0.06, roles.metal);
  const lamp = material('linen', new Color3(0.95, 0.93, 0.86));
  for (const side of [-1, 1]) box(0.05, lip, 0.05, side * w * 0.3, lip / 2, d * 0.36, lamp);
  // Touch controls on the front edge.
  const controls = material('screen', new Color3(0.1, 0.11, 0.12));
  box(w * 0.16, canopy * 0.3, 0.005, 0, canopy * 0.6, d / 2 - 0.0025, controls, undefined, 0);
};
