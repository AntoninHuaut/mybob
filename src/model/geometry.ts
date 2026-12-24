import earcut from 'earcut';
import type {
  HouseProject,
  Level,
  Opening,
  Point2,
  ProjectSite,
  RoofDormer,
  RoofVent,
  RoofWindow,
  SiteRoof,
  Wall,
} from './types';

/** Signed shoelace area: positive counter-clockwise (in plan x/z coordinates). */
export function polygonSignedArea(points: Point2[]): number {
  return (
    points.reduce((area, a, i) => {
      const b = points[(i + 1) % points.length];
      return area + a[0] * b[1] - b[0] * a[1];
    }, 0) / 2
  );
}

export function polygonArea(points: Point2[]): number {
  return Math.abs(polygonSignedArea(points));
}

export function pointInPolygon(point: Point2, polygon: Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i],
      b = polygon[j];
    if (
      a[1] > point[1] !== b[1] > point[1] &&
      point[0] < ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  }
  return inside;
}

export function wallLength(wall: Wall): number {
  return Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
}

export interface WallSection {
  start: number;
  end: number;
  bottom: number;
  top: number;
}
/** Split wall solids around openings; no invisible collision boxes across doorways. */
export function wallSections(
  wall: Wall,
  height: number,
  span: [number, number] = [0, wallLength(wall)],
): WallSection[] {
  const [start, end] = span;
  if (end <= start) return [];
  const result: WallSection[] = [];
  let cursor = start;
  for (const opening of [...(wall.openings ?? [])].sort((a, b) => a.offset - b.offset)) {
    if (opening.offset > cursor)
      result.push({ start: cursor, end: opening.offset, bottom: 0, top: height });
    const sill = opening.sill ?? 0;
    if (sill > 0)
      result.push({
        start: opening.offset,
        end: opening.offset + opening.width,
        bottom: 0,
        top: sill,
      });
    if (sill + opening.height < height)
      result.push({
        start: opening.offset,
        end: opening.offset + opening.width,
        bottom: sill + opening.height,
        top: height,
      });
    cursor = Math.max(cursor, opening.offset + opening.width);
  }
  if (cursor < end) result.push({ start: cursor, end, bottom: 0, top: height });
  return result;
}

const JUNCTION_EPS = 0.02;
const ORTHOGONAL_DOT = 0.05;

/**
 * Rendered along-axis span `[start, end]` of a wall after resolving orthogonal junctions:
 * T-junction stems stop at the host wall's face, and L-corners next to an opening butt-joint
 * so the wall with the opening runs through the corner while the other stops at its face.
 */
export function wallJunctionSpan(wall: Wall, walls: readonly Wall[]): [number, number] {
  const len = wallLength(wall);
  if (len < 1e-6) return [0, len];
  const ux = (wall.end[0] - wall.start[0]) / len;
  const uz = (wall.end[1] - wall.start[1]) / len;
  const nearOpening = (target: Wall, atStart: boolean, margin: number) => {
    const tLen = wallLength(target);
    return (target.openings ?? []).some((o) =>
      atStart ? o.offset < margin : tLen - (o.offset + o.width) < margin,
    );
  };
  const sameHeight = (a: Wall, b: Wall) =>
    a.height === undefined && b.height === undefined
      ? true
      : a.height !== undefined && b.height !== undefined && Math.abs(a.height - b.height) < 1e-3;

  const adjustEnd = (point: Point2, atStart: boolean): number => {
    let hasCollinear = false;
    const orthogonal: { other: Wall; t: number; oLen: number }[] = [];
    for (const other of walls) {
      if (other.id === wall.id) continue;
      const oLen = wallLength(other);
      if (oLen < 1e-6) continue;
      const vx = (other.end[0] - other.start[0]) / oLen;
      const vz = (other.end[1] - other.start[1]) / oLen;
      const dot = Math.abs(ux * vx + uz * vz);
      if (dot > 0.95) {
        if (
          Math.hypot(point[0] - other.start[0], point[1] - other.start[1]) <= JUNCTION_EPS ||
          Math.hypot(point[0] - other.end[0], point[1] - other.end[1]) <= JUNCTION_EPS
        )
          hasCollinear = true;
        continue;
      }
      if (dot >= ORTHOGONAL_DOT) continue;
      const rx = point[0] - other.start[0];
      const rz = point[1] - other.start[1];
      const perp = Math.abs(rx * -vz + rz * vx);
      if (perp > JUNCTION_EPS) continue;
      const t = rx * vx + rz * vz;
      if (t >= -JUNCTION_EPS && t <= oLen + JUNCTION_EPS) orthogonal.push({ other, t, oLen });
    }

    // Skip hosts shorter than this wall so trimming never leaves an open gap above the host.
    const tallEnough = (other: Wall) =>
      (other.height ?? Infinity) >= (wall.height ?? Infinity) - 1e-3;
    const tHosts = orthogonal.filter(
      ({ other, t, oLen }) => tallEnough(other) && t > JUNCTION_EPS && t < oLen - JUNCTION_EPS,
    );
    if (tHosts.length > 0) return Math.max(...tHosts.map(({ other }) => other.thickness / 2));

    // Two collinear walls meeting at `point` perpendicular to `wall` also form a T-junction.
    if (orthogonal.length >= 2) {
      const eligible = orthogonal.filter(({ other }) => tallEnough(other));
      if (eligible.length >= 2)
        return Math.max(...eligible.map(({ other }) => other.thickness / 2));
    }

    if (orthogonal.length === 1 && !hasCollinear) {
      const { other, t, oLen } = orthogonal[0];
      const oAtStart = Math.abs(t) <= JUNCTION_EPS;
      const oAtEnd = Math.abs(t - oLen) <= JUNCTION_EPS;
      // Only butt-joint equal-height walls so extending/trimming never opens a step gap.
      if ((oAtStart || oAtEnd) && sameHeight(wall, other)) {
        const wNear = nearOpening(wall, atStart, other.thickness / 2 + JUNCTION_EPS);
        const oNear = nearOpening(other, oAtStart, wall.thickness / 2 + JUNCTION_EPS);
        if (wNear && !oNear) return -other.thickness / 2;
        if (oNear && !wNear) return other.thickness / 2;
      }
    }
    return 0;
  };

  let spanStart = adjustEnd(wall.start, true);
  let spanEnd = len - adjustEnd(wall.end, false);
  const openings = wall.openings ?? [];
  if (openings.length > 0) {
    const first = Math.min(...openings.map((o) => o.offset));
    const last = Math.max(...openings.map((o) => o.offset + o.width));
    if (spanStart > first) spanStart = first;
    if (spanEnd < last) spanEnd = last;
  }
  // Fall back to the full span if a very short stem collapses between two thick hosts.
  return spanStart < spanEnd ? [spanStart, spanEnd] : [0, len];
}

