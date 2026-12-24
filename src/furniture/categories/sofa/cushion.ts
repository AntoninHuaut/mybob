import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { windsWithNormal } from '../../../scene/beveledBox';
import type { Point3 } from '../shapes';

/**
 * A mesh simulated in Blender, as base64 little-endian arrays: positions in tenths of a
 * millimetre (Int16), unit normals over 127 (Int8), triangles (Uint16). Z is its puffed face.
 */
export interface PackedMesh {
  positions: string;
  normals: string;
  indices: string;
}

interface CushionMesh {
  positions: Point3[];
  normals: Point3[];
  indices: Uint16Array;
  min: Point3;
  max: Point3;
}

const unpacked = new WeakMap<PackedMesh, CushionMesh>();

function unpack(packed: PackedMesh): CushionMesh {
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
    min: reach(Math.min),
    max: reach(Math.max),
  };
  unpacked.set(packed, mesh);
  return mesh;
}

/** Seams and their puckers keep their size within this distance of an edge, in metres. */
const EDGE = 0.12;

/** Maps one axis onto [-size/2, size/2]: edges move whole, only the middle stretches. */
function stretch(min: number, max: number, size: number) {
  const half = (max - min) / 2;
  const centre = (max + min) / 2;
  const band = Math.min(EDGE, half / 2);
  const edge = Math.min(band, size / 4);
  const outer = edge / band;
  const inner = (size / 2 - edge) / (half - band);
  return (value: number): [mapped: number, scale: number] => {
    const p = value - centre;
    const reach = Math.abs(p);
    return reach <= half - band
      ? [p * inner, inner]
      : [Math.sign(p) * (size / 2 - (half - reach) * outer), outer];
  };
}

/**
 * The cushion fitted exactly into a box centred on the origin, its puffed face up (a seat) or
 * towards +Z (a back). The face against the frame is left open. UVs are in metres, laid flat
 * along each triangle's main axis like the other upholstery.
 */
export function cushionData(
  packed: PackedMesh,
  facing: 'up' | 'front',
  width: number,
  height: number,
  depth: number,
): VertexData {
  const { positions, normals, indices, min, max } = unpack(packed);
  const up = facing === 'up';
  const across = stretch(min[0], max[0], width);
  const along = stretch(min[1], max[1], up ? depth : height);
  const thickness = up ? height : depth;
  const puff = thickness / (max[2] - min[2]);
  const turn = ([x, y, z]: Point3): Point3 => (up ? [x, z, -y] : [x, y, z]);
  const points = positions.map(([x, y, z]) =>
    turn([across(x)[0], along(y)[0], (z - min[2]) * puff - thickness / 2]),
  );
  const directions = normals.map((n, i) => {
    const [x, y] = positions[i];
    const tilted = [n[0] / across(x)[1], n[1] / along(y)[1], n[2] / puff];
    const length = Math.hypot(...tilted) || 1;
    return turn(tilted.map((value) => value / length) as Point3);
  });

  const data = new VertexData();
  const out = { positions: [] as number[], normals: [] as number[], uvs: [] as number[] };
  const triangles: number[] = [];
  // A vertex is shared by the triangles that lay their cloth along the same axis.
  const emitted = new Map<number, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i], indices[i + 1], indices[i + 2]];
    const facingSum = [0, 1, 2].map((axis) =>
      corners.reduce((sum, k) => sum + directions[k][axis], 0),
    ) as Point3;
    const sizes = facingSum.map(Math.abs);
    const axis = sizes.indexOf(Math.max(...sizes));
    if (
      windsWithNormal(
        corners.map((k) => points[k]),
        facingSum,
      )
    )
      corners.reverse();
    for (const k of corners) {
      const key = k * 3 + axis;
      let vertex = emitted.get(key);
      if (vertex === undefined) {
        vertex = out.positions.length / 3;
        emitted.set(key, vertex);
        const [x, y, z] = points[k];
        out.positions.push(x, y, z);
        out.normals.push(...directions[k]);
        out.uvs.push(...(axis === 0 ? [z, y] : axis === 1 ? [x, z] : [x, y]));
      }
      triangles.push(vertex);
    }
  }
  data.positions = out.positions;
  data.normals = out.normals;
  data.uvs = out.uvs;
  data.indices = triangles;
  return data;
}
