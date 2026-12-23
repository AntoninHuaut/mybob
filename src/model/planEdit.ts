import * as v from 'valibot';
import { ceilingOverOpening } from './ceiling';
import { insideSwing, pointInPolygon, wallLength } from './geometry';
import {
  hasGlass,
  OPENING_CATALOGUE,
  retypeOpening,
  isFrenchWindow,
  isWindowOrBay,
  type OpeningType,
} from './openingCatalogue';
import { editOpening, type OpeningMeasurements } from './openingEdit';
import { deriveRooms, exteriorOutline } from './roomDerivation';
import { checkJunctionOpening } from './roomPartition';
import { RoomFloorFinishSchema } from './schema';
import { stairAt } from './stairEdit';
import type { Level, Opening, Point2, Room, RoomFloorFinish, Wall } from './types';
import { simplePolygon } from './validate';

export type PlanSelection =
  | { kind: 'wall'; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'opening'; wallId: string; id: string }
  | { kind: 'stair'; id: string }
  | { kind: 'boundary'; id: string }
  | { kind: 'hatch'; index: number };

/** Position along a wall's axis and distance from it, both in metres. */
function project(wall: Wall, p: Point2) {
  const length = wallLength(wall);
  const u: Point2 = [
    (wall.end[0] - wall.start[0]) / length,
    (wall.end[1] - wall.start[1]) / length,
  ];
  const d: Point2 = [p[0] - wall.start[0], p[1] - wall.start[1]];
  return { along: d[0] * u[0] + d[1] * u[1], off: Math.abs(d[0] * u[1] - d[1] * u[0]), length };
}

/** What a Plan click at `p` designates: an opening over its wall, a wall over a room. */
export function pickPlan(
  level: Level,
  p: Point2,
  tolerance: number,
  /** Which floor voids are hatches, to pick (a stairwell belongs to its flight below). */
  hatches: number[] = [],
): PlanSelection | undefined {
  let best: { wall: Wall; off: number; along: number } | undefined;
  for (const wall of level.walls) {
    const { along, off, length } = project(wall, p);
    if (along < -tolerance || along > length + tolerance) continue;
    if (off > wall.thickness / 2 + tolerance || (best && off >= best.off)) continue;
    best = { wall, off, along };
  }
  if (best) {
    const { wall, along } = best;
    const opening = wall.openings?.find((o) => along >= o.offset && along <= o.offset + o.width);
    return opening
      ? { kind: 'opening', wallId: wall.id, id: opening.id }
      : { kind: 'wall', id: wall.id };
  }
  const boundary = (level.roomBoundaries ?? []).find((b) => {
    const { along, off, length } = project({ ...b, thickness: 0 } as Wall, p);
    return along >= -tolerance && along <= length + tolerance && off <= tolerance;
  });
  if (boundary) return { kind: 'boundary', id: boundary.id };
  const hatch = hatches.find((i) => pointInPolygon(p, level.floorVoids![i]));
  if (hatch !== undefined) return { kind: 'hatch', index: hatch };
  const stair = stairAt(level, p);
  if (stair) return { kind: 'stair', id: stair.id };
  const room = level.rooms.find((r) => pointInPolygon(p, r.polygon));
  return room && { kind: 'room', id: room.id };
}

function withWalls(level: Level, walls: Wall[]): Level {
  const rooms = deriveRooms(walls, level.rooms, level);
  // The visit starts in a room it walks: an edit that leaves the start outside moves it into
  // the first.
  const upright = rooms.find((r) => r.viewpoint)?.viewpoint;
  const spawn =
    upright && !rooms.some((r) => r.viewpoint && pointInPolygon(level.spawn.position, r.polygon))
      ? { ...level.spawn, position: upright }
      : level.spawn;
  // The outline follows the exterior walls' outer faces once they change and close a loop.
  const exterior = walls.filter((w) => w.exterior);
  const before = level.walls.filter((w) => w.exterior);
  const changed = exterior.length !== before.length || exterior.some((w, i) => w !== before[i]);
  const outline = changed ? exteriorOutline(walls) : undefined;
  return {
    ...level,
    walls,
    rooms,
    spawn,
    outline: outline && simplePolygon(outline) ? outline : level.outline,
  };
}