/**
 * Two walls drawn to a shared corner on their centre lines leave a notch between their outer
 * faces: its polygon, for each corner of `walls`. A very sharp corner is cut short instead of
 * running to its point.
 */
export function cornerNotches(walls: readonly Wall[]): { polygon: Point2[]; walls: Wall[] }[] {
  const near = (a: Point2, b: Point2) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 1e-4;
  const nodes: Point2[] = [];
  for (const { start, end } of walls)
    for (const p of [start, end]) if (!nodes.some((q) => near(p, q))) nodes.push(p);
  return nodes.flatMap((node) => {
    // Every direction a wall leaves the corner in, both ways for a wall passing through.
    const arms = walls.flatMap((wall) => {
      const length = wallLength(wall);
      if (length < 1e-6) return [];
      const u: Point2 = [
        (wall.end[0] - wall.start[0]) / length,
        (wall.end[1] - wall.start[1]) / length,
      ];
      const r: Point2 = [node[0] - wall.start[0], node[1] - wall.start[1]];
      const along = r[0] * u[0] + r[1] * u[1];
      if (Math.abs(r[0] * u[1] - r[1] * u[0]) > 1e-4) return [];
      if (along < -1e-4 || along > length + 1e-4) return [];
      const forward = { wall, u, angle: Math.atan2(u[1], u[0]) };
      const back = { wall, u: [-u[0], -u[1]] as Point2, angle: Math.atan2(-u[1], -u[0]) };
      return [...(along < length - 1e-4 ? [forward] : []), ...(along > 1e-4 ? [back] : [])];
    });
    if (arms.length < 2) return [];
    arms.sort((a, b) => a.angle - b.angle);
    for (const [i, a] of arms.entries()) {
      const b = arms[(i + 1) % arms.length];
      const turn = b.angle - a.angle + (i === arms.length - 1 ? 2 * Math.PI : 0);
      if (turn < Math.PI + 0.02) continue;
      const [ha, hb] = [a.wall.thickness / 2, b.wall.thickness / 2];
      const p: Point2 = [node[0] - a.u[1] * ha, node[1] + a.u[0] * ha];
      const q: Point2 = [node[0] + b.u[1] * hb, node[1] - b.u[0] * hb];
      const cross = a.u[0] * b.u[1] - a.u[1] * b.u[0];
      const t =
        Math.abs(cross) < 1e-6
          ? Infinity
          : ((q[0] - p[0]) * b.u[1] - (q[1] - p[1]) * b.u[0]) / cross;
      const tip: Point2 = [p[0] + a.u[0] * t, p[1] + a.u[1] * t];
      const reach = Math.hypot(tip[0] - node[0], tip[1] - node[1]);
      return [
        {
          polygon: reach <= 4 * Math.max(ha, hb) ? [node, p, tip, q] : [node, p, q],
          walls: [a.wall, b.wall],
        },
      ];
    }
    return [];
  });
}

export function alongWall(wall: Wall, offset: number, normal = 0): Point2 {
  const length = wallLength(wall);
  const dx = (wall.end[0] - wall.start[0]) / length;
  const dz = (wall.end[1] - wall.start[1]) / length;
  return [wall.start[0] + dx * offset - dz * normal, wall.start[1] + dz * offset + dx * normal];
}

