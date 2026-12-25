import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Point2 } from '../../model/types';
import { polygonSignedArea } from '../../model/geometry';

export type Point3 = [number, number, number];

/** Closed outline in plan: an ellipse at exponent 2, closer to a rectangle as it grows. */
export function superellipse(
  rx: number,
  rz: number,
  exponent: number,
  count: number,
  cz = 0,
): Point2[] {
  const reach = (t: number) => Math.sign(t) * Math.abs(t) ** (2 / exponent);
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    return [rx * reach(Math.cos(angle)), cz + rz * reach(Math.sin(angle))];
  });
}

export const ringAt = (outline: readonly Point2[], y: number | ((point: Point2) => number)) =>
  outline.map((point): Point3 => [point[0], typeof y === 'number' ? y : y(point), point[1]]);

/** The outline shrunk to a point, which closes a loft. */
export const closingRing = (ring: readonly Point3[], y = ring[0][1]): Point3[] => {
  const mean = (axis: number) => ring.reduce((sum, p) => sum + p[axis], 0) / ring.length;
  const [x, z] = [mean(0), mean(2)];
  return ring.map(() => [x, y, z]);
};

const minus = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point3, b: Point3): Point3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Point3): Point3 => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

/**
 * Skins rings of equal length, listed from the outer bottom upwards (an open shell goes on over
 * its rim and down its inside). Shading is smooth except across the rings listed in `creases`.
 * UVs are in metres: laid flat on near-horizontal bands, wrapped around the others.
 */
export function loftData(rings: readonly Point3[][], creases: readonly number[] = []): VertexData {
  const count = rings[0].length;
  const at = (ring: number, i: number) => rings[ring][i % count];
  // Per band and per side, normals accumulate on its two rings; smooth rings share both bands.
  const below = rings.map(() => Array.from({ length: count }, (): Point3 => [0, 0, 0]));
  const above = rings.map(() => Array.from({ length: count }, (): Point3 => [0, 0, 0]));
  const add = (sum: Point3, n: Point3) => n.forEach((value, k) => (sum[k] += value));
  const flat: boolean[] = [];
  for (let band = 0; band + 1 < rings.length; band++) {
    let vertical = 0,
      total = 0;
    for (let i = 0; i < count; i++) {
      const n = cross(
        minus(at(band + 1, i), at(band, i + 1)),
        minus(at(band + 1, i + 1), at(band, i)),
      );
      vertical += Math.abs(n[1]);
      total += Math.hypot(...n);
      for (const k of [i, (i + 1) % count]) {
        add(above[band][k], n);
        add(below[band + 1][k], n);
      }
    }
    flat.push(vertical > 0.75 * total);
  }
  rings.forEach((_, ring) => {
    if (creases.includes(ring)) return;
    for (let i = 0; i < count; i++) {
      add(above[ring][i], below[ring][i]);
      below[ring][i] = above[ring][i];
    }
  });
  const perimeter = (ring: readonly Point3[]) => {
    const along = [0];
    for (let i = 0; i < count; i++)
      along.push(along[i] + Math.hypot(...minus(ring[(i + 1) % count], ring[i])));
    return along;
  };
  const around = rings
    .map(perimeter)
    .reduce((widest, along) => (along[count] > widest[count] ? along : widest));
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const emit = (ring: number, side: Point3[][], planar: boolean) => {
    const start = positions.length / 3;
    for (let i = 0; i <= count; i++) {
      const p = at(ring, i);
      positions.push(...p);
      normals.push(...unit(side[ring][i % count]));
      uvs.push(...(planar ? [p[0], p[2]] : [around[i], travelled[i]]));
    }
    return start;
  };
  // Along each column of points: one length for all would stretch a fabric where a shell is deep.
  const travelled = Array.from({ length: count + 1 }, () => 0);
  let previous = -1;
  for (let band = 0; band + 1 < rings.length; band++) {
    const shared = band > 0 && flat[band] === flat[band - 1] && !creases.includes(band);
    const a = shared ? previous : emit(band, above, flat[band]);
    for (let i = 0; i <= count; i++)
      travelled[i] += Math.hypot(...minus(at(band + 1, i), at(band, i)));
    const b = emit(band + 1, below, flat[band]);
    for (let i = 0; i < count; i++) {
      const corners = [
        [a + i, at(band, i)],
        [a + i + 1, at(band, i + 1)],
        [b + i + 1, at(band + 1, i + 1)],
        [b + i, at(band + 1, i)],
      ] as [number, Point3][];
      for (const [p, q, r] of [
        [0, 1, 2],
        [0, 2, 3],
      ]) {
        const area = cross(
          minus(corners[q][1], corners[p][1]),
          minus(corners[r][1], corners[p][1]),
        );
        if (Math.hypot(...area) > 1e-10) indices.push(corners[p][0], corners[q][0], corners[r][0]);
      }
    }
    previous = b;
  }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  return data;
}

