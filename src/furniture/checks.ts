import type { Level, Opening, Point2, Wall } from '../model/types';
import {
  alongWall,
  floorElevationAt,
  pointInPolygon,
  polygonInsidePolygon,
  polygonsOverlap,
  wallSections,
} from '../model/geometry';
import {
  dressingBounds,
  dressingPlacements,
  footprint,
  footprintParts,
  localToWorld,
  type FurnitureItem,
} from './model';
import { showerPanelRects } from './showerPanels';
import { lowestCeiling } from '../model/ceiling';

export { polygonsOverlap };

export interface FurnitureIssue {
  itemId: string;
  severity: 'warning' | 'error';
  code?: 'clearance' | 'opening' | 'wall';
  message: string;
}
export interface FurnitureDistance {
  label: string;
  distance: number;
  from: Point2;
  to: Point2;
}
const EPS = 0.002;
const dot = (a: Point2, b: Point2) => a[0] * b[0] + a[1] * b[1];
const itemBase = (item: FurnitureItem, level: Level) =>
  floorElevationAt(level, item.position) - level.elevation + (item.elevation ?? 0);
const verticalOverlap = (a: FurnitureItem, b: FurnitureItem, level: Level) =>
  Math.min(itemBase(a, level) + a.height, itemBase(b, level) + b.height) >
  Math.max(itemBase(a, level), itemBase(b, level)) + EPS;

function wallRectangle(wall: Wall, start: number, end: number, extra = 0): Point2[] {
  const half = wall.thickness / 2 + extra;
  return [
    alongWall(wall, start, -half),
    alongWall(wall, end, -half),
    alongWall(wall, end, half),
    alongWall(wall, start, half),
  ];
}

function openingBase(wall: Wall, offset: number, level: Level): number {
  const samples = [-1, 1].map((sign) =>
    alongWall(wall, offset, sign * (wall.thickness / 2 + 0.02)),
  );
  const floors = samples.flatMap((point) => {
    const room = level.rooms.find((r) => pointInPolygon(point, r.polygon));
    return room ? [room.floorOffset ?? 0] : [];
  });
  return floors.length ? Math.max(...floors) : 0;
}

/** A level whose outline was widened to the plot by `placementLevel`, the house's kept aside. */
export type PlacementLevel = Level & { houseOutline?: Point2[] };

export const outsideMessage = (level: PlacementLevel) =>
  level.houseOutline ? 'Dépasse le terrain.' : 'Dépasse le contour de la maison.';

/** Names a blocked door by the rooms on each side of its wall, the furniture's side first. */
function doorSwingMessage(wall: Wall, opening: Opening, at: Point2, level: PlacementLevel): string {
  const sides = [-1, 1]
    .map((sign) =>
      alongWall(wall, opening.offset + opening.width / 2, sign * (wall.thickness / 2 + 0.02)),
    )
    .sort((a, b) => Math.hypot(a[0] - at[0], a[1] - at[1]) - Math.hypot(b[0] - at[0], b[1] - at[1]))
    .map((point) => ({
      room: level.rooms.find((r) => pointInPolygon(point, r.polygon)),
      outside: !pointInPolygon(point, level.houseOutline ?? level.outline),
    }));
  const [near, far] = sides;
  if (near.room && far.room && near.room !== far.room)
    return `Gêne le débattement de la porte « ${near.room.name} » - « ${far.room.name} ».`;
  const room = near.room ?? far.room;
  if (!room) return 'Gêne le débattement d’une porte de la maison.';
  const other = near.room ? far : near;
  return opening.exterior || other.outside
    ? `Gêne le débattement de la porte extérieure de « ${room.name} ».`
    : `Gêne le débattement d’une porte de « ${room.name} ».`;
}

export function clearanceFootprint(item: FurnitureItem): Point2[] {
  const c = item.clearances ?? { front: 0, back: 0, left: 0, right: 0 };
  return [
    localToWorld(item, -item.width / 2 - c.left, -item.depth / 2 - c.back),
    localToWorld(item, item.width / 2 + c.right, -item.depth / 2 - c.back),
    localToWorld(item, item.width / 2 + c.right, item.depth / 2 + c.front),
    localToWorld(item, -item.width / 2 - c.left, item.depth / 2 + c.front),
  ];
}