const ENDS = 1e-6;
const same = (a: Point2, b: Point2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < ENDS;
const unit = (wall: Wall): Point2 => {
  const length = wallLength(wall);
  return [(wall.end[0] - wall.start[0]) / length, (wall.end[1] - wall.start[1]) / length];
};
const dot = (a: Point2, b: Point2) => a[0] * b[0] + a[1] * b[1];

/** Distance along `wall` of a point strictly between its ends on its axis, if any. */
function interiorOffset(wall: Wall, p: Point2) {
  const { along, off, length } = project(wall, p);
  return off < ENDS && along > ENDS && along < length - ENDS ? along : undefined;
}

/** Where the line through `origin` along `u` crosses the axis line of `wall`, if not parallel. */
function crossing(origin: Point2, u: Point2, wall: Wall): Point2 | undefined {
  const v = unit(wall);
  const denominator = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(denominator) < 1e-9) return;
  const d: Point2 = [wall.start[0] - origin[0], wall.start[1] - origin[1]];
  const t = (d[0] * v[1] - d[1] * v[0]) / denominator;
  return [origin[0] + u[0] * t, origin[1] + u[1] * t];
}

/** Whether the axes of two walls cross between the ends of both, or overlap along one line. */
function axesCross(a: Wall, b: Wall) {
  const d: Point2 = [a.end[0] - a.start[0], a.end[1] - a.start[1]];
  const e: Point2 = [b.end[0] - b.start[0], b.end[1] - b.start[1]];
  const denominator = d[0] * e[1] - d[1] * e[0];
  const r: Point2 = [b.start[0] - a.start[0], b.start[1] - a.start[1]];
  if (Math.abs(denominator) < 1e-9) {
    const length = wallLength(a);
    if (Math.abs(r[0] * d[1] - r[1] * d[0]) / length > ENDS) return false;
    const along = (p: Point2) => ((p[0] - a.start[0]) * d[0] + (p[1] - a.start[1]) * d[1]) / length;
    const [from, to] = [along(b.start), along(b.end)].sort((x, y) => x - y);
    return Math.min(to, length) - Math.max(from, 0) > ENDS;
  }
  const t = (r[0] * e[1] - r[1] * e[0]) / denominator;
  const s = (r[0] * d[1] - r[1] * d[0]) / denominator;
  const inside = (k: number, length: number) => k * length > ENDS && (1 - k) * length > ENDS;
  return inside(t, wallLength(a)) && inside(s, wallLength(b));
}

/** An opening rises to its wall's top at most, and to the slope of the ceiling over it. */
function assertUnderCeiling(level: Level, wall: Wall, opening: Opening) {
  const top = opening.height + (opening.sill ?? 0);
  if (top > (wall.height ?? level.ceilingHeight) + 0.001)
    throw new Error('L’ouverture dépasse le haut du mur ou le plafond.');
  // A wall taller than the flat ceiling is a dormer's back wall: it crosses the slope.
  if (!level.ceilingSlopes?.length || (wall.height ?? 0) > level.ceilingHeight) return;
  if (top > ceilingOverOpening(level, wall, opening) + 0.001)
    throw new Error('L’ouverture dépasse le plafond en pente.');
}

type EndMoves = Map<string, { start?: Point2; end?: Point2 }>;

function moveEnd(moves: EndMoves, wall: Wall, p: Point2, to: Point2) {
  const move = moves.get(wall.id) ?? {};
  if (same(wall.start, p)) move.start = to;
  if (same(wall.end, p)) move.end = to;
  moves.set(wall.id, move);
}

/**
 * Applies new wall ends. Openings and tiled zones keep their place along a wall whose start
 * moved, junctions may not land in an opening, and rooms are derived again.
 */
