import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Material } from '@babylonjs/core/Materials/material';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Opening, Point2 } from '../model/types';
import { isWindowOrBay } from '../model/openingCatalogue';
import type { ExteriorScene } from './buildExterior';
import { facetsData, type Facet } from './beveledBox';
import { EAVE_BOX, type RoofRim, type RoofSeam } from './roofEdges';

type Point3 = [number, number, number];

const SOFFIT_COLOR = '#efeeea';
const JOINT_COLOR = '#b9b7b0';
const ZINC_COLOR = '#8f999c';
const VENT_COLOR = '#26292d';
const SILL_COLOR = '#e6e2d8';
/** Width of the band around an opening, and how far it stands out of the wall. */
const SURROUND_WIDTH = 0.2;
const SURROUND_DEPTH = 0.029;
const PIPE = { width: 0.08, depth: 0.06 };
/** Moulded gutter hung on the fascia, as (out, up) from the covering's edge. */
const GUTTER: [number, number][] = [
  [0, -0.11],
  [0.055, -0.11],
  [0.06, -0.095],
  [0.075, -0.07],
  [0.1, -0.045],
  [0.108, -0.025],
  [0.12, -0.02],
  [0.12, -0.008],
];

/**
 * Collects flat facets of many colours into one mesh: a whole façade's trims, or a whole
 * roof's, cost one draw because the colour is in the vertices.
 */
export class TrimBuilder {
  private readonly facets: Facet[] = [];
  private readonly colors: number[] = [];

  facet(points: Point3[], normal: Point3, color: string) {
    const size = Math.hypot(...normal);
    this.facets.push({ points, normal: normal.map((v) => v / size) as Point3 });
    const { r, g, b } = Color3.FromHexString(color).toLinearSpace(true);
    for (let i = 0; i < points.length; i++) this.colors.push(r, g, b, 1);
  }

  /** A box in a frame given by `at`: along, up, and out of the wall. */
  box(
    at: (along: number, up: number, out: number) => Point3,
    [a0, a1]: [number, number],
    [u0, u1]: [number, number],
    [o0, o1]: [number, number],
    color: string,
  ) {
    const corner = (i: number) => at(i & 1 ? a1 : a0, i & 2 ? u1 : u0, i & 4 ? o1 : o0);
    const origin = at(0, 0, 0);
    const axes = [at(1, 0, 0), at(0, 1, 0), at(0, 0, 1)].map((p) => p.map((v, i) => v - origin[i]));
    const sides: [number[], number, number][] = [
      [[0, 2, 6, 4], 0, -1],
      [[1, 3, 7, 5], 0, 1],
      [[0, 1, 5, 4], 1, -1],
      [[2, 3, 7, 6], 1, 1],
      [[0, 1, 3, 2], 2, -1],
      [[4, 5, 7, 6], 2, 1],
    ];
    for (const [ring, axis, sign] of sides)
      this.facet(ring.map(corner), axes[axis].map((v) => v * sign) as Point3, color);
  }

  build(name: string, scene: Scene, updatable = false): Mesh | undefined {
    if (!this.facets.length) return;
    const data = facetsData(this.facets);
    data.colors = this.colors;
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh, updatable);
    return mesh;
  }
}

/** Extrudes (out, up) profiles along a roof edge, mitred with its neighbours. */
function edgeSweep(trims: TrimBuilder, rim: RoofRim) {
  const { from, to, normal } = rim;
  const run = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(run[0], run[2]);
  const point = (at: number, out: number, up: number): Point3 => {
    const t = at / length;
    const miter = at <= 0 ? rim.miterFrom : at >= length ? rim.miterTo : normal;
    return [
      from[0] + run[0] * t + miter[0] * out,
      from[1] + run[1] * t + up,
      from[2] + run[2] * t + miter[1] * out,
    ];
  };
  const strip = (
    start: number,
    end: number,
    [o0, u0]: [number, number],
    [o1, u1]: [number, number],
    /** Which way it is seen from, across the edge. */
    [no, nu]: [number, number],
    color: string,
  ) =>
    trims.facet(
      [point(start, o0, u0), point(end, o0, u0), point(end, o1, u1), point(start, o1, u1)],
      [normal[0] * no, nu, normal[1] * no],
      color,
    );
  const along: Point3 = [run[0] / length, 0, run[2] / length];
  return { length, point, strip, along };
}

