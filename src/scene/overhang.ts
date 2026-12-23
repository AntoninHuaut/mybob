import { lowestCeiling } from '../model/ceiling';
import {
  groundLevel,
  pointInPolygon,
  roofFaceHeightAt,
  roofFacePlanOutline,
} from '../model/geometry';
import { levelBelow } from '../model/stairs';
import type { HouseProject, Level, Point2 } from '../model/types';
import { EAVE_BOX, roofEdges, wallSkins } from './roofEdges';

/** From a wall's face to its façade render. */
export const SKIN_OFFSET = 0.012;

/**
 * Where an upper storey stands out past the one below, as plan rectangles. Outlines that are
 * not aligned with the plan axes have no such cells: their overhang keeps the bare slab.
 */
function overhangCells(upper: Point2[], lower: Point2[]): Point2[][] {
  const aligned = (outline: Point2[]) =>
    outline.every(([x, z], i) => {
      const [nx, nz] = outline[(i + 1) % outline.length];
      return Math.abs(nx - x) < 1e-6 || Math.abs(nz - z) < 1e-6;
    });
  if (!aligned(upper) || !aligned(lower)) return [];
  const stops = (axis: 0 | 1) =>
    [...upper, ...lower]
      .map((p) => p[axis])
      .sort((a, b) => a - b)
      .filter((v, i, all) => i === 0 || v - all[i - 1] > 1e-3);
  const [xs, zs] = [stops(0), stops(1)];
  const cells: Point2[][] = [];
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < zs.length; j++) {
      const [x0, x1, z0, z1] = [xs[i - 1], xs[i], zs[j - 1], zs[j]];
      const centre: Point2 = [(x0 + x1) / 2, (z0 + z1) / 2];
      if (x1 - x0 < 0.05 || z1 - z0 < 0.05) continue;
      if (!pointInPolygon(centre, upper) || pointInPolygon(centre, lower)) continue;
      // Into the façade skins' thickness: ending on the wall itself left a slit of daylight.
      const grow = SKIN_OFFSET;
      cells.push([
        [x0 - grow, z0 - grow],
        [x1 + grow, z0 - grow],
        [x1 + grow, z1 + grow],
        [x0 - grow, z1 + grow],
      ]);
    }
  return cells;
}

/** What an upper storey covers of the outside: its plan cells, and their underside's altitude. */
export function porchUnderside(project: HouseProject, upper: Level) {
  const below = levelBelow(project, upper);
  const cells = below ? overhangCells(upper.outline, below.outline) : [];
  const slab = below ? below.elevation + below.ceilingHeight : upper.elevation;
  // Near the eave, the attic's sloping ceiling can hang below the slab: the porch covers it.
  const height = Math.min(
    slab,
    ...cells.map((cell) => upper.elevation + lowestCeiling(upper, cell) - 0.01),
  );
  return { cells, height };
}

/** The altitude of the underside over a point outside the house; none under the open sky. */
export function outdoorCeilingAt(
  project: HouseProject,
  level: Level,
  [x, z]: Point2,
): number | undefined {
  const upper = project.levels
    .filter(({ elevation }) => elevation > level.elevation)
    .sort((a, b) => a.elevation - b.elevation)
    .find(({ outline }) => pointInPolygon([x, z], outline));
  if (upper) return porchUnderside(project, upper).height;
  const ground = groundLevel(project);
  const roofs = project.site?.roofs ?? [];
  const { rims } = roofEdges(roofs, wallSkins(project.levels, ground, SKIN_OFFSET));
  for (const { kind, from, to, normal, spans } of rims) {
    if (kind !== 'eave') continue;
    const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
    const along = ((x - from[0]) * (to[0] - from[0]) + (z - from[2]) * (to[2] - from[2])) / length;
    const inward = (from[0] - x) * normal[0] + (from[2] - z) * normal[1];
    const soffit = ground.elevation + from[1] - EAVE_BOX;
    if (soffit <= level.elevation) continue;
    if (spans.some((s) => along >= s.start && along <= s.end && inward >= 0 && inward <= s.depth))
      return soffit;
  }
  // No boxed eave: the light hangs from the covering itself.
  const over = roofs.flatMap(({ vertices, faces }) =>
    faces
      .filter((face) => pointInPolygon([x, z], roofFacePlanOutline(vertices, face)))
      .map((face) => ground.elevation + roofFaceHeightAt(vertices, face, x, z))
      .filter((height) => height > level.elevation),
  );
  return over.length ? Math.min(...over) : undefined;
}
