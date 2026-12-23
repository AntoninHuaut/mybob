import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { clip } from '../model/ceiling';
import { OPEN_TREAD, STRINGER, stairLayout } from '../model/stairGeometry';
import { newelFootprint, RAILING, type Newel, type Railing } from '../model/stairRailing';
import type { Point2, Stair } from '../model/types';
import { facetsData, prismFacets, type Facet } from './beveledBox';

type Vector = [number, number, number];

/** Past the ends of the boards, so that the two faces do not flicker. */
const PROUD = 0.001;
const BALUSTER = 0.028;
/** Half of the handrail's section, across and up from its top: rounded shoulders. */
const HANDRAIL: Point2[] = [
  [0.03, -0.045],
  [0.032, -0.02],
  [0.024, -0.006],
  [0.012, 0],
];
/** What the balusters of a guard stand on, just over the floor. */
const PLINTH: Point2[] = [
  [0.025, -0.04],
  [0.025, 0],
];

const unit = ([x, y, z]: Vector): Vector => {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
};

/** A wooden mesh whose grain follows each piece. */
function wooden(name: string, facets: Facet[], scene: Scene): Mesh {
  const mesh = new Mesh(name, scene);
  facetsData(facets).applyToMesh(mesh);
  return mesh;
}

const grained = (facets: Facet[], grain: Vector): Facet[] =>
  facets.map((facet) => ({ ...facet, grain }));

/** One tread, its grain across the climb. */
export function stairBoard(name: string, polygon: Point2[], top: number, scene: Scene): Mesh {
  const edges = polygon.map((p, i): Vector => {
    const q = polygon[(i + 1) % polygon.length];
    return [q[0] - p[0], 0, q[1] - p[1]];
  });
  const longest = edges.reduce((a, b) => (Math.hypot(...b) > Math.hypot(...a) ? b : a));
  return wooden(
    name,
    grained(prismFacets(polygon, top - OPEN_TREAD, top, 0.004), unit(longest)),
    scene,
  );
}

/** A half section, mirrored, drawn along the segment `from` → `to`, cut upright at both ends. */
function moulding(from: Vector, to: Vector, half: Point2[]): Facet[] {
  const [dx, dy, dz] = unit([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
  const level = Math.hypot(dx, dz);
  const across: Point2 = [-dz / level, dx / level];
  const section = [...half, ...half.map(([s, h]): Point2 => [-s, h]).reverse()];
  const at = (end: Vector, [s, h]: Point2): Vector => [
    end[0] + across[0] * s,
    end[1] + h,
    end[2] + across[1] * s,
  ];
  const grain: Vector = [dx, dy, dz];
  const facets: Facet[] = [
    { points: section.map((p) => at(from, p)), normal: [-dx / level, 0, -dz / level], grain },
    { points: section.map((p) => at(to, p)), normal: [dx / level, 0, dz / level], grain },
  ];
  section.forEach((p, i) => {
    const q = section[(i + 1) % section.length];
    const edge = [across[0] * (q[0] - p[0]), q[1] - p[1], across[1] * (q[0] - p[0])];
    const normal = unit([
      edge[2] * dy - edge[1] * dz,
      edge[0] * dz - edge[2] * dx,
      edge[1] * dx - edge[0] * dy,
    ]);
    facets.push({ points: [at(from, p), at(to, p), at(to, q), at(from, q)], normal, grain });
  });
  return facets;
}

/** Newels, handrails and balusters, all standing on `base`. */
function railingFacets({ newels, rails }: Railing, base: number): Facet[] {
  const upright: Vector = [0, 1, 0];
  const facets = newels.flatMap((newel) =>
    grained(
      prismFacets(newelFootprint(newel), base + newel.bottom, base + newel.top, 0.006),
      upright,
    ),
  );
  for (const { from, to, top, foot } of rails) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const along: Point2 = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const between = (ends: [number, number], t: number) => ends[0] + (ends[1] - ends[0]) * t;
    const at = (t: number, height: number): Vector => [
      from[0] + (to[0] - from[0]) * t,
      base + height,
      from[1] + (to[1] - from[1]) * t,
    ];
    facets.push(...moulding(at(0, top[0]), at(1, top[1]), HANDRAIL));
    const guard = foot[0] === 0 && foot[1] === 0;
    if (guard) facets.push(...moulding(at(0, 0.12), at(1, 0.12), PLINTH));
    const spaces = Math.ceil((length - RAILING.newel) / RAILING.spacing);
    for (let i = 1; i < spaces; i++) {
      const t = (RAILING.newel / 2 + ((length - RAILING.newel) * i) / spaces) / length;
      const [x, , z] = at(t, 0);
      const square = newelFootprint({ at: [x, z], along, bottom: 0, top: 0 }).map((p): Point2 => [
        x + ((p[0] - x) * BALUSTER) / RAILING.newel,
        z + ((p[1] - z) * BALUSTER) / RAILING.newel,
      ]);
      const stands = guard ? 0.1 : between(foot, t) - 0.03;
      facets.push(
        ...grained(prismFacets(square, base + stands, base + between(top, t) - 0.03), upright),
      );
    }
  }
  return facets;
}

/** What carries and guards an open flight: a stringer along each side, and its railing. */
export function stairFrame(
  name: string,
  stair: Stair,
  railing: Railing,
  base: number,
  scene: Scene,
): Mesh {
  const riser = stair.rise / stair.steps;
  const facets: Facet[] = [];
  for (const { from, to, out, low, high } of stairLayout(stair).sides) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const along: Point2 = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const slanted: Point2[] = [
      [0, low - STRINGER.below],
      [length, high - STRINGER.below],
      [length, high + riser + STRINGER.above],
      [0, low + riser + STRINGER.above],
    ];
    // Cut level at the floor, and at the floor above.
    const aboveFloor = clip(slanted, { c: 0, cx: 0, cz: -1 });
    const board = clip(aboveFloor, { c: -stair.rise, cx: 0, cz: 1 });
    const at = ([s, height]: Point2, depth: number): Vector => [
      from[0] + along[0] * s + out[0] * depth,
      base + height,
      from[1] + along[1] * s + out[1] * depth,
    ];
    const [outer, inner] = [PROUD, PROUD - STRINGER.thickness];
    const grain = unit([along[0] * length, high - low, along[1] * length]);
    facets.push({ points: board.map((p) => at(p, outer)), normal: [out[0], 0, out[1]], grain });
    facets.push({ points: board.map((p) => at(p, inner)), normal: [-out[0], 0, -out[1]], grain });
    board.forEach((p, i) => {
      const q = board[(i + 1) % board.length];
      const [ds, dh] = [q[0] - p[0], q[1] - p[1]];
      const size = Math.hypot(ds, dh);
      if (size < 1e-9) return;
      facets.push({
        points: [at(p, outer), at(q, outer), at(q, inner), at(p, inner)],
        normal: [(along[0] * dh) / size, -ds / size, (along[1] * dh) / size],
        grain,
      });
    });
  }
  return wooden(name, [...facets, ...railingFacets(railing, base)], scene);
}

/** The guard of a stairwell, on the floor. */
export const guardMesh = (name: string, railing: Railing, scene: Scene) =>
  wooden(name, railingFacets(railing, 0), scene);

/** Unseen: stops a visitor walking under the flight at a newel, and only there, not on the treads. */
export function newelStop(name: string, newel: Newel, top: number, base: number, scene: Scene) {
  const mesh = wooden(name, prismFacets(newelFootprint(newel), base, base + top), scene);
  mesh.isVisible = false;
  return mesh;
}