export function openingFootprint(item: FurnitureItem): Point2[] | undefined {
  if (!item.opening?.reach) return;
  return [
    localToWorld(item, -item.width / 2, item.depth / 2),
    localToWorld(item, item.width / 2, item.depth / 2),
    localToWorld(item, item.width / 2, item.depth / 2 + item.opening.reach),
    localToWorld(item, -item.width / 2, item.depth / 2 + item.opening.reach),
  ];
}

export function wallSolids(level: Level) {
  return level.walls.flatMap((wall) => {
    const base = openingBase(
      wall,
      Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]) / 2,
      level,
    );
    const effective = {
      ...wall,
      openings: wall.openings?.map((o) => ({
        ...o,
        sill: (o.sill ?? 0) + openingBase(wall, o.offset + o.width / 2, level),
      })),
    };
    const solids = wallSections(effective, wall.height ?? level.ceilingHeight).map((section) => ({
      polygon: wallRectangle(wall, section.start, section.end),
      bottom: section.bottom === 0 ? Math.min(base, 0) : section.bottom,
      top: section.top,
    }));
    for (const o of wall.openings ?? [])
      if (o.kind === 'window' || (o.kind === 'sliding' && o.exterior)) {
        const sill = openingBase(wall, o.offset + o.width / 2, level) + (o.sill ?? 0);
        solids.push({
          polygon: wallRectangle({ ...wall, thickness: 0.012 }, o.offset, o.offset + o.width),
          bottom: sill,
          top: sill + o.height,
        });
      }
    return solids;
  });
}

interface SolidVolume {
  polygon: Point2[];
  bottom: number;
  top: number;
}

/**
 * Actual 3D solid sub-volumes of a piece (heights relative to the piece's base): separates
 * low worktops from tall kitchen columns, seats from backrests, and tabletops from legs so
 * backsplashes, hoods, windows above counters, or seating tucked under overhangs are not
 * falsely flagged as overlaps.
 */