/**
 * A window or a bay with `swing` naming its inner side: a casement opens into the house,
 * and a bay's plan arrow is drawn there. Between two rooms both sides are inside, and the
 * stored `swing` stands (1 without one). Any other opening is returned as it is.
 */
export function facingInside(
  level: Pick<Level, 'rooms' | 'outline'>,
  wall: Wall,
  opening: Opening,
): Opening {
  if (opening.kind !== 'window' && opening.kind !== 'sliding') return opening;
  return { ...opening, swing: insideSwing(level, wall, opening) ?? opening.swing ?? 1 };
}

/** The `swing` that turns an opening into the house; undefined between two rooms. */
export function insideSwing(
  level: Pick<Level, 'rooms' | 'outline'>,
  wall: Wall,
  opening: Pick<Opening, 'offset' | 'width'>,
): 1 | -1 | undefined {
  const middle = opening.offset + opening.width / 2;
  const sides = (holds: (point: Point2) => boolean) =>
    // `swing` 1 turns towards the wall's negative normal, as for a door.
    ([1, -1] as const).filter((swing) =>
      holds(alongWall(wall, middle, -swing * (wall.thickness / 2 + 0.06))),
    );
  // Behind a dormer, the unused floor under the slope is no room to open into.
  let inner = sides((p) =>
    level.rooms.some((room) => room.kind !== 'unused' && pointInPolygon(p, room.polygon)),
  );
  if (!inner.length) inner = sides((p) => pointInPolygon(p, level.outline));
  return inner.length === 1 ? inner[0] : undefined;
}

export function traversable(opening: Opening): boolean {
  return opening.kind !== 'window';
}

/** The ground floor, which carries the plot: the first level, a basement being listed after it. */
export const groundLevel = (project: Pick<HouseProject, 'levels'>): Level => project.levels[0];

export function floorElevationAt(level: Level, point: Point2): number {
  const room = level.rooms.find(
    (room) => room.floorOffset !== undefined && pointInPolygon(point, room.polygon),
  );
  return level.elevation + (room?.floorOffset ?? 0);
}

/** Default width across a garden boundary line, per kind, in metres. */
export const BOUNDARY_THICKNESS = { wall: 0.2, fence: 0.04, hedge: 0.6, gate: 0.04 } as const;

/**
 * Each garden surface is drawn a few millimetres over the one it is laid on, so an overlap
 * shows the higher kind instead of flickering: lawn < gravel and path < terrace.
 */
export const SURFACE_LIFT = { lawn: 0.004, gravel: 0.008, path: 0.008, terrace: 0.012 } as const;

/** Height of the declared terrain above the flat parcel: the highest terrace slab under the point. */
export function siteSurfaceHeightAt(site: ProjectSite | undefined, point: Point2): number {
  let height = 0;
  for (const surface of site?.surfaces ?? [])
    if (surface.kind === 'terrace' && surface.height && pointInPolygon(point, surface.polygon))
      height = Math.max(height, surface.height);
  return height;
}

/**
 * Ground under a point: the room's floor inside the house, the parcel's flat
 * terrain outside, raised on a terrace slab. A project without a site keeps the
 * level datum outside.
 */
export function groundElevationAt(
  level: Level,
  site: ProjectSite | undefined,
  point: Point2,
): number {
  return pointInPolygon(point, level.outline)
    ? floorElevationAt(level, point)
    : level.elevation + (site?.elevation ?? 0) + siteSurfaceHeightAt(site, point);
}

export function bounds(points: Point2[]) {
  const xs = points.map((p) => p[0]),
    zs = points.map((p) => p[1]);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minZ = Math.min(...zs),
    maxZ = Math.max(...zs);
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    width: maxX - minX,
    depth: maxZ - minZ,
    center: [(minX + maxX) / 2, (minZ + maxZ) / 2] as Point2,
  };
}

/**
 * Containment tolerance, in metres. It must absorb the quantisation of the share link pack
 * (`linkPacker`, millimetre): a vertex lying exactly on an edge may move back by
 * 0.71 mm at worst (0.5 mm per axis), and a valid link would then unpack into an
 * invalid project. One millimetre stays well below input precision.
 */
const CONTAINMENT_TOLERANCE = 1e-3;
const cross2 = (a: Point2, b: Point2) => a[0] * b[1] - a[1] * b[0];

function pointOnSegment(point: Point2, a: Point2, b: Point2): boolean {
  const edge: Point2 = [b[0] - a[0], b[1] - a[1]];
  const relative: Point2 = [point[0] - a[0], point[1] - a[1]];
  const length = Math.hypot(...edge);
  if (length <= CONTAINMENT_TOLERANCE) return Math.hypot(...relative) <= CONTAINMENT_TOLERANCE;
  if (Math.abs(cross2(edge, relative)) > CONTAINMENT_TOLERANCE * length) return false;
  const projection = (relative[0] * edge[0] + relative[1] * edge[1]) / (length * length);
  const tolerance = CONTAINMENT_TOLERANCE / length;
  return projection >= -tolerance && projection <= 1 + tolerance;
}

