import earcut from 'earcut';
import type { Point2 } from '../model/types';

/**
 * Triangulates polygon rings with earcut: the first ring is the outline, the rest are
 * holes inside it, each as 2D points in the polygon's plane.
 */
export function triangulateRings(rings: Point2[][]): number[] {
  const flat: number[] = [];
  const holeIndices: number[] = [];
  for (const [index, ring] of rings.entries()) {
    if (index > 0) holeIndices.push(flat.length / 2);
    for (const [x, z] of ring) flat.push(x, z);
  }
  return earcut(flat, holeIndices.length ? holeIndices : undefined);
}