/** Boxed eaves, gutters, downpipes, slated verges, ridge and valley lines. */
export function roofTrims(
  trims: TrimBuilder,
  rims: RoofRim[],
  seams: RoofSeam[],
  colors: { roofColor: string; gutterColor: string; ground: number },
) {
  const { roofColor, gutterColor, ground } = colors;
  const pipes: Point2[] = [];
  const verges = rims.filter((rim) => rim.kind === 'verge');
  for (const rim of rims) {
    const sweep = edgeSweep(trims, rim);
    const { length, point, strip, along } = sweep;
    if (length < 0.05) continue;
    const back = along.map((v) => -v) as Point3;
    if (rim.kind !== 'eave') {
      verge(trims, rim, sweep, roofColor);
      continue;
    }
    strip(0, length, [-0.005, -EAVE_BOX], [-0.005, -0.01], [1, 0], SOFFIT_COLOR);
    const soffit = (start: number, end: number, depth: number) => {
      strip(start, end, [-depth, -EAVE_BOX], [-0.005, -EAVE_BOX], [0, -1], SOFFIT_COLOR);
      if (depth < 0.1) return;
      const boards = Math.max(1, Math.round((end - start) / 0.25));
      for (let i = 1; i < boards; i++) {
        const at = start + ((end - start) * i) / boards;
        const under = -EAVE_BOX - 0.001;
        strip(at, at + 0.006, [-depth, under], [-0.005, under], [0, -1], JOINT_COLOR);
      }
    };
    for (const { start, end, depth } of rim.spans) if (depth > 0.01) soffit(start, end, depth);
    // The box's end, seen from the gable side under the last slate.
    for (const [open, at, inset, facing, span] of [
      [rim.openFrom, 0, 0.01, back, rim.spans[0]],
      [rim.openTo, length, length - 0.01, along, rim.spans.at(-1)],
    ] as const) {
      if (!open || !span || Math.abs((at ? span.end : span.start) - at) > 0.01) continue;
      const { depth } = span;
      trims.facet(
        [
          point(inset, -depth, -EAVE_BOX),
          point(inset, -0.005, -EAVE_BOX),
          point(inset, -0.005, -0.01),
          point(inset, -depth, depth * rim.rise - 0.01),
        ],
        facing,
        SOFFIT_COLOR,
      );
      // The box's back, past the wall's corner.
      const [start, end] = at ? [span.wallEnd, inset] : [inset, span.wallStart];
      if (end - start > 0.01)
        strip(
          start,
          end,
          [-depth, -EAVE_BOX],
          [-depth, depth * rim.rise - 0.01],
          [-1, 0],
          SOFFIT_COLOR,
        );
    }
    // Nothing may stand out of a flush eave: its gutter stays on the slates.
    const flush = rim.spans.length > 0 && rim.spans.every((span) => span.depth < 0.1);
    const { rise } = rim;
    const bed = (out: number): [number, number] => [out, 0.012 - out * rise];
    if (flush) {
      strip(0, length, [0.002, -0.075], [0.002, -0.02], [1, 0], ZINC_COLOR);
      strip(0, length, [0.002, -0.02], [0.03, 0.075], [1, -0.3], ZINC_COLOR);
      strip(0, length, [0.018, 0.075], [0.03, 0.075], [0, 1], ZINC_COLOR);
      strip(0, length, [0, 0.012], [0.018, 0.075], [-1, 0.3], ZINC_COLOR);
      strip(0, length, bed(-0.14), bed(0), [rise, 1], ZINC_COLOR);
    } else {
      for (const [i, [o1, u1]] of GUTTER.entries()) {
        if (!i) continue;
        const [o0, u0] = GUTTER[i - 1];
        strip(0, length, [o0, u0], [o1, u1], [u1 - u0, o0 - o1], gutterColor);
      }
      const [lip, brim] = GUTTER.at(-1)!;
      strip(0, length, [lip - 0.012, brim], [lip, brim], [0, 1], gutterColor);
      strip(0, length, [0.05, -0.09], [lip - 0.012, brim], [-1, 0.7], gutterColor);
      strip(0, length, [0, -0.09], [0.05, -0.09], [0, 1], gutterColor);
      strip(0, length, [0.001, -0.09], [0.001, -0.005], [1, 0], gutterColor);
    }
    const end: [number, number][] = flush ? [[0.002, -0.02], [0.03, 0.075], bed(-0.1)] : GUTTER;
    for (const [open, at, facing] of [
      [rim.openFrom, 0.001, back],
      [rim.openTo, length - 0.001, along],
    ] as const)
      if (open)
        for (const side of [facing, facing.map((v) => -v) as Point3])
          trims.facet(
            end.map(([out, up]) => point(at, out, up)),
            side,
            flush ? ZINC_COLOR : gutterColor,
          );

    if (length < 1.5) continue;
    let turned = false;
    if (flush)
      for (const [open, end] of [
        [rim.openFrom, rim.from],
        [rim.openTo, rim.to],
      ] as const)
        if (open && gablePipe(trims, verges, end, ground, gutterColor)) {
          pipes.push([end[0], end[2]]);
          turned = true;
        }
    if (turned) continue;
    for (const at of pipePositions(rim, length, pipes, point)) {
      const { depth } = rim.spans.find((s) => at >= s.start && at <= s.end)!;
      const [x, , z] = point(at, 0, 0);
      pipes.push([x, z]);
      const wall = 0.01 + PIPE.depth / 2 - depth;
      const low = ground + 0.02 - rim.from[1];
      // A swan neck brings the water back under the soffit.
      const path: [number, number][] = flush
        ? [
            [wall, -EAVE_BOX],
            [wall, low],
          ]
        : [
            [0.045, -0.1],
            [0.045, -EAVE_BOX - 0.02],
            [wall, -EAVE_BOX - 0.06 - (0.045 - wall) * 0.45],
            [wall, low],
          ];
      pipe(trims, (a, o, u) => point(at + a, o, u), path, gutterColor);
    }
  }
  for (const { kind, from, to, sides } of seams) {
    const ridge = kind === 'ridge';
    const color = ridge ? roofColor : ZINC_COLOR;
    const width = ridge ? 0.11 : 0.03;
    const up = sides[0].normal.map((v, i) => v + sides[1].normal[i]);
    const size = Math.hypot(...up);
    const move = (p: Point3, across: number[], width: number, normal: number[], lift: number) =>
      p.map((v, i) => v + across[i] * width + normal[i] * lift) as Point3;
    const crest = (p: Point3) => move(p, up, 0, up, (ridge ? 0.03 : 0.01) / size);
    for (const { across, normal } of sides) {
      const edge = (p: Point3, lift: number) => move(p, across, width, normal, lift);
      trims.facet([crest(from), crest(to), edge(to, 0.014), edge(from, 0.014)], normal, color);
      if (ridge)
        trims.facet(
          [edge(from, 0.014), edge(to, 0.014), edge(to, -0.01), edge(from, -0.01)],
          across,
          color,
        );
    }
  }
}

