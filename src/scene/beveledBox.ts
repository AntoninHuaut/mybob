import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Point2 } from '../model/types';

/**
 * A box with chamfered edges.
 *
 * A real wall corner is not a razor edge: it carries a bead of a few millimetres
 * that catches the light. The sharp edge is the strongest "3D model" cue left in
 * the visit, because the normal flips from one face to the other in a single
 * texel and no highlight can sit on it.
 *
 * The solid is the six faces inset by the bevel, twelve chamfer strips along the
 * edges, and eight triangles closing the corners. Every facet carries its own
 * vertices, so the shading stays flat and the chamfer reads as its own surface.
 */

/** A quad or triangle of the solid, with the normal it must be shaded with. */
export interface Facet {
  points: [number, number, number][];
  normal: [number, number, number];
  /** Unit vector the texture's U runs along; absent, the world axes (`project`). */
  grain?: [number, number, number];
}

function unit(x: number, y: number, z: number): [number, number, number] {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

/** The chamfer a box can carry: a thin element, a 12 mm skirting, cannot invert its geometry. */
export const boxBevel = (width: number, height: number, depth: number, bevel: number) =>
  Math.max(0, Math.min(bevel, (width / 2) * 0.49, (height / 2) * 0.49, (depth / 2) * 0.49));

/** The facets of a chamfered box centred on the origin, its `bevel` clamped by `boxBevel`. */
export function beveledBoxFacets(
  width: number,
  height: number,
  depth: number,
  bevel: number,
): Facet[] {
  const hx = width / 2;
  const hy = height / 2;
  const hz = depth / 2;
  const b = boxBevel(width, height, depth, bevel);
  const ix = hx - b;
  const iy = hy - b;
  const iz = hz - b;
  const facets: Facet[] = [];

  // The six faces, inset by the bevel on their four sides.
  facets.push({
    points: [
      [hx, -iy, -iz],
      [hx, -iy, iz],
      [hx, iy, iz],
      [hx, iy, -iz],
    ],
    normal: [1, 0, 0],
  });
  facets.push({
    points: [
      [-hx, -iy, iz],
      [-hx, -iy, -iz],
      [-hx, iy, -iz],
      [-hx, iy, iz],
    ],
    normal: [-1, 0, 0],
  });
  facets.push({
    points: [
      [-ix, hy, -iz],
      [ix, hy, -iz],
      [ix, hy, iz],
      [-ix, hy, iz],
    ],
    normal: [0, 1, 0],
  });
  facets.push({
    points: [
      [-ix, -hy, iz],
      [ix, -hy, iz],
      [ix, -hy, -iz],
      [-ix, -hy, -iz],
    ],
    normal: [0, -1, 0],
  });
  facets.push({
    points: [
      [-ix, -iy, hz],
      [ix, -iy, hz],
      [ix, iy, hz],
      [-ix, iy, hz],
    ],
    normal: [0, 0, 1],
  });
  facets.push({
    points: [
      [ix, -iy, -hz],
      [-ix, -iy, -hz],
      [-ix, iy, -hz],
      [ix, iy, -hz],
    ],
    normal: [0, 0, -1],
  });

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      // Edge between the ±X face and the ±Y face, running along z.
      facets.push({
        points: [
          [sx * hx, sy * iy, -iz],
          [sx * hx, sy * iy, iz],
          [sx * ix, sy * hy, iz],
          [sx * ix, sy * hy, -iz],
        ],
        normal: unit(sx, sy, 0),
      });
    }
    for (const sz of [-1, 1]) {
      // Edge between the ±X face and the ±Z face, running along y.
      facets.push({
        points: [
          [sx * hx, -iy, sz * iz],
          [sx * hx, iy, sz * iz],
          [sx * ix, iy, sz * hz],
          [sx * ix, -iy, sz * hz],
        ],
        normal: unit(sx, 0, sz),
      });
    }
  }
  for (const sy of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // Edge between the ±Y face and the ±Z face, running along x.
      facets.push({
        points: [
          [-ix, sy * hy, sz * iz],
          [ix, sy * hy, sz * iz],
          [ix, sy * iy, sz * hz],
          [-ix, sy * iy, sz * hz],
        ],
        normal: unit(0, sy, sz),
      });
    }
  }

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        facets.push({
          points: [
            [sx * hx, sy * iy, sz * iz],
            [sx * ix, sy * hy, sz * iz],
            [sx * ix, sy * iy, sz * hz],
          ],
          normal: unit(sx, sy, sz),
        });
      }
    }
  }

  return facets;
}

