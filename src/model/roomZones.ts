import { alongWall, bounds, pointInPolygon, wallLength } from './geometry';
import type { Level, Point2 } from './types';

/** Inside a wall, a door frame or a threshold: `litZones` shares it between its two sides. */
export const WALL_ZONE = 0;
export const OUTSIDE_ZONE = 1;
const FIRST_ROOM_ZONE = 2;
const LAST_ZONE = 255;
export const ZONE_COUNT = LAST_ZONE + 1;

/** Finer than the thinnest partition, so that one always parts the rooms on its sides. */
const STEP = 0.04;
const MAX_SIDE = 2048;
const MARGIN = 0.3;
/** A gap this close to a room is a tracing gap of its wall, not a porch. */
const GAP = 0.25;
/** Rooms must touch over this length to be one space: two corners meeting are not. */
const OPENING = 0.2;
/** Under this height a wall lets the light of a ceiling pass over it. */
const LOW_WALL = 1.9;

/** Plan of the spaces a light fills, one byte per square of `step` metres. */
export interface RoomZones {
  origin: Point2;
  step: number;
  width: number;
  height: number;
  data: Uint8Array;
}

export function zoneAt({ origin, step, width, height, data }: RoomZones, [x, z]: Point2): number {
  const column = Math.floor((x - origin[0]) / step);
  const row = Math.floor((z - origin[1]) / step);
  return column < 0 || row < 0 || column >= width || row >= height
    ? OUTSIDE_ZONE
    : data[row * width + column];
}

/**
 * The squares of the plan with each wall one given to the nearest space: a door frame, or the
 * edge of a wall that a square overlaps, is lit from its own side only.
 */
export function litZones({ width, height, data }: RoomZones): Uint8Array {
  const lit = data.slice();
  let front: number[] = [];
  lit.forEach((zone, at) => zone !== WALL_ZONE && front.push(at));
  while (front.length) {
    const next: number[] = [];
    for (const at of front) {
      const column = at % width;
      for (const [inside, beside] of [
        [column > 0, at - 1],
        [column < width - 1, at + 1],
        [at >= width, at - width],
        [at < width * (height - 1), at + width],
      ] as const)
        if (inside && lit[beside] === WALL_ZONE) {
          lit[beside] = lit[at];
          next.push(beside);
        }
    }
    front = next;
  }
  return lit;
}

/** Rooms that no wall separates share a zone; `lightPortals` finds the openings between two of them. */
export function roomZones(level: Level): RoomZones {
  const rooms = level.rooms.slice(0, LAST_ZONE - FIRST_ROOM_ZONE + 1);
  const box = bounds([...level.outline, ...rooms.flatMap((room) => room.polygon)]);
  const step = Math.max(STEP, (Math.max(box.width, box.depth) + 2 * MARGIN) / MAX_SIDE);
  const origin: Point2 = [
    box.center[0] - box.width / 2 - MARGIN,
    box.center[1] - box.depth / 2 - MARGIN,
  ];
  const width = Math.ceil((box.width + 2 * MARGIN) / step);
  const height = Math.ceil((box.depth + 2 * MARGIN) / step);
  // Until the end, a zone is the place of its room; a gap is what no room nor wall covers.
  const data = new Uint8Array(width * height).fill(OUTSIDE_ZONE);
  const fill = (polygon: Point2[], zone: number) => {
    const area = bounds(polygon);
    const from = (axis: 0 | 1, size: number) =>
      Math.max(0, Math.floor((area.center[axis] - size / 2 - origin[axis]) / step));
    const to = (axis: 0 | 1, size: number, last: number) =>
      Math.min(last, Math.ceil((area.center[axis] + size / 2 - origin[axis]) / step));
    for (let row = from(1, area.depth); row < to(1, area.depth, height); row++)
      for (let column = from(0, area.width); column < to(0, area.width, width); column++)
        if (
          pointInPolygon(
            [origin[0] + (column + 0.5) * step, origin[1] + (row + 0.5) * step],
            polygon,
          )
        )
          data[row * width + column] = zone;
  };
  rooms.forEach((room, index) => fill(room.polygon, FIRST_ROOM_ZONE + index));

  const joined = rooms.map((_, index) => index);
  const root = (index: number): number =>
    joined[index] === index ? index : (joined[index] = root(joined[index]));
  const join = (a: number, b: number) => (joined[root(a)] = root(b));
  const low = level.walls.filter((wall) => wall.height !== undefined && wall.height < LOW_WALL);
  for (const wall of level.walls) {
    if (low.includes(wall)) continue;
    const half = wall.thickness / 2;
    const length = wallLength(wall);
    fill(
      [
        alongWall(wall, 0, half),
        alongWall(wall, length, half),
        alongWall(wall, length, -half),
        alongWall(wall, 0, -half),
      ],
      WALL_ZONE,
    );
  }
  const contacts = new Map<number, number>();
  const touch = (a: number, b: number, length: number) => {
    if (a === b || a < FIRST_ROOM_ZONE || b < FIRST_ROOM_ZONE) return;
    const pair = Math.min(a, b) * 256 + Math.max(a, b);
    const total = (contacts.get(pair) ?? 0) + length;
    contacts.set(pair, total);
    if (total >= OPENING) join(a - FIRST_ROOM_ZONE, b - FIRST_ROOM_ZONE);
  };
  for (let row = 0; row < height; row++)
    for (let column = 0; column < width; column++) {
      const at = row * width + column;
      if (column + 1 < width) touch(data[at], data[at + 1], step);
      if (row + 1 < height) touch(data[at], data[at + width], step);
    }
  const zones: RoomZones = { origin, step, width, height, data };
  for (const wall of low)
    for (let along = step; along < wallLength(wall); along += step) {
      const side = (normal: number) =>
        zoneAt(zones, alongWall(wall, along, normal * (wall.thickness / 2 + 2 * step)));
      touch(side(1), side(-1), step);
    }

  const reach = Math.round(GAP / step);
  const known = data.slice();
  for (let row = 0; row < height; row++)
    for (let column = 0; column < width; column++) {
      const at = row * width + column;
      if (known[at] >= FIRST_ROOM_ZONE)
        data[at] = FIRST_ROOM_ZONE + root(known[at] - FIRST_ROOM_ZONE);
      else if (known[at] === OUTSIDE_ZONE) {
        const point: Point2 = [origin[0] + (column + 0.5) * step, origin[1] + (row + 0.5) * step];
        const beside = [
          [0, reach],
          [0, -reach],
          [reach, 0],
          [-reach, 0],
        ].some(([dx, dz]) => {
          const [c, r] = [column + dx, row + dz];
          return (
            c >= 0 && r >= 0 && c < width && r < height && known[r * width + c] >= FIRST_ROOM_ZONE
          );
        });
        if (beside && pointInPolygon(point, level.outline)) data[at] = WALL_ZONE;
      }
    }
  return zones;
}
