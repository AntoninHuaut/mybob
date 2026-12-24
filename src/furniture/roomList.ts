import { pointInPolygon } from '../model/geometry';
import type { Level } from '../model/types';
import type { FurnitureItem } from './model';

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
    const sizes = [item.width, item.depth, item.height].map((side) => side.toFixed(3));
    const key = [item.kind, label, ...sizes].join('|');
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { key, label, items: [item] });
  }
  return [...groups.values()];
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