/** Boundary contact is permitted for room contours, unlike visitor positions. */
export function pointInOrOnPolygon(point: Point2, polygon: Point2[]): boolean {
  return (
    pointInPolygon(point, polygon) ||
    polygon.some((a, i) => pointOnSegment(point, a, polygon[(i + 1) % polygon.length]))
  );
}

/**
 * Validate every edge, not just the vertices: a chord can leave a concave outline.
 * Boundary intersections partition each edge into intervals entirely inside or
 * outside the outline. Checking their midpoints also handles vertex contacts and
 * segments collinear with the boundary without rejecting valid shared edges.
 */
export function polygonInsidePolygon(inner: Point2[], outer: Point2[]): boolean {
  if (inner.length < 3 || outer.length < 3 || !inner.every((p) => pointInOrOnPolygon(p, outer)))
    return false;
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i],
      b = inner[(i + 1) % inner.length];
    const edge: Point2 = [b[0] - a[0], b[1] - a[1]];
    const lengthSquared = edge[0] * edge[0] + edge[1] * edge[1];
    const length = Math.sqrt(lengthSquared);
    if (length <= CONTAINMENT_TOLERANCE) continue;
    const parameters = [0, 1];
    const tolerance = CONTAINMENT_TOLERANCE / length;
    for (let j = 0; j < outer.length; j++) {
      const c = outer[j],
        d = outer[(j + 1) % outer.length];
      const boundary: Point2 = [d[0] - c[0], d[1] - c[1]];
      const relative: Point2 = [c[0] - a[0], c[1] - a[1]];
      const boundaryLength = Math.hypot(...boundary);
      const denominator = cross2(edge, boundary);
      if (Math.abs(denominator) > Number.EPSILON * Math.max(1, length * boundaryLength) * 16) {
        const t = cross2(relative, boundary) / denominator;
        const u = cross2(relative, edge) / denominator;
        const boundaryTolerance =
          CONTAINMENT_TOLERANCE / Math.max(boundaryLength, CONTAINMENT_TOLERANCE);
        if (
          t >= -tolerance &&
          t <= 1 + tolerance &&
          u >= -boundaryTolerance &&
          u <= 1 + boundaryTolerance
        )
          parameters.push(Math.max(0, Math.min(1, t)));
      } else {
        for (const endpoint of [c, d])
          if (pointOnSegment(endpoint, a, b)) {
            const t =
              ((endpoint[0] - a[0]) * edge[0] + (endpoint[1] - a[1]) * edge[1]) / lengthSquared;
            parameters.push(Math.max(0, Math.min(1, t)));
          }
      }
    }
    parameters.sort((x, y) => x - y);
    for (let j = 1; j < parameters.length; j++) {
      if (parameters[j] - parameters[j - 1] <= tolerance) continue;
      const t = (parameters[j] + parameters[j - 1]) / 2;
      if (!pointInOrOnPolygon([a[0] + t * edge[0], a[1] + t * edge[1]], outer)) return false;
    }
  }
  return true;
}

/** Unit normal of a roof face (Newell); zero vector when degenerate. */
function roofFaceNormal(
  vertices: [number, number, number][],
  face: number[],
): [number, number, number] {
  const normal: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < face.length; i++) {
    const a = vertices[face[i]],
      b = vertices[face[(i + 1) % face.length]];
    normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
    normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
    normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const length = Math.hypot(normal[0], normal[1], normal[2]);
  if (length < 1e-9) return [0, 0, 0];
  return [normal[0] / length, normal[1] / length, normal[2] / length];
}

/** Height of a roof face plane at (x, z); NaN when the face is vertical. */
export function roofFaceHeightAt(
  vertices: [number, number, number][],
  face: number[],
  x: number,
  z: number,
): number {
  const normal = roofFaceNormal(vertices, face);
  if (Math.abs(normal[1]) < 1e-4) return Number.NaN;
  const [x0, y0, z0] = vertices[face[0]];
  return y0 - (normal[0] * (x - x0) + normal[2] * (z - z0)) / normal[1];
}

/** Vertical distance from the covering to the ceiling below it. */
export const roofCeilingDrop = (thickness: number | undefined, rise: number) =>
  (thickness ?? 0) * Math.hypot(1, rise);

/** Projection of a roof face on the plan (x, z). */
export function roofFacePlanOutline(
  vertices: [number, number, number][],
  face: number[],
): Point2[] {
  return face.map((index) => [vertices[index][0], vertices[index][2]] as Point2);
}

