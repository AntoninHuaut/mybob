import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import { latheData, softBoxData } from '../shapes';

const DARK = new Color3(0.05, 0.055, 0.06);
const GREY = new Color3(0.3, 0.32, 0.33);
const BREAKER = '#e8e6d9';
const dark = (c: PieceContext) => c.material('screen', DARK);
const grey = (c: PieceContext) => c.material('casing', GREY);

/** Washing machine and dryer: a round door and a control strip on an enamelled box. */
export const laundry: PieceBuilder = (c) => {
  const { item, w, d, h, roles, box, shape } = c;
  const washer = item.kind === 'washing-machine';
  const proud = Math.min(0.035, d * 0.08);
  const face = d / 2 - proud;
  const foot = Math.min(0.02, h * 0.03);
  const strip = h * 0.15;
  box(w * 0.92, foot, (d - proud) * 0.92, 0, foot / 2, -proud / 2, grey(c));
  const body = { depth: d - proud - 0.006, z: -proud / 2 - 0.003 };
  box(w, h - foot, body.depth, 0, (h + foot) / 2, body.z, roles.ceramic, undefined, 0.008);
  // Lower fascia and control strip, parted by the shadow line of the casing behind them.
  const lower = h - foot - strip - 0.004;
  box(w - 0.006, lower - 0.02, 0.006, 0, foot + 0.01 + lower / 2, face - 0.003, roles.ceramic);
  box(w - 0.006, strip - 0.024, 0.006, 0, h - strip / 2 - 0.012, face - 0.003, roles.ceramic);
  const controls = h - strip / 2 - 0.012;
  box(w * 0.3, strip * 0.42, 0.004, w * 0.27, controls, face + 0.002, dark(c));
  const knob = strip * 0.24;
  const dial = [
    [0, 0],
    [knob, 0],
    [knob * 0.92, proud * 0.6],
    [0, proud * 0.6],
  ] as const;
  shape(latheData(dial, 20, [1, 2]), roles.chrome, 0, controls, face);
  // The detergent drawer of a washer, the condensate tank of a dryer.
  box(
    w * (washer ? 0.27 : 0.34),
    strip * 0.5,
    0.004,
    -w * 0.3,
    controls,
    face + 0.002,
    roles.ceramic,
  );
  const radius = Math.min(w * 0.36, lower * 0.38);
  const y = foot + lower * 0.55;
  const ring = [
    [radius * 0.74, 0.004],
    [radius * 0.76, proud * 0.8],
    [radius * 0.86, proud],
    [radius * 0.97, proud * 0.6],
    [radius, 0],
  ] as const;
  shape(latheData([...ring].reverse(), 36), washer ? roles.chrome : grey(c), 0, y, face);
  const glass = [
    [radius * 0.77, 0.004],
    [radius * 0.6, proud * 0.45],
    [radius * 0.3, proud * 0.7],
    [0, proud * 0.75],
  ] as const;
  shape(latheData(glass, 36), dark(c), 0, y, face);
  if (!washer) box(w * 0.5, 0.012, 0.004, 0, foot + 0.045, face + 0.002, grey(c));
};

/** Indoor unit: a tall two-panel cabinet, its screen, and the pipe stubs on top. */
export const heatPump: PieceBuilder = (c) => {
  const { w, d, h, roles, box, cylinder } = c;
  const stub = Math.min(0.05, h * 0.05);
  const foot = Math.min(0.025, h * 0.03);
  const top = h - stub;
  const panel = 0.014;
  box(w * 0.94, foot, d * 0.9, 0, foot / 2, -d * 0.02, grey(c));
  box(w, top - foot, d - panel, 0, (top + foot) / 2, -panel / 2, roles.main, undefined, 0.01);
  const split = foot + (top - foot) * 0.58;
  for (const [from, to] of [
    [foot, split],
    [split, top],
  ])
    box(
      w - 0.01,
      to - from - 0.006,
      panel,
      0,
      (from + to) / 2,
      d / 2 - panel / 2 - 0.004,
      roles.main,
      undefined,
      0.005,
    );
  box(w * 0.34, w * 0.2, 0.005, 0, split + (top - split) * 0.55, d / 2 - 0.0025, dark(c));
  for (const x of [-0.3, -0.1, 0.1, 0.3])
    cylinder(Math.min(0.03, w * 0.06), stub, x * w, h - stub / 2, -d * 0.3, roles.chrome);
};

