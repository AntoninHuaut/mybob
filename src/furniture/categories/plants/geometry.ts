import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import { closingRing, legData, loftData, superellipse, type Point3 } from '../shapes';
import { TREE_CROWN } from './crownMesh';
import { crownData, leafyCrownData, skirtData, type Clump } from './foliage';
import { flowerBedData } from './flowers';
import { TRUNK } from './model';

const foliage = (c: PieceContext) => c.material('foliage', Color3.FromHexString(c.color));

const BARK = new Color3(0.36, 0.26, 0.19);

function trunk(c: PieceContext, top: number) {
  const radius = (Math.min(c.w, c.d) * TRUNK) / 2;
  const bark = c.material('foliage', BARK);
  c.shape(legData([0, 0, 0], [0, top, 0], radius * 0.7, 8, radius), bark);
}

export const tree: PieceBuilder = (c) => {
  // High enough to walk under a tree of the usual size.
  const foot = c.h * 0.42;
  const radius = (Math.min(c.w, c.d) * TRUNK) / 2;
  const bark = c.material('foliage', BARK);
  const fork = foot * 0.82;
  const ring = (y: number, r: number, x: number) =>
    superellipse(r, r, 2, 10).map(([px, pz]): Point3 => [px + x, y, pz]);
  const base = ring(0, radius, 0);
  // Flared at the root, slightly bent.
  c.shape(
    loftData(
      [
        closingRing(base),
        base,
        ring(foot * 0.1, radius * 0.72, 0),
        ring(foot * 0.45, radius * 0.58, radius * 0.25),
        ring(fork, radius * 0.52, 0),
        ring(c.h * 0.62, radius * 0.3, 0),
      ],
      [1],
    ),
    bark,
  );
  for (let i = 0; i < 4; i++) {
    const angle = i * 1.7 + 0.4;
    const [x, z] = [Math.cos(angle) * c.w * 0.24, Math.sin(angle) * c.d * 0.24];
    c.shape(
      legData(
        [0, fork - radius * i * 0.4, 0],
        [x, foot + c.h * 0.14, z],
        radius * 0.2,
        6,
        radius * 0.36,
      ),
      bark,
    );
  }
  c.shape(leafyCrownData(TREE_CROWN, c.w, c.d, foot, c.h), foliage(c));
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

/** Loose, irregular clusters of foliage blades and petalled blossoms on slender stems. */
export const flowerBed: PieceBuilder = (c) => {
  const parts = flowerBedData(c.w, c.d, c.h);
  const leaves = c.material('foliage', new Color3(0.39, 0.55, 0.26));
  const petal = c.material('foliage', Color3.FromHexString(c.color));
  const white = c.material('foliage', new Color3(0.96, 0.94, 0.87));
  const center = c.material('foliage', new Color3(0.96, 0.78, 0.2));

  c.shape(parts.foliage, leaves);
  if (parts.petals.positions!.length) c.shape(parts.petals, petal);
  if (parts.accent.positions!.length) c.shape(parts.accent, white);
  if (parts.centers.positions!.length) c.shape(parts.centers, center);
};
