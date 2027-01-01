import { polygonInsidePolygon, polygonSignedArea } from './geometry';
import { interiorPoint, interiorViewpoint } from './roomViewpoint';
import type { Point2 } from './types';
import { simplePolygon } from './validate';

export { interiorPoint, interiorViewpoint };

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