function relocate(level: Level, moves: EndMoves): Level {
  /** How far the tiled zones of a wall move along it, by wall id. */
  const shifts = new Map<string, number>();
  const walls = level.walls.map((wall) => {
    const move = moves.get(wall.id);
    if (!move) return wall;
    const start = move.start ?? wall.start;
    const end = move.end ?? wall.end;
    const moved: Wall = { ...wall, start, end };
    if (wallLength(moved) < 0.01 || dot(unit(moved), unit(wall)) <= 0)
      throw new Error('Le déplacement retourne un mur.');
    const u = unit(wall);
    const v = unit(moved);
    const slide = dot([wall.start[0] - start[0], wall.start[1] - start[1]], v);
    // A start moved only across the wall leaves the stored offsets exact.
    const along = Math.abs(slide) > 1e-9 || Math.abs(u[0] * v[1] - u[1] * v[0]) > 1e-9;
    if (move.start && along) shifts.set(wall.id, slide);
    if (move.start && along && wall.openings?.length) {
      moved.openings = wall.openings.map((o) => {
        const at: Point2 = [wall.start[0] + u[0] * o.offset, wall.start[1] + u[1] * o.offset];
        return { ...o, offset: dot([at[0] - start[0], at[1] - start[1]], v) };
      });
      if (moved.openings.some((o) => o.offset < -0.001))
        throw new Error('L’ouverture dépasse le bout du mur.');
    }
    assertOpeningsFit(moved);
    return moved;
  });
  for (const wall of walls) {
    const move = moves.get(wall.id);
    if (!move) continue;
    // Crossings already in the stored plan do not block an edit that keeps them.
    const before = level.walls[walls.indexOf(wall)];
    if (
      walls.some(
        (other, i) =>
          other !== wall && axesCross(wall, other) && !axesCross(before, level.walls[i]),
      )
    )
      throw new Error('Le mur croise un autre mur.');
    for (const p of [move.start, move.end]) {
      if (!p) continue;
      for (const host of walls) {
        const offset = host === wall ? undefined : interiorOffset(host, p);
        if (offset !== undefined) checkJunctionOpening(host, offset, wall);
      }
    }
  }
  const rooms = level.rooms.map((room) => {
    if (!room.wallTiles?.some((t) => shifts.has(t.wallId))) return room;
    const { wallTiles, ...rest } = room;
    const moved = wallTiles.flatMap((t) => {
      const shift = shifts.get(t.wallId);
      if (shift === undefined) return [t];
      const to = t.to + shift;
      return to > 0.001 ? [{ ...t, from: Math.max(0, t.from + shift), to }] : [];
    });
    return moved.length ? { ...rest, wallTiles: moved } : rest;
  });
  return withWalls({ ...level, rooms }, walls);
}

function findWall(level: Level, id: string) {
  const wall = level.walls.find((w) => w.id === id);
  if (!wall) throw new Error('Ce mur n’existe plus.');
  return wall;
}

function assertOpeningsFit(wall: Wall) {
  const length = wallLength(wall);
  if (wall.openings?.some((o) => o.offset + o.width > length + 0.001))
    throw new Error('L’ouverture dépasse le bout du mur.');
}

export function setWallThickness(level: Level, id: string, thickness: number): Level {
  findWall(level, id);
  if (!(thickness > 0 && thickness <= 1))
    throw new Error('L’épaisseur doit être comprise entre 0 et 1 m.');
  return withWalls(
    level,
    level.walls.map((w) => (w.id === id ? { ...w, thickness } : w)),
  );
}

/** Makes a wall a façade wall or a partition; its openings follow, as does the outline. */
export function setWallExterior(level: Level, id: string, exterior: boolean): Level {
  findWall(level, id);
  return withWalls(
    level,
    level.walls.map((w) => {
      if (w.id !== id) return w;
      const { exterior: _, ...wall } = w;
      const openings = w.openings?.map(({ exterior: __, ...o }) =>
        exterior ? { ...o, exterior } : o,
      );
      return { ...wall, ...(exterior ? { exterior } : {}), ...(openings ? { openings } : {}) };
    }),
  );
}

/**
 * Moves the wall's end corner along its axis; the walls meeting at that corner follow. A wall
 * attached only by its end (a stub drawn towards a wall) grows from its free start instead.
 */