/** The visible roof at a plan point: the one whose sloped face stands highest there. */
export function roofUnder(roofs: SiteRoof[], at: Point2): SiteRoof | undefined {
  let best: SiteRoof | undefined;
  let height = -Infinity;
  for (const roof of roofs)
    for (const face of roof.faces) {
      if (!pointInOrOnPolygon(at, roofFacePlanOutline(roof.vertices, face))) continue;
      const y = roofFaceHeightAt(roof.vertices, face, at[0], at[1]);
      if (Number.isFinite(y) && y > height) [best, height] = [roof, y];
    }
  return best;
}

/** Piercing frame of a resolved dormer, in the level plan coordinates. */
export interface DormerFrame {
  level: Level;
  wall: Wall;
  /** Index of the pierced face within the roof. */
  faceIndex: number;
  /** Plane positions of the two joues, a few millimetres outside the wall body. */
  sideLow: number;
  sideHigh: number;
  /** Across-coordinates of the piercing: join on the roof face, front face of the back wall. */
  meet: number;
  front: number;
  /** The across-axis is z (back wall running along x); false when the axes swap. */
  acrossZ: boolean;
  /** Height of the top of the back wall, above the ground level datum. */
  frontTop: number;
}

export type DormerResolution =
  { frame: DormerFrame; error?: undefined } | { frame?: undefined; error: string };

const DORMER_SIDE_MARGIN = 0.003;
const DORMER_FRONT_TOLERANCE = 0.03;

/**
 * Resolve the piercing frame of a dormer from the project data alone: the
 * footprint rectangle, the back wall carrying the front face, and the roof face it
 * pierces. Shared by the import validation and the exterior renderer, so a
 * dormer accepted at import is one the renderer can build.
 */
