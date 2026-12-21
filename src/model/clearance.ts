/**
 * Planar 2D disk clearance check along a polyline against physical wall faces.
 *
 * Contact convention: exact grazing contact passes (`diameter === corridorWidth` fits);
 * penetration deeper than `CLEARANCE_CONTACT_EPS` (1 µm) is reported as blocked.
 */
import { wallLength, wallSections } from './geometry';
import type { Level, Point2 } from './types';

export const CLEARANCE_CONTACT_EPS = 1e-6;
export const MIN_PASSAGE_DIAMETER = 0.2;
export const MAX_PASSAGE_DIAMETER = 2.5;
export const DEFAULT_PASSAGE_DIAMETER = 0.8;

export interface PassageObstacle {
  /** Distance from path start to the disk centre at first contact, in metres. */
  distanceAlongPath: number;
  /** Disk centre at first contact. */
  diskCenter: Point2;
  /** Closest point on the blocking wall face. */
  contactPoint: Point2;
  /** Blocking wall identifier. */
  wallId: string;
  /** Index of the path segment `[path[i], path[i + 1]]` where contact occurs. */
  segmentIndex: number;
}

export interface PassageClearanceResult {
  fits: boolean;
  diameter: number;
  totalLength: number;
  firstObstacle?: PassageObstacle;
}

interface WallObb {
  wallId: string;
  center: Point2;
  u: Point2;
  n: Point2;
  halfLength: number;
  halfThickness: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function floorWallObbs(level: Level): WallObb[] {
  const obbs: WallObb[] = [];
  for (const wall of level.walls) {
    const len = wallLength(wall);
    if (len < 1e-6) continue;
    const ux = (wall.end[0] - wall.start[0]) / len;
    const uz = (wall.end[1] - wall.start[1]) / len;
    const nx = -uz;
    const nz = ux;
    const halfThickness = wall.thickness / 2;
    const sections = wallSections(wall, wall.height ?? level.ceilingHeight);
    for (const section of sections) {
      // Only floor-level solids block a 2D passage (doors/passages with sill === 0 stay open).
      if (section.bottom > 1e-6) continue;
      const halfLength = (section.end - section.start) / 2;
      if (halfLength <= 1e-6) continue;
      const mid = (section.start + section.end) / 2;
      obbs.push({
        wallId: wall.id,
        center: [wall.start[0] + ux * mid, wall.start[1] + uz * mid],
        u: [ux, uz],
        n: [nx, nz],
        halfLength,
        halfThickness,
      });
    }
  }
  return obbs;
}

/** Earliest `t` in `[0, 1]` where segment `a -> a + d` enters axis-aligned box `[-hx, hx] x [-hy, hy]`. */
function segmentHitsBox(
  ax: number,
  ay: number,
  dx: number,
  dy: number,
  hx: number,
  hy: number,
): number | undefined {
  let tMin = 0;
  let tMax = 1;
  const clipAxis = (a: number, d: number, h: number): boolean => {
    if (Math.abs(d) < 1e-12) return a >= -h && a <= h;
    let t1 = (-h - a) / d;
    let t2 = (h - a) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    return tMin <= tMax;
  };
  if (!clipAxis(ax, dx, hx) || !clipAxis(ay, dy, hy)) return undefined;
  return tMin >= 0 && tMin <= 1 ? tMin : undefined;
}

/** Earliest `t` in `[0, 1]` where segment `a -> a + d` enters circle `(cx, cy, r)`. */
function segmentHitsCircle(
  ax: number,
  ay: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  r: number,
): number | undefined {
  const ox = ax - cx;
  const oy = ay - cy;
  const r2 = r * r;
  if (ox * ox + oy * oy <= r2) return 0;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return undefined;
  const b = 2 * (ox * dx + oy * dy);
  const c = ox * ox + oy * oy - r2;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return undefined;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : undefined;
}

function firstHitOnObb(
  a: Point2,
  b: Point2,
  radius: number,
  obb: WallObb,
): { t: number; diskCenter: Point2; contactPoint: Point2 } | undefined {
  const [cx, cz] = obb.center;
  const [ux, uz] = obb.u;
  const [nx, nz] = obb.n;
  const ax = (a[0] - cx) * ux + (a[1] - cz) * uz;
  const ay = (a[0] - cx) * nx + (a[1] - cz) * nz;
  const bx = (b[0] - cx) * ux + (b[1] - cz) * uz;
  const by = (b[0] - cx) * nx + (b[1] - cz) * nz;
  const dx = bx - ax;
  const dy = by - ay;
  const hl = obb.halfLength;
  const ht = obb.halfThickness;

  let bestT: number | undefined;
  const consider = (t: number | undefined) => {
    if (t !== undefined && (bestT === undefined || t < bestT)) bestT = t;
  };
  consider(segmentHitsBox(ax, ay, dx, dy, hl + radius, ht));
  consider(segmentHitsBox(ax, ay, dx, dy, hl, ht + radius));
  consider(segmentHitsCircle(ax, ay, dx, dy, hl, ht, radius));
  consider(segmentHitsCircle(ax, ay, dx, dy, hl, -ht, radius));
  consider(segmentHitsCircle(ax, ay, dx, dy, -hl, ht, radius));
  consider(segmentHitsCircle(ax, ay, dx, dy, -hl, -ht, radius));

  if (bestT === undefined) return undefined;
  const lx = ax + bestT * dx;
  const ly = ay + bestT * dy;
  const qx = clamp(lx, -hl, hl);
  const qy = clamp(ly, -ht, ht);
  return {
    t: bestT,
    diskCenter: [a[0] + bestT * (b[0] - a[0]), a[1] + bestT * (b[1] - a[1])],
    contactPoint: [cx + qx * ux + qy * nx, cz + qx * uz + qy * nz],
  };
}

/**
 * Checks whether a 2D disk of `diameter` metres passes along `path` on `level` without
 * penetrating physical wall faces (openings with `sill === 0` remain open).
 */
export function checkPassageClearance(
  level: Level,
  path: readonly Point2[],
  diameter: number,
): PassageClearanceResult {
  if (!Number.isFinite(diameter) || diameter <= 0)
    throw new Error('Le diamètre de l’objet doit être strictement positif.');
  let totalLength = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    totalLength += Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
  }
  if (path.length === 0) return { fits: true, diameter, totalLength: 0 };

  const effectiveRadius = Math.max(0, diameter / 2 - CLEARANCE_CONTACT_EPS);
  const obbs = floorWallObbs(level);
  const segments: [Point2, Point2, number][] =
    path.length === 1
      ? [[path[0], path[0], 0]]
      : path.slice(0, -1).map((p, i) => [p, path[i + 1], i]);

  let walked = 0;
  for (const [a, b, segmentIndex] of segments) {
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let earliest:
      { t: number; diskCenter: Point2; contactPoint: Point2; wallId: string } | undefined;
    for (const obb of obbs) {
      const hit = firstHitOnObb(a, b, effectiveRadius, obb);
      if (hit && (!earliest || hit.t < earliest.t)) {
        earliest = { ...hit, wallId: obb.wallId };
      }
    }
    if (earliest) {
      return {
        fits: false,
        diameter,
        totalLength,
        firstObstacle: {
          distanceAlongPath: walked + earliest.t * segLen,
          diskCenter: earliest.diskCenter,
          contactPoint: earliest.contactPoint,
          wallId: earliest.wallId,
          segmentIndex,
        },
      };
    }
    walked += segLen;
  }

  return { fits: true, diameter, totalLength };
}
