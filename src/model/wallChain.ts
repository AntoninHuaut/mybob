import earcut from 'earcut';
import {
  distanceToPolygonBoundary,
  pointInPolygon,
  polygonInsidePolygon,
  polygonSignedArea,
} from './geometry';
import type { Point2 } from './types';
import { simplePolygon } from './validate';
import { VISITOR_CLEARANCE } from './visitor';

export function enclosure(axes: Point2[], thickness: number) {
  if (
    axes.length < 3 ||
    axes.length > 1000 ||
    !simplePolygon(axes) ||
    !Number.isFinite(thickness) ||
    thickness <= 0
  )
    throw new Error('Les murs doivent former un contour fermé sans croisement.');
  const normals = axes.map((a, i): Point2 => {
    const b = axes[(i + 1) % axes.length];
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      len = Math.hypot(dx, dz);
    return [-dz / len, dx / len];
  });
  const signedArea = polygonSignedArea(axes);
  function offset(margin: number) {
    return axes.map((a, i): Point2 => {
      const previous = normals[(i + axes.length - 1) % axes.length],
        next = normals[i];
      const denominator = 1 + previous[0] * next[0] + previous[1] * next[1];
      if (denominator < 1e-10) throw new Error('Deux murs se replient sur le même axe.');
      const scale = (margin * Math.sign(signedArea)) / denominator;
      return [a[0] + (previous[0] + next[0]) * scale, a[1] + (previous[1] + next[1]) * scale];
    });
  }
  const polygon = offset(thickness / 2),
    outline = offset(-thickness / 2);
  if (
    !simplePolygon(outline) ||
    !simplePolygon(polygon) ||
    !polygonInsidePolygon(polygon, axes) ||
    polygon.some((a, i) => {
      const b = polygon[(i + 1) % polygon.length],
        normal = normals[i];
      return (b[0] - a[0]) * normal[1] - (b[1] - a[1]) * normal[0] <= 0;
    })
  )
    throw new Error('L’épaisseur des murs ne laisse pas un contour intérieur valide.');
  return { polygon, outline, viewpoint: interiorViewpoint(polygon) };
}

/** Points that tend to lie well inside a polygon: its centre, then each corner's incentre. */
function innerCandidates(polygon: Point2[]) {
  const candidates: Point2[] = [
    polygon.reduce<Point2>(
      (sum, p) => [sum[0] + p[0] / polygon.length, sum[1] + p[1] / polygon.length],
      [0, 0],
    ),
  ];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length],
      c = polygon[(i + 2) % polygon.length];
    const wa = Math.hypot(b[0] - c[0], b[1] - c[1]),
      wb = Math.hypot(c[0] - a[0], c[1] - a[1]),
      wc = Math.hypot(a[0] - b[0], a[1] - b[1]);
    candidates.push([
      (a[0] * wa + b[0] * wb + c[0] * wc) / (wa + wb + wc),
      (a[1] * wa + b[1] * wb + c[1] * wc) / (wa + wb + wc),
    ]);
  }
  return candidates;
}

/** A point inside a polygon however narrow it is, for a room's name. */
export function interiorPoint(polygon: Point2[]): Point2 {
  const triangles = earcut(polygon.flat());
  const centres: Point2[] = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const corners = triangles.slice(i, i + 3).map((k) => polygon[k]);
    centres.push([
      (corners[0][0] + corners[1][0] + corners[2][0]) / 3,
      (corners[0][1] + corners[1][1] + corners[2][1]) / 3,
    ]);
  }
  // The furthest from the sides.
  const inside = [...innerCandidates(polygon), ...centres]
    .filter((p) => pointInPolygon(p, polygon))
    .map((p) => ({ p, clearance: distanceToPolygonBoundary(p, polygon) }))
    .sort((a, b) => b.clearance - a.clearance);
  return inside[0]?.p ?? centres[0] ?? polygon[0];
}

export function interiorViewpoint(polygon: Point2[]) {
  const viewpoint = innerCandidates(polygon).find(
    (p) => pointInPolygon(p, polygon) && distanceToPolygonBoundary(p, polygon) > VISITOR_CLEARANCE,
  );
  if (!viewpoint)
    throw new Error(
      `Cette modification laisse une pièce trop étroite pour y passer (moins de ${Math.round(VISITOR_CLEARANCE * 200)} cm de large).`,
    );
  return viewpoint;
}

const R = Math.SQRT1_2;
const COMPASS: Point2[] = [
  [1, 0],
  [R, R],
  [0, 1],
  [-R, R],
  [-1, 0],
  [-R, -R],
  [0, -1],
  [R, -R],
];

/**
 * The corner after `last` towards `pointer`: snapped to a multiple of 45° unless `snap` is off,
 * at the typed `length` when given. Exact unit vectors keep right angles exact.
 */
export function nextCorner(
  last: Point2,
  pointer: Point2,
  length?: number,
  snap = true,
): Point2 | undefined {
  const dx = pointer[0] - last[0],
    dz = pointer[1] - last[1],
    len = Math.hypot(dx, dz);
  if (len === 0) return;
  const direction: Point2 = snap
    ? COMPASS[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8]
    : [dx / len, dz / len];
  const distance = length ?? (snap ? direction[0] * dx + direction[1] * dz : len);
  if (!(distance > 0)) return;
  return [last[0] + direction[0] * distance, last[1] + direction[1] * distance];
}