function solidVolumes(item: FurnitureItem): SolidVolume[] {
  const localRect = (x0: number, x1: number, z0: number, z1: number): Point2[] => [
    localToWorld(item, x0, z0),
    localToWorld(item, x1, z0),
    localToWorld(item, x1, z1),
    localToWorld(item, x0, z1),
  ];
  const { width: w, depth: d, height: h } = item;
  if (item.kind === 'stool') {
    const seatTop = h * 0.71;
    return [
      { polygon: localRect(-w / 2, w / 2, -d / 2, d / 2), bottom: 0, top: seatTop },
      { polygon: localRect(-w * 0.45, w * 0.45, -d / 2, -d * 0.4), bottom: seatTop, top: h },
    ];
  }
  if (item.kind === 'chair') {
    const seatTop = h * 0.53;
    return [
      { polygon: localRect(-w / 2, w / 2, -d / 2, d / 2), bottom: 0, top: seatTop },
      { polygon: localRect(-w / 2, w / 2, -d / 2, -d * 0.4), bottom: seatTop, top: h },
    ];
  }
  if (
    item.kind === 'table' ||
    item.kind === 'desk' ||
    item.kind === 'coffee-table' ||
    item.kind === 'side-table'
  ) {
    const top = Math.min(h * 0.1, 0.07);
    const legTop = h - top;
    const t = Math.min(w, d) * 0.08;
    const volumes: SolidVolume[] = [
      { polygon: localRect(-w / 2, w / 2, -d / 2, d / 2), bottom: legTop, top: h },
    ];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * (w / 2 - t);
        const cz = sz * (d / 2 - t);
        volumes.push({
          polygon: localRect(cx - t / 2, cx + t / 2, cz - t / 2, cz + t / 2),
          bottom: 0,
          top: legTop,
        });
      }
    }
    if (item.kind === 'desk') {
      volumes.push({
        polygon: localRect(w * 0.17, w * 0.47, -d * 0.4, d * 0.4),
        bottom: h * 0.645,
        top: Math.min(h, h * 0.915),
      });
    }
    return volumes;
  }
  if (item.kind !== 'kitchen' || !item.kitchen) {
    return footprintParts(item).map((polygon) => ({ polygon, bottom: 0, top: h }));
  }
  const k = item.kitchen;
  const { centerX, centerZ } = dressingBounds(k.runDepth, k.runs);
  const volumes: SolidVolume[] = [];
  dressingPlacements(k.runDepth, k.runs).forEach((placement, index) => {
    const [sx, sz] = placement.start;
    const [dx, dz] = placement.direction;
    const [rx, rz] = [-dz, dx];
    const point = (along: number, inward: number): Point2 =>
      localToWorld(
        item,
        sx + dx * along + rx * inward - centerX,
        sz + dz * along + rz * inward - centerZ,
      );
    const rect = (offset: number, length: number, depth: number): Point2[] => [
      point(offset, 0),
      point(offset, depth),
      point(offset + length, depth),
      point(offset + length, 0),
    ];
    const columns = k.slots
      .filter((slot) => slot.run === index && (slot.kind === 'oven' || slot.kind === 'fridge'))
      .sort((a, b) => a.offset - b.offset);
    let cursor = 0;
    for (const column of [...columns, { offset: placement.length, width: 0 }]) {
      const length = column.offset - cursor;
      if (length > EPS) {
        volumes.push({
          polygon: rect(cursor, length, k.runDepth),
          bottom: 0,
          top: k.worktopHeight,
        });
        if (k.wallUnits)
          volumes.push({
            polygon: rect(cursor, length, k.wallUnits.depth),
            bottom: k.wallUnits.bottom,
            top: k.wallUnits.bottom + k.wallUnits.height,
          });
      }
      if (column.width > EPS) {
        volumes.push({
          polygon: rect(column.offset, column.width, k.runDepth),
          bottom: 0,
          top: item.height,
        });
      }
      cursor = column.offset + column.width;
    }
  });
  return volumes.length
    ? volumes
    : footprintParts(item).map((polygon) => ({ polygon, bottom: 0, top: item.height }));
}

/**
 * Volumes that can block a window: a shower is open air above its tray except for its glass
 * panels and shower column, so only those count. Everything else uses its solid volumes.
 */
function windowVolumes(item: FurnitureItem): SolidVolume[] {
  if (item.kind !== 'shower') return solidVolumes(item);
  const { depth: d, height: h } = item;
  const tray = item.showerTray ?? 0.06;
  const rect = (x: number, z: number, sizeX: number, sizeZ: number): Point2[] => [
    localToWorld(item, x - sizeX / 2, z - sizeZ / 2),
    localToWorld(item, x + sizeX / 2, z - sizeZ / 2),
    localToWorld(item, x + sizeX / 2, z + sizeZ / 2),
    localToWorld(item, x - sizeX / 2, z + sizeZ / 2),
  ];
  const volumes: SolidVolume[] = footprintParts(item).map((polygon) => ({
    polygon,
    bottom: 0,
    top: tray,
  }));
  for (const p of showerPanelRects(item))
    volumes.push({ polygon: rect(p.x, p.z, p.sizeX, p.sizeZ), bottom: tray, top: h });
  volumes.push({ polygon: rect(0, -d / 2 + 0.05, 0.04, 0.04), bottom: h * 0.4, top: h * 0.95 });
  return volumes.filter((v) => v.top > v.bottom);
}

const volumesOverlap = (
  a: SolidVolume[],
  floorA: number,
  b: SolidVolume[],
  floorB: number,
): boolean =>
  a.some((va) =>
    b.some(
      (vb) =>
        Math.min(floorA + va.top, floorB + vb.top) >
          Math.max(floorA + va.bottom, floorB + vb.bottom) + EPS &&
        polygonsOverlap(va.polygon, vb.polygon),
    ),
  );

