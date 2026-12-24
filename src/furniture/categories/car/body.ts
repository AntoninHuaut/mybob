import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Point2 } from '../../../model/types';
import { closingRing, loftData, ringAt, superellipse, type Point3 } from '../shapes';

/** A side view: heights along z, from the tail to the nose, joined by straight lines. */
export type Profile = readonly Point2[];

/** What makes one car's shape, in metres of the real car. */
export interface CarShape {
  length: number;
  width: number;
  height: number;
  /** Top of the body, bonnet and boot included. */
  top: Profile;
  bottom: Profile;
  /** How square the body is, seen from above. */
  squareness: number;
  cabin: {
    base: number;
    /** Height where the glass ends and the roof starts to round. */
    eaves: number;
    /** Rear and front ends at the base, then at the eaves. */
    foot: Point2;
    head: Point2;
    halfWidth: Point2;
  };
}

export function heightAt(profile: Profile, z: number): number {
  const next = profile.findIndex(([at]) => at >= z);
  if (next < 0) return profile.at(-1)![1];
  if (next === 0) return profile[0][1];
  const [[z0, y0], [z1, y1]] = [profile[next - 1], profile[next]];
  return y0 + ((y1 - y0) * (z - z0)) / (z1 - z0);
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Half extent of a superellipse of half axis `reach`, at `at` along its other half axis. */
const span = (reach: number, at: number, half: number, exponent: number) =>
  reach * Math.max(0, 1 - Math.min(1, Math.abs(at) / half) ** exponent) ** (1 / exponent);

const SECTION = 4;
const CABIN = 5;
/** How far a lamp drawn on the nose or the tail may run back along the flank. */
const WRAP = 0.42;

/** The painted lower body and the cabin of a car, and points of their surface to draw on. */
export class CarBody {
  constructor(private readonly shape: CarShape) {}

  private section(z: number) {
    const { length, width, top, bottom, squareness } = this.shape;
    const [low, high] = [heightAt(bottom, z), heightAt(top, z)];
    return {
      half: span(width / 2, z, length / 2, squareness),
      middle: (low + high) / 2,
      reach: (high - low) / 2,
    };
  }

  /** Half width of the body at a height, `z` along the car. */
  side(y: number, z: number): number {
    const { half, middle, reach } = this.section(z);
    return span(half, y - middle, reach, SECTION);
  }

  /** The nose (`end` 1) or the tail (-1), seen from there. */
  end(x: number, y: number, end: 1 | -1): Point3 {
    let [inside, outside] = [this.shape.length / 2 - WRAP, this.shape.length / 2];
    for (let i = 0; i < 24; i++) {
      const z = (inside + outside) / 2;
      if (this.side(y, end * z) > Math.abs(x)) inside = z;
      else outside = z;
    }
    const reach = Math.min(Math.abs(x), this.side(y, end * inside));
    return [Math.sign(x) * reach, y, end * inside];
  }

  private cabinAt(t: number) {
    const { base, eaves, foot, head, halfWidth } = this.shape.cabin;
    const [rear, front] = [mix(foot[0], head[0], t), mix(foot[1], head[1], t)];
    return {
      y: mix(base, eaves, t),
      middle: (rear + front) / 2,
      reach: (front - rear) / 2,
      half: mix(...halfWidth, t),
    };
  }

  /** A point of the cabin's side, `t` from its base (0) to its eaves (1). */
  cabinSide(z: number, t: number): Point3 {
    const { y, middle, reach, half } = this.cabinAt(t);
    return [span(half, z - middle, reach, CABIN), y, z];
  }

  /** A point of the windscreen (`end` 1) or of the rear window (-1), `x` across the car. */
  cabinEnd(x: number, t: number, end: 1 | -1): Point3 {
    const { y, middle, reach, half } = this.cabinAt(t);
    return [x, y, middle + end * span(reach, x, half, CABIN)];
  }

  /** Half width of the cabin at `t`, and its ends. */
  cabinSize(t: number) {
    const { middle, reach, half } = this.cabinAt(t);
    return { half, rear: middle - reach, front: middle + reach };
  }

  lower(): VertexData {
    const count = 44;
    const rings = Array.from({ length: count + 1 }, (_, i) => {
      const angle = ((i / count) * 2 - 1) * (Math.PI / 2);
      const z =
        (this.shape.length / 2) *
        Math.sign(angle) *
        Math.abs(Math.sin(angle)) ** (2 / this.shape.squareness);
      const { half, middle, reach } = this.section(z);
      return superellipse(reach, half, SECTION, 36).map(([y, x]): Point3 => [x, middle + y, z]);
    });
    return loftData(rings);
  }

  upper(): VertexData {
    const { eaves } = this.shape.cabin;
    const dome = this.shape.height - eaves;
    const ring = (t: number, scale: number, y: number) => {
      const { middle, reach, half } = this.cabinAt(t);
      return ringAt(superellipse(half * scale, reach * scale, CABIN, 64, middle), y);
    };
    const rings = [0, 0.5, 1].map((t) => ring(t, 1, this.cabinAt(t).y));
    for (const scale of [0.97, 0.9, 0.75, 0.5, 0.25])
      rings.push(ring(1, scale, eaves + dome * (1 - scale ** 3)));
    return loftData([...rings, closingRing(rings.at(-1)!, this.shape.height)]);
  }
}

/**
 * A thin skin laid over a surface: `at` gives its points for u and v from 0 to 1, and it is
 * lifted by `lift` on the side its normals show, which `outward` picks.
 */
export function skinData(
  at: (u: number, v: number) => Point3,
  outward: (point: Point3) => Point3,
  { lift = 0.004, columns = 8, rows = 4 } = {},
): VertexData {
  const points: Point3[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) points.push(at(i / columns, j / rows));
  const triangles: [number, number, number][] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const a = j * (columns + 1) + i;
      const c = a + columns + 1;
      triangles.push([a, a + 1, c + 1], [a, c + 1, c]);
    }
  const normals = points.map((): Point3 => [0, 0, 0]);
  let agreement = 0;
  for (const triangle of triangles) {
    const [p, q, r] = triangle.map((index) => points[index]);
    const [a, b] = [q, r].map((end) => end.map((value, k) => value - p[k]));
    const normal = [0, 1, 2].map((k) => {
      const [m, n] = [(k + 1) % 3, (k + 2) % 3];
      return a[m] * b[n] - a[n] * b[m];
    });
    const wanted = outward(p);
    normal.forEach((value, k) => (agreement += value * wanted[k]));
    for (const index of triangle) normal.forEach((value, k) => (normals[index][k] += value));
  }
  const side = agreement < 0 ? -1 : 1;
  for (const normal of normals) {
    const length = Math.hypot(...normal) || 1;
    normal.forEach((value, k) => (normal[k] = (side * value) / length));
  }
  const data = new VertexData();
  // Wound like a loft: a front face turns against its outward normal.
  data.indices = triangles.flatMap(([p, q, r]) => (side > 0 ? [p, r, q] : [p, q, r]));
  data.normals = normals.flat();
  data.positions = points.flatMap((point, i) => point.map((v, k) => v + lift * normals[i][k]));
  data.uvs = points.flatMap(([x, y, z]) => [x + z, y]);
  return data;
}
