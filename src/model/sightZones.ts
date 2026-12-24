import {
  alongWall,
  bounds,
  pointInPolygon,
  wallFloorSpan,
  wallJunctionSpan,
  wallLength,
} from './geometry';
import { hasGlass } from './openingCatalogue';
import { OUTSIDE_ZONE, WALL_ZONE, zoneAt, type RoomZones } from './roomZones';
import type { Level, Opening, Point2, Wall } from './types';

const FIRST_SPACE = 2;
const LAST_SPACE = 255;
/** Under half the thinnest partition: even a slanted one parts the squares on its sides. */
const STEP = 0.025;
const MAX_SIDE = 2048;
const MARGIN = 0.3;
/** How far from a wall's face the space of an opening is looked for: a lining wall may cover it. */
const REACH = 0.8;

/** An opening the eye may see through, between two spaces. */
export interface SightLink {
  id: string;
  zones: [number, number];
  /** Its corners on both faces of its wall, `bottom` and `top` in world height. */
  corners: Point2[];
  bottom: number;
  top: number;
  /** Hides what is behind it while its leaf is shut. */
  closable: boolean;
}

export interface SightZones {
  zones: RoomZones;
  links: SightLink[];
}

/** A solid leaf fills its frame; sliding panels leave a gap at the floor. */
const isClosable = (opening: Opening) =>
  opening.kind === 'garage' ||
  (opening.kind === 'door' && !hasGlass(opening) && opening.leafDesign !== 'glazed-strip');

/**
 * The spaces of a level that only its openings join, for the eye: unlike `roomZones`, a wall
 * that stops under the ceiling parts nothing, and the smallest gap between two walls joins.
 */
export function sightZones(level: Level): SightZones {
  const parting = level.walls.filter(
    (wall) =>
      wallLength(wall) > 1e-6 && (wall.height ?? level.ceilingHeight) >= level.ceilingHeight - 1e-3,
  );
  const box = bounds([...level.outline, ...level.walls.flatMap((wall) => [wall.start, wall.end])]);
  const step = Math.max(STEP, (Math.max(box.width, box.depth) + 2 * MARGIN) / MAX_SIDE);
  const origin: Point2 = [box.minX - MARGIN, box.minZ - MARGIN];
  const width = Math.ceil((box.width + 2 * MARGIN) / step);
  const height = Math.ceil((box.depth + 2 * MARGIN) / step);
  const UNKNOWN = LAST_SPACE;
  const data = new Uint8Array(width * height).fill(UNKNOWN);
  const zones: RoomZones = { origin, step, width, height, data };
  const centre = (at: number): Point2 => [
    origin[0] + ((at % width) + 0.5) * step,
    origin[1] + (Math.floor(at / width) + 0.5) * step,
  ];
  for (const wall of parting) {
    const [from, to] = wallJunctionSpan(wall, level.walls);
    const half = wall.thickness / 2;
    const shape = bounds(
      [from, to].flatMap((along) => [alongWall(wall, along, half), alongWall(wall, along, -half)]),
    );
    const length = wallLength(wall);
    const [ux, uz] = [
      (wall.end[0] - wall.start[0]) / length,
      (wall.end[1] - wall.start[1]) / length,
    ];
    const cell = (value: number, axis: 0 | 1, last: number) =>
      Math.min(last, Math.max(0, Math.floor((value - origin[axis]) / step)));
    for (let row = cell(shape.minZ, 1, height - 1); row <= cell(shape.maxZ, 1, height - 1); row++)
      for (let col = cell(shape.minX, 0, width - 1); col <= cell(shape.maxX, 0, width - 1); col++) {
        const [x, z] = centre(row * width + col);
        const along = (x - wall.start[0]) * ux + (z - wall.start[1]) * uz;
        const across = (z - wall.start[1]) * ux - (x - wall.start[0]) * uz;
        if (along >= from && along <= to && Math.abs(across) <= half)
          data[row * width + col] = WALL_ZONE;
      }
  }

  let next = FIRST_SPACE;
  const fill = (start: number): number[] => {
    data[start] = OUTSIDE_ZONE;
    const cells = [start];
    for (let i = 0; i < cells.length; i++) {
      const col = cells[i] % width;
      const row = (cells[i] - col) / width;
      for (let r = Math.max(0, row - 1); r <= Math.min(height - 1, row + 1); r++)
        for (let c = Math.max(0, col - 1); c <= Math.min(width - 1, col + 1); c++) {
          const at = r * width + c;
          if (data[at] !== UNKNOWN) continue;
          data[at] = OUTSIDE_ZONE;
          cells.push(at);
        }
    }
    return cells;
  };
  for (let at = 0; at < data.length; at++) {
    if (data[at] !== UNKNOWN) continue;
    const cells = fill(at);
    // No ceiling covers what the outline leaves out; past the last number, a space is never hidden.
    if (next < LAST_SPACE && cells.every((cell) => pointInPolygon(centre(cell), level.outline))) {
      for (const cell of cells) data[cell] = next;
      next++;
    }
  }
  return { zones, links: parting.flatMap((wall) => sightLinks(wall, level, zones)) };
}

