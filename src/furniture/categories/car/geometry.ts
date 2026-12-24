import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import { loftData, softBoxData, type Point3 } from '../shapes';
import { CarBody, mix, skinData, type CarShape } from './body';

const sides = [-1, 1] as const;

/** What the wheels, handles and plates add to the body, both sides together. */
const PROUD = 0.035;

/** The parts both cars share, drawn in the metres of the real car. */
class CarBuilder {
  readonly body: CarBody;
  readonly glass;
  readonly black;
  readonly lamp;
  readonly red;
  private readonly scale: Point3;

  constructor(
    private readonly c: PieceContext,
    private readonly shape: CarShape,
  ) {
    this.body = new CarBody(shape);
    this.scale = [c.w / (shape.width + PROUD), c.h / shape.height, c.d / (shape.length + PROUD)];
    this.glass = c.material('screen', new Color3(0.07, 0.09, 0.11));
    this.black = c.material('casing', new Color3(0.05, 0.05, 0.055));
    this.lamp = c.material('ceramic', new Color3(0.93, 0.95, 0.97));
    this.red = c.material('ceramic', new Color3(0.62, 0.05, 0.05));
    this.add(this.body.lower(), c.roles.ceramic);
    this.add(this.body.upper(), c.roles.ceramic);
  }

  add(data: ReturnType<typeof loftData>, mat = this.black, at: Point3 = [0, 0, 0]) {
    const [sx, sy, sz] = this.scale;
    data.positions = Array.from(data.positions!, (value, i) => value * this.scale[i % 3]);
    this.c.shape(data, mat, at[0] * sx, at[1] * sy, at[2] * sz);
  }

  /** Lays a skin on both flanks, `at` giving height and place along the car. */
  flank(at: (u: number, v: number) => [y: number, z: number], mat = this.black, options = {}) {
    for (const side of sides)
      this.add(
        skinData(
          (u, v) => {
            const [y, z] = at(u, v);
            return [side * this.body.side(y, z), y, z];
          },
          () => [side, 0, 0],
          options,
        ),
        mat,
      );
  }

  /** Lays a skin on the nose (1) or the tail (-1), `at` giving its place seen from there. */
  face(
    end: 1 | -1,
    at: (u: number, v: number) => [x: number, y: number],
    mat = this.black,
    options = {},
  ) {
    this.add(
      skinData(
        (u, v) => this.body.end(...at(u, v), end),
        () => [0, 0, end],
        options,
      ),
      mat,
    );
  }

  /** An upright band on the nose or the tail, from its left to its right. */
  band(end: 1 | -1, half: number, low: number, high: number, mat = this.black, lift = 0.004) {
    this.face(end, (u, v) => [mix(-half, half, u), mix(low, high, v)], mat, { columns: 14, lift });
  }

  /** The same outline left and right of the nose or the tail. */
  pair(
    end: 1 | -1,
    at: (u: number, v: number) => [x: number, y: number],
    mat = this.black,
    options = {},
  ) {
    for (const side of sides)
      this.face(
        end,
        (u, v) => {
          const [x, y] = at(u, v);
          return [side * x, y];
        },
        mat,
        options,
      );
  }

  /** Windscreen and rear window, between two heights of the cabin. */
  windscreen(end: 1 | -1, low: number, high: number, pillar: number) {
    this.add(
      skinData(
        (u, v) => {
          const t = mix(low, high, v);
          const half = this.body.cabinSize(t).half - pillar;
          return this.body.cabinEnd(mix(-half, half, u), t, end);
        },
        () => [0, 0.4, end],
        { columns: 16, lift: 0.01 },
      ),
      this.glass,
    );
  }

  /** A side window; `from` and `to` give its ends at each height, rear first. */
  window(from: (t: number) => number, to: (t: number) => number, low = 0.14, high = 0.9) {
    for (const side of sides)
      this.add(
        skinData(
          (u, v) => {
            const t = mix(low, high, v);
            const [x, y, z] = this.body.cabinSide(mix(from(t), to(t), u), t);
            return [side * x, y, z];
          },
          () => [side, 0, 0],
          { lift: 0.008 },
        ),
        this.glass,
      );
  }

  /** A thin dark gap between two panels. */
  seam(z: number, low: number, high: number) {
    this.flank((u, v) => [mix(low, high, v), z + (u - 0.5) * 0.008], this.black, {
      columns: 1,
      rows: 8,
      lift: 0.002,
    });
  }

  handle(y: number, z: number, mat = this.c.roles.chrome) {
    for (const side of sides)
      this.add(softBoxData(0.03, 0.028, 0.17, { radius: 0.01 }), mat, [
        side * this.body.side(y, z),
        y,
        z,
      ]);
  }

  mirrors(y: number, z: number, mat = this.c.roles.ceramic) {
    const x = this.shape.width / 2 - 0.09;
    for (const side of sides)
      this.add(softBoxData(0.18, 0.13, 0.1, { radius: 0.05, steps: 2 }), mat, [side * x, y, z]);
  }