/** World-scale UVs: the face is picked from the normal, so the order does not matter. */
export function project(point: [number, number, number], normal: [number, number, number]) {
  const [x, y, z] = point;
  const [nx, ny, nz] = normal.map(Math.abs) as [number, number, number];
  if (nx >= ny && nx >= nz) return [z, y];
  if (ny >= nx && ny >= nz) return [x, z];
  return [x, y];
}

/** UVs in metres along the grain, then across it on the face. End grain falls back on the world axes. */
function alongGrain(p: Facet['normal'], normal: Facet['normal'], grain: Facet['normal']) {
  const [nx, ny, nz] = normal;
  const [gx, gy, gz] = grain;
  const across = [ny * gz - nz * gy, nz * gx - nx * gz, nx * gy - ny * gx];
  const size = Math.hypot(...across);
  if (size < 0.1) return project(p, normal);
  const dot = (v: number[]) => p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
  return [dot(grain), dot(across) / size];
}

/**
 * Babylon winds its boxes so that the cross product of the first two edges
 * points *against* the vertex normal in a right-handed scene. A facet wound the
 * other way is culled as a back face, so this is what keeps the chamfers visible.
 */
export function windsWithNormal(
  points: [number, number, number][],
  normal: [number, number, number],
) {
  const [a, b, c] = points;
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cross = [
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0],
  ];
  return cross[0] * normal[0] + cross[1] * normal[1] + cross[2] * normal[2] > 0;
}

/**
 * Mesh data of flat-shaded facets, wound for Babylon, with world-scale UVs. The UVs are
 * projected from `uvOrigin` + point, so a piece can take its own spot on the tiled maps.
 */
export function facetsData(facets: Facet[], uvOrigin: [number, number, number] = [0, 0, 0]) {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const [ox, oy, oz] = uvOrigin;
  const indices: number[] = [];
  for (const facet of facets) {
    const points = windsWithNormal(facet.points, facet.normal)
      ? [...facet.points].reverse()
      : facet.points;
    const start = positions.length / 3;
    for (const point of points) {
      positions.push(...point);
      normals.push(...facet.normal);
      const p: Facet['normal'] = [point[0] + ox, point[1] + oy, point[2] + oz];
      uvs.push(
        ...(facet.grain ? alongGrain(p, facet.normal, facet.grain) : project(p, facet.normal)),
      );
    }
    for (let i = 1; i < points.length - 1; i++) indices.push(start, start + i, start + i + 1);
  }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  return data;
}

/**
 * Carries one or both ends of a box along X straight on by `reach` metres, without their chamfer:
 * an end standing against another box shows no groove. `undefined` leaves an end as it is.
 */
export function carryEnds(
  facets: Facet[],
  width: number,
  bevel: number,
  reach: readonly [start: number | undefined, end: number | undefined],
): Facet[] {
  const inner = width / 2 - Math.min(bevel, (width / 2) * 0.49) - 1e-9;
  const carried = (x: number) => (Math.abs(x) < inner ? undefined : reach[x < 0 ? 0 : 1]);
  return facets.map((facet) => {
    const [side] = facet.points.map(([x]) => Math.sign(x));
    // The chamfers of the end itself now lie flat with it.
    const flat = facet.points.every(([x]) => Math.sign(x) === side && carried(x) !== undefined);
    return {
      normal: flat ? [side, 0, 0] : facet.normal,
      points: facet.points.map(([x, y, z]) => {
        const past = carried(x);
        return past === undefined ? [x, y, z] : [Math.sign(x) * (width / 2 + past), y, z];
      }),
    };
  });
}

/** The mesh data of a chamfered box, ready for `VertexData.applyToMesh`. */
export function beveledBoxData(
  width: number,
  height: number,
  depth: number,
  bevel: number,
  uvOrigin?: [number, number, number],
) {
  const faces = beveledBoxFacets(width, height, depth, bevel);
  return facetsData(bevel === 0 ? faces.slice(0, 6) : faces, uvOrigin);
}

