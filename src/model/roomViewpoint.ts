import { ceilingHeightAt, ceilingTriangles, HABITABLE_HEIGHT, isWalkableRoom } from './ceiling';
import { distanceToPolygonBoundary, pointInPolygon } from './geometry';
import type { Level, Point2, Room } from './types';
import { VISITOR_CLEARANCE } from './visitor';
import { interiorViewpoint } from './wallChain';

type Floor = Pick<Room, 'polygon' | 'floorOffset'>;

/** Whether the ceiling is at least 1.80 m above the room's floor at `point`. */
export const standsUpright = (level: Level, room: Floor, point: Point2) =>
  ceilingHeightAt(level, point) - (room.floorOffset ?? 0) >= HABITABLE_HEIGHT;

/** Points spread over the part of a room under at least 1.80 m of ceiling. */
export function headroomCandidates(level: Level, room: Floor): Point2[] {
  const candidates: Point2[] = [];
  const limit = HABITABLE_HEIGHT + (room.floorOffset ?? 0);
  for (const triangle of ceilingTriangles(level, room.polygon)) {
    const high: Point2[] = [];
    for (let i = 0; i < 3; i++) {
      const a = triangle[i];
      const b = triangle[(i + 1) % 3];
      if (a[1] >= limit) high.push([a[0], a[2]]);
      if ((a[1] < limit && b[1] > limit) || (a[1] > limit && b[1] < limit)) {
        const t = (limit - a[1]) / (b[1] - a[1]);
        high.push([a[0] + t * (b[0] - a[0]), a[2] + t * (b[2] - a[2])]);
      }
    }
    if (high.length < 3) continue;
    const centre: Point2 = [
      high.reduce((sum, point) => sum + point[0], 0) / high.length,
      high.reduce((sum, point) => sum + point[1], 0) / high.length,
    ];
    candidates.push(centre);
    for (const vertex of high)
      for (const fraction of [0.25, 0.5, 0.75])
        candidates.push([
          centre[0] + fraction * (vertex[0] - centre[0]),
          centre[1] + fraction * (vertex[1] - centre[1]),
        ]);
  }
  return candidates;
}

/**
 * `room` with the viewpoint its headroom calls for: none when its whole floor is under
 * 1.80 m (the visit never goes there), else the one it has if upright, else a new one.
 * Without `level`, the ceiling is flat. A flat room too narrow to walk is refused; under a
 * slope with no standing point to be found, the room stays without one for the validation
 * to report.
 */
export function roomWithViewpoint(level: Level | undefined, room: Room): Room {
  const { viewpoint, ...rest } = room;
  if (level && !isWalkableRoom(level, room)) return viewpoint ? rest : room;
  if (viewpoint && (!level || standsUpright(level, room, viewpoint))) return room;
  const centre = interiorViewpoint(room.polygon);
  const found =
    !level || standsUpright(level, room, centre)
      ? centre
      : headroomCandidates(level, room).find(
          (point) =>
            pointInPolygon(point, room.polygon) &&
            distanceToPolygonBoundary(point, room.polygon) > VISITOR_CLEARANCE &&
            standsUpright(level, room, point),
        );
  return found ? { ...rest, viewpoint: found } : rest;
}

/**
 * `level` after an edit of its ceiling or heights: each room's viewpoint matches its
 * headroom, and a visit starting in a room nobody walks moves to the first one that is.
 * The same level when nothing changes.
 */
export function withRoomViewpoints(level: Level): Level {
  const rooms = level.rooms.map((room) => roomWithViewpoint(level, room));
  const start = rooms.find((r) => pointInPolygon(level.spawn.position, r.polygon));
  const upright = rooms.find((r) => r.viewpoint)?.viewpoint;
  const spawn =
    start && !start.viewpoint && upright ? { ...level.spawn, position: upright } : level.spawn;
  if (spawn === level.spawn && rooms.every((room, i) => room === level.rooms[i])) return level;
  return { ...level, rooms, spawn };
}
