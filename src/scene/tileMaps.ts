import type { RoomFloorFinish } from '../model/types';
import {
  fbm,
  greyFromField,
  hash,
  normalFromHeight,
  smoothstep,
  type SurfaceMapData,
} from './surfaceMaps';

/** Tiles per side of the map: neighbours vary in tone without a visible repeat. */
export const TILES_GRID = 4;
/** Real-world span (metres) of the mineral grain detail map. */
export const MINERAL_DETAIL_TILE = [0.29, 0.29] as const;
const TILES_SIZE = 1024;
const MINERAL_DETAIL_SIZE = 256;
/** Half the width of a 3 mm joint, in metres. */
const JOINT_HALF = 0.0015;

export type TileFinish = Pick<
  RoomFloorFinish,
  'color' | 'length' | 'width' | 'surface' | 'groutColor'
>;

export interface TilesMaps {
  albedo: SurfaceMapData;
  normal: SurfaceMapData;
  roughness: SurfaceMapData;
  /** Babylon detail map (R albedo, G/A normal, B roughness) of the mineral grain; satin has none. */
  detail?: SurfaceMapData;
  /** Metres covered by the maps along u and v. */
  period: readonly [number, number];
}

const channels = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const toHex = (rgb: number[]) =>
  `#${rgb
    .map((c) =>
      Math.round(Math.max(0, Math.min(1, c)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** A joint a shade off the tile toward mid grey, as grout is matched to its tiles. */
export function defaultGroutColor(tile: string): string {
  return toHex(channels(tile).map((c) => c * 0.72 + 0.5 * 0.28));
}

/**
 * Albedo, relief and roughness of a grid of tiles at their real size: recessed bevelled joints,
 * a few percent of tone between tiles, and for `mineral` a matte mottled stone grain.
 */
export function tilesMapData(finish: TileFinish): TilesMaps {
  const size = TILES_SIZE;
  const mineral = finish.surface === 'mineral';
  const period = [TILES_GRID * finish.length, TILES_GRID * finish.width] as const;
  const metresPerPx = [period[0] / size, period[1] / size];
  // At least a texel either side, so the joint survives at any tile size.
  const jointPx = metresPerPx.map((m) => Math.max(JOINT_HALF / m, 1));
  const bevelPx = metresPerPx.map((m) => Math.max(0.0015 / m, 1.5));
  const tilePx = [size / TILES_GRID, size / TILES_GRID];
  const base = channels(finish.color);
  const grout = channels(finish.groutColor ?? defaultGroutColor(finish.color));
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    const row = Math.floor(y / tilePx[1]);
    const localY = y + 0.5 - row * tilePx[1];
    const distY = Math.min(localY, tilePx[1] - localY);
    const groutY = 1 - smoothstep(jointPx[1] * 0.65, jointPx[1] * 1.35, distY);
    const grooveY = smoothstep(jointPx[1] * 0.5, jointPx[1] + bevelPx[1], distY);
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const col = Math.floor(x / tilePx[0]);
      const localX = x + 0.5 - col * tilePx[0];
      const distX = Math.min(localX, tilePx[0] - localX);
      const groutX = 1 - smoothstep(jointPx[0] * 0.65, jointPx[0] * 1.35, distX);
      const grooveX = smoothstep(jointPx[0] * 0.5, jointPx[0] + bevelPx[0], distX);
      const groutMix = Math.max(groutX, groutY);
      const groove = Math.min(grooveX, grooveY);
      // Tiles of one batch: a few percent apart, not a checkerboard.
      let tone = 0.96 + hash(col, row, 2024) * 0.08;
      let relief = 0;
      let tileRough = 0.35;
      if (mineral) {
        const mottle = fbm(u, v, 16, 16, 3, 811 + col * 7 + row * 13) - 0.5;
        const speck = smoothstep(0.78, 0.9, fbm(u, v, 128, 128, 1, 823));
        tone *= 1 + mottle * 0.16 - speck * 0.08;
        relief = mottle * 0.08;
        tileRough = 0.84 + mottle * 0.1;
      }
      const i = y * size + x;
      for (let c = 0; c < 3; c++)
        albedo[i * 4 + c] = Math.round(
          Math.max(0, Math.min(1, base[c] * tone * (1 - groutMix) + grout[c] * groutMix)) * 255,
        );
      albedo[i * 4 + 3] = 255;
      height[i] = (0.8 + relief) * groove;
      rough[i] = tileRough * (1 - groutMix) + 0.95 * groutMix;
    }
  }
  return {
    albedo: { size, data: albedo },
    normal: { size, data: normalFromHeight(height, size, 1.25) },
    roughness: { size, data: greyFromField(rough, size) },
    detail: mineral ? mineralDetailData() : undefined,
    period,
  };
}

let mineralDetailCached: SurfaceMapData | undefined;

/** Sub-millimetre stone grain (Babylon detail layout), tiled at its own real size. */
export function mineralDetailData(): SurfaceMapData {
  if (mineralDetailCached) return mineralDetailCached;
  const size = MINERAL_DETAIL_SIZE;
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      field[y * size + x] =
        (fbm(u, v, 24, 24, 2, 841) - 0.5) * 0.6 + (fbm(u, v, 96, 96, 1, 853) - 0.5) * 0.4;
    }
  const normal = normalFromHeight(
    field.map((f) => 0.5 + f),
    size,
    1.4,
  );
  const data = new Uint8Array(size * size * 4);
  const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = clampByte(128 + field[i] * 90);
    data[i * 4 + 1] = normal[i * 4 + 1];
    data[i * 4 + 2] = clampByte(128 - field[i] * 50);
    data[i * 4 + 3] = normal[i * 4];
  }
  mineralDetailCached = { size, data };
  return mineralDetailCached;
}