/** A convex polygon moved inwards by `distance`. */
function insetPolygon(polygon: Point2[], distance: number): Point2[] {
  const cx = polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length;
  const cz = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length;
  const inwards = (a: Point2, b: Point2): Point2 => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n: Point2 = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
    return n[0] * (cx - a[0]) + n[1] * (cz - a[1]) < 0 ? [-n[0], -n[1]] : n;
  };
  return polygon.map((p, i) => {
    const m = inwards(polygon[(i + polygon.length - 1) % polygon.length], p);
    const n = inwards(p, polygon[(i + 1) % polygon.length]);
    const k = distance / (1 + m[0] * n[0] + m[1] * n[1]);
    return [p[0] + (m[0] + n[0]) * k, p[1] + (m[1] + n[1]) * k];
  });
}

/** The faces of a convex plan polygon raised from `bottom` to `top`, its level edges chamfered. */
export function prismFacets(polygon: Point2[], bottom: number, top: number, bevel = 0): Facet[] {
  const cx = polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length;
  const cz = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length;
  const face = bevel ? insetPolygon(polygon, bevel) : polygon;
  const [low, high] = [bottom + bevel, top - bevel];
  const facets: Facet[] = [
    { points: face.map(([x, z]) => [x, top, z]), normal: [0, 1, 0] },
    { points: face.map(([x, z]) => [x, bottom, z]), normal: [0, -1, 0] },
  ];
  polygon.forEach((a, i) => {
    const next = (i + 1) % polygon.length;
    const b = polygon[next];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1e-9) return;
    let normal: [number, number, number] = [(b[1] - a[1]) / length, 0, -(b[0] - a[0]) / length];
    // Outwards: away from the centre of the convex polygon.
    if (normal[0] * (a[0] - cx) + normal[2] * (a[1] - cz) < 0) normal = [-normal[0], 0, -normal[2]];
    const strip = (from: Point2[], y0: number, to: Point2[], y1: number, tilt: number) =>
      facets.push({
        points: [
          [from[i][0], y0, from[i][1]],
          [from[next][0], y0, from[next][1]],
          [to[next][0], y1, to[next][1]],
          [to[i][0], y1, to[i][1]],
        ],
        normal: unit(normal[0], tilt, normal[2]),
      });
    strip(polygon, low, polygon, high, 0);
    if (bevel) {
      strip(polygon, high, face, top, 1);
      strip(face, bottom, polygon, low, -1);
    }
  });
  return facets;
}

/**
 * A wall piece whose top follows a ceiling slope: a prism from `x0` to `x1` along
 * the wall, from `bottom` up to `top0` at `x0` and `top1` at `x1`, `depth` thick and
 * centred on z = 0. Its faces are those of a box, the top one tilted.
 */
export function slopedPrismFacets(
  x0: number,
  x1: number,
  bottom: number,
  top0: number,
  top1: number,
  depth: number,
): Facet[] {
  const h = depth / 2;
  const p = (x: number, y: number, z: number): [number, number, number] => [x, y, z];
  return [
    {
      points: [p(x0, bottom, -h), p(x1, bottom, -h), p(x1, bottom, h), p(x0, bottom, h)],
      normal: [0, -1, 0],
    },
    {
      points: [p(x0, top0, -h), p(x1, top1, -h), p(x1, top1, h), p(x0, top0, h)],
      normal: unit(top0 - top1, x1 - x0, 0),
    },
    {
      points: [p(x0, bottom, -h), p(x1, bottom, -h), p(x1, top1, -h), p(x0, top0, -h)],
      normal: [0, 0, -1],
    },
    {
      points: [p(x0, bottom, h), p(x1, bottom, h), p(x1, top1, h), p(x0, top0, h)],
      normal: [0, 0, 1],
    },
    {
      points: [p(x0, bottom, -h), p(x0, bottom, h), p(x0, top0, h), p(x0, top0, -h)],
      normal: [-1, 0, 0],
    },
    {
      points: [p(x1, bottom, -h), p(x1, bottom, h), p(x1, top1, h), p(x1, top1, -h)],
      normal: [1, 0, 0],
    },
  ];
}

/** A chamfered box centred on the origin, like `MeshBuilder.CreateBox`. */
export function beveledBox(
  name: string,
  width: number,
  height: number,
  depth: number,
  bevel: number,
  scene: Scene,
  uvOrigin?: [number, number, number],
): Mesh {
  const mesh = new Mesh(name, scene);
  beveledBoxData(width, height, depth, bevel, uvOrigin).applyToMesh(mesh);
  return mesh;
}