/** A rectangular pipe bent along a path across the eave. */
function pipe(
  trims: TrimBuilder,
  at: (along: number, out: number, up: number) => Point3,
  path: [number, number][],
  color: string,
) {
  const [half, thick] = [PIPE.width / 2, PIPE.depth / 2];
  const sides = path.slice(1).map(([o, u], i) => {
    const [dout, dup] = [o - path[i][0], u - path[i][1]];
    const size = Math.hypot(dout, dup);
    return [-dup / size, dout / size];
  });
  const joint = path.map((_, i) => {
    const [a, b] = [sides[Math.max(0, i - 1)], sides[Math.min(sides.length - 1, i)]];
    const cos = 1 + a[0] * b[0] + a[1] * b[1];
    return [((a[0] + b[0]) * thick) / cos, ((a[1] + b[1]) * thick) / cos];
  });
  const origin = at(0, 0, 0);
  const world = (along: number, out: number, up: number) =>
    at(along, out, up).map((v, i) => v - origin[i]) as Point3;
  for (const [i, [out, up]] of sides.entries()) {
    const corner = (end: number, face: number, along: number) =>
      at(
        along,
        path[i + end][0] + joint[i + end][0] * face,
        path[i + end][1] + joint[i + end][1] * face,
      );
    for (const face of [-1, 1]) {
      trims.facet(
        [
          corner(0, face, -half),
          corner(1, face, -half),
          corner(1, face, half),
          corner(0, face, half),
        ],
        world(0, out * face, up * face),
        color,
      );
      trims.facet(
        [
          corner(0, -1, half * face),
          corner(1, -1, half * face),
          corner(1, 1, half * face),
          corner(0, 1, half * face),
        ],
        world(face, 0, 0),
        color,
      );
    }
  }
}