export function checkFurniture(items: FurnitureItem[], level: Level): FurnitureIssue[] {
  const issues: FurnitureIssue[] = [];
  const add = (
    item: FurnitureItem,
    severity: FurnitureIssue['severity'],
    message: string,
    code?: FurnitureIssue['code'],
  ) => {
    if (!issues.some((issue) => issue.itemId === item.id && issue.message === message))
      issues.push({ itemId: item.id, severity, message, ...(code ? { code } : {}) });
  };
  const solids = wallSolids(level);
  const allVolumes = items.map(solidVolumes);
  const allFloors = items.map((item) => itemBase(item, level));
  for (let i = 0; i < items.length; i++) {
    const item = items[i],
      parts = footprintParts(item),
      volumes = allVolumes[i];
    const floor = allFloors[i];
    if (
      (item.elevation ?? 0) <= EPS &&
      parts.flat().some((point) => {
        const sample: Point2 = [
          item.position[0] + (point[0] - item.position[0]) * 0.999,
          item.position[1] + (point[1] - item.position[1]) * 0.999,
        ];
        return Math.abs(floorElevationAt(level, sample) - level.elevation - floor) > EPS;
      })
    )
      add(item, 'warning', 'Chevauche une différence de niveau du sol.');
    if (!parts.every((part) => polygonInsidePolygon(part, level.outline)))
      add(item, 'error', outsideMessage(level));
    if (volumes.some((v) => floor + v.top > lowestCeiling(level, v.polygon) + EPS))
      add(item, 'error', 'Dépasse la hauteur du plafond.');
    const walls = solids.filter((s) => s.top > floor + EPS && s.bottom < floor + item.height - EPS);
    if (
      volumes.some((v) =>
        solids.some(
          (s) =>
            s.top > floor + v.bottom + EPS &&
            s.bottom < floor + v.top - EPS &&
            polygonsOverlap(v.polygon, s.polygon),
        ),
      )
    )
      add(item, 'error', 'Chevauche un mur, un vitrage ou un linteau.');
    for (let j = i + 1; j < items.length; j++) {
      const other = items[j];
      if (!verticalOverlap(item, other, level)) continue;
      if (volumesOverlap(volumes, floor, allVolumes[j], allFloors[j])) {
        add(item, 'error', `Chevauche « ${other.name} ».`);
        add(other, 'error', `Chevauche « ${item.name} ».`);
      }
    }
    if (item.clearances && Object.values(item.clearances).some((value) => value > 0)) {
      const envelope = clearanceFootprint(item);
      if (
        !polygonInsidePolygon(envelope, level.outline) ||
        walls.some((w) => polygonsOverlap(envelope, w.polygon)) ||
        items.some(
          (other) =>
            other.id !== item.id &&
            verticalOverlap(item, other, level) &&
            footprintParts(other).some((part) => polygonsOverlap(envelope, part)),
        )
      )
        add(
          item,
          'warning',
          'L’espace libre demandé autour de ce meuble n’est pas entièrement disponible.',
          'clearance',
        );
    }
    const envelope = openingFootprint(item);
    if (
      envelope &&
      (!polygonInsidePolygon(envelope, level.outline) ||
        walls.some((w) => polygonsOverlap(envelope, w.polygon)) ||
        items.some(
          (other) =>
            other.id !== item.id &&
            verticalOverlap(item, other, level) &&
            footprintParts(other).some((part) => polygonsOverlap(envelope, part)),
        ))
    )
      add(item, 'warning', 'L’espace d’ouverture du meuble risque d’être gêné.', 'opening');
    for (const wall of level.walls)
      for (const opening of wall.openings ?? []) {
        if (opening.kind === 'window') {
          const sill =
            (opening.sill ?? 0) + openingBase(wall, opening.offset + opening.width / 2, level);
          const zone = wallRectangle(wall, opening.offset, opening.offset + opening.width, 0.12);
          if (
            windowVolumes(item).some(
              (v) =>
                floor + v.top > sill + EPS &&
                floor + v.bottom < sill + opening.height - EPS &&
                polygonsOverlap(v.polygon, zone),
            )
          )
            add(item, 'warning', 'Très proche d’un vitrage : vérifiez son ouverture et son accès.');
        }
        if (opening.kind !== 'door') continue;
        const hingeEnd = opening.hinge === 'end';
        const hinge = alongWall(wall, opening.offset + (hingeEnd ? opening.width : 0));
        const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
        const direction = hingeEnd ? -1 : 1;
        const vx = ((wall.end[0] - wall.start[0]) / length) * opening.width * direction;
        const vz = ((wall.end[1] - wall.start[1]) / length) * opening.width * direction;
        const swing = ((opening.swing ?? 1) * (hingeEnd ? -1 : 1) * Math.PI) / 2;
        const sector: Point2[] = [hinge];
        for (let n = 0; n <= 12; n++) {
          const angle = (swing * n) / 12;
          sector.push([
            hinge[0] + Math.cos(angle) * vx + Math.sin(angle) * vz,
            hinge[1] - Math.sin(angle) * vx + Math.cos(angle) * vz,
          ]);
        }
        if (
          parts.some((part) => polygonsOverlap(part, sector)) &&
          floor < opening.height + openingBase(wall, opening.offset + opening.width / 2, level)
        )
          add(item, 'warning', doorSwingMessage(wall, opening, item.position, level));
      }
  }
  return issues;
}