function sightLinks(wall: Wall, level: Level, zones: RoomZones): SightLink[] {
  if (!wall.openings?.length) return [];
  const base = level.elevation + wallFloorSpan(wall, level).openingBase;
  const half = wall.thickness / 2;
  return wall.openings.flatMap((opening) => {
    const { offset, width } = opening;
    const columns = Math.ceil(width / zones.step);
    const side = (sign: 1 | -1) => {
      const found = new Set<number>();
      for (let column = 0; column <= columns; column++) {
        const along = offset + (column * width) / columns;
        let zone = WALL_ZONE;
        for (let out = zones.step; zone === WALL_ZONE && out < REACH; out += zones.step)
          zone = zoneAt(zones, alongWall(wall, along, sign * (half + out)));
        found.add(zone === WALL_ZONE ? OUTSIDE_ZONE : zone);
      }
      return [...found];
    };
    const [fronts, backs] = [side(1), side(-1)];
    // A partition that ends against the leaf leaves a way round it, inside the frame.
    const around = [fronts, backs].flatMap((spaces) =>
      spaces.slice(1).map((space) => ({ zones: [spaces[0], space], leaf: false })),
    );
    const across = fronts.flatMap((front) =>
      backs.map((back) => ({ zones: [front, back], leaf: isClosable(opening) })),
    );
    return [...around, ...across]
      .filter(({ zones: [from, to] }) => from !== to)
      .map(({ zones, leaf }): SightLink => ({
        id: opening.id,
        zones: zones as [number, number],
        corners: [half, -half].flatMap((normal) => [
          alongWall(wall, offset, normal),
          alongWall(wall, offset + width, normal),
        ]),
        bottom: base + (opening.sill ?? 0),
        top: base + (opening.sill ?? 0) + opening.height,
        closable: leaf,
      }));
  });
}

/** The spaces an upright box stands in, or touches by less than two squares of the plan. */
export function zonesUnder(
  { origin, step, width, height, data }: RoomZones,
  [minX, minZ]: Point2,
  [maxX, maxZ]: Point2,
): Set<number> {
  const found = new Set<number>();
  const cell = (value: number, axis: 0 | 1) => Math.floor((value - origin[axis]) / step);
  const [left, right] = [cell(minX, 0) - 2, cell(maxX, 0) + 2];
  const [first, last] = [cell(minZ, 1) - 2, cell(maxZ, 1) + 2];
  if (left < 0 || first < 0 || right >= width || last >= height) found.add(OUTSIDE_ZONE);
  for (let row = Math.max(0, first); row <= Math.min(height - 1, last); row++)
    for (let col = Math.max(0, left); col <= Math.min(width - 1, right); col++)
      if (data[row * width + col] !== WALL_ZONE) found.add(data[row * width + col]);
  return found;
}