/** Slates hung on the gable under the covering's edge, each overlapping the next one down. */
function verge(
  trims: TrimBuilder,
  rim: RoofRim,
  { length, point, strip, along }: ReturnType<typeof edgeSweep>,
  color: string,
) {
  const bottom = -EAVE_BOX;
  const rises = rim.to[1] >= rim.from[1];
  const count = Math.max(1, Math.round(length / 0.4));
  const lap = 0.008;
  for (let i = 0; i < count; i++) {
    const [start, end] = [(length * i) / count, (length * (i + 1)) / count];
    const [o0, o1] = rises ? [lap, 0] : [0, lap];
    trims.facet(
      [
        point(start, o0, bottom),
        point(end, o1, bottom),
        point(end, o1, 0.02),
        point(start, o0, 0.02),
      ],
      [rim.normal[0], 0, rim.normal[1]],
      color,
    );
    const at = rises ? start : end;
    trims.facet(
      [point(at, 0, bottom), point(at, lap, bottom), point(at, lap, 0.02), point(at, 0, 0.02)],
      along.map((v) => (rises ? -v : v)) as Point3,
      color,
    );
  }
  strip(0, length, [-0.03, bottom], [-0.03, 0.02], [-1, 0], color);
  strip(0, length, [-0.03, 0.02], [0, 0.02], [0, 1], color);
  strip(0, length, [-0.03, bottom], [0, bottom], [0, -1], color);
  for (const [at, sign] of [
    [0, -1],
    [length, 1],
  ] as const)
    trims.facet(
      [point(at, -0.03, bottom), point(at, 0, bottom), point(at, 0, 0.02), point(at, -0.03, 0.02)],
      along.map((v) => v * sign) as Point3,
      color,
    );
  for (const { start, end, depth } of rim.spans)
    if (depth > 0.04) strip(start, end, [-depth, -0.12], [-0.03, -0.12], [0, -1], SOFFIT_COLOR);
}

