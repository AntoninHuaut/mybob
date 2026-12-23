import type { HouseProject, SiteSurface, RoomFloorFinish } from '../model/types';
import {
  PLANKS_RELIEF_SIZE,
  PLANKS_SIZE,
  planksDetailData,
  planksGrid,
  planksMapData,
  type SurfaceMapData,
} from './surfaceMaps';
import { TILES_GRID, TILES_SIZE, tilesMapData, type TileFinish } from './tileMaps';

/** One board or tile size and colour; `planks` staggers rows, tiles sit on a grid. */
export type PieceFinish = TileFinish & { pattern: RoomFloorFinish['pattern'] };

export interface FinishMaps {
  albedo: SurfaceMapData;
  normal: SurfaceMapData;
  roughness: SurfaceMapData;
  /** Babylon detail map; satin tiles have none. */
  detail?: SurfaceMapData;
}

/** Texels per side of both detail maps. */
export const FINISH_DETAIL_SIZE = 256;

export const finishKey = (finish: PieceFinish) =>
  `${finish.pattern}:${finish.color}:${finish.length}:${finish.width}:${finish.surface ?? 'satin'}:${finish.groutColor ?? ''}`;

export function finishMapData(finish: PieceFinish): FinishMaps {
  if (finish.pattern !== 'planks') return tilesMapData(finish);
  return { ...planksMapData(finish), detail: planksDetailData() };
}

/** What a texture needs before its pixels exist. */
export function finishLayout(finish: PieceFinish): {
  size: number;
  /** Texels per side of the normal and roughness maps. */
  reliefSize: number;
  period: readonly [number, number];
} {
  if (finish.pattern !== 'planks')
    return {
      size: TILES_SIZE,
      reliefSize: TILES_SIZE,
      period: [TILES_GRID * finish.length, TILES_GRID * finish.width],
    };
  const [columns, rows] = planksGrid(finish.length);
  return {
    size: PLANKS_SIZE,
    reliefSize: PLANKS_RELIEF_SIZE,
    period: [columns * finish.length, rows * finish.width],
  };
}

/** The floor of rooms without a `floorFinish`: wood-effect boards, or pale parquet strips. */
export function houseFloor(finishes: HouseProject['finishes'] = {}): PieceFinish {
  return finishes.floorFinish === 'blond-parquet'
    ? { pattern: 'planks', color: '#d9b384', length: 0.8, width: 0.1 }
    : { pattern: 'planks', color: '#ccb596', length: 1.2, width: 0.2 };
}

/** The slabs of a terrace, 60 × 60 cm. */
export const TERRACE_SLABS: PieceFinish = {
  pattern: 'tiles',
  color: '#b8b0a2',
  length: 0.6,
  width: 0.6,
  surface: 'mineral',
};

/** The decking of a wooden terrace: 14 cm boards along the plan's x. */
export const TERRACE_BOARDS: PieceFinish = {
  pattern: 'planks',
  color: '#a9825a',
  length: 2.4,
  width: 0.14,
};

export const terraceFinish = ({ finish }: Pick<SiteSurface, 'finish'>) =>
  finish === 'wood' ? TERRACE_BOARDS : TERRACE_SLABS;

/** Every distinct floor, wall-tile and terrace finish of a project, on all its levels. */
export function projectFinishes(project: HouseProject): PieceFinish[] {
  const finishes = new Map<string, PieceFinish>();
  const add = (finish: PieceFinish) => finishes.set(finishKey(finish), finish);
  for (const surface of project.site?.surfaces ?? [])
    if (surface.kind === 'terrace') add(terraceFinish(surface));
  // The slab spans the level outline even before the first room is drawn.
  add(houseFloor(project.finishes));
  for (const level of project.levels)
    for (const room of level.rooms) {
      if (room.floorFinish) add(room.floorFinish);
      for (const { color, length, width, surface, groutColor } of room.wallTiles ?? [])
        add({ pattern: 'tiles', color, length, width, surface, groutColor });
    }
  return [...finishes.values()];
}

interface Entry {
  used: boolean;
  maps?: FinishMaps;
  pending?: Promise<FinishMaps>;
}

/**
 * The maps of the scene on screen and of the one before it: a plan edit rebuilds the scene
 * without generating its floors again, and abandoned finishes do not pile up (24 MB a floor).
 */
export class FinishMapCache {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly generate = finishMapData) {}

  /** A scene is about to be built: forget the finishes the last one did not use. */
  startScene(): void {
    for (const [key, entry] of this.entries) {
      if (!entry.used && !entry.pending) this.entries.delete(key);
      entry.used = false;
    }
  }

  /** The maps, or the promise of maps a worker is still generating. */
  get(finish: PieceFinish): FinishMaps | Promise<FinishMaps> {
    const key = finishKey(finish);
    let entry = this.entries.get(key);
    if (!entry) this.entries.set(key, (entry = { used: true }));
    entry.used = true;
    if (entry.pending) return entry.pending;
    return (entry.maps ??= this.generate(finish));
  }

  /** Adopts maps generated elsewhere; without an answer they are generated here. */
  expect(finish: PieceFinish, answer: Promise<FinishMaps | undefined>): Promise<FinishMaps> {
    const entry: Entry = { used: true };
    entry.pending = answer.then((maps) => {
      entry.maps = maps ?? this.generate(finish);
      entry.pending = undefined;
      return entry.maps;
    });
    this.entries.set(finishKey(finish), entry);
    return entry.pending;
  }

  has(finish: PieceFinish): boolean {
    return this.entries.has(finishKey(finish));
  }

  /** Workers skip existing maps. Keep those maps through the upcoming startScene sweep. */
  reserve(finish: PieceFinish): boolean {
    const entry = this.entries.get(finishKey(finish));
    if (!entry) return false;
    entry.used = true;
    return true;
  }
}

export const finishMaps = new FinishMapCache();