/** A round bar along a polyline: legs, taps, rails. Flat ends. */
export function tubeData(path: readonly Point3[], radius: number, sides = 10): VertexData {
  const rings = path.map((point, i) => {
    const t = unit(minus(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]));
    const u = unit(cross(Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], t));
    const v = cross(u, t);
    return Array.from({ length: sides }, (_, k): Point3 => {
      const angle = (k / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
      return [0, 1, 2].map((axis) => point[axis] + c * u[axis] + s * v[axis]) as Point3;
    });
  });
  const centre = (index: number) => path.at(index)!;
  const cap = (index: number) => rings[0].map((): Point3 => [...centre(index)]);
  return loftData([cap(0), ...rings, cap(-1)], [1, rings.length]);
}

/** Turns a (radius, z) profile around the +Z axis, from its outer back edge to its centre. */
export function latheData(
  profile: readonly (readonly [radius: number, z: number])[],
  sides = 24,
  creases: readonly number[] = [],
): VertexData {
  const ring = ([radius, z]: readonly [number, number]) =>
    superellipse(radius, radius, 2, sides).map(([x, y]): Point3 => [x, -y, z]);
  return loftData(profile.map(ring), creases);
}

/** A closed outline whose corners are cut by curves that start `radius` away from them. */
export function softenedOutline(corners: readonly Point2[], radius: number, steps = 4): Point2[] {
  const count = corners.length;
  const towards = (from: Point2, to: Point2): Point2 => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const t = Math.min(radius, length / 2) / length;
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  };
  return corners.flatMap((corner, i) => {
    const a = towards(corner, corners[(i + count - 1) % count]);
    const b = towards(corner, corners[(i + 1) % count]);
    return Array.from({ length: steps + 1 }, (_, k): Point2 => {
      const t = k / steps;
      const [p, q, r] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      return [p * a[0] + q * corner[0] + r * b[0], p * a[1] + q * corner[1] + r * b[1]];
    });
  });
}

/** A cushion of the given side view, in (z, y), stretched along X between two rounded ends. */
export function bolsterData(
  side: readonly Point2[],
  width: number,
  radius: number,
  corner = radius,
): VertexData {
  const outline = softenedOutline(
    polygonSignedArea([...side]) > 0 ? side : [...side].reverse(),
    corner,
  );
  const bounds = [0, 1].map((axis) => {
    const values = outline.map((p) => p[axis]);
    return [Math.min(...values), Math.max(...values)];
  });
  const middle = bounds.map(([min, max]) => (min + max) / 2);
  const reach = bounds.map(([min, max]) => (max - min) / 2);
  const r = Math.min(radius, width * 0.3, reach[0] * 0.8, reach[1] * 0.8);
  const ring = (x: number, inset: number) =>
    outline.map(([z, y]): Point3 => {
      const [kz, ky] = reach.map((half) => 1 - inset / half);
      return [x, middle[1] + (y - middle[1]) * ky, middle[0] + (z - middle[0]) * kz];
    });
  // Quarter round from the end face to the full section.
  const caps = [0, 0.33, 0.67, 1].map((t) => ({
    along: r * (1 - Math.cos((t * Math.PI) / 2)),
    inset: r * (1 - Math.sin((t * Math.PI) / 2)),
  }));
  const rings = [
    ...caps.map(({ along, inset }) => ring(-width / 2 + along, inset)),
    ...[...caps].reverse().map(({ along, inset }) => ring(width / 2 - along, inset)),
  ];
  const closed = (face: Point3[]) => face.map((): Point3 => [face[0][0], middle[1], middle[0]]);
  return loftData([closed(rings[0]), ...rings, closed(rings[rings.length - 1])]);
}