/** A flush eave's outlet: a zinc elbow into a hopper head on the gable, then the downpipe. */
function gablePipe(
  trims: TrimBuilder,
  verges: RoofRim[],
  end: Point3,
  ground: number,
  color: string,
): boolean {
  const same = (p: Point3) => Math.hypot(...p.map((v, i) => v - end[i])) < 0.02;
  const gable = verges.find((rim) => same(rim.from) || same(rim.to));
  const span = gable && (same(gable.from) ? gable.spans[0] : gable.spans.at(-1));
  if (!gable || !span?.skin.grounded) return false;
  const { a, b, openings } = span.skin;
  const fromA = Math.hypot(a[0] - end[0], a[1] - end[2]) < Math.hypot(b[0] - end[0], b[1] - end[2]);
  const [corner, far] = fromA ? [a, b] : [b, a];
  const size = Math.hypot(far[0] - corner[0], far[1] - corner[1]);
  const taken = openings.map((o) => (fromA ? o.start : size - o.end));
  if (size < 0.5 || taken.some((start) => start < 0.24)) return false;
  const [dx, dz] = [(far[0] - corner[0]) / size, (far[1] - corner[1]) / size];
  const at = (along: number, up: number, out: number): Point3 => [
    corner[0] + dx * along + gable.normal[0] * out,
    up,
    corner[1] + dz * along + gable.normal[1] * out,
  ];
  const head = end[1] - 0.42;
  // The elbow leans: each of its ends keeps a level cut.
  const lean = (along: number, up: number, out: number) =>
    at(along + ((end[1] - up) / 0.42) * 0.12, up, out);
  trims.box(lean, [-0.03, 0.05], [head, end[1]], [0.04, 0.11], ZINC_COLOR);
  trims.box(at, [0.03, 0.23], [head - 0.17, head], [0, 0.16], color);
  trims.box(
    at,
    [0.13 - PIPE.width / 2, 0.13 + PIPE.width / 2],
    [ground + 0.02, head - 0.17],
    [0.01, 0.01 + PIPE.depth],
    color,
  );
  return true;
}

/** One downpipe per run of gutter, two on a long one, on a wall and clear of its openings. */
function pipePositions(
  rim: RoofRim,
  length: number,
  taken: Point2[],
  point: (at: number, out: number, up: number) => Point3,
): number[] {
  const free = (at: number) => {
    if (at < 0.15 || at > length - 0.15) return false;
    const [x, , z] = point(at, 0, 0);
    if (taken.some((p) => Math.hypot(p[0] - x, p[1] - z) < 2)) return false;
    const span = rim.spans.find((s) => at > s.start + 0.1 && at < s.end - 0.1);
    if (!span?.skin.grounded || span.depth > 0.9) return false;
    const { skin } = span;
    const size = Math.hypot(skin.b[0] - skin.a[0], skin.b[1] - skin.a[1]);
    const along =
      ((x - skin.a[0]) * (skin.b[0] - skin.a[0]) + (z - skin.a[1]) * (skin.b[1] - skin.a[1])) /
      size;
    return (
      along > 0.1 &&
      along < size - 0.1 &&
      skin.openings.every((o) => along < o.start - 0.25 || along > o.end + 0.25)
    );
  };
  const found: number[] = [];
  // Corners first; the middle of a façade only when neither has room.
  const search = (reach: number, forward: boolean) => {
    for (let inset = 0.2; inset < reach; inset += 0.1) {
      const at = forward ? inset : length - inset;
      if (free(at)) return found.push(at);
    }
    return 0;
  };
  const near = Math.min(1.2, length / 2);
  if (!search(near, false) || length > 9) search(near, true);
  if (!found.length) search(length, false);
  return found;
}

export interface OpeningTrim {
  opening: Pick<Opening, 'id' | 'kind' | 'exterior' | 'noShutter'>;
  start: number;
  end: number;
  bottom: number;
  top: number;
  /** How far the opening's own frame stands behind the wall's outer face. */
  reveal: number;
  /** Room left for the surround on each side, before a corner or the next opening. */
  room: [number, number];
  /** Bottom of the surround of an opening without a sill. */
  foot: number;
}

/** Width of a shutter's guide rail, on each side of its curtain. */
export const SHUTTER_RAIL = 0.045;

export const hasShutter = (opening: OpeningTrim['opening']) =>
  isWindowOrBay(opening) && !opening.noShutter;

