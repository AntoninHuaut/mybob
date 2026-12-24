import { ceilingHeightAt } from '../../../model/ceiling';
import { alongWall, floorElevationAt, insideSwing, pointInPolygon } from '../../../model/geometry';
import { hasShutter, OPENING_CATALOGUE, openingType } from '../../../model/openingCatalogue';
import type { Level, Point2, ProjectSite } from '../../../model/types';
import type { WallLamp } from '../wall-light/model';
import type { ItemOf, WallPlatePost } from '../../model';
import { postOffsets, type ControlPost } from './model';

/** Something of the level a control post can operate. */
export interface PlateTarget {
  id: string;
  post: ControlPost;
  room: string;
  label: string;
  /** Where it is seen in the house, `height` above the level's floor. */
  at: Point2;
  height: number;
}

const NO_ROOM = 'Extérieur';
const roomName = (level: Level, point: Point2) =>
  level.rooms.find((room) => pointInPolygon(point, room.polygon))?.name ?? NO_ROOM;

function shutterTargets(level: Level): PlateTarget[] {
  return level.walls
    .filter((wall) => wall.exterior)
    .flatMap((wall) =>
      (wall.openings ?? []).filter(hasShutter).map((opening) => {
        const inward = insideSwing(level, wall, opening) ?? 1;
        const middle = opening.offset + opening.width / 2;
        return {
          id: opening.id,
          post: 'shutter' as const,
          room: roomName(level, alongWall(wall, middle, -inward * (wall.thickness / 2 + 0.06))),
          label: OPENING_CATALOGUE[openingType(opening)].label,
          at: alongWall(wall, middle),
          height: (opening.sill ?? 0) + opening.height / 2,
        };
      }),
    );
}

const lightTargets = (level: Level, lamps: readonly WallLamp[], label: string): PlateTarget[] =>
  lamps.map(({ id, position, seen }) => ({
    id,
    post: 'switch',
    room: roomName(level, position),
    label,
    at: seen?.at ?? position,
    height: seen
      ? floorElevationAt(level, position) - level.elevation + seen.height
      : ceilingHeightAt(level, position),
  }));

/** What the level's plates can operate, in the order of its rooms. */
export function plateTargets(
  level: Level,
  site: ProjectSite | undefined,
  lamps: readonly WallLamp[],
): PlateTarget[] {
  const targets = [
    ...lightTargets(level, level.lights, 'Lampe'),
    ...lightTargets(level, lamps, 'Applique'),
    ...(site?.shutterColor ? shutterTargets(level) : []),
  ];
  const order = [...level.rooms.map((room) => room.name), NO_ROOM];
  const alike = (a: PlateTarget) => (b: PlateTarget) => a.room === b.room && a.label === b.label;
  return targets
    .map((target) => {
      const same = targets.filter(alike(target));
      return same.length < 2
        ? target
        : { ...target, label: `${target.label} ${same.indexOf(target) + 1}` };
    })
    .sort((a, b) => order.indexOf(a.room) - order.indexOf(b.room));
}

type Plate = ItemOf<'wall-plate'>;
/** `item` with `id` linked to its `post`th post, or unlinked when it was. */
export function togglePlateTarget(item: Plate, post: number, id: string): Plate {
  const { posts, targets = [] } = item.params;
  const next = posts.map((_, index) => {
    const ids = targets[index] ?? [];
    if (index !== post) return ids;
    return ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];
  });
  const { targets: _, ...params } = item.params;
  return {
    ...item,
    params: { ...params, ...(next.some((ids) => ids.length) ? { targets: next } : {}) },
  };
}

/** The post at `x` metres from the plate's centre. */
export function postAt(posts: readonly WallPlatePost[], width: number, x: number): number {
  const distances = postOffsets(posts, width).map((offset) => Math.abs(offset - x));
  return distances.indexOf(Math.min(...distances));
}

/** What a post does next, and the state it gives its targets; none for an unlinked post. */
export interface PostAction {
  label: string;
  on?: boolean;
}

/** `on` is a lit light or a raised shutter. Several targets move together: off as soon as one is on. */
export function postAction(
  post: ControlPost,
  targets: readonly { on: boolean; room: string }[],
): PostAction {
  if (!targets.length) return { label: 'Non relié' };
  const on = !targets.some((target) => target.on);
  const label =
    post === 'switch'
      ? `${on ? 'Allumer' : 'Éteindre'} : ${[...new Set(targets.map(({ room }) => room))].join(', ')}`
      : `${on ? 'Lever' : 'Baisser'} ${targets.length > 1 ? 'les volets' : 'le volet'}`;
  return { label, on };
}
