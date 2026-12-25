import { VISITOR_CLEARANCE, VISITOR_RADIUS } from '../model/visitor';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import type { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import type { HouseProject, Level, Point2, ProjectSite, Stair, Wall } from '../model/types';
import {
  alongWall,
  bounds,
  distanceToPolygonBoundary,
  floorElevationAt,
  groundElevationAt,
  groundLevel,
  pointInPolygon,
} from '../model/geometry';
import { HABITABLE_HEIGHT } from '../model/ceiling';
import { stairFootprint, stairLayout, stairUnderside } from '../model/stairGeometry';
import { ELLIPSOID_HALF_HEIGHT } from './walkCamera';
import type { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';

/** The viewpoint changes, while the visitor's collision body stays on the floor. */
export function applyEyeHeight(
  camera: UniversalCamera,
  level: Level,
  requested: number,
  ground = floorElevationAt(level, [camera.position.x, camera.position.z]),
) {
  const height = Math.max(
    0.85,
    Math.min(level.ceilingHeight - 0.1, Number.isFinite(requested) ? requested : 1.65),
  );
  camera.metadata = { ...camera.metadata, eyeHeight: height };
  camera.position.y = ground + height;
  camera.ellipsoidOffset.y = 2 * ELLIPSOID_HALF_HEIGHT - height;
  camera.cameraDirection.setAll(0);
  return height;
}

function distanceToWall(point: Point2, wall: Pick<Wall, 'start' | 'end'>) {
  const dx = wall.end[0] - wall.start[0],
    dz = wall.end[1] - wall.start[1];
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared
    ? Math.max(
        0,
        Math.min(
          1,
          ((point[0] - wall.start[0]) * dx + (point[1] - wall.start[1]) * dz) / lengthSquared,
        ),
      )
    : 0;
  return Math.hypot(point[0] - wall.start[0] - t * dx, point[1] - wall.start[1] - t * dz);
}

/** Inside a plan polygon, or closer to it than a visitor's clearance. */
const touches = (point: Point2, polygon: Point2[]) =>
  pointInPolygon(point, polygon) || distanceToPolygonBoundary(point, polygon) <= VISITOR_CLEARANCE;

/** Under an open flight, only its part under 1.80 m is. */
const stairInTheWay = (stair: Stair, point: Point2) =>
  stair.open
    ? stairLayout(stair).treads.some(
        (tread) => stairUnderside(stair, tread) < HABITABLE_HEIGHT && touches(point, tread.polygon),
      )
    : touches(point, stairFootprint(stair));

/**
 * Pick a clear floor location, never the footprint of a wall or a doorway, nor a stairwell
 * (nothing to stand on), a flight (inside its treads, or too low under them) or a room
 * without viewpoint (under 1.80 m everywhere).
 */
export function isVisitDestination(level: Level, point: Point2) {
  return (
    point.every(Number.isFinite) &&
    !(level.floorVoids ?? []).some((hole) => touches(point, hole)) &&
    !(level.stairs ?? []).some((stair) => stairInTheWay(stair, point)) &&
    pointInPolygon(point, level.outline) &&
    level.rooms.some((room) => room.viewpoint && pointInPolygon(point, room.polygon)) &&
    level.walls.every(
      (wall) => distanceToWall(point, wall) > wall.thickness / 2 + VISITOR_CLEARANCE,
    )
  );
}

/** Standing in the way of the closed leaves of an opening. */
export function standsInOpening(level: Level, openingId: string, point: Point2): boolean {
  for (const wall of level.walls) {
    const opening = wall.openings?.find((o) => o.id === openingId);
    if (!opening) continue;
    const start = alongWall(wall, opening.offset);
    const end = alongWall(wall, opening.offset + opening.width);
    return distanceToWall(point, { start, end }) < wall.thickness / 2 + VISITOR_RADIUS;
  }
  return false;
}

/** The visit may leave the house onto the parcel; without a site, the outline is the limit. */
export function isVisitArea(level: Level, site: ProjectSite | undefined, point: Point2) {
  return pointInPolygon(point, site?.boundary ?? level.outline);
}

/** A parcel point clear of walls, where the visit may stand outside the house. */
export function isParcelDestination(level: Level, site: ProjectSite | undefined, point: Point2) {
  return (
    point.every(Number.isFinite) &&
    !!site &&
    !pointInPolygon(point, level.outline) &&
    pointInPolygon(point, site.boundary) &&
    level.walls.every(
      (wall) => distanceToWall(point, wall) > wall.thickness / 2 + VISITOR_CLEARANCE,
    )
  );
}

/** Where the headset may teleport: a free floor, or from the ground floor the plot around it. */
export const isHeadsetDestination = (
  scene: Scene,
  project: HouseProject,
  level: Level,
  point: Point2,
) =>
  isSceneVisitDestination(scene, level, point) ||
  (level.id === groundLevel(project).id &&
    isParcelDestination(level, project.site, point) &&
    !furnitureInTheWay(scene, point, groundElevationAt(level, project.site, point)));

export function isSceneVisitDestination(scene: Scene, level: Level, point: Point2) {
  if (!isVisitDestination(level, point)) return false;
  return !furnitureInTheWay(scene, point, floorElevationAt(level, point));
}

/** Whether a piece stands where a visitor would, their feet at the height `floor`. */
function furnitureInTheWay(scene: Scene, point: Point2, floor: number) {
  return scene.meshes.some((mesh) => {
    if (mesh.metadata?.kind !== 'furniture' || !mesh.checkCollisions || !mesh.isEnabled())
      return false;
    mesh.computeWorldMatrix(true);
    const box = mesh.getBoundingInfo().boundingBox;
    if (box.maximumWorld.y < floor + 0.01 || box.minimumWorld.y > floor + 1.6) return false;
    const dx = point[0] - Math.max(box.minimumWorld.x, Math.min(point[0], box.maximumWorld.x));
    const dz = point[1] - Math.max(box.minimumWorld.z, Math.min(point[1], box.maximumWorld.z));
    const radius = VISITOR_CLEARANCE;
    if (dx * dx + dz * dz >= radius ** 2) return false;
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    const indices = mesh.getIndices();
    if (!positions || !indices) return true;
    // Test the rendered footprint, including concave upholstery and rotated boxes.
    // A world AABB alone also fills the empty corner of an L-shaped sofa.
    const vertices: Point2[] = [];
    for (let i = 0; i < positions.length; i += 3) {
      const world = Vector3.TransformCoordinates(
        Vector3.FromArray(positions, i),
        mesh.getWorldMatrix(),
      );
      vertices.push([world.x, world.z]);
    }
    for (let i = 0; i < indices.length; i += 3) {
      const triangle = [vertices[indices[i]], vertices[indices[i + 1]], vertices[indices[i + 2]]];
      if (pointInPolygon(point, triangle)) return true;
      if (
        triangle.some((a, j) => {
          const b = triangle[(j + 1) % 3];
          return distanceToWall(point, { start: a, end: b }) < radius;
        })
      )
        return true;
    }
    return false;
  });
}

export function findVisitDestination(
  scene: Scene,
  level: Level,
  preferred: Point2,
): Point2 | undefined {
  if (isSceneVisitDestination(scene, level, preferred)) return preferred;
  for (let radius = 0.35; radius < 3; radius += 0.35)
    for (let i = 0; i < 16; i++) {
      const point: Point2 = [
        preferred[0] + Math.cos((i * Math.PI) / 8) * radius,
        preferred[1] + Math.sin((i * Math.PI) / 8) * radius,
      ];
      if (isSceneVisitDestination(scene, level, point)) return point;
    }
  return undefined;
}

/** Positive half-space is clipped by Babylon: keep everything below this local height. */
export function sectionPlane(level: Level, height: number | undefined): Plane | null {
  return height !== undefined && Number.isFinite(height)
    ? new Plane(0, 1, 0, -(level.elevation + Math.max(0.1, Math.min(level.ceilingHeight, height))))
    : null;
}

/** Determine the exterior side from the outline, including concave house footprints. */
export function wallFacesCamera(level: Level, wall: Wall, camera: Point2) {
  const dx = wall.end[0] - wall.start[0],
    dz = wall.end[1] - wall.start[1];
  const length = Math.hypot(dx, dz);
  if (!length) return false;
  const midpoint: Point2 = [(wall.start[0] + wall.end[0]) / 2, (wall.start[1] + wall.end[1]) / 2];
  let nx = -dz / length,
    nz = dx / length;
  const offset = wall.thickness / 2 + 0.05;
  if (pointInPolygon([midpoint[0] + nx * offset, midpoint[1] + nz * offset], level.outline)) {
    nx = -nx;
    nz = -nz;
  }
  return nx * (camera[0] - midpoint[0]) + nz * (camera[1] - midpoint[1]) > 0;
}

/** A return shorter than this never frames the view: it lowers with its facade. */
export const RETURN_MAX_LENGTH = 1;

/** Whether `other` ends on `wall`'s body: it is what the wall joins. */
export function wallJoins(wall: Wall, other: Wall) {
  if (wall.id === other.id) return false;
  const reach = Math.max(wall.thickness, other.thickness);
  return [other.start, other.end].some((point) => distanceToWall(point, wall) <= reach);
}

/**
 * A short return seen edge-on still stands in front of the rooms: the sides of a
 * recessed entrance, for instance. It is lowered with the facade it extends, and
 * only then: lowered beside walls that stay full height it would leave a hole in
 * the wall run. `loweredNeighbours` says whether a wall it joins is lowered.
 */
export function wallHidesInterior(
  level: Level,
  wall: Wall,
  camera: Point2,
  loweredNeighbours: boolean,
) {
  if (!loweredNeighbours) return false;
  if (Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]) > RETURN_MAX_LENGTH)
    return false;
  const [cx, cz] = bounds(level.outline).center;
  const mx = (wall.start[0] + wall.end[0]) / 2 - cx,
    mz = (wall.start[1] + wall.end[1]) / 2 - cz;
  return mx * (camera[0] - cx) + mz * (camera[1] - cz) > 0;
}
