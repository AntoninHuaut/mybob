import type {
  HouseProject,
  Level,
  Opening,
  ProjectSite,
  Point2,
  QuarterTurn,
  RoofDormer,
  Room,
  Stair,
} from './types';
import {
  BOUNDARY_KINDS,
  FENCE_INFILLS,
  LEAF_DESIGNS,
  FLOOR_PATTERNS,
  TILE_SURFACES,
  MAX_CEILING_SLOPES,
  OPENING_KINDS,
  ROOF_VENT_KINDS,
  ROOM_KINDS,
  SURFACE_KINDS,
  TURN_KINDS,
  TURN_SIDES,
} from './schema';
import type {
  FurnitureItem,
  FurnitureKind,
  FurnitureSection,
  WallPlatePost,
} from '../furniture/model';
import { FURNITURE_SURFACES, MAX_FURNITURE, MAX_FURNITURE_SECTIONS } from '../furniture/model';
import type { FurnitureSurface } from '../furniture/model';
import { CATEGORY_MODELS } from '../furniture/categories/models';
import type { Furnishing } from '../furniture/layouts';
import { isHouseFile, MAX_SUBPROJECTS, type HouseDocument } from './subprojects';

/**
 * Home-made pack of the share link. The pack only exists in the URL hash: in memory,
 * in `localStorage` and in import/export, the format stays the current `HouseProject`
 * JSON. Millimetre quantisation, omission of absent fields and interning of repeated
 * strings: that is the information deflate cannot invent by itself.
 */
export class LinkPackError extends Error {}

/** A complete export plan: the project and its furniture. */
export type ShareDocument = HouseProject & { furnishing?: Furnishing };

/** A pack that is whole, but written by a version whose format this one does not read. */
export class LinkVersionError extends LinkPackError {}

/**
 * Wire version of the `#p4:` share link pack: goes up with every change of the bytes, which
 * `tests/share-link-format.test.ts` catches.
 */
export const LINK_PACK_VERSION = 4;
/** Optional exterior colours, in the order they are written. */
const SITE_DETAIL_COLORS = ['gutterColor', 'surroundColor', 'shutterColor'] as const;

const quarterTurns = (positions: readonly QuarterTurn['at'][]) =>
  TURN_KINDS.flatMap((kind) =>
    TURN_SIDES.flatMap((side) => positions.map((at): QuarterTurn => ({ kind, side, at }))),
  );
/** Each turn's code is its place here, from 1; 0 for a straight flight. Append only. */
const QUARTER_TURNS = [...quarterTurns(['bottom', 'middle', 'top']), ...quarterTurns(['both'])];
/** Added to the code of an open flight: turns may still be appended below it. */
const OPEN_STAIR = 64;
/** Added to the code of a wooden terrace's kind: kinds may still be appended below it. */
const WOOD_SURFACE = 64;
const quarterTurnCode = (turn: QuarterTurn | undefined) =>
  1 +
  QUARTER_TURNS.findIndex(
    ({ kind, side, at }) => kind === turn?.kind && side === turn.side && at === turn.at,
  );

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
/** CRC-32 (IEEE) of `data`, as an unsigned 32-bit integer. */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// The enum lists come from the schema, which keeps them append only: a link stores the index.
const FURNITURE_KIND_ORDER: FurnitureKind[] = [
  'sofa',
  'table',
  'chair',
  'bed',
  'wardrobe',
  'dressing',
  'desk',
  'cabinet',
  'custom',
  'tv-stand',
  'tv',
  'coffee-table',
  'bookcase',
  'ottoman',
  'side-table',
  'toilet',
  'shower',
  'bathtub',
  'vanity',
  'kitchen',
  'stool',
  'wood-stove',
  'pellet-stove',
  'fireplace',
  'washing-machine',
  'dryer',
  'heat-pump',
  'heat-pump-outdoor',
  'water-softener',
  'electrical-panel',
  'wall-plate',
  'wall-light',
  'office-chair',
  'cube-shelf',
  'turntable',
  'hood',
  'fiat-500e',
  'ford-fiesta',
  'tree',
  'conifer',
  'shrub',
  'vegetable-bed',
  'garden-shed',
  'flower-bed',
];

const enumInt = <T extends string>(list: readonly T[], value: T): number => {
  const index = list.indexOf(value);
  if (index < 0) throw new LinkPackError(`Type inconnu du pack : ${String(value)}`);
  return index;
};
const enumValue = <T extends string>(list: readonly T[], index: number): T => {
  const value = list[index];
  if (value === undefined) throw new LinkPackError('Type inconnu du pack.');
  return value;
};

const parseIntColor = (value: string): number => {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value))
    throw new LinkPackError('Couleur invalide pour le pack.');
  return parseInt(value.slice(1), 16);
};

