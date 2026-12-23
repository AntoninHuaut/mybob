import { alongWall, wallFloorSpan } from './geometry';
import { hasGlass } from './openingCatalogue';
import { WALL_ZONE, zoneAt, type RoomZones } from './roomZones';
import type { Level, Opening, Point2, Wall } from './types';

/** The frame's own width, which stays opaque. */
const FRAME = 0.04;
/** How far off the wall's faces the zone of each side is read. */
const BESIDE = 0.12;
/** A narrower gap lights nothing. */
const MIN_GAP = 0.01;

/** An opening between two light zones. */
export interface LightPortal {
  wall: Wall;
  opening: Opening;
  zones: [number, number];
  /** World height its sill is counted from. */
  base: number;
}

/** 0 closed, 1 open for the leaf; 0 raised, 1 lowered for the shutter. */
export interface OpeningProgress {
  door: number;
  shutter: number;
}

/** The upright rectangle light goes through, from `a` to `b` on the plan. */
export interface LightGap {
  a: Point2;
  b: Point2;
  bottom: number;
  top: number;
}

export function lightPortals(level: Level, zones: RoomZones): LightPortal[] {
  return level.walls.flatMap((wall) => {
    if (!wall.openings?.length) return [];
    const base = level.elevation + wallFloorSpan(wall, level).openingBase;
    return wall.openings.flatMap((opening) => {
      const side = (normal: 1 | -1) =>
        zoneAt(
          zones,
          alongWall(
            wall,
            opening.offset + opening.width / 2,
            normal * (wall.thickness / 2 + BESIDE),
          ),
        );
      const [front, back] = [side(1), side(-1)];
      if (front === back || front === WALL_ZONE || back === WALL_ZONE) return [];
      return [{ wall, opening, zones: [front, back] as [number, number], base }];
    });
  });
}

/** What the leaf and the shutter leave uncovered, if anything. */
export function lightGap(
  { wall, opening, base }: LightPortal,
  { door, shutter }: OpeningProgress,
): LightGap | undefined {
  const { width, height, kind } = opening;
  let [from, to, top] = [0, width, height];
  if (kind === 'garage') top = height * door;
  else if (kind !== 'passage' && !hasGlass(opening)) {
    const leaf = Math.cos((door * Math.PI) / 2) * width;
    if (kind === 'door' && opening.leaves === 2) [from, to] = [leaf / 2, width - leaf / 2];
    else {
      const free = kind === 'sliding' ? (width * door) / 2 : width - leaf;
      // A leaf frees the side away from its hinge; a sliding panel, the side it rests on.
      if ((opening.hinge === 'end') === (kind === 'sliding')) from = width - free;
      else to = free;
    }
  }
  top = Math.min(top, height * (1 - shutter));
  from = Math.max(from, FRAME);
  to = Math.min(to, width - FRAME);
  if (to - from < MIN_GAP || top < MIN_GAP) return undefined;
  const bottom = base + (opening.sill ?? 0);
  return {
    a: alongWall(wall, opening.offset + from),
    b: alongWall(wall, opening.offset + to),
    bottom,
    top: bottom + top,
  };
}