/** A round leg between two heights, cut level at both ends however much it leans. */
export function legData(
  foot: Point3,
  top: Point3,
  radius: number,
  sides = 8,
  footRadius = radius,
): VertexData {
  const disc = ([x, y, z]: Point3, r: number) =>
    superellipse(r, r, 2, sides).map((p): Point3 => [x + p[0], y, z + p[1]]);
  const [low, high] = [disc(foot, footRadius), disc(top, radius)];
  return loftData([closingRing(low), low, high, closingRing(high)], [1, 2]);
}

/** A level board centred on the origin: rounded corners in plan, chamfered edges. */
export function boardData(w: number, h: number, d: number, radius: number, edge = 0.004) {
  const bevel = Math.min(edge, h / 3);
  const outline = (inset: number) => {
    const [x, z] = [w / 2 - inset, d / 2 - inset];
    const corners: Point2[] = [
      [x, z],
      [-x, z],
      [-x, -z],
      [x, -z],
    ];
    return softenedOutline(corners, Math.min(radius, x, z));
  };
  const [face, side] = [outline(bevel), outline(0)];
  const rings = [
    ringAt(face, -h / 2),
    ringAt(side, bevel - h / 2),
    ringAt(side, h / 2 - bevel),
    ringAt(face, h / 2),
  ];
  return loftData([closingRing(rings[0]), ...rings, closingRing(rings[3])], [1, 2, 3, 4]);
}

/** A box with rounded edges and a slightly crowned top, for cushions and soft parts. */
export function softBoxData(
  w: number,
  h: number,
  d: number,
  { radius = 0.025, crown = 0.006, steps = 1 } = {},
): VertexData {
  const half = [w / 2, h / 2, d / 2];
  const r = Math.min(radius, 0.45 * h, 0.45 * w, 0.45 * d);
  const sag = Math.min(crown, h * 0.05);
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const corner = Array.from({ length: steps }, (_, i) => Math.tan((i / steps) * (Math.PI / 4)));
  const grids = half.map((reach) => {
    const edge = corner.map((t) => reach - r + r * t);
    return [-reach, ...edge.map((v) => -v).reverse(), 0, ...edge, reach];
  });
  const size = grids[0].length;
  for (let axis = 0; axis < 3; axis++)
    for (const side of [-1, 1]) {
      const u = (axis + 1) % 3,
        v = (axis + 2) % 3;
      const start = positions.length / 3;
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          const p = [0, 0, 0];
          p[axis] = side * half[axis];
          p[u] = grids[u][i];
          p[v] = grids[v][j];
          const core = p.map((value, k) => Math.max(-half[k] + r, Math.min(half[k] - r, value)));
          const n = unit(p.map((value, k) => value - core[k]) as Point3);
          const point = core.map((value, k) => value + r * n[k]);
          const t = point[0] / half[0];
          const weight = point[1] / h + 0.5;
          point[1] -= sag * t * t * weight;
          n[0] += (2 * sag * t * weight * n[1]) / half[0];
          n[1] /= 1 - (sag * t * t) / h;
          positions.push(...point);
          normals.push(...unit(n));
          uvs.push(point[u], point[v]);
          if (i && j) {
            const a = start + j * size + i;
            if (side > 0) indices.push(a - size - 1, a - 1, a, a - size - 1, a, a - size);
            else indices.push(a - size - 1, a - size, a, a - size - 1, a, a - 1);
          }
        }
    }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  return data;
}