function raySegment(from: Point2, direction: Point2, a: Point2, b: Point2): number | undefined {
  const sx = b[0] - a[0],
    sz = b[1] - a[1];
  const cross = direction[0] * sz - direction[1] * sx;
  if (Math.abs(cross) < 1e-9) return undefined;
  const ax = a[0] - from[0],
    az = a[1] - from[1];
  const t = (ax * sz - az * sx) / cross;
  const u = (ax * direction[1] - az * direction[0]) / cross;
  if (t >= -0.001 && u >= -0.00001 && u <= 1.00001) return Math.max(0, t);
  return undefined;
}

/** Distances from the four face centres, not a claim of minimum walking clearance. */
/** Maximum distance to a neighbour for showing a dimension (excluding walls and the linked set). */
export const NEIGHBOR_GAP_RANGE = 1;
/** Maximum number of neighbours dimensioned at once around the selection. */
export const NEIGHBOR_GAP_LIMIT = 3;
/** Below this gap, dimensions are considered "touching" and hidden. */
export const GAP_DISPLAY_EPS = 0.02;

const pointOnSegment = (point: Point2, from: Point2, to: Point2): Point2 => {
  const dx = to[0] - from[0],
    dz = to[1] - from[1];
  const length = dx * dx + dz * dz;
  if (length === 0) return [...from] as Point2;
  const t = Math.max(
    0,
    Math.min(1, ((point[0] - from[0]) * dx + (point[1] - from[1]) * dz) / length),
  );
  return [from[0] + dx * t, from[1] + dz * t];
};

/** Closest pair of points on two segments (crossing ruled out upstream). */
function closestSegmentPoints(a1: Point2, a2: Point2, b1: Point2, b2: Point2) {
  const pairs: [Point2, Point2][] = [
    [[...a1] as Point2, pointOnSegment(a1, b1, b2)],
    [[...a2] as Point2, pointOnSegment(a2, b1, b2)],
    [[...b1] as Point2, pointOnSegment(b1, a1, a2)],
    [[...b2] as Point2, pointOnSegment(b2, a1, a2)],
  ];
  let best: { distance: number; from: Point2; to: Point2 } | undefined;
  for (const [from, to] of pairs) {
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (!best || distance < best.distance) best = { distance, from, to };
  }
  return best!;
}

/** Real gap between two (sets of) footprints: closest points, 0 when overlapping. */
function footprintGap(
  a: FurnitureItem,
  b: FurnitureItem,
): { distance: number; from: Point2; to: Point2 } {
  const partsA = footprintParts(a),
    partsB = footprintParts(b);
  for (const part of partsA)
    for (const other of partsB)
      if (polygonsOverlap(part, other)) return { distance: 0, from: part[0], to: part[0] };
  let best: { distance: number; from: Point2; to: Point2 } | undefined;
  for (const part of partsA)
    for (let i = 0; i < part.length; i++) {
      const pa1 = part[i],
        pa2 = part[(i + 1) % part.length];
      for (const other of partsB)
        for (let j = 0; j < other.length; j++) {
          const candidate = closestSegmentPoints(pa1, pa2, other[j], other[(j + 1) % other.length]);
          if (!best || candidate.distance < best.distance) best = candidate;
        }
    }
  return best!;
}