export function resolveRoofDormer(
  project: HouseProject,
  vertices: [number, number, number][],
  faces: number[][],
  dormer: RoofDormer,
): DormerResolution {
  const x0 = Math.min(dormer.start[0], dormer.end[0]),
    x1 = Math.max(dormer.start[0], dormer.end[0]),
    z0 = Math.min(dormer.start[1], dormer.end[1]),
    z1 = Math.max(dormer.start[1], dormer.end[1]);
  if (x1 - x0 < 0.05 || z1 - z0 < 0.05)
    return { error: `L'emprise de la lucarne ${dormer.id} doit être un rectangle en plan.` };
  if (
    dormer.slope !== undefined &&
    (!Number.isFinite(dormer.slope) || dormer.slope < 0 || dormer.slope > 10)
  )
    return { error: `La pente de la lucarne ${dormer.id} doit rester entre 0 et 10.` };
  const center: Point2 = [(x0 + x1) / 2, (z0 + z1) / 2];
  const level = project.levels.find((candidate) =>
    candidate.walls.some((candidate) => candidate.id === dormer.wallId),
  );
  if (!level)
    return { error: `La lucarne ${dormer.id} ne trouve pas son mur de fond ${dormer.wallId}.` };
  if (!pointInOrOnPolygon(center, level.outline))
    return { error: `La lucarne ${dormer.id} doit reposer sur le niveau de son mur de fond.` };
  const wall = level.walls.find((candidate) => candidate.id === dormer.wallId);
  if (!wall)
    return { error: `La lucarne ${dormer.id} ne trouve pas son mur de fond ${dormer.wallId}.` };
  if (wall.exterior !== true)
    return {
      error: `Le mur de fond ${dormer.wallId} de la lucarne ${dormer.id} doit être un mur extérieur.`,
    };
  const length = wallLength(wall),
    dx = (wall.end[0] - wall.start[0]) / length,
    dz = (wall.end[1] - wall.start[1]) / length;
  const acrossZ = Math.abs(dx) >= Math.abs(dz);
  if (acrossZ ? Math.abs(dz) > 0.1 : Math.abs(dx) > 0.1)
    return {
      error: `Le mur de fond ${dormer.wallId} doit être parallèle aux côtés de l'emprise de la lucarne ${dormer.id}.`,
    };
  const wallAcross = acrossZ ? wall.start[1] : wall.start[0];
  if (Math.abs((acrossZ ? wall.end[1] : wall.end[0]) - wallAcross) > 0.01)
    return {
      error: `Le mur de fond ${dormer.wallId} doit être droit sur la lucarne ${dormer.id}.`,
    };
  const acrossStart = acrossZ ? z0 : x0,
    acrossEnd = acrossZ ? z1 : x1;
  // The near edge of the footprint rests on the interior face of the back wall.
  const nearer =
    Math.abs(acrossStart - wallAcross) <= Math.abs(acrossEnd - wallAcross)
      ? acrossStart
      : acrossEnd;
  if (Math.abs(nearer - wallAcross) > wall.thickness / 2 + DORMER_FRONT_TOLERANCE)
    return {
      error: `L'emprise de la lucarne ${dormer.id} doit s'appuyer sur le nu intérieur du mur de fond ${dormer.wallId}.`,
    };
  const back = nearer === acrossStart ? acrossEnd : acrossStart;
  // The exterior side of the back wall is the side the footprint comes from.
  const exteriorSign = nearer > back ? 1 : -1;
  const front = wallAcross + exteriorSign * (wall.thickness / 2);
  if (Math.abs(front - back) < 0.05)
    return {
      error: `L'emprise de la lucarne ${dormer.id} doit avoir au moins 5 cm de profondeur.`,
    };
  const sides = acrossZ ? [x0, x1] : [z0, z1];
  const wallSpan = acrossZ ? [wall.start[0], wall.end[0]] : [wall.start[1], wall.end[1]];
  const overlap =
    Math.min(Math.max(...wallSpan), sides[1]) - Math.max(Math.min(...wallSpan), sides[0]);
  if (overlap < sides[1] - sides[0] - 0.03)
    return {
      error: `Le mur de fond ${dormer.wallId} ne couvre pas la largeur de la lucarne ${dormer.id}.`,
    };
  // The pierced roof face: the one face whose plan projection carries the whole piercing.
  const ring: Point2[] = [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  const frontCorners: Point2[] = ring.map((corner) =>
    acrossZ ? [corner[0], front] : [front, corner[1]],
  );
  const piercing = [...ring, ...frontCorners];
  const frontTop = level.elevation + (wall.height ?? level.ceilingHeight);
  const retreat = Math.abs(front - back);
  let unplaced: string | undefined;
  for (const [faceIndex, face] of faces.entries()) {
    const outline = roofFacePlanOutline(vertices, face);
    if (!piercing.every((corner) => pointInOrOnPolygon(corner, outline))) continue;
    const heights = piercing.map((corner) =>
      roofFaceHeightAt(vertices, face, corner[0], corner[1]),
    );
    if (heights.some((height) => !Number.isFinite(height))) {
      unplaced = `La lucarne ${dormer.id} perce un pan vertical de la toiture.`;
      continue;
    }
    // The roof face may slope across the footprint — that is the slope — but not
    // along the back wall: the cheeks and the dormer roof join horizontally.
    for (const row of [acrossStart, acrossEnd, front]) {
      const low = acrossZ
        ? roofFaceHeightAt(vertices, face, sides[0], row)
        : roofFaceHeightAt(vertices, face, row, sides[0]);
      const high = acrossZ
        ? roofFaceHeightAt(vertices, face, sides[1], row)
        : roofFaceHeightAt(vertices, face, row, sides[1]);
      if (Math.abs(low - high) > 0.01)
        return {
          error: `Le pan percé par la lucarne ${dormer.id} s'incline le long de son emprise.`,
        };
    }
    const frontHeight = acrossZ
      ? roofFaceHeightAt(vertices, face, (x0 + x1) / 2, front)
      : roofFaceHeightAt(vertices, face, front, (z0 + z1) / 2);
    if (frontTop <= frontHeight + 0.005)
      return {
        error: `Le mur de fond ${dormer.wallId} ne dépasse pas la couverture : la lucarne ${dormer.id} resterait invisible.`,
      };
    // The dormer roof meets the roof face: at the back of the footprint without a
    // declared slope, at a point inside the footprint when the slope is given.
    const panAtBack = acrossZ
      ? roofFaceHeightAt(vertices, face, (x0 + x1) / 2, back)
      : roofFaceHeightAt(vertices, face, back, (z0 + z1) / 2);
    const panRise = (panAtBack - frontHeight) / retreat;
    let meet = back;
    if (dormer.slope !== undefined) {
      if (dormer.slope >= panRise - 1e-4) {
        return {
          error: `La pente de la lucarne ${dormer.id} éloigne son toit de la couverture.`,
        };
      }
      const untilJoin = (frontTop - frontHeight) / (panRise - dormer.slope);
      if (untilJoin > retreat + 0.005)
        return {
          error: `La pente de la lucarne ${dormer.id} éloigne son toit de la couverture.`,
        };
      const direction = Math.sign(front - back) || 1;
      meet = front - direction * untilJoin;
    }
    return {
      frame: {
        level,
        wall,
        faceIndex,
        sideLow: sides[0] - DORMER_SIDE_MARGIN,
        sideHigh: sides[1] + DORMER_SIDE_MARGIN,
        meet,
        front,
        acrossZ,
        frontTop,
      },
    };
  }
  return { error: unplaced ?? `Aucun pan ne porte l'emprise de la lucarne ${dormer.id}.` };
}

/** Piercing frame of a resolved roof window, in the level plan coordinates. */
export interface RoofWindowFrame {
  /** Index of the pierced face within the roof. */
  faceIndex: number;
  /** The four corners of the window, lying on the roof face, in ring order. */
  corners: [number, number, number][];
  /** Centre of the window, on the roof face plane. */
  center: [number, number, number];
  /** Unit normal of the roof face, pointing above the roofing (y positive). */
  normal: [number, number, number];
  /** Unit direction up the slope, in the roof face plane. */
  up: [number, number, number];
  /** Unit direction across the slope, horizontal, in the roof face plane. */
  across: [number, number, number];
}

export type RoofWindowResolution =
  { frame: RoofWindowFrame; error?: undefined } | { frame?: undefined; error: string };

const ROOF_WINDOW_MIN_SIZE = 0.1;
// A roof face flatter than this is read as a wall: a window would stand upright.
const ROOF_WINDOW_MIN_NORMAL_Y = 0.05;
// The frame keeps this clearance from the roof face edges: a window laid on the eave
// would hang over the gutter, and earcut cannot cut a ring on the boundary.
const ROOF_WINDOW_EDGE_MARGIN = 0.005;

/**
 * A point of the roof face plane, `across` and `up` metres from the centre of the
 * window, `depth` metres along the normal — negative sinks under the covering.
 * The renderer builds the frame, the glazing and the mullion from this alone,
 * so no second copy of the slope arithmetic can drift from the resolution.
 */
export function roofWindowPoint(
  frame: Omit<RoofWindowFrame, 'corners'>,
  across: number,
  up: number,
  depth = 0,
): [number, number, number] {
  return [
    frame.center[0] + frame.across[0] * across + frame.up[0] * up + frame.normal[0] * depth,
    frame.center[1] + frame.across[1] * across + frame.up[1] * up + frame.normal[1] * depth,
    frame.center[2] + frame.across[2] * across + frame.up[2] * up + frame.normal[2] * depth,
  ];
}

/** Size of each vent on its slope, and how far its mouth stands out of the covering. */
export const ROOF_VENTS: Record<RoofVent['kind'], { width: number; height: number; rise: number }> =
  {
    slate: { width: 0.24, height: 0.2, rise: 0.055 },
    outlet: { width: 0.28, height: 0.3, rise: 0.17 },
  };

/** Frame of a vent on its slope: it follows the rules of a roof window, without piercing. */
export const resolveRoofVent = (
  vertices: [number, number, number][],
  faces: number[][],
  { id, kind, center }: RoofVent,
) => resolveRoofWindow(vertices, faces, { id, center, ...ROOF_VENTS[kind] });

/**
 * Resolve the piercing frame of a roof window from the roof data alone: the
 * plan centre, the width across the slope and the height measured along the
 * ramp. Shared by the import validation and the exterior renderer, like the
 * dormers: a window accepted at import is a window the renderer can
 * place in the plane of the roof slope.
 */
export function resolveRoofWindow(
  vertices: [number, number, number][],
  faces: number[][],
  window: RoofWindow,
): RoofWindowResolution {
  const id = window.id;
  if (
    !Number.isFinite(window.width) ||
    !Number.isFinite(window.height) ||
    !isFinitePoint(window.center)
  )
    return { error: `La fenêtre de toit ${id} doit avoir une position et des dimensions valides.` };
  if (window.width < ROOF_WINDOW_MIN_SIZE || window.height < ROOF_WINDOW_MIN_SIZE)
    return {
      error: `Une fenêtre de toit doit mesurer au moins 10 cm de large et de haut pour les profils du modèle : ${id}`,
    };
  let unplaced: string | undefined;
  let overflow: string | undefined;
  for (const [faceIndex, face] of faces.entries()) {
    const normal = roofFaceNormal(vertices, face);
    if (normal.every((component) => component === 0)) continue;
    const outline = roofFacePlanOutline(vertices, face);
    if (!pointInOrOnPolygon(window.center, outline)) continue;
    const upward: [number, number, number] =
      normal[1] < 0 ? [-normal[0], -normal[1], -normal[2]] : [normal[0], normal[1], normal[2]];
    if (upward[1] < ROOF_WINDOW_MIN_NORMAL_Y) {
      unplaced = unplaced ?? `La fenêtre de toit ${id} tombe sur un pan vertical de la toiture.`;
      continue;
    }
    const horizontal = Math.hypot(upward[0], upward[2]);
    if (horizontal < 1e-6)
      return {
        error: `La fenêtre de toit ${id} tombe sur un pan horizontal de la toiture : le châssis ne peut pas s'y poser.`,
      };
    const centerY = roofFaceHeightAt(vertices, face, window.center[0], window.center[1]);
    if (!Number.isFinite(centerY)) {
      unplaced = unplaced ?? `La fenêtre de toit ${id} tombe sur un pan vertical de la toiture.`;
      continue;
    }
    // Basis of the roof face: `up` climbs the slope, `across` stays horizontal, so
    // the printed width is read across the slope and the height along it.
    const up: [number, number, number] = [
      (-upward[1] * upward[0]) / horizontal,
      horizontal,
      (-upward[1] * upward[2]) / horizontal,
    ];
    const across: [number, number, number] = [-upward[2] / horizontal, 0, upward[0] / horizontal];
    const frame = {
      faceIndex,
      center: [window.center[0], centerY, window.center[1]] as [number, number, number],
      normal: upward,
      up,
      across,
    } satisfies Omit<RoofWindowFrame, 'corners'>;
    const halfAcross = window.width / 2,
      halfUp = window.height / 2;
    const corners: [number, number, number][] = [
      roofWindowPoint(frame, -halfAcross, -halfUp),
      roofWindowPoint(frame, halfAcross, -halfUp),
      roofWindowPoint(frame, halfAcross, halfUp),
      roofWindowPoint(frame, -halfAcross, halfUp),
    ];
    const plan = corners.map((corner) => [corner[0], corner[2]] as Point2);
    if (
      !polygonInsidePolygon(plan, outline) ||
      plan.some((corner) => distanceToPolygonBoundary(corner, outline) < ROOF_WINDOW_EDGE_MARGIN)
    ) {
      overflow = `La fenêtre de toit ${id} déborde du pan qui la porte : son châssis doit rester à ${ROOF_WINDOW_EDGE_MARGIN * 1000} mm des arêtes.`;
      continue;
    }
    return { frame: { ...frame, corners } };
  }
  return { error: overflow ?? unplaced ?? `Aucun pan ne porte la fenêtre de toit ${id}.` };
}

/** Distance from a plan point to the closest edge of a plan polygon. */
export function distanceToPolygonBoundary(point: Point2, polygon: Point2[]): number {
  let closest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length];
    const edge: Point2 = [b[0] - a[0], b[1] - a[1]];
    const lengthSquared = edge[0] * edge[0] + edge[1] * edge[1];
    const along =
      lengthSquared < 1e-12
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((point[0] - a[0]) * edge[0] + (point[1] - a[1]) * edge[1]) / lengthSquared,
            ),
          );
    closest = Math.min(
      closest,
      Math.hypot(point[0] - a[0] - along * edge[0], point[1] - a[1] - along * edge[1]),
    );
  }
  return closest;
}

