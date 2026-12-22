import { deriveRooms } from './roomDerivation';
import type { HouseProject, Level } from './types';

/** Slab between a ceiling and the floor above: about what both reference plans show. */
export const FLOOR_DEPTH = 0.5;

const sorted = (levels: Level[]) => [...levels].sort((a, b) => a.elevation - b.elevation);

/** Every flight rises exactly to the level above it; a level with none above keeps none. */
function syncStairs(levels: Level[]): Level[] {
  const order = sorted(levels);
  return levels.map((level) => {
    if (!level.stairs?.length) return level;
    const above = order[order.indexOf(level) + 1];
    return {
      ...level,
      stairs: above
        ? level.stairs.map((s) => ({ ...s, rise: above.elevation - level.elevation }))
        : [],
    };
  });
}

/**
 * Rooms an edit created get ids no other level uses: room ids are project-wide, while a level
 * names its new rooms « room-N » on its own.
 */
export function withUniqueRoomIds(previous: HouseProject, next: HouseProject): HouseProject {
  const before = new Map(previous.levels.map((l) => [l.id, new Set(l.rooms.map((r) => r.id))]));
  const taken = new Set<string>();
  for (const level of next.levels) for (const room of level.rooms) taken.add(room.id);
  const counts = new Map<string, number>();
  for (const level of next.levels)
    for (const room of level.rooms) counts.set(room.id, (counts.get(room.id) ?? 0) + 1);
  let changed = false;
  const levels = next.levels.map((level) => {
    const old = before.get(level.id);
    const rooms = level.rooms.map((room) => {
      if (old?.has(room.id) || counts.get(room.id) === 1) return room;
      let id = `${level.id}-${room.id}`;
      for (let n = 2; taken.has(id); n++) id = `${level.id}-${room.id}-${n}`;
      taken.add(id);
      counts.set(room.id, counts.get(room.id)! - 1);
      changed = true;
      return { ...room, id };
    });
    return rooms.some((r, i) => r !== level.rooms[i]) ? { ...level, rooms } : level;
  });
  return changed ? { ...next, levels } : next;
}

/** The same for walls, whose ids are project-wide too; the paint on a renamed wall follows it. */
export function withUniqueWallIds(previous: HouseProject, next: HouseProject): HouseProject {
  const before = new Map(previous.levels.map((l) => [l.id, new Set(l.walls.map((w) => w.id))]));
  const counts = new Map<string, number>();
  for (const level of next.levels)
    for (const wall of level.walls) counts.set(wall.id, (counts.get(wall.id) ?? 0) + 1);
  const taken = new Set(counts.keys());
  let changed = false;
  const levels = next.levels.map((level) => {
    const old = before.get(level.id);
    const names = new Map<string, string>();
    const walls = level.walls.map((wall) => {
      if (old?.has(wall.id) || counts.get(wall.id) === 1) return wall;
      let id = `${level.id}-${wall.id}`;
      for (let n = 2; taken.has(id); n++) id = `${level.id}-${wall.id}-${n}`;
      taken.add(id);
      counts.set(wall.id, counts.get(wall.id)! - 1);
      names.set(wall.id, id);
      return { ...wall, id };
    });
    if (!names.size) return level;
    changed = true;
    const rename = <T extends { wallId: string }>(list: T[] | undefined) =>
      list?.map((item) =>
        names.has(item.wallId) ? { ...item, wallId: names.get(item.wallId)! } : item,
      );
    const rooms = level.rooms.map((room) =>
      room.wallFaces?.some((f) => names.has(f.wallId)) ||
      room.wallTiles?.some((t) => names.has(t.wallId))
        ? {
            ...room,
            ...(room.wallFaces && { wallFaces: rename(room.wallFaces) }),
            ...(room.wallTiles && { wallTiles: rename(room.wallTiles) }),
          }
        : room,
    );
    return { ...level, walls, rooms };
  });
  return changed ? { ...next, levels } : next;
}

/**
 * « Ajouter un étage »: a level on top of the highest one, over its slab, walled by a copy of
 * its exterior walls (without openings) so the upper floor starts from the same outline.
 */
export function addLevelOnTop(project: HouseProject): { project: HouseProject; levelId: string } {
  const top = sorted(project.levels).at(-1)!;
  const ids = new Set(project.levels.map((l) => l.id));
  let n = project.levels.length + 1;
  while (ids.has(`level-${n}`)) n++;
  const id = `level-${n}`;
  const names = new Set(project.levels.map((l) => l.name));
  let floor = project.levels.length;
  while (names.has(`Étage ${floor}`)) floor++;
  const walls = top.walls
    .filter((w) => w.exterior)
    .map(({ openings: _, height: __, ...w }, i) => ({ ...w, id: `${id}-wall-${i + 1}` }));
  const rooms = deriveRooms(walls, []).map((room) => ({ ...room, id: `${id}-${room.id}` }));
  const level: Level = {
    id,
    name: `Étage ${floor}`,
    elevation: top.elevation + top.ceilingHeight + FLOOR_DEPTH,
    ceilingHeight: 2.5,
    outline: top.outline,
    walls,
    rooms,
    lights: [],
    spawn: { position: rooms[0]?.viewpoint ?? top.spawn.position, yaw: top.spawn.yaw },
  };
  return { project: { ...project, levels: [...project.levels, level] }, levelId: id };
}

