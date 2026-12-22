import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder } from '../geometryContext';
import {
  closingRing,
  loftData,
  ringAt,
  softBoxData,
  superellipse,
  tubeData,
  type Point3,
} from '../shapes';

const SIDES = 32;
/** Horizontal oval at height y, spanning ±rx and from `back` to `front`. */
const oval = (y: number, rx: number, back: number, front: number, exponent = 2.6) =>
  ringAt(superellipse(rx, (front - back) / 2, exponent, SIDES, (front + back) / 2), y);

export const toilet: PieceBuilder = (c) => {
  const { w, d, h, roles, box, shape } = c;
  const { ceramic, chrome } = roles;
  const foot = oval(0, w * 0.33, -d * 0.46, d * 0.27, 3);
  const rim = oval(h * 0.5, w * 0.48, -d * 0.4, d * 0.485);
  shape(
    loftData(
      [
        closingRing(foot),
        foot,
        oval(h * 0.13, w * 0.3, -d * 0.46, d * 0.24, 3),
        oval(h * 0.29, w * 0.37, -d * 0.46, d * 0.34),
        oval(h * 0.42, w * 0.47, -d * 0.42, d * 0.46),
        rim,
        closingRing(rim),
      ],
      [1, 5],
    ),
    ceramic,
  );
  // The seat and its closed lid: two thin slabs, the line between them reads as the hinge.
  const slab = (bottom: number, top: number, inset: number) => {
    const at = (y: number, shrink: number) =>
      oval(y, w * 0.5 - shrink, -d * 0.23 + shrink, d * 0.5 - shrink);
    const base = at(bottom, inset + 0.004);
    const cover = at(top, inset + 0.014);
    shape(
      loftData([
        closingRing(base),
        base,
        at((bottom + top) / 2, inset),
        at(top - 0.003, inset + 0.004),
        cover,
        closingRing(cover, top + 0.002),
      ]),
      ceramic,
    );
  };
  slab(h * 0.502, h * 0.527, 0.003);
  slab(h * 0.53, h * 0.56, 0);
  const tank = (height: number, width: number, depth: number, y: number) =>
    shape(
      softBoxData(width, height, depth, { radius: 0.022, crown: 0, steps: 2 }),
      ceramic,
      0,
      y,
      -d * 0.5 + d * 0.13,
    );
  tank(h * 0.44, w * 0.94, d * 0.24, h * 0.7);
  tank(h * 0.045, w, d * 0.26, h * 0.945);
  const button = Math.min(0.05, w * 0.14);
  c.cylinder(button, h * 0.02, 0, h * 0.977, -d * 0.37, chrome);
  box(0.002, 0.002, button, 0, h * 0.988, -d * 0.37, roles.metal);
};

export const bathtub: PieceBuilder = (c) => {
  const { w, d, h, roles, shape } = c;
  const edge = Math.min(0.07, w * 0.08, d * 0.1);
  const at = (y: number, inset: number, exponent: number) =>
    ringAt(superellipse(w / 2 - inset, d / 2 - inset, exponent, SIDES), y);
  const foot = at(0, 0.02, 30);
  const floor = at(h * 0.17, edge + Math.min(w, d) * 0.16, 4);
  shape(
    loftData(
      [
        closingRing(foot),
        foot,
        at(h - 0.05, 0.012, 30),
        at(h - 0.045, 0, 30),
        at(h - 0.006, 0, 30),
        at(h, 0.008, 28),
        at(h, edge * 0.8, 7),
        at(h - 0.012, edge, 6),
        at(h * 0.45, edge + Math.min(w, d) * 0.06, 5),
        at(h * 0.22, edge + Math.min(w, d) * 0.1, 4.5),
        floor,
        closingRing(floor, h * 0.16),
      ],
      [1, 2, 3],
    ),
    roles.ceramic,
  );
  const drain = Math.min(0.07, d * 0.1);
  c.cylinder(drain, 0.006, -w * 0.25, h * 0.17, 0, roles.chrome);
  // Overflow plate and spout on the end wall, kept under the rim.
  const wall = -w / 2 + edge + Math.min(w, d) * 0.02;
  shape(
    tubeData(
      [
        [wall - 0.02, h * 0.62, 0],
        [wall + 0.022, h * 0.62, 0],
      ],
      drain / 2,
      16,
    ),
    roles.chrome,
  );
  shape(
    tubeData(
      [
        [wall - 0.04, h * 0.86, 0],
        [wall + 0.11, h * 0.86, 0],
        [wall + 0.12, h * 0.8, 0],
      ],
      0.014,
      12,
    ),
    roles.chrome,
  );
};

