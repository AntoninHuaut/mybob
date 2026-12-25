import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Point2 } from '../../../model/types';
import { facetsData, type Facet } from '../../../scene/beveledBox';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import { crownData, type Clump } from '../plants/foliage';
import type { Point3 } from '../shapes';

/** A convex four-sided side view, listed anticlockwise in (x, y), extruded between two depths. */
function prism(profile: readonly Point2[], z0: number, z1: number, grain?: Point3): Facet[] {
  const sides = profile.map((a, i): Facet => {
    const b = profile[(i + 1) % profile.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return {
      points: [
        [...a, z0],
        [...b, z0],
        [...b, z1],
        [...a, z1],
      ],
      normal: [(b[1] - a[1]) / length, (a[0] - b[0]) / length, 0],
      grain,
    };
  });
  const cap = (z: number, facing: number): Facet => ({
    points: profile.map(([x, y]): Point3 => [x, y, z]),
    normal: [0, 0, facing],
    grain,
  });
  return [...sides, cap(z0, -1), cap(z1, 1)];
}

const block = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
  prism(
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    z0,
    z1,
    x1 - x0 > y1 - y0 ? [1, 0, 0] : [0, 1, 0],
  );

/** Evenly spaced centres over a length, about `step` apart. */
function spread(length: number, step: number): number[] {
  const count = Math.max(1, Math.round(length / step));
  return Array.from({ length: count }, (_, i) => ((i + 0.5) / count - 0.5) * length);
}

const timber = (c: PieceContext) =>
  c.material('finish', Color3.FromHexString(c.color), c.item.surface ?? 'wood');

/** A boarded shed under a pitched roof, its door in the front gable. */
export const gardenShed: PieceBuilder = (c) => {
  const { w, d, h } = c;
  const eaves = 0.12;
  const thickness = 0.06;
  const [x, z] = [w / 2 - eaves, d / 2 - eaves];
  const low = h * 0.76;
  const under = (at: number) => h - thickness - ((h - low) * Math.abs(at)) / (w / 2);

  const boards: Facet[] = [-1, 1].flatMap((side) => {
    const [a, b] = side < 0 ? [-x, 0] : [0, x];
    return prism(
      [
        [a, 0],
        [b, 0],
        [b, under(b)],
        [a, under(a)],
      ],
      -z,
      z,
      [0, 1, 0],
    );
  });
  const strip = 0.02;
  for (const at of spread(2 * x, 0.26))
    for (const side of [-1, 1])
      boards.push(
        ...block(
          at - strip,
          at + strip,
          0,
          under(Math.abs(at) + strip),
          Math.min(side * z, side * (z + strip)),
          Math.max(side * z, side * (z + strip)),
        ),
      );
  for (const at of spread(2 * z, 0.26))
    for (const side of [-1, 1])
      boards.push(
        ...block(
          Math.min(side * x, side * (x + strip)),
          Math.max(side * x, side * (x + strip)),
          0,
          under(x + strip),
          at - strip,
          at + strip,
        ),
      );

  const trim: Facet[] = [];
  const doorHalf = Math.min(0.42, x * 0.6);
  const doorTop = Math.min(1.9, under(doorHalf) - 0.12);
  const rail = 0.07;
  const face = z + 0.045;
  boards.push(...block(-doorHalf, doorHalf, 0.04, doorTop, z, z + 0.03));
  trim.push(
    ...block(-doorHalf - rail, -doorHalf, 0, doorTop + rail, z, face),
    ...block(doorHalf, doorHalf + rail, 0, doorTop + rail, z, face),
    ...block(-doorHalf, doorHalf, doorTop, doorTop + rail, z, face),
  );
  const [foot, head] = [0.2, doorTop - 0.2];
  trim.push(
    ...block(-doorHalf, doorHalf, foot, foot + rail, z, face),
    ...block(-doorHalf, doorHalf, head - rail, head, z, face),
    ...prism(
      [
        [-doorHalf, foot + rail],
        [-doorHalf + rail * 1.4, foot + rail],
        [doorHalf, head - rail],
        [doorHalf - rail * 1.4, head - rail],
      ],
      z,
      face,
    ),
  );

  const glass: Facet[] = [];
  const paneHalf = Math.min(0.32, z * 0.5);
  const [sill, lintel] = [h * 0.4, h * 0.62];
  for (const side of [-1, 1]) {
    const out = (depth: number): [number, number] => (side < 0 ? [-x - depth, -x] : [x, x + depth]);
    const bar = (y0: number, y1: number, z0: number, z1: number) =>
      trim.push(...block(...out(0.045), y0, y1, z0, z1));
    glass.push(...block(...out(0.03), sill, lintel, -paneHalf, paneHalf));
    bar(sill - rail, sill, -paneHalf - rail, paneHalf + rail);
    bar(lintel, lintel + rail, -paneHalf - rail, paneHalf + rail);
    bar(sill, lintel, -paneHalf - rail, -paneHalf);
    bar(sill, lintel, paneHalf, paneHalf + rail);
    bar(sill, lintel, -0.015, 0.015);
  }

  const roof = [
    ...prism(
      [
        [-w / 2, low - thickness],
        [0, h - thickness],
        [0, h],
        [-w / 2, low],
      ],
      -d / 2,
      d / 2,
    ),
    ...prism(
      [
        [0, h - thickness],
        [w / 2, low - thickness],
        [w / 2, low],
        [0, h],
      ],
      -d / 2,
      d / 2,
    ),
  ];
  c.shape(facetsData(boards), timber(c));
  c.shape(facetsData(trim), c.roles.pale);
  c.shape(facetsData(glass), c.material('vitro', new Color3(0.2, 0.26, 0.3)));
  c.shape(facetsData(roof), c.material('matte', new Color3(0.29, 0.31, 0.34)));
};

const HEAD: Clump[] = [{ at: [0, 0, 0], radii: [1, 1, 1] }];
const VINE: Clump[] = [
  { at: [0, 0, 0], radii: [0.6, 0.6, 0.6] },
  { at: [0.12, 0.85, -0.08], radii: [0.46, 0.5, 0.46] },
];

const SMALL = [9, 6] as const;

/** Upright blades fanning out of the ground, as leeks and onions. */
const blades = (x: number, y: number, z: number, size: number): Facet[] =>
  [-0.45, -0.12, 0.2, 0.5].flatMap((lean, i) => {
    const [foot, tip] = [x + lean * size * 0.2, x + lean * size];
    const at = z + (i % 2 ? 0.02 : -0.02);
    return prism(
      [
        [foot - 0.014, y],
        [foot + 0.014, y],
        [tip + 0.008, y + size],
        [tip - 0.008, y + size],
      ],
      at - 0.012,
      at + 0.012,
    );
  });

/** A larger bed spaces its rows and plants out rather than multiply their vertices. */
const MOST_ROWS = 12;
const MOST_PLANTS = 120;

/** A kitchen garden in the ground: ridged rows behind a low edging, staked tomatoes at the back. */
export const vegetableBed: PieceBuilder = (c) => {
  const { w, d, h } = c;
  const board = Math.min(0.04, w / 8, d / 8);
  const rim = Math.min(0.12, h * 0.3);
  const soil = rim * 0.5;
  const wood = timber(c);
  for (const side of [-1, 1]) {
    c.box(w, rim, board, 0, rim / 2, side * (d / 2 - board / 2), wood);
    c.box(board, rim, d - 2 * board, side * (w / 2 - board / 2), rim / 2, 0, wood);
  }
  const earth = c.material('matte', new Color3(0.3, 0.21, 0.15));
  c.box(w - 2 * board, soil, d - 2 * board, 0, soil / 2, 0, earth);

  const [light, dark] = [new Color3(0.56, 0.71, 0.3), new Color3(0.32, 0.52, 0.36)].map((color) =>
    c.material('foliage', color),
  );
  const [width, depth] = [w - 4 * board, d - 4 * board];
  const rows = spread(depth, Math.max(0.44, depth / MOST_ROWS));
  const pitch = depth / rows.length;
  const mostPlaces = Math.min(20, Math.floor(MOST_PLANTS / rows.length));
  const ridge = Math.min(0.1, h * 0.15);
  const ground = soil + ridge;
  const fruits: Facet[] = [];
  const leeks: Facet[] = [];
  rows.forEach((z, row) => {
    const crop = rows.length === 1 ? 3 : row === 0 ? 0 : 1 + ((row - 1) % 3);
    c.shape(crownData(HEAD, width, pitch * 0.72, 0, ground, [12, 6]), earth, 0, 0, z);
    const places = spread(width * 0.94, Math.max([0.5, 0.4, 0.22, 0.34][crop], width / mostPlaces));
    const reach = width / places.length;
    for (const [i, x] of places.entries()) {
      const size = Math.min(reach, pitch) * (0.8 + 0.1 * Math.sin(i * 2.4 + row));
      if (crop === 2) {
        leeks.push(...blades(x, soil, z, Math.min(0.38, h - soil)));
        continue;
      }
      if (crop !== 0) {
        const top = Math.min(size * 0.62, h - soil);
        c.shape(crownData(HEAD, size, size, 0, top, SMALL), crop === 1 ? dark : light, x, soil, z);
        continue;
      }
      const stem = h - soil;
      c.box(0.025, stem, 0.025, x, soil + stem / 2, z, wood);
      c.shape(crownData(VINE, size, size, 0.05, stem * 0.92, SMALL), dark, x, soil, z);
      for (const [turn, height] of [
        [0.9, 0.3],
        [2.2, 0.5],
        [1.4, 0.68],
      ]) {
        const r = 0.035;
        const [fx, fz] = [x + Math.cos(turn) * size * 0.42, z + Math.sin(turn) * size * 0.42];
        const y = soil + stem * height;
        fruits.push(...block(fx - r, fx + r, y - r, y + r, fz - r, fz + r));
      }
    }
  });
  if (leeks.length) c.shape(facetsData(leeks), dark);
  if (fruits.length) c.shape(facetsData(fruits), c.material('matte', new Color3(0.8, 0.2, 0.13)));
};
