import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { standing, type PackedMesh } from '../packedMesh';
import { closingRing, loftData, ringAt, type Point3 } from '../shapes';

/** One rounded mass of leaves: its centre and its radii. */
export interface Clump {
  at: Point3;
  radii: Point3;
}

/** Facets around and up a clump: small plants, drawn by the dozen, take fewer. */
const DETAIL = [14, 9] as const;

/** Uneven by about a tenth, so that no clump reads as a ball. */
const billow = ([x, y, z]: Point3, seed: number) =>
  1 +
  0.055 * Math.sin(3.1 * x + 2.3 * y + seed) +
  0.05 * Math.sin(4.3 * z - 3.7 * y + seed * 1.7) +
  0.035 * Math.sin(6.1 * x - 5.3 * z + seed * 2.3);

/** Darker low down and underneath: the visit lights every direction evenly and would flatten it. */
function shaded(data: VertexData, height: number): VertexData {
  const { positions, normals } = data;
  data.colors = Array.from({ length: positions!.length / 3 }, (_, i) => {
    const shade =
      0.5 +
      0.3 * Math.min(1, Math.max(0, positions![i * 3 + 1] / height)) +
      0.2 * Math.max(0, normals![i * 3 + 1]);
    return [shade, shade, shade, 1];
  }).flat();
  return data;
}

/** Stretches the points to fill exactly `w` × `d` in plan and `bottom` to `top` in height. */
function fill(points: number[], w: number, d: number, bottom: number, top: number) {
  const targets = [
    [-w / 2, w / 2],
    [bottom, top],
    [-d / 2, d / 2],
  ];
  targets.forEach(([low, high], axis) => {
    let [min, max] = [Infinity, -Infinity];
    for (let i = axis; i < points.length; i += 3) {
      min = Math.min(min, points[i]);
      max = Math.max(max, points[i]);
    }
    for (let i = axis; i < points.length; i += 3)
      points[i] = low + ((points[i] - min) / (max - min)) * (high - low);
  });
}

/** A crown made of clumps, stretched to its box. */
export function crownData(
  clumps: readonly Clump[],
  w: number,
  d: number,
  bottom: number,
  top: number,
  [around, up]: readonly [number, number] = DETAIL,
): VertexData {
  const positions: number[] = [];
  const indices: number[] = [];
  clumps.forEach(({ at, radii }, n) => {
    const base = positions.length / 3;
    for (let row = 0; row <= up; row++) {
      const polar = (row / up) * Math.PI;
      for (let i = 0; i < around; i++) {
        const angle = (i / around) * Math.PI * 2;
        const unit: Point3 = [
          Math.sin(polar) * Math.cos(angle),
          Math.cos(polar),
          Math.sin(polar) * Math.sin(angle),
        ];
        const reach = billow(unit, n * 1.9);
        unit.forEach((value, axis) => positions.push(at[axis] + value * radii[axis] * reach));
        if (row === up) continue;
        const [a, b] = [base + row * around + i, base + row * around + ((i + 1) % around)];
        indices.push(a, a + around, b, b, a + around, b + around);
      }
    }
  });
  fill(positions, w, d, bottom, top);
  const data = new VertexData();
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = Array.from({ length: positions.length / 3 }, (_, i) => [
    positions[i * 3],
    positions[i * 3 + 2],
  ]).flat();
  return shaded(data, top);
}

/**
 * A crown skinned in Blender, stretched to its box, with a leaf standing out of every triangle of
 * its skin: they break the outline up without a transparent texture.
 */