export function furnitureDistances(
  item: FurnitureItem,
  level: Level,
  items: FurnitureItem[],
): FurnitureDistance[] {
  const definitions: { label: string; local: Point2; direction: Point2 }[] = [
    {
      label: 'Devant',
      local: [0, item.depth / 2],
      direction: [Math.sin(item.rotation), Math.cos(item.rotation)],
    },
    {
      label: 'Derrière',
      local: [0, -item.depth / 2],
      direction: [-Math.sin(item.rotation), -Math.cos(item.rotation)],
    },
    {
      label: 'À gauche',
      local: [-item.width / 2, 0],
      direction: [-Math.cos(item.rotation), Math.sin(item.rotation)],
    },
    {
      label: 'À droite',
      local: [item.width / 2, 0],
      direction: [Math.cos(item.rotation), -Math.sin(item.rotation)],
    },
  ];
  // A linked set (table + chairs) moves as one block: its internal distances
  // serve neither as obstacles nor as dimensions.
  const ensemble = new Set(
    items
      .filter((other) => item.groupId !== undefined && other.groupId === item.groupId)
      .map((other) => other.id),
  );
  const floor = itemBase(item, level);
  const obstacles = [
    ...wallSolids(level)
      .filter((s) => s.top > floor + EPS && s.bottom < floor + item.height - EPS)
      .map((s) => s.polygon),
    ...items
      .filter(
        (other) =>
          other.id !== item.id && !ensemble.has(other.id) && verticalOverlap(item, other, level),
      )
      .flatMap(footprintParts),
  ];
  const faceDistances = definitions.flatMap(({ label, local, direction }) => {
    const from = localToWorld(item, ...local);
    if (obstacles.some((polygon) => pointInPolygon(from, polygon)))
      return [{ label, distance: 0, from, to: [...from] as Point2 }];
    let distance = Infinity;
    for (const polygon of [level.outline, ...obstacles])
      for (let i = 0; i < polygon.length; i++) {
        const hit = raySegment(from, direction, polygon[i], polygon[(i + 1) % polygon.length]);
        if (hit !== undefined && hit < distance) distance = hit;
      }
    if (!Number.isFinite(distance)) return [];
    return [
      {
        label,
        distance,
        from,
        to: [from[0] + direction[0] * distance, from[1] + direction[1] * distance] as Point2,
      },
    ];
  });
  const neighbourGaps: FurnitureDistance[] = [];
  for (const other of items) {
    if (ensemble.has(other.id) || other.id === item.id) continue;
    if (!verticalOverlap(item, other, level)) continue;
    const gap = footprintGap(item, other);
    if (gap.distance > GAP_DISPLAY_EPS && gap.distance <= NEIGHBOR_GAP_RANGE)
      neighbourGaps.push({ label: other.name, distance: gap.distance, from: gap.from, to: gap.to });
  }
  neighbourGaps.sort((a, b) => a.distance - b.distance);
  return [...faceDistances, ...neighbourGaps.slice(0, NEIGHBOR_GAP_LIMIT)];
}

/** Visual guide shown while the magnet attaches the item to a wall or a neighbour. */
export interface SnapGuide {
  kind: 'wall' | 'align';
  from: Point2;
  to: Point2;
}
export interface SnapResult {
  item: FurnitureItem;
  guide?: SnapGuide;
}

/** Axis-aligned bounding box of world footprint points. */
export function polygonBounds(points: Point2[]) {
  const xs = points.map((p) => p[0]),
    zs = points.map((p) => p[1]);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
}

/** Snap only translations that keep the object clear of solids and other furniture. */
export function snapFurniture(
  item: FurnitureItem,
  level: Level,
  others: FurnitureItem[],
  maxDistance = 0.15,
): FurnitureItem {
  return snapFurnitureDetailed(item, level, others, maxDistance).item;
}

/**
 * Magnet snap: wall contact, position/centre alignment with neighbours and
 * axis edge alignment (edges side by side or in flush contact). The returned
 * guide traces the attachment that won so the UI can display it.
 */
