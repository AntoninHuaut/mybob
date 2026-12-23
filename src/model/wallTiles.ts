import * as v from 'valibot';
import { wallLength } from './geometry';
import { SIDE_SAMPLE, wallSideSpans } from './paint';
import { MAX_WALL_TILES, WallTilesSchema } from './schema';
import type { Level, Room, WallTiles } from './types';

/** The least height or width worth a new zone. */
const MIN_FREE = 0.1;
const NEW_TILES = { color: '#f2f1ec', length: 0.2, width: 0.2 };

/** The part of one side of a wall that a room faces, in metres along the wall. */
export interface WallFace {
  roomId: string;
  name: string;
  side: WallTiles['side'];
  from: number;
  to: number;
}

/** Where a zone stands: its room, and its rank in that room's `wallTiles`. */
export interface TilesPlace {
  roomId: string;
  index: number;
}
export interface PlacedTiles extends TilesPlace {
  zone: WallTiles;
}

export function wallFacesOf(level: Level, wallId: string): WallFace[] {
  const wall = level.walls.find((w) => w.id === wallId);
  if (!wall) return [];
  const faces: WallFace[] = [];
  for (const side of [1, -1] as const)
    for (const { room, start, end } of wallSideSpans(
      level,
      wall,
      0,
      wallLength(wall),
      side * (wall.thickness / 2 + SIDE_SAMPLE),
    )) {
      const known = faces.find((face) => face.roomId === room.id && face.side === side);
      if (known) known.to = end;
      else faces.push({ roomId: room.id, name: room.name, side, from: start, to: end });
    }
  return faces;
}

export const tilesOnWall = (level: Level, wallId: string): PlacedTiles[] =>
  level.rooms.flatMap((room) =>
    (room.wallTiles ?? []).flatMap((zone, index) =>
      zone.wallId === wallId ? [{ roomId: room.id, index, zone }] : [],
    ),
  );

function withZones(level: Level, roomId: string, change: (zones: WallTiles[]) => WallTiles[]) {
  return {
    ...level,
    rooms: level.rooms.map((room): Room => {
      if (room.id !== roomId) return room;
      const { wallTiles, ...rest } = room;
      const zones = change(wallTiles ?? []);
      if (zones.length > MAX_WALL_TILES)
        throw new Error(`Une pièce porte au plus ${MAX_WALL_TILES} zones de faïence.`);
      return zones.length ? { ...rest, wallTiles: zones } : rest;
    }),
  };
}

/** Tiles the first face with room left: above its zones, else beside them. */
export function addWallTiles(level: Level, wallId: string): Level {
  const faces = wallFacesOf(level, wallId);
  if (!faces.length) throw new Error('Aucune pièce ne touche ce mur.');
  const height = level.walls.find((w) => w.id === wallId)!.height ?? level.ceilingHeight;
  for (const { roomId, side, from, to } of faces) {
    const room = level.rooms.find((r) => r.id === roomId)!;
    const top = height - (room.floorOffset ?? 0);
    const zones = (room.wallTiles ?? []).filter((z) => z.wallId === wallId && z.side === side);
    const bottom = Math.max(0, ...zones.map((zone) => zone.top));
    const start = Math.max(from, ...zones.map((zone) => zone.to));
    const free =
      top - bottom >= MIN_FREE
        ? { from, to, bottom, top }
        : to - start >= MIN_FREE && { from: start, to, bottom: 0, top };
    if (free)
      return withZones(level, roomId, (all) => [...all, { wallId, side, ...free, ...NEW_TILES }]);
  }
  throw new Error('Ce mur est déjà carrelé jusqu’en haut : réduisez d’abord une faïence.');
}

const zoneAt = (level: Level, { roomId, index }: TilesPlace) => {
  const zone = level.rooms.find((room) => room.id === roomId)?.wallTiles?.[index];
  if (!zone) throw new Error('Cette faïence n’existe plus.');
  return zone;
};

/** Replaces a zone; one moved to the room of `roomId` keeps what fits that room's face, or covers it. */
export function updateWallTiles(
  level: Level,
  at: TilesPlace,
  zone: WallTiles,
  roomId = at.roomId,
): Level {
  zoneAt(level, at);
  if (!v.is(WallTilesSchema, zone))
    throw new Error('Un carreau mesure de 2 à 300 cm, et une zone commence à 0 cm au moins.');
  if (zone.from >= zone.to || zone.bottom >= zone.top)
    throw new Error('La fin de la zone doit dépasser son début, et son haut dépasser son bas.');
  if (roomId === at.roomId)
    return withZones(level, roomId, (zones) => zones.map((z, i) => (i === at.index ? zone : z)));
  const face = wallFacesOf(level, zone.wallId).find(
    (f) => f.roomId === roomId && f.side === zone.side,
  );
  if (!face) throw new Error('Cette pièce ne touche plus ce côté du mur.');
  const kept = { from: Math.max(zone.from, face.from), to: Math.min(zone.to, face.to) };
  const { from, to } = kept.to - kept.from >= MIN_FREE ? kept : face;
  return withZones(removeWallTiles(level, at), roomId, (zones) => [
    ...zones,
    { ...zone, from, to },
  ]);
}

export function removeWallTiles(level: Level, at: TilesPlace): Level {
  zoneAt(level, at);
  return withZones(level, at.roomId, (zones) => zones.filter((_, i) => i !== at.index));
}