const hasSill = ({ opening, bottom, foot }: OpeningTrim) =>
  isWindowOrBay(opening) && bottom - foot > 0.25;

/** Where a shutter lands: on the exterior sill, or at the bottom of the opening. */
export const shutterFoot = (trim: OpeningTrim) => trim.bottom + (hasSill(trim) ? 0.01 : 0);

/** The sill, surround and shutter rails of one opening, in its wall's frame. */
export function openingTrims(
  trims: TrimBuilder,
  at: (along: number, up: number, out: number) => Point3,
  trim: OpeningTrim,
  colors: { surround?: string; shutter?: string },
) {
  const { start, end, bottom, top, opening, room } = trim;
  const sill = hasSill(trim);
  const [left, right] = room.map((free) => Math.min(SURROUND_WIDTH, Math.max(0, free)));
  if (colors.surround) {
    const out: [number, number] = [0.01, SURROUND_DEPTH];
    const foot = sill ? bottom - 0.04 : trim.foot;
    if (left > 0.02) trims.box(at, [start - left, start], [foot, top], out, colors.surround);
    if (right > 0.02) trims.box(at, [end, end + right], [foot, top], out, colors.surround);
    trims.box(at, [start - left, end + right], [top, top + SURROUND_WIDTH], out, colors.surround);
    // The band's render turns into the reveal, up to the joinery.
    const [face, back] = [SURROUND_DEPTH, -trim.reveal];
    const level = sill ? bottom : trim.foot;
    const origin = at(0, 0, 0);
    const toward = (sign: number, axis: Point3) =>
      axis.map((v, i) => (v - origin[i]) * sign) as Point3;
    for (const [side, sign] of [
      [start + 0.002, 1],
      [end - 0.002, -1],
    ])
      trims.facet(
        [at(side, level, back), at(side, level, face), at(side, top, face), at(side, top, back)],
        toward(sign, at(1, 0, 0)),
        colors.surround,
      );
    trims.facet(
      [
        at(start, top - 0.002, back),
        at(end, top - 0.002, back),
        at(end, top - 0.002, face),
        at(start, top - 0.002, face),
      ],
      toward(-1, at(0, 1, 0)),
      colors.surround,
    );
  }
  if (sill) {
    const ears = [left, right].map((free) => Math.min(free, 0.05));
    trims.box(
      at,
      [start - ears[0], end + ears[1]],
      [bottom - 0.045, bottom + 0.01],
      [-trim.reveal, 0.065],
      SILL_COLOR,
    );
  }
  if (colors.shutter && hasShutter(opening)) {
    // The rails stand against the joinery, at the back of the reveal.
    const rail = -trim.reveal;
    const depth: [number, number] = [rail, rail + 0.024];
    const foot = shutterFoot(trim);
    trims.box(at, [start, start + SHUTTER_RAIL], [foot, top], depth, colors.shutter);
    trims.box(at, [end - SHUTTER_RAIL, end], [foot, top], depth, colors.shutter);
    // The last slat and its stop always show under the lintel; `rollerShutter` adds the curtain.
    trims.box(
      at,
      [start + SHUTTER_RAIL, end - SHUTTER_RAIL],
      [top - 0.075, top],
      [rail + 0.004, rail + 0.018],
      colors.shutter,
    );
    trims.box(
      at,
      [start + SHUTTER_RAIL, end - SHUTTER_RAIL],
      [top - 0.09, top - 0.075],
      [rail, rail + 0.022],
      colors.shutter,
    );
  }
}

/** Height a chimney's cap adds above its stack. */
export const CHIMNEY_CAP = 0.14;