export function setWallLength(level: Level, id: string, length: number): Level {
  const wall = findWall(level, id);
  if (!(length > 0)) throw new Error('La longueur doit être positive.');
  const current = wallLength(wall);
  const attached = (p: Point2) =>
    level.walls.some(
      (w) =>
        w !== wall && (same(w.start, p) || same(w.end, p) || interiorOffset(w, p) !== undefined),
    );
  const fromEnd = attached(wall.end) && !attached(wall.start);
  const [fixed, old] = fromEnd ? [wall.end, wall.start] : [wall.start, wall.end];
  const target: Point2 = [
    fixed[0] + ((old[0] - fixed[0]) * length) / current,
    fixed[1] + ((old[1] - fixed[1]) * length) / current,
  ];
  const moves: EndMoves = new Map();
  for (const w of level.walls)
    if (same(w.start, old) || same(w.end, old)) moveEnd(moves, w, old, target);
  return relocate(level, moves);
}

/**
 * Slides a wall along its normal by `delta` metres. Walls meeting its ends keep their direction
 * and stretch to it; partitions ending on it follow; an end on another wall slides along it.
 */
export function moveWall(level: Level, id: string, delta: number): Level {
  const wall = findWall(level, id);
  if (!Number.isFinite(delta)) throw new Error('Le déplacement doit être une distance.');
  const u = unit(wall);
  const n: Point2 = [-u[1], u[0]];
  const shift = (p: Point2): Point2 => [p[0] + n[0] * delta, p[1] + n[1] * delta];
  const origin = shift(wall.start);
  const others = level.walls.filter((w) => w !== wall);
  const moves: EndMoves = new Map();
  const end = (p: Point2): Point2 => {
    const sharing = others.filter((w) => same(w.start, p) || same(w.end, p));
    const hosts = others.filter((w) => interiorOffset(w, p) !== undefined);
    for (const guide of [...sharing, ...hosts]) {
      const q = crossing(origin, u, guide);
      if (!q) continue;
      if (hosts.includes(guide)) {
        const { along, length } = project(guide, q);
        if (along <= ENDS || along >= length - ENDS)
          throw new Error('Le mur dépasse le mur auquel il est raccordé.');
      }
      for (const w of sharing) moveEnd(moves, w, p, q);
      return q;
    }
    return shift(p);
  };
  moves.set(wall.id, { start: end(wall.start), end: end(wall.end) });
  for (const w of others)
    for (const p of [w.start, w.end]) {
      if (interiorOffset(wall, p) === undefined) continue;
      const q = crossing(origin, u, w);
      if (!q) throw new Error('Un mur parallèle empêche ce déplacement.');
      moveEnd(moves, w, p, q);
    }
  return relocate(level, moves);
}

/** Moves the corner at `from` to `to`; every wall ending there follows. */
export function moveCorner(level: Level, from: Point2, to: Point2): Level {
  const moves: EndMoves = new Map();
  for (const wall of level.walls)
    if (same(wall.start, from) || same(wall.end, from)) moveEnd(moves, wall, from, to);
  if (!moves.size) throw new Error('Cet angle n’existe plus.');
  return relocate(level, moves);
}

/** Cuts a wall in two at `offset` metres from its start; the second part gets a new id. */
export function splitWall(level: Level, id: string, offset: number): Level {
  const wall = findWall(level, id);
  const length = wallLength(wall);
  if (!(offset > 0.01 && offset < length - 0.01))
    throw new Error('Coupez le mur entre ses deux extrémités.');
  const openings = wall.openings ?? [];
  if (openings.some((o) => o.offset < offset - 1e-9 && o.offset + o.width > offset + 1e-9))
    throw new Error('Le point de coupe tombe dans une ouverture.');
  const u = unit(wall);
  const p: Point2 = [wall.start[0] + u[0] * offset, wall.start[1] + u[1] * offset];
  const ids = new Set(level.walls.map((w) => w.id));
  let n = ids.size + 1;
  while (ids.has(`wall-${n}`)) n++;
  const first: Wall = { ...wall, end: p, openings: openings.filter((o) => o.offset < offset) };
  const second: Wall = {
    ...wall,
    id: `wall-${n}`,
    start: p,
    openings: openings
      .filter((o) => o.offset >= offset)
      .map((o) => ({ ...o, offset: o.offset - offset })),
  };
  // Paint on the cut wall's faces carries over to both parts; a tiled zone is cut in two.
  const rooms = level.rooms.map((room) => {
    let next = room;
    if (room.wallFaces?.some((f) => f.wallId === id))
      next = {
        ...next,
        wallFaces: room.wallFaces.flatMap((f) =>
          f.wallId === id ? [f, { ...f, wallId: second.id }] : [f],
        ),
      };
    if (room.wallTiles?.some((t) => t.wallId === id))
      next = {
        ...next,
        wallTiles: room.wallTiles.flatMap((t) => {
          if (t.wallId !== id) return [t];
          const parts: typeof room.wallTiles = [];
          if (t.from < offset - 1e-9) parts.push({ ...t, to: Math.min(t.to, offset) });
          if (t.to > offset + 1e-9)
            parts.push({
              ...t,
              wallId: second.id,
              from: Math.max(t.from - offset, 0),
              to: t.to - offset,
            });
          return parts;
        }),
      };
    return next;
  });
  const walls = [...level.walls.map((w) => (w === wall ? first : w)), second];
  return withWalls({ ...level, rooms }, walls);
}