function isFinitePoint(point: Point2): boolean {
  return (
    Array.isArray(point) &&
    point.length === 2 &&
    point.every((component) => Number.isFinite(component))
  );
}

/** SAT on convex footprints. Mere contact is allowed; penetration is not. */
export function polygonsOverlap(a: Point2[], b: Point2[], epsilon = 0.002): boolean {
  for (const polygon of [a, b])
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i],
        q = polygon[(i + 1) % polygon.length];
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (length < 0.000001) continue;
      const axis: Point2 = [-(q[1] - p[1]) / length, (q[0] - p[0]) / length];
      const ap = a.map((v) => v[0] * axis[0] + v[1] * axis[1]),
        bp = b.map((v) => v[0] * axis[0] + v[1] * axis[1]);
      if (
        Math.min(Math.max(...ap), Math.max(...bp)) - Math.max(Math.min(...ap), Math.min(...bp)) <=
        epsilon
      )
        return false;
    }
  return true;
}

function clipConvex(subject: Point2[], convex: Point2[]): Point2[] {
  let output = subject;
  for (let i = 0; i < convex.length; i++) {
    const a = convex[i];
    const b = convex[(i + 1) % convex.length];
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const side = (p: Point2) => ex * (p[1] - a[1]) - ez * (p[0] - a[0]);
    const input = output;
    output = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j];
      const q = input[(j + 1) % input.length];
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) output.push(p);
      if (sp >= 0 !== sq >= 0) {
        const t = sp / (sp - sq);
        output.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
    if (output.length < 3) return [];
  }
  return output;
}

