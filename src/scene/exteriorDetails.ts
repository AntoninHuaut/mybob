import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Material } from '@babylonjs/core/Materials/material';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Opening, Point2 } from '../model/types';
import type { ExteriorScene } from './buildExterior';
import { facetsData, type Facet } from './beveledBox';
import { EAVE_BOX, type RoofRim, type RoofSeam } from './roofEdges';

type Point3 = [number, number, number];

const SOFFIT_COLOR = '#e9e4d8';
const SILL_COLOR = '#e6e2d8';
const VALLEY_COLOR = '#8d9498';
/** Width of the band around an opening, and how far it stands out of the wall. */
const SURROUND_WIDTH = 0.2;
const SURROUND_DEPTH = 0.029;
const PIPE = { width: 0.08, depth: 0.06 };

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

  build(name: string, scene: Scene): Mesh | undefined {
    if (!this.facets.length) return;
    const data = facetsData(this.facets);
    data.colors = this.colors;
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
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
  colors: { roofColor: string; gutterColor: string; downpipeColor: string; ground: number },
) {
  const { roofColor, gutterColor, downpipeColor, ground } = colors;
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
    for (const { start, end, depth } of rim.spans)
      if (depth > 0.01)
        strip(start, end, [-depth, -EAVE_BOX], [-0.005, -EAVE_BOX], [0, -1], SOFFIT_COLOR);
    // The box's end, seen from the gable side: slated like the verge it finishes.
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
        roofColor,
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
    // A slate roof's gutter: a zinc channel standing on the last slates, over the fascia.
    const { rise } = rim;
    const bed = (out: number): [number, number] => [out, 0.012 - out * rise];
    strip(0, length, [0.002, -0.075], [0.002, -0.02], [1, 0], gutterColor);
    strip(0, length, [0.002, -0.02], [0.03, 0.075], [1, -0.3], gutterColor);
    strip(0, length, [0.018, 0.075], [0.03, 0.075], [0, 1], gutterColor);
    strip(0, length, [0, 0.012], [0.018, 0.075], [-1, 0.3], gutterColor);
    strip(0, length, bed(-0.14), bed(0), [rise, 1], gutterColor);
    for (const [open, at, facing] of [
      [rim.openFrom, 0.001, back],
      [rim.openTo, length - 0.001, along],
    ] as const)
      if (open)
        for (const side of [facing, facing.map((v) => -v) as Point3])
          trims.facet(
            [point(at, 0.002, -0.02), point(at, 0.03, 0.075), point(at, ...bed(-0.1))],
            side,
            gutterColor,
          );

    if (length < 1.5) continue;
    // Nothing may stand out of a flush eave: its water turns the corner onto the gable.
    const flush = rim.spans.length > 0 && rim.spans.every((span) => span.depth < 0.1);
    let turned = false;
    if (flush)
      for (const [open, end] of [
        [rim.openFrom, rim.from],
        [rim.openTo, rim.to],
      ] as const)
        if (open && gablePipe(trims, verges, end, ground, gutterColor, downpipeColor)) {
          pipes.push([end[0], end[2]]);
          turned = true;
        }
    if (turned) continue;
    for (const at of pipePositions(rim, length, pipes, point)) {
      const span = rim.spans.find((s) => at >= s.start && at <= s.end)!;
      const [x, , z] = point(at, 0, 0);
      pipes.push([x, z]);
      trims.box(
        (a, u, o) => point(at + a, o - span.depth, u - rim.from[1]),
        [-PIPE.width / 2, PIPE.width / 2],
        [ground + 0.02, rim.from[1] - EAVE_BOX],
        [0.01, 0.01 + PIPE.depth],
        downpipeColor,
      );
    }
  }
  for (const { kind, from, to, sides } of seams) {
    const ridge = kind === 'ridge';
    const color = ridge ? roofColor : VALLEY_COLOR;
    const up = sides[0].normal.map((v, i) => v + sides[1].normal[i]);
    const size = Math.hypot(...up);
    const move = (p: Point3, across: number[], width: number, normal: number[], lift: number) =>
      p.map((v, i) => v + across[i] * width + normal[i] * lift) as Point3;
    const crest = (p: Point3) => move(p, up, 0, up, (ridge ? 0.03 : 0.01) / size);
    for (const { across, normal } of sides) {
      const edge = (p: Point3, lift: number) => move(p, across, 0.11, normal, lift);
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
  gutterColor: string,
  downpipeColor: string,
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
  trims.box(lean, [-0.03, 0.05], [head, end[1]], [0.04, 0.11], gutterColor);
  trims.box(at, [0.03, 0.23], [head - 0.17, head], [0, 0.16], downpipeColor);
  trims.box(
    at,
    [0.13 - PIPE.width / 2, 0.13 + PIPE.width / 2],
    [ground + 0.02, head - 0.17],
    [0.01, 0.01 + PIPE.depth],
    downpipeColor,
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
  opening: Pick<Opening, 'kind' | 'exterior'>;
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

/** The sill, surround and raised roller shutter of one opening, in its wall's frame. */
export function openingTrims(
  trims: TrimBuilder,
  at: (along: number, up: number, out: number) => Point3,
  trim: OpeningTrim,
  colors: { surround?: string; shutter?: string },
) {
  const { start, end, bottom, top, opening, room } = trim;
  const glazed = opening.kind === 'window' || opening.kind === 'sliding';
  const sill = glazed && bottom - trim.foot > 0.25;
  const [left, right] = room.map((free) => Math.min(SURROUND_WIDTH, Math.max(0, free)));
  if (colors.surround) {
    const out: [number, number] = [0.01, SURROUND_DEPTH];
    const foot = sill ? bottom - 0.04 : trim.foot;
    if (left > 0.02) trims.box(at, [start - left, start], [foot, top], out, colors.surround);
    if (right > 0.02) trims.box(at, [end, end + right], [foot, top], out, colors.surround);
    trims.box(at, [start - left, end + right], [top, top + SURROUND_WIDTH], out, colors.surround);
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
  if (colors.shutter && glazed) {
    const depth: [number, number] = [-0.028, -0.004];
    const foot = bottom + (sill ? 0.01 : 0);
    trims.box(at, [start, start + 0.045], [foot, top], depth, colors.shutter);
    trims.box(at, [end - 0.045, end], [foot, top], depth, colors.shutter);
    // Raised: only the last slat and its stop show under the lintel.
    trims.box(
      at,
      [start + 0.045, end - 0.045],
      [top - 0.075, top],
      [-0.024, -0.01],
      colors.shutter,
    );
    trims.box(
      at,
      [start + 0.045, end - 0.045],
      [top - 0.09, top - 0.075],
      [-0.028, -0.006],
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
    if (!material || material.needAlphaBlending()) {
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
