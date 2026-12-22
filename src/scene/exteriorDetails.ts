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
const SURROUND_WIDTH = 0.15;
const SURROUND_DEPTH = 0.029;
const GUTTER_RADIUS = 0.06;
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

/** Boxed eaves, gutters, downpipes, verge boards, ridge and valley lines. */
export function roofTrims(
  trims: TrimBuilder,
  rims: RoofRim[],
  seams: RoofSeam[],
  { roofColor, gutterColor, ground }: { roofColor: string; gutterColor: string; ground: number },
) {
  const pipes: Point2[] = [];
  for (const rim of rims) {
    const { length, point, strip, along } = edgeSweep(trims, rim);
    if (length < 0.05) continue;
    const back = along.map((v) => -v) as Point3;
    if (rim.kind !== 'eave') {
      // The board stands 2 cm above the slates, as a verge does, and hides their cut edge.
      strip(0, length, [0, -EAVE_BOX - 0.01], [0, 0.02], [1, 0], roofColor);
      strip(0, length, [-0.03, -EAVE_BOX - 0.01], [-0.03, 0.02], [-1, 0], roofColor);
      strip(0, length, [-0.03, 0.02], [0, 0.02], [0, 1], roofColor);
      strip(0, length, [-0.03, -EAVE_BOX - 0.01], [0, -EAVE_BOX - 0.01], [0, -1], roofColor);
      for (const [at, facing] of [
        [0, back],
        [length, along],
      ] as const)
        trims.facet(
          [
            point(at, -0.03, -EAVE_BOX - 0.01),
            point(at, 0, -EAVE_BOX - 0.01),
            point(at, 0, 0.02),
            point(at, -0.03, 0.02),
          ],
          facing,
          roofColor,
        );
      for (const { start, end, depth } of rim.spans)
        if (depth > 0.03) strip(start, end, [-depth, -0.12], [-0.03, -0.12], [0, -1], SOFFIT_COLOR);
      continue;
    }
    strip(0, length, [-0.005, -EAVE_BOX], [-0.005, -0.01], [1, 0], SOFFIT_COLOR);
    for (const { start, end, depth } of rim.spans)
      if (depth > 0.01)
        strip(start, end, [-depth, -EAVE_BOX], [-0.005, -EAVE_BOX], [0, -1], SOFFIT_COLOR);
    // The box's end, seen from the gable side.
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
    const centre = GUTTER_RADIUS + 0.004;
    const sides = 8;
    const arc = (radius: number) =>
      Array.from({ length: sides + 1 }, (_, i): [number, number] => {
        const angle = (Math.PI * i) / sides;
        return [centre - radius * Math.cos(angle), -0.035 - radius * Math.sin(angle)];
      });
    const outer = arc(GUTTER_RADIUS),
      inner = arc(GUTTER_RADIUS - 0.006);
    for (let i = 0; i < sides; i++) {
      const angle = (Math.PI * (i + 0.5)) / sides;
      const facing: [number, number] = [-Math.cos(angle), -Math.sin(angle)];
      strip(0, length, outer[i], outer[i + 1], facing, gutterColor);
      strip(0, length, inner[i], inner[i + 1], [-facing[0], -facing[1]], gutterColor);
    }
    strip(0, length, inner[sides], outer[sides], [0, 1], gutterColor);
    for (const [open, at, facing] of [
      [rim.openFrom, 0, back],
      [rim.openTo, length, along],
    ] as const)
      if (open)
        for (const side of [facing, facing.map((v) => -v) as Point3])
          trims.facet(
            outer.map(([out, up]) => point(at, out, up)),
            side,
            gutterColor,
          );

    if (length < 1.5) continue;
    for (const at of pipePositions(rim, length, pipes, point)) {
      const span = rim.spans.find((s) => at >= s.start && at <= s.end)!;
      const [x, , z] = point(at, 0, 0);
      pipes.push([x, z]);
      // From the gutter's bottom, back under the soffit, then down along the wall.
      const wall = PIPE.depth / 2 + 0.02 - span.depth;
      const top = -0.035 - GUTTER_RADIUS;
      const path: [number, number][] = [
        [centre, top],
        [centre, Math.min(top - 0.03, -EAVE_BOX - 0.02)],
        [wall, Math.min(top - 0.03, -EAVE_BOX - 0.02) - Math.max(0.05, (centre - wall) * 0.6)],
        [wall, ground - rim.from[1] + 0.02],
      ];
      const w = PIPE.width / 2;
      const d = PIPE.depth / 2;
      const offsets = path.map(([, ,], i): [number, number] => {
        const unit = (p: [number, number], q: [number, number]) => {
          const size = Math.hypot(q[0] - p[0], q[1] - p[1]);
          return [-(q[1] - p[1]) / size, (q[0] - p[0]) / size];
        };
        const p = unit(path[Math.max(0, i - 1)], path[Math.max(1, i)]);
        const q = unit(path[Math.min(i, path.length - 2)], path[Math.min(i + 1, path.length - 1)]);
        const facing = 1 + p[0] * q[0] + p[1] * q[1];
        return [((p[0] + q[0]) / facing) * d, ((p[1] + q[1]) / facing) * d];
      });
      for (let i = 1; i < path.length; i++) {
        const near = [path[i - 1], path[i]];
        const off = [offsets[i - 1], offsets[i]];
        const ring = (k: number, sign: number, side: number) =>
          point(at + side * w, near[k][0] + sign * off[k][0], near[k][1] + sign * off[k][1]);
        for (const sign of [-1, 1]) {
          trims.facet(
            [ring(0, sign, -1), ring(0, sign, 1), ring(1, sign, 1), ring(1, sign, -1)],
            [rim.normal[0] * off[0][0] * sign, off[0][1] * sign, rim.normal[1] * off[0][0] * sign],
            gutterColor,
          );
          trims.facet(
            [ring(0, -1, sign), ring(0, 1, sign), ring(1, 1, sign), ring(1, -1, sign)],
            sign < 0 ? back : along,
            gutterColor,
          );
        }
      }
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