  plate(end: 1 | -1, y: number) {
    this.band(end, 0.26, y - 0.055, y + 0.055, this.lamp, 0.012);
  }

  /** The arch, the tyre and a rim of `spokes`, on each side of an axle. */
  wheels(axles: readonly number[], radius: number, spokes: number) {
    const { chrome } = this.c.roles;
    const alloy = this.c.material('handles', new Color3(0.72, 0.73, 0.75));
    for (const z of axles) {
      this.flank(
        (u, v) => {
          const angle = u * Math.PI * 2;
          const reach = (radius + 0.05) * v;
          return [Math.max(0.2, radius + Math.sin(angle) * reach), z + Math.cos(angle) * reach];
        },
        this.black,
        { columns: 32, rows: 3 },
      );
      for (const side of sides) {
        const outer = this.body.side(radius + 0.05, z) + 0.012;
        const x = side * (outer - 0.1);
        const disc = (r: number, at: number): Point3[] =>
          Array.from({ length: 32 }, (_, i) => {
            const angle = (i / 32) * Math.PI * 2;
            return [at, Math.sin(angle) * r, Math.cos(angle) * r];
          });
        const tyre = [
          disc(0, -0.1),
          disc(radius - 0.03, -0.1),
          disc(radius, -0.075),
          disc(radius, 0.075),
          disc(radius - 0.03, 0.1),
          disc(0, 0.1),
        ];
        this.add(loftData(tyre, [1, 4]), this.black, [x, radius, z]);
        const rim = radius * 0.7;
        const flat = (at: (u: number, v: number) => [y: number, z: number], mat = alloy) =>
          this.add(
            skinData(
              (u, v) => {
                const [dy, dz] = at(u, v);
                return [side * 0.1, dy, dz];
              },
              () => [side, 0, 0],
              { columns: 24, rows: 1, lift: 0.004 },
            ),
            mat,
            [x, radius, z],
          );
        const ring = (from: number, to: number, mat = alloy) =>
          flat((u, v) => {
            const [angle, r] = [u * Math.PI * 2, mix(from, to, v)];
            return [Math.sin(angle) * r, Math.cos(angle) * r];
          }, mat);
        ring(rim * 0.9, rim);
        ring(0, rim * 0.24, chrome);
        for (let spoke = 0; spoke < spokes; spoke++) {
          const angle = (spoke / spokes) * Math.PI * 2 + Math.PI / 2;
          flat((u, v) => {
            const r = mix(rim * 0.2, rim * 0.92, u);
            const across = (v - 0.5) * mix(0.05, 0.075, u);
            return [
              Math.sin(angle) * r + Math.cos(angle) * across,
              Math.cos(angle) * r - Math.sin(angle) * across,
            ];
          });
        }
      }
    }
  }
}

/** An oval on the nose or the tail, for `CarBuilder.pair`. */
const oval =
  (x: number, y: number, rx: number, ry: number, inner = 0) =>
  (u: number, v: number): [number, number] => {
    const angle = u * Math.PI * 2;
    const reach = mix(inner, 1, v);
    return [x + Math.cos(angle) * rx * reach, y + Math.sin(angle) * ry * reach];
  };
const round = { columns: 28, rows: 3 };

/** The electric 500 of 2020: round eyes under a cut lid, a closed nose, a short domed cabin. */
export const fiat500e: PieceBuilder = (c) => {
  const car = new CarBuilder(c, {
    length: 3.632,
    width: 1.683,
    height: 1.527,
    squareness: 3.6,
    top: [
      [-1.816, 0.95],
      [-1.7, 0.99],
      [-0.6, 0.97],
      [0.85, 0.95],
      [1.3, 0.88],
      [1.6, 0.78],
      [1.816, 0.62],
    ],
    bottom: [
      [-1.816, 0.32],
      [-1.5, 0.17],
      [1.5, 0.17],
      [1.816, 0.26],
    ],
    cabin: {
      base: 0.9,
      eaves: 1.42,
      foot: [-1.77, 1.02],
      head: [-1.42, 0.3],
      halfWidth: [0.76, 0.58],
    },
  });
  const { chrome } = c.roles;
  car.wheels([-1.226, 1.096], 0.31, 5);
  car.windscreen(1, 0.12, 0.93, 0.1);
  car.windscreen(-1, 0.22, 0.88, 0.12);
  car.window(
    () => -0.38,
    (t) => car.body.cabinSize(t).front - 0.17,
  );
  car.window(
    (t) => mix(-1.2, -1.02, t),
    () => -0.45,
  );
  car.seam(-0.42, 0.3, 0.9);
  car.seam(0.74, 0.3, 0.88);
  car.handle(0.8, -0.22);
  car.mirrors(1.0, 0.72);
  car.flank((u, v) => [mix(0.2, 0.27, v), mix(-0.86, 0.72, u)], car.black, { columns: 12 });
  // Eyes: a chrome rim, the lens, and the day light that rings it.
  car.pair(1, oval(0.55, 0.66, 0.125, 0.115), chrome, round);
  car.pair(1, oval(0.55, 0.66, 0.112, 0.102), car.glass, { ...round, lift: 0.008 });
  car.pair(1, oval(0.55, 0.66, 0.1, 0.09, 0.72), car.lamp, { ...round, lift: 0.012 });
  car.pair(1, oval(0.55, 0.66, 0.045, 0.045), car.lamp, { ...round, lift: 0.012 });
  car.band(1, 0.42, 0.3, 0.37);
  car.pair(1, oval(0.56, 0.42, 0.07, 0.025), car.lamp, round);
  car.band(1, 0.1, 0.62, 0.66, chrome, 0.008);
  car.plate(1, 0.46);
  car.pair(-1, oval(0.58, 0.74, 0.07, 0.115), car.red, { ...round, lift: 0.008 });
  car.pair(-1, oval(0.58, 0.74, 0.032, 0.062), c.roles.ceramic, { ...round, lift: 0.014 });
  car.band(-1, 0.52, 0.34, 0.42);
  car.band(-1, 0.16, 0.76, 0.785, chrome, 0.012);
  car.plate(-1, 0.62);
};