export function snapFurnitureDetailed(
  item: FurnitureItem,
  level: Level,
  others: FurnitureItem[],
  maxDistance = 0.15,
): SnapResult {
  const polygon = footprint(item),
    box = polygonBounds(polygon);
  const candidates: { distance: number; position: Point2; guide: SnapGuide }[] = [];
  for (const wall of level.walls) {
    const dx = wall.end[0] - wall.start[0],
      dz = wall.end[1] - wall.start[1];
    const length = Math.hypot(dx, dz),
      tangent: Point2 = [dx / length, dz / length],
      normal: Point2 = [-dz / length, dx / length];
    const relative = polygon.map((p) => [p[0] - wall.start[0], p[1] - wall.start[1]] as Point2);
    const along = relative.map((p) => dot(p, tangent));
    if (Math.max(...along) < 0 || Math.min(...along) > length) continue;
    const span: [number, number] = [
      Math.max(0, Math.min(...along) - 0.1),
      Math.min(length, Math.max(...along) + 0.1),
    ];
    const guide: SnapGuide = {
      kind: 'wall',
      from: [wall.start[0] + tangent[0] * span[0], wall.start[1] + tangent[1] * span[0]],
      to: [wall.start[0] + tangent[0] * span[1], wall.start[1] + tangent[1] * span[1]],
    };
    const normalCoordinates = relative.map((p) => dot(p, normal));
    for (const shift of [
      wall.thickness / 2 - Math.min(...normalCoordinates),
      -wall.thickness / 2 - Math.max(...normalCoordinates),
    ]) {
      if (Math.abs(shift) <= maxDistance)
        candidates.push({
          distance: Math.abs(shift),
          position: [item.position[0] + normal[0] * shift, item.position[1] + normal[1] * shift],
          guide,
        });
    }
  }
  for (const other of others) {
    if (other.id === item.id) continue;
    const otherBox = polygonBounds(footprint(other));
    for (const axis of [0, 1] as const) {
      const push = (delta: number, guide: SnapGuide) => {
        if (Math.abs(delta) <= maxDistance)
          candidates.push({
            distance: Math.abs(delta),
            position: offsetAxis(item.position, axis, delta),
            guide,
          });
      };
      push(other.position[axis] - item.position[axis], {
        kind: 'align',
        from: [(box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2],
        to: [(otherBox.minX + otherBox.maxX) / 2, (otherBox.minZ + otherBox.maxZ) / 2],
      });
      const itemEdges = axis === 0 ? [box.minX, box.maxX] : [box.minZ, box.maxZ];
      const otherEdges =
        axis === 0 ? [otherBox.minX, otherBox.maxX] : [otherBox.minZ, otherBox.maxZ];
      const itemMid = axis === 0 ? (box.minZ + box.maxZ) / 2 : (box.minX + box.maxX) / 2;
      const otherMid =
        axis === 0 ? (otherBox.minZ + otherBox.maxZ) / 2 : (otherBox.minX + otherBox.maxX) / 2;
      for (const [itemEdge, otherEdge] of [
        [itemEdges[0], otherEdges[0]],
        [itemEdges[1], otherEdges[1]],
        [itemEdges[1], otherEdges[0]],
        [itemEdges[0], otherEdges[1]],
      ])
        push(otherEdge - itemEdge, {
          kind: 'align',
          from: axis === 0 ? [otherEdge, itemMid] : [itemMid, otherEdge],
          to: axis === 0 ? [otherEdge, otherMid] : [otherMid, otherEdge],
        });
    }
  }
  for (const candidate of candidates.sort((a, b) => a.distance - b.distance)) {
    const next = { ...item, position: candidate.position };
    if (
      !checkFurniture([...others.filter((other) => other.id !== item.id), next], level).some(
        (issue) => issue.itemId === next.id && issue.severity === 'error',
      )
    )
      return { item: next, guide: candidate.guide };
  }
  return { item: structuredClone(item) };
}

const offsetAxis = (position: Point2, axis: 0 | 1, delta: number): [number, number] =>
  axis === 0 ? [position[0] + delta, position[1]] : [position[0], position[1] + delta];
