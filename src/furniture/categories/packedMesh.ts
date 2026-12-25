import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Point3 } from './shapes';

/**
 * A mesh simulated in Blender, as base64 little-endian arrays: positions in tenths of a
 * millimetre (Int16), unit normals over 127 (Int8), triangles (Uint16). Z is its puffed face.
 * `shades` is the light left at the bottom of each fold, over 255 (Uint8): the visit's even light would hide them.
 */
export interface PackedMesh {
  positions: string;
  normals: string;
  indices: string;
  shades: string;
}

interface UnpackedMesh {
  positions: Point3[];
  normals: Point3[];
  indices: Uint16Array;
  shades: Uint8Array;
  min: Point3;
  max: Point3;
}

const unpacked = new WeakMap<PackedMesh, UnpackedMesh>();

function unpack(packed: PackedMesh): UnpackedMesh {
  const known = unpacked.get(packed);
  if (known) return known;
  const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;
  const points = (values: Int16Array | Int8Array, unit: number) =>
    Array.from({ length: values.length / 3 }, (_, i): Point3 => [
      values[3 * i] / unit,
      values[3 * i + 1] / unit,
      values[3 * i + 2] / unit,
    ]);
  const positions = points(new Int16Array(bytes(packed.positions)), 1e4);
  const reach = (pick: (...values: number[]) => number) =>
    [0, 1, 2].map((axis) => pick(...positions.map((p) => p[axis]))) as Point3;
  const mesh = {
    positions,
    normals: points(new Int8Array(bytes(packed.normals)), 127),
    indices: new Uint16Array(bytes(packed.indices)),
    shades: new Uint8Array(bytes(packed.shades)),
    min: reach(Math.min),
    max: reach(Math.max),
  };
  unpacked.set(packed, mesh);
  return mesh;
}

/** The mesh as it was made, standing in the piece's frame, wound for Babylon. */
export function standing(packed: PackedMesh) {
  const { positions, normals, indices, shades } = unpack(packed);
  return {
    positions: positions.map(lying),
    normals: normals.map(lying),
    // Blender winds its faces the other way round.
    indices: Array.from(indices).reverse(),
    shades: Array.from(shades, (shade) => shade / 255),
  };
}

/** One axis of a mesh fitted to a piece: where each of its coordinates lands, in rising order. */
type Warp = readonly (readonly [from: number, to: number])[];

/** Linear between the points of a warp, and beyond its ends. */
function warped(warp: Warp, value: number): [mapped: number, scale: number] {
  let i = 1;
  while (i < warp.length - 1 && value > warp[i][0]) i++;
  const [[from, to], [nextFrom, nextTo]] = [warp[i - 1], warp[i]];
  const scale = (nextTo - to) / (nextFrom - from);
  return [to + (value - from) * scale, scale];
}

/**
 * The mesh with each of its axes warped, then turned into the piece's frame. UVs are in metres,
 * laid flat along each triangle's main axis like the other upholstery.
 */
function fitted(
  { positions, normals, indices, shades }: UnpackedMesh,
  warps: readonly [Warp, Warp, Warp],
  turn: (point: Point3) => Point3,
): VertexData {
  const placed = positions.map((p) => warps.map((warp, axis) => warped(warp, p[axis])));
  const points = placed.map((p) => turn(p.map(([mapped]) => mapped) as Point3));
  const directions = normals.map((n, i) => {
    const tilted = n.map((value, axis) => value / placed[i][axis][1]);
    const length = Math.hypot(...tilted) || 1;
    return turn(tilted.map((value) => value / length) as Point3);
  });

  const data = new VertexData();
  const out = {
    positions: [] as number[],
    normals: [] as number[],
    uvs: [] as number[],
    colors: [] as number[],
  };
  const triangles: number[] = [];
  // A vertex is shared by the triangles that lay their cloth along the same axis.
  const emitted = new Map<number, number>();
  for (let i = 0; i < indices.length; i += 3) {
    // Blender winds its faces the other way round.
    const corners = [indices[i + 2], indices[i + 1], indices[i]];
    const facingSum = [0, 1, 2].map((axis) =>
      corners.reduce((sum, k) => sum + directions[k][axis], 0),
    ) as Point3;
    const sizes = facingSum.map(Math.abs);
    const axis = sizes.indexOf(Math.max(...sizes));
    for (const k of corners) {
      const key = k * 3 + axis;
      let vertex = emitted.get(key);
      if (vertex === undefined) {
        vertex = out.positions.length / 3;
        emitted.set(key, vertex);
        const [x, y, z] = points[k];
        out.positions.push(x, y, z);
        out.normals.push(...directions[k]);
        out.colors.push(...Array(3).fill(shades[k] / 255), 1);
        out.uvs.push(...(axis === 0 ? [z, y] : axis === 1 ? [x, z] : [x, y]));
      }
      triangles.push(vertex);
    }
  }
  data.positions = out.positions;
  data.normals = out.normals;
  data.uvs = out.uvs;
  data.colors = out.colors;
  data.indices = triangles;
  return data;
}