export function leafyCrownData(
  packed: PackedMesh,
  w: number,
  d: number,
  bottom: number,
  top: number,
): VertexData {
  const skin = standing(packed);
  const positions = skin.positions.flat();
  const normals = skin.normals.flat();
  const indices = [...skin.indices];
  // Under its leaves the skin only shows as the shade between them.
  const shades = skin.shades.map((shade) => shade * 0.68);
  const warmth = shades.map(() => 0);
  const chance = (n: number) => {
    const value = Math.sin(n * 127.1) * 43758.5453;
    return value - Math.floor(value);
  };
  for (let i = 0; i < skin.indices.length; i += 3) {
    const corners = skin.indices.slice(i, i + 3);
    const mean = (points: Point3[]) =>
      [0, 1, 2].map((axis) => corners.reduce((sum, k) => sum + points[k][axis], 0) / 3) as Point3;
    const root = mean(skin.positions);
    const n = mean(skin.normals);
    const shade = corners.reduce((sum, k) => sum + skin.shades[k], 0) / 3;
    // Leaves lie over the skin like tiles, each turned its own way but mostly drooping.
    const turn = (chance(i) - 0.5) * 3;
    const level = Math.hypot(n[0], n[2]) || 1;
    const side: Point3 = [n[2] / level, 0, -n[0] / level];
    const down: Point3 = [(n[0] * n[1]) / level, -level, (n[2] * n[1]) / level];
    const mix = (a: number, b: number, c: number) =>
      [0, 1, 2].map((axis) => down[axis] * a + side[axis] * b + n[axis] * c) as Point3;
    const along = mix(Math.cos(turn), Math.sin(turn), 0.35 + 0.5 * chance(i + 0.75));
    const across = mix(-Math.sin(turn), Math.cos(turn), 0);
    const length = 0.13 + 0.1 * chance(i + 0.5);
    const at = (far: number, wide: number) =>
      root.map((value, axis) => value + (along[axis] * far + across[axis] * wide) * length);
    const start = positions.length / 3;
    positions.push(...at(-0.3, 0), ...at(0.35, 0.4), ...at(1, 0), ...at(0.35, -0.4));
    const light = shade * (0.78 + 0.34 * chance(i + 0.25));
    shades.push(light * 0.75, light, light * 1.12, light);
    const warm = chance(i + 0.6) - 0.35;
    for (let k = 0; k < 4; k++) {
      normals.push(...n);
      warmth.push(warm);
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  fill(positions, w, d, bottom, top);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = shades.flatMap((_, i) => [positions[i * 3], positions[i * 3 + 2]]);
  // Lit from above: the visit lights every direction evenly.
  data.colors = shades.flatMap((shade, i) => {
    const height = (positions[i * 3 + 1] - bottom) / (top - bottom);
    const light = shade * (0.6 + 0.4 * height) * (0.86 + 0.14 * normals[i * 3 + 1]) * 1.1;
    return [light * (1 + 0.28 * warmth[i]), light, light * (1 - 0.3 * warmth[i]), 1];
  });
  return data;
}

/** One skirt of a conifer, from its scalloped rim up to its point. */
export function skirtData(
  w: number,
  d: number,
  rim: number,
  point: number,
  height: number,
  turn: number,
): VertexData {
  const count = 28;
  const outline = (share: number, scallop: number) =>
    Array.from({ length: count }, (_, i): [number, number] => {
      const angle = (i / count) * Math.PI * 2;
      const reach = share * (1 - scallop * (0.5 + 0.5 * Math.cos(angle * 7 + turn)));
      return [(Math.cos(angle) * reach * w) / 2, (Math.sin(angle) * reach * d) / 2];
    });
  const rise = point - rim;
  const inner = ringAt(outline(0.25, 0), rim + rise * 0.16);
  const tip = ringAt(outline(0.06, 0), point);
  return shaded(
    loftData([
      inner,
      ringAt(outline(0.96, 0.16), rim),
      ringAt(outline(1, 0.16), rim + rise * 0.07),
      ringAt(outline(0.66, 0.1), rim + rise * 0.36),
      ringAt(outline(0.32, 0.05), rim + rise * 0.7),
      tip,
      closingRing(tip),
    ]),
    height,
  );
}