/** A crown and a rain cap on four feet, on top of a stack. */
export function chimneyTrims(
  trims: TrimBuilder,
  [x, z]: Point2,
  top: number,
  size: number,
  color: string,
) {
  const at = (a: number, u: number, o: number): Point3 => [x + a, top + u, z + o];
  const half = size / 2;
  trims.box(at, [-half - 0.03, half + 0.03], [-0.07, 0], [-half - 0.03, half + 0.03], color);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const [cx, cz] = [sx * (half - 0.05), sz * (half - 0.05)];
      trims.box(at, [cx - 0.02, cx + 0.02], [0, 0.1], [cz - 0.02, cz + 0.02], color);
    }
  trims.box(
    at,
    [-half - 0.01, half + 0.01],
    [0.1, CHIMNEY_CAP],
    [-half - 0.01, half + 0.01],
    color,
  );
}

/**
 * Merges still meshes that share a material (and a wall, for the cutaway). The builder keeps
 * its named pieces; only the viewer needs the fewer draws.
 */
function mergeStill(meshes: Mesh[], root: TransformNode): Mesh[] {
  const batches = new Map<string, Mesh[]>();
  const result: Mesh[] = [];
  for (const mesh of meshes) {
    const material: Material | null = mesh.material;
    // A shutter moves on its own.
    if (!material || material.needAlphaBlending() || mesh.metadata?.kind === 'door') {
      result.push(mesh);
      continue;
    }
    const key = [
      material.uniqueId,
      mesh.metadata?.wallId ?? '',
      mesh.isVerticesDataPresent(VertexBuffer.ColorKind),
    ].join('|');
    batches.set(key, [...(batches.get(key) ?? []), mesh]);
  }
  for (const batch of batches.values()) {
    if (batch.length === 1) {
      result.push(batch[0]);
      continue;
    }
    const [{ name, metadata, receiveShadows }] = batch;
    const enabled = batch[0].isEnabled(false);
    const merged = Mesh.MergeMeshes(batch, true, true)!;
    merged.name = name;
    // The merged vertices are already in world space.
    merged.position.copyFrom(root.position).scaleInPlace(-1);
    merged.parent = root;
    merged.metadata = metadata;
    merged.isPickable = false;
    merged.receiveShadows = receiveShadows;
    merged.setEnabled(enabled);
    merged.freezeWorldMatrix();
    result.push(merged);
  }
  return result;
}

export function mergeStillExterior(exterior: ExteriorScene) {
  const before = new Set([...exterior.facadeMeshes, ...exterior.roofMeshes]);
  exterior.facadeMeshes = mergeStill(exterior.facadeMeshes, exterior.root);
  exterior.roofMeshes = mergeStill(exterior.roofMeshes, exterior.root);
  exterior.meshes = [
    ...exterior.meshes.filter((mesh) => !before.has(mesh)),
    ...exterior.facadeMeshes,
    ...exterior.roofMeshes,
  ];
}

/** A slate vent or a larger outlet hood, on its slope: `at` gives across, up the slope, out. */
export function roofVentTrims(
  trims: TrimBuilder,
  at: (across: number, up: number, out: number) => Point3,
  { width, height, rise }: { width: number; height: number; rise: number },
) {
  const [half, low, high] = [width / 2, -height / 2, height / 2];
  const origin = at(0, 0, 0);
  const facing = (across: number, up: number, out: number) =>
    at(across, up, out).map((v, i) => v - origin[i]) as Point3;
  // A wedge open towards the eave, its hood running a little past the mouth.
  trims.facet(
    [at(-half, high, 0.004), at(half, high, 0.004), at(half, low, rise), at(-half, low, rise)],
    facing(0, rise, height),
    VENT_COLOR,
  );
  for (const side of [-1, 1])
    trims.facet(
      [at(side * half, high, 0.004), at(side * half, low, rise), at(side * half, low, 0.004)],
      facing(side, 0, 0),
      VENT_COLOR,
    );
  trims.facet(
    [at(-half, low, 0.004), at(half, low, 0.004), at(half, low, rise), at(-half, low, rise)],
    facing(0, -1, 0),
    '#0c0d0f',
  );
}