/**
 * Undoes `splitWall`: merges a wall with the walls continuing it in line at either end, when
 * they share its thickness, height and façade status. The first piece keeps its id.
 */
export function joinWall(level: Level, id: string): Level {
  const wall = findWall(level, id);
  const u = unit(wall);
  const continues = (w: Wall) =>
    w !== wall &&
    Math.abs(w.thickness - wall.thickness) < 1e-9 &&
    w.height === wall.height &&
    !!w.exterior === !!wall.exterior &&
    dot(unit(w), u) > 1 - 1e-9;
  const before = level.walls.find((w) => continues(w) && same(w.end, wall.start));
  const after = level.walls.find((w) => continues(w) && same(w.start, wall.end));
  if (!before && !after) return level;
  const pieces = [before, wall, after].filter((w): w is Wall => !!w);
  const [first, last] = [pieces[0], pieces.at(-1)!];
  let offset = 0;
  const openings: Opening[] = [];
  for (const piece of pieces) {
    for (const o of piece.openings ?? []) openings.push({ ...o, offset: o.offset + offset });
    offset += wallLength(piece);
  }
  const { openings: _, ...rest } = first;
  const merged: Wall = { ...rest, end: last.end, ...(openings.length ? { openings } : {}) };
  const removed = new Set(pieces.slice(1).map((w) => w.id));
  // Paint on the removed pieces was copied from the first one by `splitWall`; their tiled
  // zones move onto the merged wall at their distance along it.
  const starts = new Map<string, number>();
  pieces.reduce((start, piece) => (starts.set(piece.id, start), start + wallLength(piece)), 0);
  const rooms = level.rooms.map((room) => {
    let next = room;
    if (room.wallFaces?.some((f) => removed.has(f.wallId)))
      next = { ...next, wallFaces: room.wallFaces.filter((f) => !removed.has(f.wallId)) };
    if (room.wallTiles?.some((t) => starts.has(t.wallId) && t.wallId !== first.id))
      next = {
        ...next,
        wallTiles: room.wallTiles.map((t) => {
          const start = starts.get(t.wallId);
          return start === undefined
            ? t
            : { ...t, wallId: first.id, from: t.from + start, to: t.to + start };
        }),
      };
    return next;
  });
  const walls = level.walls
    .filter((w) => !removed.has(w.id))
    .map((w) => (w === first ? merged : w));
  return withWalls({ ...level, rooms }, walls);
}

export function deleteWall(level: Level, id: string): Level {
  findWall(level, id);
  return withWalls(
    level,
    level.walls.filter((w) => w.id !== id),
  );
}

/** `floorFinish: null` gives the room the house floor again. */
export type RoomChange = Partial<Pick<Room, 'name' | 'kind' | 'floorOffset'>> & {
  floorFinish?: RoomFloorFinish | null;
};

export function updateRoom(level: Level, id: string, change: RoomChange): Level {
  if (change.name !== undefined && !change.name.trim())
    throw new Error('Le nom de la pièce ne peut pas être vide.');
  if (change.floorFinish && !v.is(RoomFloorFinishSchema, change.floorFinish))
    throw new Error('Revêtement de sol invalide : lames ou carreaux de 5 à 300 cm.');
  if (change.floorOffset !== undefined && !(change.floorOffset >= -1 && change.floorOffset <= 0))
    throw new Error('Le sol de la pièce descend de 0 à 100 cm sous le niveau.');
  const name = change.name?.trim();
  return {
    ...level,
    rooms: level.rooms.map((r) => {
      if (r.id !== id) return r;
      const room = { ...r, ...change, ...(name !== undefined ? { name } : {}) };
      // A floor back at the level's height is no offset at all.
      if (room.floorOffset === 0) delete room.floorOffset;
      if (room.floorFinish === null) delete room.floorFinish;
      return room as Room;
    }),
  };
}

