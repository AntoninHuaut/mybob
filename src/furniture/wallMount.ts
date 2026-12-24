import { floorElevationAt, pointInPolygon, wallLength } from '../model/geometry';
import type { Level, Point2, Room, Wall } from '../model/types';
import { polygonsOverlap, wallSolids } from './checks';
import { localToWorld } from './localFrame';
import { footprintParts, type FurnitureItem, type FurnitureKind } from './model';
import { buildingChecker } from './placement';

const EPS = 0.002;
/** How far behind the piece its wall is looked for. */
const BEHIND = 0.01;
const STEP = 0.02;
/** Outside the rooms, a façade further than this is not meant. */
const FACADE_REACH = 1.5;

const HUNG = new Set<FurnitureKind>(['wall-plate', 'wall-light', 'electrical-panel']);
/** A piece that only stands against a wall, its front to the room. */
export const hangsOnWall = ({ kind }: Pick<FurnitureItem, 'kind'>) => HUNG.has(kind);

type Side = 1 | -1;

/** The piece flat against one side of `wall`, `along` metres from its start. */
function against(item: FurnitureItem, wall: Wall, side: Side, along: number): FurnitureItem {
  const length = wallLength(wall);
  const tangent = [(wall.end[0] - wall.start[0]) / length, (wall.end[1] - wall.start[1]) / length];
  const normal = [-tangent[1] * side, tangent[0] * side];
  const off = wall.thickness / 2 + item.depth / 2;
  return {
    ...item,
    position: [
      wall.start[0] + tangent[0] * along + normal[0] * off,
      wall.start[1] + tangent[1] * along + normal[1] * off,
    ],
    rotation: Math.atan2(normal[0], normal[1]),
  };
}

/** Whether a piece has solid wall behind it over its whole size, and nothing else hung there. */
function hangChecker(level: Level, existing: FurnitureItem[]) {
  const issues = buildingChecker(level);
  const solids = wallSolids(level);
  const base = (item: FurnitureItem) =>
    floorElevationAt(level, item.position) - level.elevation + (item.elevation ?? 0);
  const hung = existing
    .filter(hangsOnWall)
    .map((item) => ({ bottom: base(item), height: item.height, parts: footprintParts(item) }));
  return (item: FurnitureItem) => {
    if (issues(item).length) return false;
    const bottom = base(item);
    const top = bottom + item.height;
    const backed = [-1, 1].every((side) => {
      const probe = localToWorld(item, side * (item.width / 2 - EPS), -item.depth / 2 - BEHIND);
      return solids.some(
        (solid) =>
          solid.bottom <= bottom + EPS &&
          solid.top >= top - EPS &&
          pointInPolygon(probe, solid.polygon),
      );
    });
    const parts = footprintParts(item);
    return (
      backed &&
      !hung.some(
        (other) =>
          other.bottom < top - EPS &&
          other.bottom + other.height > bottom + EPS &&
          parts.some((part) => other.parts.some((taken) => polygonsOverlap(part, taken))),
      )
    );
  };
}

/**
 * The piece on the free stretch of wall nearest to `at`, facing it: a door or another plate moves it
 * along, and it stays in `room`. None when no wall there can hold it.
 */
export function hangOnWall(
  item: FurnitureItem,
  level: Level,
  existing: FurnitureItem[],
  at: Point2,
  room: Room | undefined = level.rooms.find(({ polygon }) => pointInPolygon(at, polygon)),
): FurnitureItem | undefined {
  const fits = hangChecker(level, existing);
  const inReach = (candidate: FurnitureItem) => {
    const front = localToWorld(candidate, 0, item.depth / 2 + 0.05);
    return room
      ? pointInPolygon(front, room.polygon)
      : !level.rooms.some(({ polygon }) => pointInPolygon(front, polygon));
  };
  let nearest = room ? Infinity : FACADE_REACH;
  let found: FurnitureItem | undefined;
  for (const wall of level.walls) {
    const length = wallLength(wall);
    const [dx, dz] = [wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]];
    const along = ((at[0] - wall.start[0]) * dx + (at[1] - wall.start[1]) * dz) / length;
    const start = Math.min(length, Math.max(0, along));
    for (const side of [1, -1] as const)
      for (let slide = 0; slide <= length; slide += STEP) {
        const candidates = [start - slide, start + slide]
          .filter((spot) => spot >= 0 && spot <= length)
          .map((spot) => against(item, wall, side, spot))
          .map((candidate) => ({
            candidate,
            distance: Math.hypot(candidate.position[0] - at[0], candidate.position[1] - at[1]),
          }))
          .sort((a, b) => a.distance - b.distance);
        // Further along this wall is further away.
        if (!candidates.length || candidates[0].distance >= nearest) break;
        const fit = candidates.find(({ candidate }) => inReach(candidate) && fits(candidate));
        if (!fit) continue;
        if (fit.distance < nearest) [found, nearest] = [fit.candidate, fit.distance];
        break;
      }
  }
  return found;
}
