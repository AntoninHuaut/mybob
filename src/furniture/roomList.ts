import { pointInPolygon } from '../model/geometry';
import type { Level, Point2 } from '../model/types';
import type { FurnitureItem } from './model';
import { look } from './pictures';

/** Pieces that only differ by where they stand, or by a number after their name. */
export interface AlikePieces {
  key: string;
  label: string;
  items: FurnitureItem[];
}

export const OUTSIDE = 'Hors des pièces';

/** « Chaise 2 (copie) » reads « Chaise ». */
const commonName = (name: string) =>
  name.replace(/(\s+\(copie\))+$/, '').replace(/\s+\d+$/, '') || name;

export function groupAlike(items: readonly FurnitureItem[]): AlikePieces[] {
  const groups = new Map<string, AlikePieces>();
  for (const item of items) {
    const label = commonName(item.name);
    const key = `${label}|${look(item)}`;
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { key, label, items: [item] });
  }
  return [...groups.values()];
}

/** Tells apart pieces of one group: a shared name gets a number no other piece has. */
export function distinctNames(items: readonly FurnitureItem[], label: string): string[] {
  const names = items.map((item) => item.name);
  const used = new Set(names);
  let number = 1;
  return names.map((name) => {
    if (names.indexOf(name) === names.lastIndexOf(name)) return name;
    while (used.has(`${label} ${number}`)) number++;
    used.add(`${label} ${number}`);
    return `${label} ${number}`;
  });
}

/** The rooms that hold something, in the order of the level, then what stands in none. */
export function byRoom(
  items: readonly FurnitureItem[],
  lights: Level['lights'],
  level: Pick<Level, 'rooms'>,
) {
  const rooms = [...level.rooms, { id: '', name: OUTSIDE }].map(({ id, name }) => ({
    id,
    name,
    items: [] as FurnitureItem[],
    lights: [] as Level['lights'],
  }));
  // None is index -1: the last entry.
  const at = ({ position }: { position: Point2 }) =>
    rooms.at(level.rooms.findIndex(({ polygon }) => pointInPolygon(position, polygon)))!;
  for (const item of items) at(item).items.push(item);
  for (const light of lights) at(light).lights.push(light);
  return rooms.filter((room) => room.items.length || room.lights.length);
}