/** Outdoor unit: a fan behind its guard, and the finned coil beside it. */
export const outdoorUnit: PieceBuilder = (c) => {
  const { w, d, h, roles, box, shape, drawing, color } = c;
  const foot = Math.min(0.07, h * 0.1);
  const proud = Math.min(0.02, d * 0.08);
  const face = d / 2 - proud;
  const middle = (h + foot) / 2;
  for (const side of [-1, 1]) box(w * 0.08, foot, d * 0.94, side * w * 0.34, foot / 2, 0, dark(c));
  box(w, h - foot, d - proud, 0, middle, -proud / 2, roles.main, undefined, 0.012);
  const radius = Math.min((h - foot) * 0.42, w * 0.32);
  const x = -w / 2 + radius + Math.min((h - foot) / 2 - radius, w * 0.06);
  // The guard: concentric hoops and bars across, over the dark of the fan.
  const wire = Math.min(0.008, proud * 0.4);
  drawing(
    {
      width: radius * 2,
      height: radius * 2,
      round: true,
      ground: DARK.toHexString(),
      shapes: [
        ...[0, 1, 2, 3].map((bar) => {
          const [bx, by] = [Math.cos((bar / 4) * Math.PI), Math.sin((bar / 4) * Math.PI)];
          const end = (side: number): [number, number] => [side * bx * radius, side * by * radius];
          return { kind: 'bar' as const, from: end(-1), to: end(1), width: wire, color };
        }),
        ...[0.4, 0.6, 0.8, 1].map((t) => {
          const outer = Math.min(radius, radius * t + wire / 2);
          return { kind: 'ring' as const, x: 0, y: 0, outer, inner: outer - wire, color };
        }),
      ],
    },
    x,
    middle,
    face + 0.002,
  );
  const hub = [
    [radius * 0.2, 0.001],
    [radius * 0.16, proud * 0.95],
    [0, proud],
  ] as const;
  shape(latheData(hub, 20), grey(c), x, middle, face);
  const left = x + radius + w * 0.05;
  const right = w / 2 - w * 0.04;
  if (right - left < 0.05) return;
  const slats = Math.max(4, Math.round((h - foot) / 0.06));
  const height = (h - foot) * 0.84;
  const pitch = height / slats;
  drawing(
    {
      width: right - left,
      height,
      ground: color,
      shapes: Array.from({ length: slats }, (_, i) => ({
        kind: 'rect',
        x: 0,
        y: pitch * (i + 0.5) - height / 2,
        width: right - left,
        height: pitch * 0.35,
        color: GREY.toHexString(),
      })),
    },
    (left + right) / 2,
    middle,
    face + 0.002,
  );
};

/** Salt cabinet with its lid, the control head at the back. */
export const softener: PieceBuilder = (c) => {
  const { w, d, h, roles, shape, box } = c;
  const body = h * 0.8;
  const soft = (height: number, depth: number, radius: number, width = w) =>
    softBoxData(width, height, depth, { radius, crown: 0, steps: 2 });
  shape(soft(body, d, 0.035), roles.main, 0, body / 2);
  const lid = d * 0.56;
  shape(
    soft(h * 0.05, lid, 0.015, w * 0.9),
    grey(c),
    0,
    body + h * 0.02,
    d / 2 - lid / 2 - d * 0.03,
  );
  const head = d * 0.34;
  const z = -d / 2 + head / 2 + d * 0.02;
  shape(soft(h * 0.21, head, 0.02, w * 0.72), grey(c), 0, h - h * 0.105, z);
  box(w * 0.42, h * 0.06, 0.004, 0, h * 0.92, z + head / 2 + 0.002, dark(c));
};

/** Consumer unit: rows of breakers in a white frame. */
export const electricalPanel: PieceBuilder = (c) => {
  const { w, d, h, roles, box, drawing, color } = c;
  const rim = Math.min(0.035, w * 0.08);
  const recess = Math.min(0.02, d * 0.2);
  box(w, h, d - recess, 0, h / 2, -recess / 2, roles.main);
  const front = d / 2 - recess / 2;
  for (const side of [-1, 1]) {
    box(rim, h, recess, side * (w / 2 - rim / 2), h / 2, front);
    box(w - 2 * rim, rim, recess, 0, h / 2 + side * (h / 2 - rim / 2), front);
  }
  const [width, height] = [w - 2 * rim, h - 2 * rim];
  const rows = Math.max(1, Math.round(height / 0.16));
  const pitch = height / rows;
  const modules = 9;
  const module = width / (modules + 1);
  const rect = (x: number, y: number, rw: number, rh: number, tint: string) =>
    ({ kind: 'rect', x, y, width: rw, height: rh, color: tint }) as const;
  drawing(
    {
      width,
      height,
      ground: color,
      shapes: Array.from({ length: rows }, (_, row) => {
        const y = pitch * (row + 0.5) - height / 2;
        return [
          rect(0, y, module * modules + 0.008, pitch * 0.5, DARK.toHexString()),
          ...Array.from({ length: modules }, (_, i) => {
            const x = module * (i - (modules - 1) / 2);
            return [
              rect(x, y, module * 0.9, pitch * 0.42, BREAKER),
              rect(x, y, module * 0.4, pitch * 0.14, GREY.toHexString()),
            ];
          }).flat(),
        ];
      }).flat(),
    },
    0,
    h / 2,
    d / 2 - recess + 0.002,
  );
};
