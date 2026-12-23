import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { clip } from '../model/ceiling';
import { STRINGER, stairLayout } from '../model/stairGeometry';
import type { Point2, Stair } from '../model/types';
import { facetsData, prismFacets, type Facet } from './beveledBox';

/** The post is wider than the stringers it joins. */
const POST = 0.07;
/** Past the ends of the boards, so that the two faces do not flicker. */
const PROUD = 0.001;

/** What carries an open flight: a stringer along each side, a post at the inner corner of a turn. */
export function stairFrame(name: string, stair: Stair, base: number, scene: Scene): Mesh {
  const { sides, corners } = stairLayout(stair);
  const riser = stair.rise / stair.steps;
  const facets: Facet[] = [];
  for (const { from, to, out, low, high } of sides) {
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
    const at = ([s, height]: Point2, depth: number): [number, number, number] => [
      from[0] + along[0] * s + out[0] * depth,
      base + height,
      from[1] + along[1] * s + out[1] * depth,
    ];
    const [outer, inner] = [PROUD, PROUD - STRINGER.thickness];
    facets.push({ points: board.map((p) => at(p, outer)), normal: [out[0], 0, out[1]] });
    facets.push({ points: board.map((p) => at(p, inner)), normal: [-out[0], 0, -out[1]] });
    board.forEach((p, i) => {
      const q = board[(i + 1) % board.length];
      const [ds, dh] = [q[0] - p[0], q[1] - p[1]];
      const size = Math.hypot(ds, dh);
      if (size < 1e-9) return;
      facets.push({
        points: [at(p, outer), at(q, outer), at(q, inner), at(p, inner)],
        normal: [(along[0] * dh) / size, -ds / size, (along[1] * dh) / size],
      });
    });
  }
  for (const { at, edges, low, high } of corners) {
    const [[ax, az], [bx, bz]] = edges;
    const corner = (a: number, b: number): Point2 => [
      at[0] + (ax * a + bx * b) * POST,
      at[1] + (az * a + bz * b) * POST,
    ];
    const post = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
    const bottom = Math.max(0, low - STRINGER.below);
    const top = Math.min(stair.rise, high + riser + STRINGER.above);
    facets.push(...prismFacets(post, base + bottom, base + top));
  }
  const mesh = new Mesh(name, scene);
  facetsData(facets).applyToMesh(mesh);
  return mesh;
}