/**
 * « Ajouter un sous-sol »: a level below the lowest one, keeping the ground floor at index 0
 * so exterior parcel checks remain anchored to the ground-floor footprint.
 */
export function addLevelBelow(project: HouseProject): { project: HouseProject; levelId: string } {
  const bottom = sorted(project.levels)[0]!;
  const ids = new Set(project.levels.map((l) => l.id));
  let n = project.levels.length + 1;
  while (ids.has(`level-${n}`)) n++;
  const id = `level-${n}`;
  const names = new Set(project.levels.map((l) => l.name));
  let name = 'Sous-sol';
  for (let k = 2; names.has(name); k++) name = `Sous-sol ${k}`;
  const ceilingHeight = 2.5;
  const walls = bottom.walls
    .filter((w) => w.exterior)
    .map(({ openings: _, height: __, ...w }, i) => ({ ...w, id: `${id}-wall-${i + 1}` }));
  const rooms = deriveRooms(walls, []).map((room) => ({ ...room, id: `${id}-${room.id}` }));
  const level: Level = {
    id,
    name,
    elevation: bottom.elevation - ceilingHeight - FLOOR_DEPTH,
    ceilingHeight,
    outline: bottom.outline,
    walls,
    rooms,
    lights: [],
    spawn: { position: rooms[0]?.viewpoint ?? bottom.spawn.position, yaw: bottom.spawn.yaw },
  };
  return { project: { ...project, levels: syncStairs([...project.levels, level]) }, levelId: id };
}

export interface LevelChange {
  name?: string;
  elevation?: number;
  ceilingHeight?: number;
}

/** Renames a level or changes its heights; the flights below and on it follow. */
export function updateLevel(project: HouseProject, levelId: string, change: LevelChange) {
  if (!project.levels.some((l) => l.id === levelId)) throw new Error('Ce niveau n’existe plus.');
  if (change.name !== undefined && !change.name.trim()) throw new Error('Donnez un nom au niveau.');
  if (
    change.ceilingHeight !== undefined &&
    !(change.ceilingHeight >= 1.8 && change.ceilingHeight <= 6)
  )
    throw new Error('La hauteur sous plafond doit être comprise entre 180 et 600 cm.');
  if (change.elevation !== undefined && !Number.isFinite(change.elevation))
    throw new Error('L’élévation doit être une hauteur.');
  const levels = project.levels.map((l) => {
    if (l.id !== levelId) return l;
    const { ceilingSlopes, ...level } = {
      ...l,
      ...change,
      ...(change.name !== undefined ? { name: change.name.trim() } : {}),
    };
    // A slope starting at or above the flat ceiling no longer cuts it.
    const cutting = ceilingSlopes?.filter((s) => s.height < level.ceilingHeight);
    return cutting?.length ? { ...level, ceilingSlopes: cutting } : level;
  });
  const order = sorted(levels);
  for (let i = 1; i < order.length; i++)
    if (order[i].elevation < order[i - 1].elevation + order[i - 1].ceilingHeight - 0.001)
      throw new Error('Un niveau ne peut pas commencer sous le plafond du niveau inférieur.');
  return { ...project, levels: syncStairs(levels) };
}

/** Removes a level; the house keeps at least one, and the flights that reached it go. */
export function deleteLevel(project: HouseProject, levelId: string): HouseProject {
  if (project.levels.length < 2) throw new Error('La maison garde au moins un niveau.');
  if (!project.levels.some((l) => l.id === levelId)) throw new Error('Ce niveau n’existe plus.');
  const { flues, ...rest } = project;
  const remaining = flues?.filter((flue) => flue.levelId !== levelId);
  return {
    ...rest,
    levels: syncStairs(project.levels.filter((l) => l.id !== levelId)),
    ...(remaining?.length ? { flues: remaining } : {}),
  };
}

export type Finishes = NonNullable<HouseProject['finishes']>;

/** Interior finishes of the whole house; an empty value goes back to the default. */
export function updateFinishes(project: HouseProject, change: Partial<Finishes>): HouseProject {
  const finishes: Finishes = { ...project.finishes };
  for (const [key, value] of Object.entries(change) as [keyof Finishes, string | undefined][]) {
    if (value === undefined || value === '') delete finishes[key];
    else if (key === 'floorFinish') {
      if (value !== 'blond-parquet') throw new Error('Finition de sol inconnue.');
      finishes.floorFinish = value;
    } else {
      if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error('Couleur invalide.');
      finishes[key] = value;
    }
  }
  const { finishes: _, ...rest } = project;
  return Object.keys(finishes).length ? { ...rest, finishes } : rest;
}