/** A wall's own height, or the level's ceiling height again with `undefined`. */
export function setWallHeight(level: Level, id: string, height: number | undefined): Level {
  const wall = findWall(level, id);
  if (height !== undefined && !(height >= 0.5 && height <= 10))
    throw new Error('La hauteur du mur doit être comprise entre 50 et 1000 cm.');
  if (height !== undefined && height > level.ceilingHeight + 0.001)
    throw new Error(
      `La hauteur du mur ne peut pas dépasser celle sous plafond (${Math.round(level.ceilingHeight * 100)} cm).`,
    );
  const top = height ?? level.ceilingHeight;
  if (wall.openings?.some((o) => o.height + (o.sill ?? 0) > top + 0.001))
    throw new Error('Une ouverture dépasserait le haut du mur.');
  return {
    ...level,
    walls: level.walls.map((w) => {
      if (w.id !== id) return w;
      const { height: _, ...rest } = w;
      return height === undefined ? rest : { ...rest, height };
    }),
  };
}

/**
 * Places a door or a window centred `at` metres along a wall, kept inside its ends; with a
 * `step`, its distance from the wall start is rounded to it.
 */
export function addOpening(
  level: Level,
  wallId: string,
  type: OpeningType,
  at: number,
  id: string,
  step?: number,
): Level {
  const wall = findWall(level, wallId);
  const measurements = OPENING_CATALOGUE[type].template;
  const length = wallLength(wall);
  if (measurements.width > length + 0.001)
    throw new Error('Le mur est trop court pour cette ouverture.');
  const wanted = at - measurements.width / 2;
  // Dividing by the step count keeps k/20 as the nearest double, unlike k × 0.05.
  const rounded = step ? Math.round(wanted / step) / (1 / step) : wanted;
  const distance = Math.min(Math.max(rounded, 0), length - measurements.width);
  const opening = editOpening(wall, id, {
    ...measurements,
    reference: 'start',
    distance: Math.max(0, distance),
  });
  assertUnderCeiling(level, wall, opening);
  if (opening.kind === 'door') opening.swing = insideSwing(level, wall, opening) ?? opening.swing;
  return {
    ...level,
    walls: level.walls.map((w) =>
      w.id === wallId ? { ...w, openings: [...(w.openings ?? []), opening] } : w,
    ),
  };
}

export type OpeningPlacement =
  { wallId: string; level: Level; opening: Opening } | { wallId?: string; error: string };

/**
 * « Porte » / « Fenêtre » at a Plan point: the level with the opening centred there, or the
 * French reason it cannot go there. The same answer previews the pointer and places on click.
 */
export function placeOpening(
  level: Level,
  type: OpeningType,
  at: Point2,
  tolerance: number,
  id: string,
  step?: number,
): OpeningPlacement {
  const hit = pickPlan(level, at, tolerance);
  const wallId = hit?.kind === 'wall' ? hit.id : hit?.kind === 'opening' ? hit.wallId : undefined;
  const wall = level.walls.find((w) => w.id === wallId);
  if (!wall)
    return {
      error: `Ici, il n’y a pas de mur. Cliquez sur un mur pour y placer ${OPENING_CATALOGUE[type].noun}.`,
    };
  try {
    const next = addOpening(level, wall.id, type, project(wall, at).along, id, step);
    const opening = findWall(next, wall.id).openings!.find((o) => o.id === id)!;
    return { wallId: wall.id, level: next, opening };
  } catch (error) {
    return {
      wallId: wall.id,
      // Only our own refusals carry a French message; anything else is a bug, not a reason.
      error:
        error instanceof Error && !(error instanceof TypeError)
          ? error.message
          : 'Ouverture impossible ici.',
    };
  }
}