/** The Fiesta of 2018, five doors: a wide low grille, long lamps, a rising waistline. */
export const fordFiesta: PieceBuilder = (c) => {
  const car = new CarBuilder(c, {
    length: 4.04,
    width: 1.735,
    height: 1.476,
    squareness: 4,
    top: [
      [-2.02, 1.0],
      [-1.85, 1.04],
      [-0.4, 0.97],
      [1.0, 0.94],
      [1.5, 0.86],
      [1.82, 0.77],
      [2.02, 0.62],
    ],
    bottom: [
      [-2.02, 0.34],
      [-1.7, 0.16],
      [1.7, 0.16],
      [2.02, 0.24],
    ],
    cabin: {
      base: 0.9,
      eaves: 1.38,
      foot: [-1.97, 1.2],
      head: [-1.66, 0.32],
      halfWidth: [0.78, 0.58],
    },
  });
  const { chrome } = c.roles;
  car.wheels([-1.303, 1.19], 0.31, 7);
  car.windscreen(1, 0.1, 0.94, 0.1);
  car.windscreen(-1, 0.24, 0.88, 0.14);
  car.window(
    () => 0.02,
    (t) => car.body.cabinSize(t).front - 0.2,
  );
  car.window(
    (t) => mix(-0.98, -0.9, t),
    () => -0.06,
  );
  car.window(
    (t) => mix(-1.5, -1.28, t),
    (t) => mix(-1.06, -0.98, t),
    0.24,
    0.84,
  );
  car.seam(0.86, 0.28, 0.9);
  car.seam(-0.02, 0.28, 0.92);
  car.seam(-0.92, 0.62, 0.94);
  car.handle(0.82, 0.14, c.roles.ceramic);
  car.handle(0.85, -0.76, c.roles.ceramic);
  car.mirrors(1.0, 0.82);
  car.flank((u, v) => [mix(0.19, 0.27, v), mix(-0.93, 0.8, u)], car.black, { columns: 12 });
  // Grille: a wide trapezium, chrome behind its edge, with bars across.
  const grille =
    (grow: number) =>
    (u: number, v: number): [number, number] => {
      const half = mix(0.4, 0.52, v) + grow;
      return [mix(-half, half, u), mix(0.42 - grow, 0.64 + grow, v)];
    };
  car.face(1, grille(0.016), chrome, { columns: 16 });
  car.face(1, grille(0), car.black, { columns: 16, lift: 0.008 });
  for (const y of [0.48, 0.53, 0.58])
    car.band(1, 0.42 + (y - 0.42) * 0.4, y, y + 0.007, c.roles.metal, 0.012);
  // Lamps: long, swept back along the wing.
  const lamp =
    (grow: number) =>
    (u: number, v: number): [number, number] => [
      mix(0.55 - grow, 0.8 + grow * 0.4, u),
      mix(mix(0.6, 0.65, u) - grow, mix(0.69, 0.75, u) + grow, v),
    ];
  car.pair(1, lamp(0.01), car.glass, { columns: 14 });
  car.pair(1, lamp(-0.018), car.lamp, { columns: 14, lift: 0.008 });
  car.band(1, 0.6, 0.28, 0.35);
  car.pair(1, oval(0.68, 0.4, 0.045, 0.04), car.lamp, round);
  car.plate(1, 0.4);
  const tail = (u: number, v: number): [number, number] => [
    mix(0.46, 0.8, u),
    mix(mix(0.8, 0.74, u), mix(0.89, 0.87, u), v),
  ];
  car.pair(-1, tail, car.red, { columns: 28, lift: 0.01 });
  car.band(-1, 0.6, 0.36, 0.48);
  car.band(-1, 0.05, 0.85, 0.89, chrome, 0.012);
  car.plate(-1, 0.68);
};