/* ---------------------------------------------------------------------------------------------- */
/* Writing                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

class Packer {
  private data: number[] = [];
  private strings: string[] = [];
  private seen = new Map<string, number>();

  bytes(): Uint8Array {
    return Uint8Array.from(this.data);
  }
  /** Unsigned varint, least significant byte first. */
  u(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > Number.MAX_SAFE_INTEGER)
      throw new LinkPackError('Quantité invalide pour le pack.');
    let rest = value;
    do {
      let byte = rest % 128;
      rest = Math.floor(rest / 128);
      if (rest > 0) byte += 128;
      this.data.push(byte);
    } while (rest > 0);
  }
  /** Zigzag-encoded signed varint. */
  i(value: number): void {
    const n = Math.round(value);
    this.u(n >= 0 ? n * 2 : -n * 2 - 1);
  }
  /** Millimetres: integer quantisation, most of the gain after deflate. */
  mm(value: number): void {
    this.i(Math.round(value * 1000));
  }
  /** Angle in radians, to a ten-thousandth. */
  angle(value: number): void {
    this.i(Math.round(value * 10000));
  }
  b(value: boolean): void {
    this.u(value ? 1 : 0);
  }
  /** Three states: absent, false, true. */
  tri(value: boolean | undefined): void {
    this.u(value === undefined ? 0 : value ? 2 : 1);
  }
  optMM(value: number | undefined): void {
    this.u(value === undefined ? 0 : 1);
    if (value !== undefined) this.mm(value);
  }
  /** Area in square centimetres, always positive. */
  optArea(value: number | undefined): void {
    this.u(value === undefined ? 0 : 1);
    if (value !== undefined) this.u(Math.round(value * 10000));
  }
  optColor(value: string | undefined): void {
    this.u(value === undefined ? 0 : 1);
    if (value !== undefined) this.u(parseIntColor(value));
  }
  /** Interned string: reference by index when it comes back, otherwise added to the table. */
  str(value: string): void {
    const known = this.seen.get(value);
    if (known !== undefined) {
      this.u(known * 2 + 1);
      return;
    }
    const index = this.strings.length;
    this.strings.push(value);
    this.seen.set(value, index);
    this.u(index * 2 + 2);
    const bytes = textEncoder.encode(value);
    this.u(bytes.length);
    for (const byte of bytes) this.data.push(byte);
  }
  optStr(value: string | undefined): void {
    if (value === undefined) this.u(0);
    else this.str(value);
  }
  /** A colour as a 24-bit integer. */
  color(hex: string): void {
    this.u(parseIntColor(hex));
  }
  /** An index into `list`, which stays append only. */
  oneOf<T extends string>(list: readonly T[], value: T): void {
    this.u(enumInt(list, value));
  }
  /** Zero for absent, otherwise one plus the index. */
  optOneOf<T extends string>(list: readonly T[], value: T | undefined): void {
    this.u(value === undefined ? 0 : enumInt(list, value) + 1);
  }
  point(value: Point2): void {
    this.mm(value[0]);
    this.mm(value[1]);
  }
  polygon(points: Point2[]): void {
    this.u(points.length);
    for (const point of points) this.point(point);
  }
}

/**
 * Packs a piece of furniture. Its identifier is not carried: it is its position in the list,
 * and the group takes the index of its first member. Generated identifiers (UUID)
 * are entropy no algorithm compresses; the position rebuilds the same linked
 * structure on unpacking. `meuble-<n>` and `groupe-<n>` take over on reading.
 */
function packFurnitureItem(
  packer: Packer,
  item: FurnitureItem,
  groupFirstIndex: number,
  sectionIndex: number,
): void {
  packer.str(item.name);
  packer.u(enumInt(FURNITURE_KIND_ORDER, item.kind));
  packer.mm(item.width);
  packer.mm(item.depth);
  packer.mm(item.height);
  packer.optMM(item.elevation);
  CATEGORY_MODELS[item.kind].codec?.pack(packer, item.params);
  packer.point(item.position);
  packer.angle(item.rotation);
  packer.b(item.locked);
  packer.u(parseIntColor(item.color));
  packer.u(groupFirstIndex);
  packer.u(sectionIndex);
  if (item.clearances === undefined) packer.u(0);
  else {
    packer.u(1);
    packer.mm(item.clearances.front);
    packer.mm(item.clearances.back);
    packer.mm(item.clearances.left);
    packer.mm(item.clearances.right);
  }
  if (item.opening === undefined) packer.u(0);
  else {
    packer.u(1);
    packer.u(enumInt(['hinged', 'drawer'], item.opening.kind));
    packer.mm(item.opening.reach);
  }
  packer.u(surfaceCode(item.surface));
}

// 0 is plain matte; the others are their index in FURNITURE_SURFACES, plus one.
const surfaceCode = (surface?: FurnitureSurface) =>
  surface === undefined ? 0 : FURNITURE_SURFACES.indexOf(surface) + 1;

function packFurnishing(packer: Packer, furnishing: Furnishing, levelIds: string[]): void {
  for (const levelId of levelIds) {
    const sections = furnishing.sections?.[levelId] ?? [];
    packer.u(sections.length);
    const sectionIndices = new Map<string, number>();
    sections.forEach((section, index) => {
      packer.str(section.name);
      sectionIndices.set(section.id, index + 1);
    });
    const items = furnishing.levels[levelId] ?? [];
    packer.u(items.length);
    const groups = new Map<string, number>();
    items.forEach((item, index) => {
      if (item.groupId !== undefined && !groups.has(item.groupId)) groups.set(item.groupId, index);
    });
    items.forEach((item) => {
      let sectionIndex = 0;
      if (item.sectionId !== undefined) {
        const mapped = sectionIndices.get(item.sectionId);
        if (mapped === undefined) throw new LinkPackError('Section de meuble introuvable.');
        sectionIndex = mapped;
      }
      packFurnitureItem(
        packer,
        item,
        item.groupId === undefined ? 0 : (groups.get(item.groupId) ?? 0) + 1,
        sectionIndex,
      );
    });
  }
}

/** What a link of a wall plate leads to, written before its position. Append only. */
const LINK_TARGETS = ['opening', 'light', 'furniture'] as const;

/** Where a post's target stands: its kind, then its position; none once gone from the level. */
function linkPlace(
  level: Level,
  items: readonly FurnitureItem[],
  post: WallPlatePost,
  id: string,
): number[] | undefined {
  if (post === 'switch') {
    const light = level.lights.findIndex((candidate) => candidate.id === id);
    if (light >= 0) return [LINK_TARGETS.indexOf('light'), light];
    const lamp = items.findIndex((item) => item.kind === 'wall-light' && item.id === id);
    return lamp < 0 ? undefined : [LINK_TARGETS.indexOf('furniture'), lamp];
  }
  for (const [w, wall] of level.walls.entries()) {
    const opening = (wall.openings ?? []).findIndex((candidate) => candidate.id === id);
    if (opening >= 0) return [LINK_TARGETS.indexOf('opening'), w, opening];
  }
  return undefined;
}

