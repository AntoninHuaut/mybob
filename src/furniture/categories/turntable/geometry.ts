import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder } from '../geometryContext';
import { boardData, legData, tubeData, type Point3 } from '../shapes';

export const turntable: PieceBuilder = (c) => {
  const { w, d, h, roles, material, box, shape, cylinder } = c;
  const dark = material('screen', new Color3(0.03, 0.03, 0.035));
  const label = material('linen', new Color3(0.72, 0.32, 0.2));
  const foot = h * 0.14;
  const deck = h * 0.62;
  const radius = Math.min(w * 0.35, d * 0.44);
  const x = -w / 2 + radius + w * 0.05;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      cylinder(w * 0.09, foot, sx * w * 0.38, foot / 2, sz * d * 0.36, dark);
  shape(boardData(w, deck - foot, d, 0.012, 0.003), roles.main, 0, (deck + foot) / 2);
  const disc = (r: number, from: number, to: number, mat = dark) =>
    shape(legData([0, from, 0], [0, to, 0], r, 40), mat, x);
  disc(radius, deck, deck + h * 0.1, roles.chrome);
  disc(radius * 0.985, deck + h * 0.1, deck + h * 0.13);
  disc(radius * 0.33, deck + h * 0.13, deck + h * 0.135, label);
  cylinder(0.006, h * 0.1, x, deck + h * 0.17, 0, roles.chrome);
  // Arm: a weighted pivot at the back right, a bent tube, the head resting on the record.
  const pivot: Point3 = [w * 0.38, deck + h * 0.2, -d * 0.3];
  cylinder(w * 0.11, h * 0.12, pivot[0], deck + h * 0.06, pivot[2], roles.metal);
  cylinder(w * 0.05, h * 0.2, pivot[0], deck + h * 0.12, pivot[2], roles.chrome);
  const bend: Point3 = [w * 0.37, pivot[1], d * 0.12];
  const head: Point3 = [x + radius * 0.8, deck + h * 0.19, d * 0.27];
  shape(tubeData([[pivot[0], pivot[1], pivot[2] - d * 0.08], bend, head], 0.0045, 8), roles.chrome);
  box(w * 0.05, h * 0.13, d * 0.08, pivot[0], pivot[1], pivot[2] - d * 0.09, dark);
  box(w * 0.045, h * 0.05, d * 0.07, head[0], head[1], head[2], dark);
  cylinder(w * 0.07, h * 0.05, w * 0.4, deck + h * 0.025, d * 0.38, roles.chrome);
};