/** Slides an opening along its wall to `offset` metres from the wall start. */
export function moveOpening(level: Level, wallId: string, id: string, offset: number): Level {
  return updateOpening(level, wallId, id, { reference: 'start', distance: offset });
}

/** Changes some measurements of an opening; the others keep their exact stored values. */
export function updateOpening(
  level: Level,
  wallId: string,
  id: string,
  change: Partial<OpeningMeasurements>,
): Level {
  const wall = findWall(level, wallId);
  const source = wall.openings?.find((o) => o.id === id);
  if (!source) throw new Error('Cette ouverture n’existe plus.');
  const width = change.width ?? source.width;
  const reference = change.reference ?? 'start';
  const distance =
    change.distance ??
    (reference === 'end' ? wallLength(wall) - width - source.offset : source.offset);
  const { offset: _, id: __, exterior: ___, ...stored } = source;
  const opening = editOpening(wall, id, { ...stored, ...change, width, reference, distance });
  assertUnderCeiling(level, wall, opening);
  return {
    ...level,
    walls: level.walls.map((w) =>
      w.id === wallId ? { ...w, openings: w.openings!.map((o) => (o.id === id ? opening : o)) } : w,
    ),
  };
}

/** `null` gives back the house joinery colour, or a plain leaf; `false` clears the mark. */
export interface OpeningFinish {
  color?: string | null;
  leafDesign?: Opening['leafDesign'] | null;
  frosted?: boolean;
  noShutter?: boolean;
  shutter?: boolean;
}

/** An opening's own joinery colour, leaf design, panes and shutter, checked as on import. */
export function setOpeningFinish(
  level: Level,
  wallId: string,
  id: string,
  change: OpeningFinish,
): Level {
  const wall = findWall(level, wallId);
  const source = wall.openings?.find((o) => o.id === id);
  if (!source) throw new Error('Cette ouverture n’existe plus.');
  if (change.color && !/^#[0-9a-fA-F]{6}$/.test(change.color))
    throw new Error('La couleur d’une menuiserie doit être #rrggbb.');
  if (change.leafDesign && (source.kind !== 'door' || source.glazed))
    throw new Error('Seule une porte pleine peut avoir un modèle de vantail.');
  if (change.frosted && !hasGlass(source)) throw new Error('Seul un vitrage peut être dépoli.');
  if (change.noShutter && !isWindowOrBay(source))
    throw new Error('Seule une fenêtre ou une baie peut se passer de volet roulant.');
  if (change.shutter && !isFrenchWindow(source))
    throw new Error('Seule une porte-fenêtre demande son volet roulant.');
  const opening: Opening = { ...source };
  if (change.color === null) delete opening.color;
  else if (change.color !== undefined) opening.color = change.color;
  if (change.leafDesign === null) delete opening.leafDesign;
  else if (change.leafDesign !== undefined) opening.leafDesign = change.leafDesign;
  if (change.frosted) opening.frosted = true;
  else if (change.frosted === false) delete opening.frosted;
  if (change.noShutter) opening.noShutter = true;
  else if (change.noShutter === false) delete opening.noShutter;
  if (change.shutter) opening.shutter = true;
  else if (change.shutter === false) delete opening.shutter;
  return {
    ...level,
    walls: level.walls.map((w) =>
      w.id === wallId ? { ...w, openings: w.openings!.map((o) => (o.id === id ? opening : o)) } : w,
    ),
  };
}

/** Turns an opening into another catalogue type, in place (`retypeOpening`). */
export function setOpeningType(level: Level, wallId: string, id: string, type: OpeningType): Level {
  const wall = findWall(level, wallId);
  if (!wall.openings?.some((o) => o.id === id)) throw new Error('Cette ouverture n’existe plus.');
  return {
    ...level,
    walls: level.walls.map((w) =>
      w.id === wallId
        ? { ...w, openings: w.openings!.map((o) => (o.id === id ? retypeOpening(o, type) : o)) }
        : w,
    ),
  };
}

export function deleteOpening(level: Level, wallId: string, id: string): Level {
  return {
    ...level,
    walls: level.walls.map((w) =>
      w.id === wallId ? { ...w, openings: (w.openings ?? []).filter((o) => o.id !== id) } : w,
    ),
  };
}