/** Every link of a wall plate's posts: level, piece and post, then the target's place. */
function plateLinks({ levels, furnishing }: ShareDocument): number[][] {
  const links: number[][] = [];
  levels.forEach((level, l) =>
    (furnishing?.levels[level.id] ?? []).forEach((item, i, items) => {
      if (item.kind !== 'wall-plate') return;
      item.params.targets?.forEach((ids, p) => {
        for (const id of ids) {
          const place = linkPlace(level, items, item.params.posts[p], id);
          if (place) links.push([l, i, p, ...place]);
        }
      });
    }),
  );
  return links;
}

/** Every piece with parameters newer than its category's codec: level, then piece. */
const extraParams = ({ levels, furnishing }: ShareDocument) =>
  levels.flatMap(({ id }, l) =>
    (furnishing?.levels[id] ?? []).flatMap((item, i) =>
      CATEGORY_MODELS[item.kind].extras?.used(item.params) ? [{ place: [l, i], item }] : [],
    ),
  );

/**
 * Packs a complete export document. The binary description is deterministic: two identical
 * states always produce the same bytes, whatever the platform.
 */
export function packShareDocument(document: HouseDocument): Uint8Array {
  const packer = new Packer();
  packer.u(LINK_PACK_VERSION);
  if (isHouseFile(document)) {
    const active = document.subprojects.findIndex(({ id }) => id === document.activeId);
    if (active < 0) throw new LinkPackError('Sous-projet affiché introuvable.');
    packer.u(document.subprojects.length);
    packer.str(document.id);
    packer.str(document.name);
    packer.u(active);
    for (const subproject of document.subprojects) packProject(packer, subproject);
  } else {
    packer.u(0);
    packProject(packer, document);
  }
  const body = packer.bytes();
  const sealed = new Uint8Array(body.length + 4);
  sealed.set(body);
  new DataView(sealed.buffer).setUint32(body.length, crc32(body));
  return sealed;
}

