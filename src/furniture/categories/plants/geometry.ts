import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import { legData } from '../shapes';
import { crownData, skirtData, type Clump } from './foliage';
import { TRUNK } from './model';

const foliage = (c: PieceContext) => c.material('foliage', Color3.FromHexString(c.color));

function trunk(c: PieceContext, top: number) {
  const radius = (Math.min(c.w, c.d) * TRUNK) / 2;
  const bark = c.material('foliage', new Color3(0.36, 0.26, 0.19));
  c.shape(legData([0, 0, 0], [0, top, 0], radius * 0.7, 8, radius), bark);
}

/** Clumps in a unit crown; `crownData` stretches them to the piece. */
const CROWN: Clump[] = [
  { at: [0, 0.1, 0], radii: [0.72, 0.62, 0.72] },
  { at: [0.1, 0.72, -0.05], radii: [0.52, 0.46, 0.52] },
  { at: [0.62, 0.05, 0.18], radii: [0.46, 0.42, 0.46] },
  { at: [-0.58, 0.16, 0.3], radii: [0.48, 0.42, 0.46] },
  { at: [-0.3, 0.02, -0.6], radii: [0.5, 0.42, 0.46] },
  { at: [0.36, 0.28, -0.5], radii: [0.46, 0.4, 0.44] },
  { at: [0.16, -0.06, 0.64], radii: [0.46, 0.38, 0.42] },
];

export const tree: PieceBuilder = (c) => {
  // High enough to walk under a tree of the usual size.
  const foot = c.h * 0.42;
  trunk(c, c.h * 0.6);
  c.shape(crownData(CROWN, c.w, c.d, foot, c.h), foliage(c));
};

export const conifer: PieceBuilder = (c) => {
  const { w, d, h } = c;
  trunk(c, h * 0.3);
  const leaves = foliage(c);
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const share = 1 - (i / tiers) * 0.8;
    const rim = h * (0.1 + (i / tiers) * 0.8);
    const point = Math.min(h, rim + h * 0.36);
    c.shape(skirtData(w * share, d * share, rim, point, h, i * 1.3), leaves);
  }
};

const BUSH: Clump[] = [
  { at: [0, 0.1, 0], radii: [0.62, 0.72, 0.6] },
  { at: [0.55, -0.05, 0.12], radii: [0.46, 0.52, 0.46] },
  { at: [-0.52, -0.02, 0.2], radii: [0.48, 0.56, 0.46] },
  { at: [-0.12, -0.08, -0.48], radii: [0.5, 0.5, 0.42] },
  { at: [0.1, -0.12, 0.52], radii: [0.46, 0.46, 0.4] },
];

export const shrub: PieceBuilder = (c) => {
  c.shape(crownData(BUSH, c.w, c.d, 0, c.h), foliage(c));
};

const TUFT: Clump[] = [{ at: [0, 0, 0], radii: [1, 1, 1] }];

/** Low tufts in a row, dotted with flowers of the chosen colour, some of them white. */
export const flowerBed: PieceBuilder = (c) => {
  const { w, d, h } = c;
  const leaves = c.material('foliage', new Color3(0.36, 0.52, 0.26));
  const petals = [Color3.FromHexString(c.color), new Color3(0.95, 0.93, 0.86)].map((color) =>
    c.material('foliage', color),
  );
  // A long bed takes wider tufts rather than ever more of them.
  const count = Math.min(16, Math.max(1, Math.round(w / d)));
  const step = w / count;
  const bloom = Math.min(0.11, step * 0.2, d * 0.2, h * 0.25);
  for (let i = 0; i < count; i++) {
    const x = (i + 0.5) * step - w / 2;
    const top = h * (0.88 + 0.12 * Math.cos(i * 2.3));
    c.shape(crownData(TUFT, step, d - bloom * 0.4, 0, top - bloom * 0.6, [10, 6]), leaves, x);
    const flowers = 13;
    for (let n = 0; n < flowers; n++) {
      // A spiral over the upper half of the tuft spreads them evenly.
      const up = 1 - (n / flowers) * 0.85;
      const out = Math.sqrt(1 - up * up);
      const angle = n * 2.4 + i;
      const middle = (top - bloom * 0.6) / 2;
      c.shape(
        crownData(TUFT, bloom, bloom, 0, bloom * 0.7, [6, 4]),
        petals[(n + i) % 4 === 0 ? 1 : 0],
        x + (Math.cos(angle) * out * (step - bloom)) / 2,
        middle + up * middle - bloom * 0.1,
        (Math.sin(angle) * out * (d - bloom)) / 2,
      );
    }
  }
};
