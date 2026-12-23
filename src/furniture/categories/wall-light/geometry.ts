import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder } from '../geometryContext';

/** A back plate and its glass, whose own material the layer lights and puts out. */
export const wallLight: PieceBuilder = ({ item, w, h, d, box, material, roles }) => {
  const plate = Math.min(0.02, d * 0.3);
  box(w, h, plate, 0, h / 2, -d / 2 + plate / 2, roles.main);
  const glass = material(`lamp:${item.id}`, Color3.FromHexString('#fff6e6'));
  box(w * 0.8, h * 0.88, d - plate, 0, h / 2, plate / 2, glass);
};