/** Exact overlap area shared by two simple polygons (convex or concave). */
export function polygonOverlapArea(a: Point2[], b: Point2[]): number {
  if (a.length < 3 || b.length < 3) return 0;
  const ba = bounds(a);
  const bb = bounds(b);
  if (ba.maxX <= bb.minX || bb.maxX <= ba.minX || ba.maxZ <= bb.minZ || bb.maxZ <= ba.minZ)
    return 0;
  const flat: number[] = [];
  for (const [x, z] of b) flat.push(x, z);
  const indices = earcut(flat);
  let total = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const p0 = b[indices[i]];
    const p1 = b[indices[i + 1]];
    const p2 = b[indices[i + 2]];
    const tri: Point2[] =
      (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]) >= 0
        ? [p0, p1, p2]
        : [p0, p2, p1];
    const clipped = clipConvex(a, tri);
    if (clipped.length >= 3) total += polygonArea(clipped);
  }
  return total;
}

export function pointSegmentDistance(point: Point2, a: Point2, b: Point2) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const t = Math.max(
    0,
    Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)),
  );
  return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dz);
}

/** Lowest and highest floors, above the level, of the rooms a wall touches. */
export function wallFloorSpan(wall: Wall, level: Level) {
  const touching = level.rooms
    .filter((room) =>
      room.polygon.some((a, i) => {
        const b = room.polygon[(i + 1) % room.polygon.length];
        return (
          Math.min(
            pointSegmentDistance(a, wall.start, wall.end),
            pointSegmentDistance(b, wall.start, wall.end),
            pointSegmentDistance(wall.start, a, b),
            pointSegmentDistance(wall.end, a, b),
          ) <=
          wall.thickness / 2 + 0.015
        );
      }),
    )
    .map((room) => room.floorOffset ?? 0);
  return touching.length
    ? { bottom: Math.min(...touching), openingBase: Math.max(...touching) }
    : { bottom: 0, openingBase: 0 };
}
