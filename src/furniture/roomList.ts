import { pointInPolygon } from '../model/geometry';
import type { Level } from '../model/types';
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
export function piecesByRoom(items: readonly FurnitureItem[], level: Pick<Level, 'rooms'>) {
  const rooms = [
    ...level.rooms.map(({ id, name }) => ({ id, name, items: [] as FurnitureItem[] })),
    { id: '', name: OUTSIDE, items: [] as FurnitureItem[] },
  ];
  for (const item of items) {
    const at = level.rooms.findIndex(({ polygon }) => pointInPolygon(item.position, polygon));
    rooms.at(at)!.items.push(item);
  }
  return rooms.filter((room) => room.items.length);
}