function packProject(packer: Packer, project: ShareDocument): void {
  const { furnishing } = project;
  // Position (level, wall) of every wall: identifiers are renumbered on unpacking.
  const wallPositions = new Map<string, [number, number]>();
  project.levels.forEach((level, l) =>
    level.walls.forEach((wall, w) => wallPositions.set(wall.id, [l, w])),
  );
  // Written at the end, and only when used, so every other link keeps its bytes.
  const detailed =
    project.site !== undefined &&
    (SITE_DETAIL_COLORS.some((key) => project.site![key] !== undefined) ||
      !!project.site.boundaries?.some((line) => line.color !== undefined) ||
      !!project.site.roofs?.some((roof) => roof.vents?.length));
  const flueColors = !!project.flues?.some((flue) => flue.stackColor !== undefined);
  const links = plateLinks(project);
  const extras = extraParams(project);
  packer.u(
    (project.site ? 1 : 0) |
      (project.solar ? 2 : 0) |
      (project.finishes ? 4 : 0) |
      (furnishing ? 8 : 0) |
      (project.finishes?.floorFinish === 'blond-parquet' ? 16 : 0) |
      (detailed ? 32 : 0) |
      (flueColors ? 64 : 0) |
      (links.length ? 128 : 0) |
      (extras.length ? 256 : 0),
  );
  packer.str(project.id);
  packer.str(project.name);
  packer.str(project.description);
  packer.str(project.source.title);
  packer.optStr(project.source.date);
  packer.str(project.source.status);
  packer.u(project.source.notes.length);
  for (const note of project.source.notes) packer.str(note);
  if (project.solar) {
    packer.i(Math.round(project.solar.latitude * 1e6));
    packer.i(Math.round(project.solar.longitude * 1e6));
    packer.u(Math.round(project.solar.northAngleDeg * 100));
    packer.optStr(project.solar.timeZone);
    packer.optStr(project.solar.label);
    packer.optStr(project.solar.instant);
  }
  if (project.finishes) {
    packer.optColor(project.finishes.wallColor);
    packer.optColor(project.finishes.floorTint);
    packer.optColor(project.finishes.garageColor);
    packer.optColor(project.finishes.joineryColor);
  }
  packer.u(project.levels.length);
  const levelIds: string[] = [];
  for (const level of project.levels) {
    // The identifier of a level, a wall, a room… is its position in the list:
    // `niveau-0`, `mur-0-1`… take over on unpacking. Only the displayed texts
    // (names, notes) and the project's own identifier remain.
    levelIds.push(level.id);
    packer.str(level.name);
    packer.mm(level.elevation);
    packer.mm(level.ceilingHeight);
    packer.polygon(level.outline);
    packer.u(level.walls.length);
    for (const wall of level.walls) {
      packer.point(wall.start);
      packer.point(wall.end);
      packer.mm(wall.thickness);
      packer.optMM(wall.height);
      packer.tri(wall.exterior);
      const openings = wall.openings ?? [];
      packer.u(openings.length);
      for (const opening of openings) {
        packer.u(enumInt(OPENING_KINDS, opening.kind));
        packer.mm(opening.offset);
        packer.mm(opening.width);
        packer.mm(opening.height);
        packer.optMM(opening.sill);
        packer.u(opening.hinge === undefined ? 0 : opening.hinge === 'start' ? 1 : 2);
        packer.u(opening.swing === undefined ? 0 : opening.swing === 1 ? 1 : 2);
        packer.tri(opening.exterior);
        packer.tri(opening.glazed);
        packer.u(opening.leaves === undefined ? 0 : opening.leaves);
        packer.optColor(opening.color);
        packer.optOneOf(LEAF_DESIGNS, opening.leafDesign);
        // Older links wrote `frosted` alone here, as 0 or 1.
        packer.u(
          (opening.frosted ? 1 : 0) | (opening.noShutter ? 2 : 0) | (opening.shutter ? 4 : 0),
        );
      }
    }
    packer.u(level.rooms.length);
    for (const room of level.rooms) {
      packer.str(room.name);
      packer.u(enumInt(ROOM_KINDS, room.kind));
      packer.polygon(room.polygon);
      packer.point(room.label);
      packer.u(room.viewpoint ? 1 : 0);
      if (room.viewpoint) packer.point(room.viewpoint);
      packer.optMM(room.floorOffset);
      packer.optArea(room.planArea);
      packer.optStr(room.note);
      packer.optColor(room.wallColor);
      packer.u(room.wallFaces?.length ?? 0);
      for (const face of room.wallFaces ?? []) {
        const index = level.walls.findIndex((wall) => wall.id === face.wallId);
        if (index < 0) throw new LinkPackError('Mur de peinture introuvable.');
        packer.u(2 * index + (face.side === 1 ? 1 : 0));
        packer.optColor(face.color);
      }
      packer.optOneOf(FLOOR_PATTERNS, room.floorFinish?.pattern);
      if (room.floorFinish) {
        packer.color(room.floorFinish.color);
        packer.mm(room.floorFinish.length);
        packer.mm(room.floorFinish.width);
        packer.optOneOf(TILE_SURFACES, room.floorFinish.surface);
        packer.optColor(room.floorFinish.groutColor);
      }
      packer.u(room.wallTiles?.length ?? 0);
      for (const zone of room.wallTiles ?? []) {
        const index = level.walls.findIndex((wall) => wall.id === zone.wallId);
        if (index < 0) throw new LinkPackError('Mur de faïence introuvable.');
        packer.u(2 * index + (zone.side === 1 ? 1 : 0));
        for (const value of [zone.from, zone.to, zone.bottom, zone.top]) packer.mm(value);
        packer.color(zone.color);
        packer.mm(zone.length);
        packer.mm(zone.width);
        packer.optOneOf(TILE_SURFACES, zone.surface);
        packer.optColor(zone.groutColor);
      }
    }
    const stairs = level.stairs ?? [];
    packer.u(stairs.length);
    for (const stair of stairs) {
      packer.point(stair.start);
      packer.point(stair.end);
      packer.mm(stair.width);
      packer.u(stair.steps);
      packer.mm(stair.rise);
      packer.optStr(stair.note);
      packer.u(quarterTurnCode(stair.quarterTurn) + (stair.open ? OPEN_STAIR : 0));
    }
    const voids = level.floorVoids ?? [];
    packer.u(voids.length);
    for (const floorVoid of voids) packer.polygon(floorVoid);
    const boundaries = level.roomBoundaries ?? [];
    packer.u(boundaries.length);
    for (const boundary of boundaries) {
      packer.point(boundary.start);
      packer.point(boundary.end);
    }
    packer.u(level.lights.length);
    for (const light of level.lights) {
      packer.point(light.position);
      packer.u(light.provisional ? 1 : 0);
    }
    packer.point(level.spawn.position);
    packer.angle(level.spawn.yaw);
    const slopes = level.ceilingSlopes ?? [];
    packer.u(slopes.length);
    for (const slope of slopes) {
      packer.point(slope.start);
      packer.point(slope.end);
      packer.mm(slope.height);
      packer.mm(slope.rise);
      const gaps = slope.gaps ?? [];
      packer.u(gaps.length);
      for (const [from, to] of gaps) {
        packer.mm(from);
        packer.mm(to);
      }
      packer.polygon(slope.extent ?? []);
    }
  }
  if (project.site) {
    const site = project.site;
    packer.polygon(site.boundary);
    packer.mm(site.elevation);
    packer.optArea(site.declaredArea);
    packer.optColor(site.facadeColor);
    packer.optColor(site.roofColor);
    const surfaces = site.surfaces ?? [];
    packer.u(surfaces.length);
    for (const surface of surfaces) {
      packer.u(
        enumInt(SURFACE_KINDS, surface.kind) + (surface.finish === 'wood' ? WOOD_SURFACE : 0),
      );
      packer.polygon(surface.polygon);
      packer.optMM(surface.height);
    }
    const boundaries = site.boundaries ?? [];
    packer.u(boundaries.length);
    for (const line of boundaries) {
      packer.u(enumInt(BOUNDARY_KINDS, line.kind));
      packer.polygon(line.points);
      packer.mm(line.height);
      packer.optMM(line.thickness);
      packer.u(line.infill === undefined ? 0 : enumInt(FENCE_INFILLS, line.infill) + 1);
    }
    const roofs = site.roofs ?? [];
    packer.u(roofs.length);
    for (const roof of roofs) {
      packer.u(roof.vertices.length);
      for (const vertex of roof.vertices) {
        packer.mm(vertex[0]);
        packer.mm(vertex[1]);
        packer.mm(vertex[2]);
      }
      packer.u(roof.faces.length);
      for (const face of roof.faces) {
        packer.u(face.length);
        for (const index of face) packer.u(index);
      }
      const gables = roof.gables ?? [];
      packer.u(gables.length);
      for (const face of gables) {
        packer.u(face.length);
        for (const index of face) packer.u(index);
      }
      const dormers = roof.dormers ?? [];
      packer.u(dormers.length);
      for (const dormer of dormers) {
        const position = wallPositions.get(dormer.wallId);
        if (!position) throw new LinkPackError('Mur de fond de lucarne introuvable.');
        packer.point(dormer.start);
        packer.point(dormer.end);
        packer.u(position[0]);
        packer.u(position[1]);
        packer.u(dormer.slope === undefined ? 0 : 1);
        if (dormer.slope !== undefined) packer.u(Math.round(dormer.slope * 10000));
      }
      const windows = roof.windows ?? [];
      packer.u(windows.length);
      for (const window of windows) {
        packer.point(window.center);
        packer.mm(window.width);
        packer.mm(window.height);
      }
      packer.mm(roof.thickness ?? 0);
    }
    packer.u(site.notes.length);
    for (const note of site.notes) packer.str(note);
  }
  if (furnishing) {
    if (furnishing.version !== 3 || !furnishing.levels)
      throw new LinkPackError('Aménagement invalide pour le pack.');
    packFurnishing(packer, furnishing, levelIds);
  }
  packer.u(project.flues?.length ?? 0);
  for (const flue of project.flues ?? []) {
    const levelIndex = levelIds.indexOf(flue.levelId);
    if (levelIndex < 0) throw new LinkPackError('Niveau de départ du conduit introuvable.');
    packer.u(levelIndex);
    packer.point(flue.position);
    packer.mm(flue.diameter);
    packer.mm(flue.casing);
    packer.mm(flue.stack);
    packer.mm(flue.aboveRidge);
  }
  if (flueColors) for (const flue of project.flues ?? []) packer.optColor(flue.stackColor);
  if (detailed) {
    for (const key of SITE_DETAIL_COLORS) packer.optColor(project.site![key]);
    for (const line of project.site!.boundaries ?? []) packer.optColor(line.color);
    for (const { vents = [] } of project.site!.roofs ?? []) {
      packer.u(vents.length);
      for (const vent of vents) {
        packer.u(ROOF_VENT_KINDS.indexOf(vent.kind));
        packer.point(vent.center);
      }
    }
  }
  if (links.length) {
    packer.u(links.length);
    for (const link of links) for (const index of link) packer.u(index);
  }
  if (extras.length) {
    packer.u(extras.length);
    for (const { place, item } of extras) {
      for (const index of place) packer.u(index);
      CATEGORY_MODELS[item.kind].extras!.pack(packer, item.params!);
    }
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* Lecture                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

class Unpacker {
  private offset = 0;
  private strings: string[] = [];
  constructor(private data: Uint8Array) {}

  private take(count: number): Uint8Array {
    if (this.offset + count > this.data.length) throw new LinkPackError('Lien tronqué.');
    const slice = this.data.subarray(this.offset, this.offset + count);
    this.offset += count;
    return slice;
  }
  u(): number {
    let value = 0;
    let shift = 1;
    for (let guard = 0; ; guard++) {
      if (guard > 8) throw new LinkPackError('Lien illisible.');
      const byte = this.take(1)[0];
      value += (byte & 127) * shift;
      if ((byte & 128) === 0) return value;
      shift *= 128;
    }
  }
  i(): number {
    const n = this.u();
    return n % 2 === 0 ? n / 2 : -(n + 1) / 2;
  }
  mm(): number {
    return this.i() / 1000;
  }
  angle(): number {
    return this.i() / 10000;
  }
  b(): boolean {
    return this.u() === 1;
  }
  tri(): boolean | undefined {
    return [undefined, false, true][this.u()];
  }
  optMM(): number | undefined {
    return this.u() === 0 ? undefined : this.mm();
  }
  optArea(): number | undefined {
    return this.u() === 0 ? undefined : this.u() / 10000;
  }
  optColor(): string | undefined {
    return this.u() === 0 ? undefined : `#${this.u().toString(16).padStart(6, '0')}`;
  }
  str(): string {
    const code = this.u();
    if (code === 0) throw new LinkPackError('Chaîne manquante dans le pack.');
    if (code % 2 === 1) {
      const value = this.strings[(code - 1) / 2];
      if (value === undefined) throw new LinkPackError('Chaîne internée inconnue.');
      return value;
    }
    const index = (code - 2) / 2;
    const value = textDecoder.decode(this.take(this.u()));
    if (index !== this.strings.length) throw new LinkPackError('Table de chaînes incohérente.');
    this.strings.push(value);
    return value;
  }
  optStr(): string | undefined {
    if (this.offset >= this.data.length) throw new LinkPackError('Lien tronqué.');
    return this.data[this.offset] === 0 ? (this.take(1), undefined) : this.str();
  }
  color(): string {
    return `#${this.u().toString(16).padStart(6, '0')}`;
  }
  oneOf<T extends string>(list: readonly T[]): T {
    return enumValue(list, this.u());
  }
  optOneOf<T extends string>(list: readonly T[]): T | undefined {
    const index = this.u();
    return index === 0 ? undefined : enumValue(list, index - 1);
  }
  fail(message: string): never {
    throw new LinkPackError(message);
  }
  point(): Point2 {
    return [this.mm(), this.mm()];
  }
  polygon(): Point2[] {
    const count = this.u();
    if (count > 2000) throw new LinkPackError('Polygone illisible.');
    return Array.from({ length: count }, () => this.point());
  }
  count(max: number): number {
    const count = this.u();
    if (count > max) throw new LinkPackError('Lien illisible.');
    return count;
  }
  end(): void {
    if (this.offset !== this.data.length) throw new LinkPackError('Lien illisible.');
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** Unpacks packed bytes into a complete export document, ready for the import validation pipeline. */
export function unpackShareDocument(data: Uint8Array): HouseDocument {
  if (packVersion(data) !== LINK_PACK_VERSION)
    throw new LinkVersionError('Version du pack inconnue.');
  const reader = new Unpacker(data.subarray(0, data.length - 4));
  reader.u();
  const count = reader.count(MAX_SUBPROJECTS);
  let document: HouseDocument;
  if (count) {
    const id = reader.str();
    const name = reader.str();
    const active = reader.u();
    const subprojects = Array.from({ length: count }, () => readProject(reader));
    if (!subprojects[active]) throw new LinkPackError('Sous-projet affiché introuvable.');
    document = { schemaVersion: 1, id, name, activeId: subprojects[active].id, subprojects };
  } else document = readProject(reader);
  reader.end();
  return document;
}

/** The version of a pack, once its checksum shows it arrived whole. */
export function packVersion(data: Uint8Array): number {
  if (data.length < 5) throw new LinkPackError('Lien tronqué.');
  const body = data.subarray(0, data.length - 4);
  if (new DataView(data.buffer, data.byteOffset).getUint32(body.length) !== crc32(body))
    throw new LinkPackError('Somme de contrôle invalide.');
  return new Unpacker(body).u();
}

function readProject(reader: Unpacker): ShareDocument {
  const flags = reader.u();
  const project: ShareDocument = {
    schemaVersion: 1,
    id: reader.str(),
    name: reader.str(),
    description: reader.str(),
    units: 'm',
    source: {
      title: reader.str(),
      date: reader.optStr(),
      status: reader.str(),
      notes: Array.from({ length: reader.count(2000) }, () => reader.str()),
    },
    levels: [],
  };
  if (flags & 2) {
    const solar = {
      latitude: reader.i() / 1e6,
      longitude: reader.i() / 1e6,
      northAngleDeg: reader.u() / 100,
      timeZone: reader.optStr(),
      label: reader.optStr(),
      instant: reader.optStr(),
    };
    const clean: NonNullable<HouseProject['solar']> = {
      latitude: solar.latitude,
      longitude: solar.longitude,
      northAngleDeg: solar.northAngleDeg,
    };
    if (solar.timeZone !== undefined) clean.timeZone = solar.timeZone;
    if (solar.label !== undefined) clean.label = solar.label;
    if (solar.instant !== undefined) clean.instant = solar.instant;
    project.solar = clean;
  }
  if (flags & 4) {
    const finishes = Object.fromEntries(
      (
        [
          ['wallColor', reader.optColor()],
          ['floorTint', reader.optColor()],
          ['garageColor', reader.optColor()],
          ['joineryColor', reader.optColor()],
        ] as const
      ).filter(([, color]) => color !== undefined),
    );
    if (flags & 16) finishes.floorFinish = 'blond-parquet';
    if (Object.keys(finishes).length) project.finishes = finishes;
  }
  const levelIds: string[] = [];
  const levelCount = reader.count(20);
  for (let l = 0; l < levelCount; l++) {
    const level: HouseProject['levels'][number] = {
      id: `niveau-${l}`,
      name: reader.str(),
      elevation: reader.mm(),
      ceilingHeight: reader.mm(),
      outline: reader.polygon(),
      walls: [],
      rooms: [],
      lights: [],
      spawn: { position: [0, 0], yaw: 0 },
    };
    levelIds.push(level.id);
    const wallCount = reader.count(2000);
    for (let w = 0; w < wallCount; w++) {
      const wall: HouseProject['levels'][number]['walls'][number] = {
        id: `mur-${l}-${w}`,
        start: reader.point(),
        end: reader.point(),
        thickness: reader.mm(),
        height: reader.optMM(),
        exterior: reader.tri(),
      };
      const openingCount = reader.count(100);
      const openings: NonNullable<HouseProject['levels'][number]['walls'][number]['openings']> = [];
      for (let o = 0; o < openingCount; o++) {
        const opening = {
          id: `ouverture-${l}-${w}-${o}`,
          kind: enumValue(OPENING_KINDS, reader.u()),
          offset: reader.mm(),
          width: reader.mm(),
          height: reader.mm(),
          sill: reader.optMM(),
        };
        const hinge = reader.u();
        const swing = reader.u();
        const exterior = reader.tri();
        const read: Opening = {
          ...opening,
          hinge: hinge === 0 ? undefined : hinge === 1 ? 'start' : 'end',
          swing: swing === 0 ? undefined : swing === 1 ? 1 : -1,
          exterior,
        };
        const glazed = reader.tri();
        const leaves = reader.u();
        if (leaves > 2) throw new LinkPackError('Lien illisible.');
        if (glazed !== undefined) read.glazed = glazed;
        if (leaves !== 0) read.leaves = leaves as 1 | 2;
        const color = reader.optColor();
        if (color !== undefined) read.color = color;
        const leafDesign = reader.optOneOf(LEAF_DESIGNS);
        if (leafDesign !== undefined) read.leafDesign = leafDesign;
        const extras = reader.u();
        if (extras > 7) throw new LinkPackError('Lien illisible.');
        if (extras & 1) read.frosted = true;
        if (extras & 2) read.noShutter = true;
        if (extras & 4) read.shutter = true;
        openings.push(read);
      }
      if (openings.length) wall.openings = openings;
      level.walls.push(wall);
    }
    const roomCount = reader.count(500);
    for (let r = 0; r < roomCount; r++) {
      const room: Room = {
        id: `piece-${l}-${r}`,
        name: reader.str(),
        kind: enumValue(ROOM_KINDS, reader.u()),
        polygon: reader.polygon(),
        label: reader.point(),
        ...(reader.u() === 0 ? {} : { viewpoint: reader.point() }),
        floorOffset: reader.optMM(),
        planArea: reader.optArea(),
        note: reader.optStr(),
      };
      const wallColor = reader.optColor();
      if (wallColor !== undefined) room.wallColor = wallColor;
      const count = reader.count(2 * wallCount);
      for (let i = 0; i < count; i++) {
        const index = reader.u();
        const wall = level.walls[Math.floor(index / 2)];
        const color = reader.optColor();
        if (!wall || !color) throw new LinkPackError('Face de mur illisible.');
        (room.wallFaces ??= []).push({ wallId: wall.id, side: index % 2 ? 1 : -1, color });
      }
      const pattern = reader.optOneOf(FLOOR_PATTERNS);
      if (pattern)
        room.floorFinish = withTileLook(reader, {
          pattern,
          color: reader.color(),
          length: reader.mm(),
          width: reader.mm(),
        });
      const zones = reader.count(50);
      for (let i = 0; i < zones; i++) {
        const index = reader.u();
        const wall = level.walls[Math.floor(index / 2)];
        if (!wall) throw new LinkPackError('Faïence illisible.');
        (room.wallTiles ??= []).push(
          withTileLook(reader, {
            wallId: wall.id,
            side: index % 2 ? 1 : -1,
            from: reader.mm(),
            to: reader.mm(),
            bottom: reader.mm(),
            top: reader.mm(),
            color: reader.color(),
            length: reader.mm(),
            width: reader.mm(),
          }),
        );
      }
      level.rooms.push(room);
    }
    const stairCount = reader.count(20);
    if (stairCount) {
      level.stairs = [];
      for (let s = 0; s < stairCount; s++) {
        const stair: Stair = {
          id: `escalier-${l}-${s}`,
          start: reader.point(),
          end: reader.point(),
          width: reader.mm(),
          steps: reader.u(),
          rise: reader.mm(),
          note: reader.optStr(),
        };
        const written = reader.u();
        const open = written >= OPEN_STAIR;
        const code = open ? written - OPEN_STAIR : written;
        if (code > QUARTER_TURNS.length) throw new LinkPackError('Escalier illisible.');
        if (code) stair.quarterTurn = { ...QUARTER_TURNS[code - 1] };
        if (open) stair.open = true;
        level.stairs.push(stair);
      }
    }
    const voidCount = reader.count(20);
    if (voidCount) {
      level.floorVoids = [];
      for (let v = 0; v < voidCount; v++) level.floorVoids.push(reader.polygon());
    }
    const boundaryCount = reader.count(200);
    if (boundaryCount) {
      level.roomBoundaries = [];
      for (let b = 0; b < boundaryCount; b++)
        level.roomBoundaries.push({
          id: `separation-${l}-${b}`,
          start: reader.point(),
          end: reader.point(),
        });
    }
    const lightCount = reader.count(500);
    for (let li = 0; li < lightCount; li++) {
      level.lights.push({
        id: `luminaire-${l}-${li}`,
        position: reader.point(),
        provisional: reader.u() === 1 ? true : undefined,
      });
    }
    level.spawn = { position: reader.point(), yaw: reader.angle() };
    const slopeCount = reader.count(MAX_CEILING_SLOPES);
    if (slopeCount) {
      level.ceilingSlopes = [];
      for (let s = 0; s < slopeCount; s++) {
        const slope: NonNullable<HouseProject['levels'][number]['ceilingSlopes']>[number] = {
          id: `rampant-${l}-${s}`,
          start: reader.point(),
          end: reader.point(),
          height: reader.mm(),
          rise: reader.mm(),
        };
        const gapCount = reader.count(20);
        if (gapCount) {
          slope.gaps = [];
          for (let g = 0; g < gapCount; g++) slope.gaps.push([reader.mm(), reader.mm()]);
        }
        const extent = reader.polygon();
        if (extent.length) slope.extent = extent;
        level.ceilingSlopes.push(slope);
      }
    }
    project.levels.push(level);
  }
  if (flags & 1) {
    const site: ProjectSite = {
      boundary: reader.polygon(),
      elevation: reader.mm(),
      declaredArea: reader.optArea(),
      facadeColor: reader.optColor(),
      roofColor: reader.optColor(),
      notes: [],
    };
    const surfaceCount = reader.count(100);
    if (surfaceCount) {
      site.surfaces = [];
      for (let s = 0; s < surfaceCount; s++) {
        const code = reader.u();
        const surface: NonNullable<ProjectSite['surfaces']>[number] = {
          id: `surface-${s}`,
          kind: enumValue(SURFACE_KINDS, code % WOOD_SURFACE),
          polygon: reader.polygon(),
        };
        const height = reader.optMM();
        if (height !== undefined) surface.height = height;
        if (code >= WOOD_SURFACE) surface.finish = 'wood';
        site.surfaces.push(surface);
      }
    }
    const boundaryCount = reader.count(100);
    if (boundaryCount) {
      site.boundaries = [];
      for (let b = 0; b < boundaryCount; b++) {
        const line: NonNullable<ProjectSite['boundaries']>[number] = {
          id: `cloture-${b}`,
          kind: enumValue(BOUNDARY_KINDS, reader.u()),
          points: reader.polygon(),
          height: reader.mm(),
        };
        const thickness = reader.optMM();
        if (thickness !== undefined) line.thickness = thickness;
        const infill = reader.u();
        if (infill) line.infill = enumValue(FENCE_INFILLS, infill - 1);
        site.boundaries.push(line);
      }
    }
    const roofCount = reader.count(30);
    if (roofCount) {
      site.roofs = [];
      for (let r = 0; r < roofCount; r++) {
        const roof: NonNullable<ProjectSite['roofs']>[number] = {
          id: `toit-${r}`,
          vertices: [],
          faces: [],
          gables: undefined,
        };
        const vertexCount = reader.count(500);
        for (let v = 0; v < vertexCount; v++)
          roof.vertices.push([reader.mm(), reader.mm(), reader.mm()]);
        const faceCount = reader.count(500);
        for (let f = 0; f < faceCount; f++)
          roof.faces.push(Array.from({ length: reader.count(100) }, () => reader.u()));
        const gableCount = reader.count(500);
        if (gableCount) {
          roof.gables = [];
          for (let g = 0; g < gableCount; g++)
            roof.gables.push(Array.from({ length: reader.count(100) }, () => reader.u()));
        }
        const dormerCount = reader.count(100);
        for (let d = 0; d < dormerCount; d++) {
          const start = reader.point();
          const end = reader.point();
          const level = reader.u();
          const wall = reader.u();
          const hasSlope = reader.u() === 1;
          const dormer: RoofDormer = {
            id: `lucarne-${r}-${d}`,
            start,
            end,
            wallId: `mur-${level}-${wall}`,
          };
          if (hasSlope) dormer.slope = reader.u() / 10000;
          (roof.dormers ??= []).push(dormer);
        }
        const windowCount = reader.count(100);
        for (let w = 0; w < windowCount; w++)
          (roof.windows ??= []).push({
            id: `fenetre-toit-${r}-${w}`,
            center: reader.point(),
            width: reader.mm(),
            height: reader.mm(),
          });
        const thickness = reader.mm();
        if (thickness) roof.thickness = thickness;
        site.roofs.push(roof);
      }
    }
    const noteCount = reader.count(100);
    for (let n = 0; n < noteCount; n++) site.notes.push(reader.str());
    project.site = site;
  }
  if (flags & 8) {
    const furnishing: Furnishing = { version: 3, levels: {} };
    for (const levelId of levelIds) {
      const sectionCount = reader.count(MAX_FURNITURE_SECTIONS);
      const sections: FurnitureSection[] = [];
      for (let s = 0; s < sectionCount; s++)
        sections.push({ id: `section-${s}`, name: reader.str() });
      if (sections.length) (furnishing.sections ??= {})[levelId] = sections;
      furnishing.levels[levelId] = [];
      const itemCount = reader.count(MAX_FURNITURE);
      for (let it = 0; it < itemCount; it++) {
        const item = {
          // The link's identifier is its position in the list: renumbered on unpacking.
          id: `meuble-${it}`,
          name: reader.str(),
          kind: enumValue(FURNITURE_KIND_ORDER, reader.u()),
          width: reader.mm(),
          depth: reader.mm(),
          height: reader.mm(),
          elevation: reader.optMM(),
          position: [0, 0],
          rotation: 0,
          locked: false,
          color: '#000000',
        } as FurnitureItem;
        item.params = CATEGORY_MODELS[item.kind].codec?.unpack(reader);
        item.position = reader.point();
        item.rotation = reader.angle();
        item.locked = reader.b();
        item.color = `#${reader.u().toString(16).padStart(6, '0')}`;
        const groupFirstIndex = reader.u();
        if (groupFirstIndex > 0) item.groupId = `groupe-${groupFirstIndex - 1}`;
        const sectionIndex = reader.u();
        if (sectionIndex > 0) {
          const section = sections[sectionIndex - 1];
          if (!section) throw new LinkPackError('Section de meuble introuvable.');
          item.sectionId = section.id;
        }
        if (reader.u() === 1) {
          item.clearances = {
            front: reader.mm(),
            back: reader.mm(),
            left: reader.mm(),
            right: reader.mm(),
          };
        }
        if (reader.u() === 1) {
          item.opening = {
            kind: enumValue(['hinged', 'drawer'], reader.u()),
            reach: reader.mm(),
          };
        }
        const surface = reader.u();
        if (surface > 0) item.surface = enumValue(FURNITURE_SURFACES, surface - 1);
        furnishing.levels[levelId].push(item);
      }
    }
    project.furnishing = furnishing;
  }
  const flueCount = reader.count(20);
  if (flueCount) {
    project.flues = Array.from({ length: flueCount }, (_, f) => {
      const levelId = levelIds[reader.u()];
      if (!levelId) throw new LinkPackError('Niveau de départ du conduit introuvable.');
      return {
        id: `conduit-${f}`,
        levelId,
        position: reader.point(),
        diameter: reader.mm(),
        casing: reader.mm(),
        stack: reader.mm(),
        aboveRidge: reader.mm(),
      };
    });
    if (flags & 64) {
      for (const flue of project.flues) {
        const stackColor = reader.optColor();
        if (stackColor !== undefined) flue.stackColor = stackColor;
      }
    }
  }
  if (flags & 32) {
    const site = project.site;
    if (!site) throw new LinkPackError('Détails extérieurs sans terrain.');
    for (const key of SITE_DETAIL_COLORS) {
      const color = reader.optColor();
      if (color !== undefined) site[key] = color;
    }
    for (const line of site.boundaries ?? []) {
      const color = reader.optColor();
      if (color !== undefined) line.color = color;
    }
    for (const [r, roof] of (site.roofs ?? []).entries()) {
      const count = reader.count(60);
      for (let i = 0; i < count; i++) {
        const kind = ROOF_VENT_KINDS[reader.u()];
        if (!kind) throw new LinkPackError('Sortie de toit inconnue.');
        (roof.vents ??= []).push({ id: `sortie-toit-${r}-${i}`, kind, center: reader.point() });
      }
    }
  }
  if (flags & 128) {
    const count = reader.count(100_000);
    for (let i = 0; i < count; i++) {
      const level = project.levels[reader.u()];
      const item = level && project.furnishing?.levels[level.id][reader.u()];
      const post = reader.u();
      const target = reader.oneOf(LINK_TARGETS);
      const place = reader.u();
      const id =
        target === 'light'
          ? level?.lights[place]?.id
          : target === 'furniture'
            ? level && project.furnishing?.levels[level.id][place]?.id
            : level?.walls[place]?.openings?.[reader.u()]?.id;
      if (item?.kind !== 'wall-plate' || post >= item.params.posts.length || !id)
        throw new LinkPackError('Liaison de plaque illisible.');
      (item.params.targets ??= item.params.posts.map(() => []))[post].push(id);
    }
  }
  if (flags & 256) {
    const count = reader.count(100_000);
    for (let i = 0; i < count; i++) {
      const level = project.levels[reader.u()];
      const item = level && project.furnishing?.levels[level.id][reader.u()];
      const extras = item && CATEGORY_MODELS[item.kind].extras;
      if (!extras) throw new LinkPackError('Réglages de meuble illisibles.');
      item.params = extras.unpack(reader, item.params);
    }
  }
  return project;
}

/** Reads the optional glaze and grout written after a tile finish, keeping absent ones absent. */
function withTileLook<T extends object>(
  reader: Unpacker,
  finish: T,
): T & { surface?: (typeof TILE_SURFACES)[number]; groutColor?: string } {
  const surface = reader.optOneOf(TILE_SURFACES);
  const groutColor = reader.optColor();
  return {
    ...finish,
    ...(surface ? { surface } : {}),
    ...(groutColor ? { groutColor } : {}),
  };
}