/** Basin mixer standing at the origin: body, forward spout and a lever on top. */
const mixer = (height: number): [Point3[], number][] => [
  [
    [
      [0, 0, 0],
      [0, height * 0.82, 0],
    ],
    0.019,
  ],
  [
    [
      [0, height * 0.6, 0],
      [0, height * 0.7, 0.07],
      [0, height * 0.62, 0.11],
    ],
    0.011,
  ],
  [
    [
      [0, height * 0.82, 0],
      [0, height * 0.94, 0.012],
      [0, height * 0.95, 0.06],
    ],
    0.006,
  ],
];

export const vanity: PieceBuilder = (c) => {
  const { w, d, h, roles, box, shape, material } = c;
  const tap = Math.min(0.13, h * 0.16);
  const rim = h - tap;
  const slab = Math.min(0.018, h * 0.03);
  const bowl = Math.min(0.1, h * 0.14);
  const panel = Math.min(0.016, w * 0.03);
  const front = d / 2 - 0.012;
  const plinth = Math.min(0.07, h * 0.1);
  const carcass = rim - slab;
  const under = carcass - bowl;
  const depth = front - panel - 0.002 + d / 2 - 0.004;
  const middle = -d / 2 + 0.004 + depth / 2;
  // The carcass stops under the bowl; its walls go on to the top.
  box(w - 0.02, plinth, depth - 0.05, 0, plinth / 2, middle - 0.025);
  box(w - 0.004, under - plinth, depth, 0, (under + plinth) / 2, middle);
  for (const side of [-1, 1])
    box(panel, bowl, depth, side * (w / 2 - 0.002 - panel / 2), under + bowl / 2, middle);
  box(w - 0.004 - 2 * panel, bowl, panel, 0, under + bowl / 2, -d / 2 + 0.004 + panel / 2);
  const gap = 0.003;
  const columns = Math.max(1, Math.round(w / 0.9));
  const wide = (w - 0.004) / columns;
  const tall = (carcass - plinth) / 2;
  for (let column = 0; column < columns; column++)
    for (const row of [0, 1]) {
      const x = -w / 2 + 0.002 + wide * (column + 0.5);
      const y = plinth + tall * (row + 0.5);
      box(wide - gap, tall - gap - 0.004, panel, x, y, front - panel / 2);
      const grip = Math.min(0.2, wide * 0.4);
      box(grip, 0.01, 0.01, x, y + tall * 0.32, front + 0.005, roles.metal);
    }
  const white = material('ceramic', new Color3(0.94, 0.94, 0.93));
  const rx = Math.min(0.29, w * 0.36);
  const back = -d * 0.2,
    fore = d * 0.4;
  const outer = (y: number, inset: number) =>
    ringAt(superellipse(w / 2 - inset, d / 2 - inset, 40, SIDES), y);
  const sink = (y: number, inset: number, exponent: number) =>
    oval(y, rx - inset, back + inset, fore - inset, exponent);
  const floor = sink(rim - bowl * 0.9, Math.min(rx, d * 0.3) * 0.42, 3);
  shape(
    loftData(
      [
        outer(rim - slab, 0.002),
        outer(rim - 0.003, 0),
        outer(rim, 0.003),
        sink(rim, 0, 5),
        sink(rim - 0.008, 0.008, 5),
        sink(rim - bowl * 0.6, 0.028, 4.5),
        floor,
        closingRing(floor, rim - bowl * 0.94),
      ],
      [2, 3],
    ),
    white,
  );
  c.cylinder(0.04, 0.004, 0, rim - bowl * 0.92, (back + fore) / 2, roles.chrome);
  for (const [path, radius] of mixer(tap))
    shape(tubeData(path, Math.min(radius, tap * 0.16), 12), roles.chrome, 0, rim, -d * 0.33);
};