/** Blender's Z upwards: its -Y becomes the piece's front. */
function lying([x, y, z]: Point3): Point3 {
  return [x, z, -y];
}

/** Seams and their puckers keep their size within this distance of an edge, in metres. */
const EDGE = 0.12;

/** Fits one axis onto [-size/2, size/2]: edges move whole, only the middle stretches. */
function stretch(min: number, max: number, size: number): Warp {
  const band = Math.min(EDGE, (max - min) / 4);
  const edge = Math.min(band, size / 4);
  return [
    [min, -size / 2],
    [min + band, edge - size / 2],
    [max - band, size / 2 - edge],
    [max, size / 2],
  ];
}

/**
 * The cushion fitted exactly into a box centred on the origin, its puffed face up (a seat) or
 * towards +Z (a back).
 */
export function cushionData(
  packed: PackedMesh,
  facing: 'up' | 'front',
  width: number,
  height: number,
  depth: number,
): VertexData {
  const mesh = unpack(packed);
  const { min, max } = mesh;
  const up = facing === 'up';
  const thickness = up ? height : depth;
  const warps = [
    stretch(min[0], max[0], width),
    stretch(min[1], max[1], up ? depth : height),
    [
      [min[2], -thickness / 2],
      [max[2], thickness / 2],
    ],
  ] as const;
  return fitted(mesh, warps, up ? lying : (point) => point);
}

/** The mattress the duvet was dropped on (`mattress` in build-meshes.mjs), its top at z = 0. */
const DRAPED = { across: 1.46 / 2, foot: -1.42 / 2 };

/**
 * The duvet laid on a mattress whose top is at y = 0: it fills `width`, runs from z = 0 at the
 * head to `length` at the foot, hangs by `drop` and rises by `loft`. Under it, the mattress must
 * stay `margin` inside those edges.
 */
export function duvetData(
  packed: PackedMesh,
  {
    width,
    length,
    drop,
    loft,
    margin,
  }: { width: number; length: number; drop: number; loft: number; margin: number },
): VertexData {
  const mesh = unpack(packed);
  const { min, max } = mesh;
  // The fold over the mattress keeps its size; the flat middle stretches, the overhang tightens.
  const fold = 0.1;
  const { across, foot } = DRAPED;
  const side = width / 2 - margin;
  // On a tiny bed the folds shrink instead of crossing over.
  const [foldAcross, foldFoot] = [side / 2, (length - margin) / 2].map((room) =>
    Math.min(fold, room),
  );
  const warps = [
    [
      [min[0], -width / 2],
      [-across, -side],
      [fold - across, foldAcross - side],
      [across - fold, side - foldAcross],
      [across, side],
      [max[0], width / 2],
    ],
    [
      [min[1], -length],
      [foot, margin - length],
      [foot + fold, margin + foldFoot - length],
      [max[1], 0],
    ],
    [
      [min[2], -drop],
      [0, 0],
      [max[2], loft],
    ],
  ] as const;
  return fitted(mesh, warps, lying);
}
