import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { exteriorMaps } from './exteriorMaps';
import type { MapSource } from './mapSet';
import { fbm, normalFromHeight, smoothstep, surfaceMaps, type SurfaceMapData } from './surfaceMaps';

// The pixel generators live in `surfaceMaps.ts`, free of Babylon so a worker can run them.
export * from './surfaceMaps';
export * from './exteriorMaps';

/** The first channel of a map: Babylon reads nothing else from a roughness map. */
export function redChannel({ data, size }: SurfaceMapData): Uint8Array {
  const red = new Uint8Array(size * size);
  for (let i = 0; i < red.length; i++) red[i] = data[i * 4];
  return red;
}

/** One byte per texel instead of four; without data, allocated at its size to be filled later. */
export function createRoughnessTexture(
  scene: Scene,
  size: number,
  map?: SurfaceMapData,
): RawTexture {
  return RawTexture.CreateRTexture(
    map ? redChannel(map) : null,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
}

/**
 * A generated map on the GPU, tiling: every surface map wraps on world-scale UVs. A late map is
 * allocated at its size and filled when its pixels arrive; pending data keeps the view's
 * preparation behind its overlay until then.
 */
export function uploadSurfaceMap(
  scene: Scene,
  name: string,
  map: MapSource,
  roughness = false,
): RawTexture {
  const ready = 'data' in map ? map : undefined;
  const texture = roughness
    ? createRoughnessTexture(scene, map.size, ready)
    : RawTexture.CreateRGBATexture(
        ready?.data ?? null,
        map.size,
        map.size,
        scene,
        true,
        false,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
  if ('pending' in map) {
    scene.addPendingData(texture);
    void map.pending.then((late) => {
      if (scene.isDisposed) return;
      // A texture released meanwhile has no internal texture left to fill.
      if (texture.getInternalTexture()) texture.update(roughness ? redChannel(late) : late.data);
      scene.removePendingData(texture);
    });
  }
  texture.name = name;
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  return texture;
}

export interface SurfaceTextures {
  plasterNormal: RawTexture;
  plasterRoughness: RawTexture;
  concreteNormal: RawTexture;
  concreteRoughness: RawTexture;
  metalNormal: RawTexture;
  metalRoughness: RawTexture;
}

/** The GPU side of the maps, one set per scene. */
export function createSurfaceTextures(scene: Scene): SurfaceTextures {
  const upload = (name: string, map: keyof SurfaceTextures) =>
    uploadSurfaceMap(scene, name, surfaceMaps.source(map), map.endsWith('Roughness'));
  return {
    plasterNormal: upload('plaster-normal', 'plasterNormal'),
    plasterRoughness: upload('plaster-roughness', 'plasterRoughness'),
    concreteNormal: upload('concrete-normal', 'concreteNormal'),
    concreteRoughness: upload('concrete-roughness', 'concreteRoughness'),
    metalNormal: upload('metal-normal', 'metalNormal'),
    metalRoughness: upload('metal-roughness', 'metalRoughness'),
  };
}

export interface ExteriorTextures {
  lawnAlbedo: RawTexture;
  lawnDetail: RawTexture;
  slateAlbedo: RawTexture;
  slateNormal: RawTexture;
  renderNormal: RawTexture;
}

/**
 * The exterior's own uploads. The exterior disposes its materials with their
 * textures, so it must not share the interior's set.
 */
export function createExteriorTextures(scene: Scene): ExteriorTextures {
  return {
    lawnAlbedo: uploadSurfaceMap(scene, 'lawn-albedo', exteriorMaps.source('lawnAlbedo')),
    lawnDetail: uploadSurfaceMap(scene, 'lawn-detail', exteriorMaps.source('lawnDetail')),
    slateAlbedo: uploadSurfaceMap(scene, 'slate-albedo', exteriorMaps.source('slateAlbedo')),
    slateNormal: uploadSurfaceMap(scene, 'slate-normal', exteriorMaps.source('slateNormal')),
    renderNormal: uploadSurfaceMap(scene, 'render-normal', exteriorMaps.source('renderNormal')),
  };
}

/** The crushed stone maps, uploaded only for a plot with a drive or a path. */
export function createGravelTextures(scene: Scene): { albedo: RawTexture; normal: RawTexture } {
  return {
    albedo: uploadSurfaceMap(scene, 'gravel-albedo', exteriorMaps.source('gravelAlbedo')),
    normal: uploadSurfaceMap(scene, 'gravel-normal', exteriorMaps.source('gravelNormal')),
  };
}

/** Metres covered by one tile of the fence mesh texture. */
export const FENCE_MESH_TILE = 0.2;

/**
 * A welded wire panel: vertical wires every 5 cm, horizontal ones every 20 cm,
 * opaque in alpha where a wire runs and clear between them. The fence is
 * alpha-tested, so the garden shows through it as through a real mesh.
 */
export function fenceMeshData(size = 64): SurfaceMapData {
  const data = new Uint8Array(size * size * 4);
  const vertical = size / 4; // 5 cm in a 20 cm tile
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const wire = x % vertical < 2 || y < 3;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = wire ? 255 : 0;
    }
  return { size, data };
}

/** Metres covered by one tile of the chain-link texture: two diamonds of 5 cm. */
export const CHAIN_LINK_TILE = 0.1;

/** Soft chain-link: thin wires crossing in diamonds, opaque in alpha where a wire runs. */
export function chainLinkData(size = 64): SurfaceMapData {
  const data = new Uint8Array(size * size * 4);
  const pitch = size / 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const wire = (x + y) % pitch < 3 || (x - y + size) % pitch < 3;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = wire ? 255 : 0;
    }
  return { size, data };
}

/** The chain-link texture, uploaded only for a plot with such a fence. */
export function createChainLink(scene: Scene): RawTexture {
  return uploadSurfaceMap(scene, 'fence-chain-link', chainLinkData());
}

/** Metres covered by one tile of the slatted infill: a 12 cm slat and a 2 cm gap. */
export const FENCE_SLATS_TILE = 0.14;

/**
 * Horizontal slats (PVC or wood) with a gap between them, opaque in alpha on the
 * slat, with a slightly darker groove along each edge so the slats read apart.
 */
export function fenceSlatsData(size = 64): SurfaceMapData {
  const data = new Uint8Array(size * size * 4);
  const gap = Math.round(size / 7); // 2 cm of 14
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const edge = y === gap || y === size - 1;
      data[i] = data[i + 1] = data[i + 2] = edge ? 200 : 255;
      data[i + 3] = y < gap ? 0 : 255;
    }
  return { size, data };
}

/** The slatted infill texture, uploaded only for a plot with slatted fences. */
export function createFenceSlats(scene: Scene): RawTexture {
  return uploadSurfaceMap(scene, 'fence-slats', fenceSlatsData());
}

/** The fence mesh texture, uploaded only for a plot with a fence. */
export function createFenceMesh(scene: Scene): RawTexture {
  return uploadSurfaceMap(scene, 'fence-mesh', fenceMeshData());
}

/**
 * The hedge takes the lawn's two scales: colour and density patches over a
 * `HEDGE_TILE` tile, leaves in a detail map every `HEDGE_DETAIL_TILE`. The two
 * never line up, so a long hedge shows no repeat.
 */
export const HEDGE_TILE = 4.7;
export const HEDGE_DETAIL_TILE = 0.43;
const HEDGE_SIZE = 512;
const HEDGE_DETAIL_SIZE = 256;

/**
 * Hedge colour, sRGB bytes: gentle multi-metre botanical variation and fine leaf-cluster
 * speckle so the crisp overlapping leaves in `hedgeDetail` carry the close-up structure.
 */
function hedgeAlbedo(size: number): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const clumps = fbm(u, v, 14, 14, 3, 211);
      const broad = fbm(u, v, 3, 3, 2, 217);
      const speckle = smoothstep(0.32, 0.68, fbm(u, v, 72, 72, 2, 239));
      const light =
        0.8 + 0.1 * smoothstep(0.22, 0.78, clumps * 0.65 + broad * 0.35) + 0.08 * (speckle - 0.5);
      const tint = fbm(u, v, 4, 4, 2, 229) - 0.5;
      const offset = (y * size + x) * 4;
      data[offset] = Math.round(Math.min(255, Math.max(0, (68 + tint * 18) * light)));
      data[offset + 1] = Math.round(Math.min(255, (112 + tint * 12) * light));
      data[offset + 2] = Math.round(Math.min(255, Math.max(0, (46 - tint * 8) * light)));
      data[offset + 3] = 255;
    }
  return data;
}

/**
 * Overlapping pointed foliage leaves as a tileable Babylon detail map (red albedo offset,
 * green/alpha normal, blue roughness offset, neutral at 0.5): crisp sunlit leaf blades
 * over dark recessed gaps.
 */
function hedgeDetail(size: number): Uint8Array {
  const texels = size * size;
  const height = new Float32Array(texels).fill(0.06);
  const shade = new Float32Array(texels).fill(0.14);
  let seed = 0x51a7c0de;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const layers = [
    { count: 150, baseH: 0.24, spanH: 0.2, baseTone: 0.28, spanTone: 0.22 },
    { count: 150, baseH: 0.46, spanH: 0.24, baseTone: 0.5, spanTone: 0.24 },
    { count: 140, baseH: 0.72, spanH: 0.26, baseTone: 0.76, spanTone: 0.24 },
  ];
  const scale = size / 256;
  for (const layer of layers) {
    for (let n = 0; n < layer.count; n++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const angle = rand() * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rx = scale * (9 + rand() * 9);
      const ry = rx * (0.42 + rand() * 0.22);
      const leafH = layer.baseH + rand() * layer.spanH;
      const leafTone = layer.baseTone + rand() * layer.spanTone;
      const rad = Math.ceil(rx) + 1;
      const bx = Math.floor(cx);
      const by = Math.floor(cy);
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          const lx = dx * cos + dy * sin;
          const nx = lx / rx;
          const ax = Math.abs(nx);
          if (ax >= 1) continue;
          const ly = -dx * sin + dy * cos;
          const taper = Math.max(0.12, 1 - 0.55 * ax);
          const ny = ly / (ry * taper);
          const e = nx * nx + ny * ny;
          if (e >= 1) continue;
          const px = (((bx + dx) % size) + size) % size;
          const py = (((by + dy) % size) + size) % size;
          const idx = py * size + px;
          const dome = Math.sqrt(1 - e);
          const vein = Math.exp(-ny * ny * 18) * 0.04;
          const h = Math.min(1, leafH + dome * 0.14 - vein);
          if (h < height[idx] - 0.02) continue;
          height[idx] = h;
          const edgeRim = smoothstep(0.68, 1, e);
          shade[idx] = leafTone * (0.86 + 0.2 * dome + 0.08 * nx) * (1 - 0.28 * edgeRim);
        }
      }
    }
  }
  let meanShade = 0;
  for (let i = 0; i < texels; i++) meanShade += shade[i];
  meanShade /= texels;
  const normal = normalFromHeight(height, size, 6);
  const data = new Uint8Array(texels * 4);
  for (let i = 0; i < texels; i++) {
    const delta = shade[i] - meanShade;
    data[i * 4] = Math.round(Math.max(0, Math.min(255, 128 + delta * 230)));
    data[i * 4 + 1] = normal[i * 4 + 1];
    data[i * 4 + 2] = Math.round(Math.max(0, Math.min(255, 128 - delta * 90)));
    data[i * 4 + 3] = normal[i * 4];
  }
  return data;
}

let hedgeCache: { albedo: SurfaceMapData; detail: SurfaceMapData } | undefined;

/** The hedge's colour and leaf detail, computed once. */
export function hedgeMapData() {
  hedgeCache ??= {
    albedo: { size: HEDGE_SIZE, data: hedgeAlbedo(HEDGE_SIZE) },
    detail: { size: HEDGE_DETAIL_SIZE, data: hedgeDetail(HEDGE_DETAIL_SIZE) },
  };
  return hedgeCache;
}

/** The hedge maps, uploaded only for a plot with a hedge. */
export function createHedgeTextures(scene: Scene): { albedo: RawTexture; detail: RawTexture } {
  const maps = hedgeMapData();
  return {
    albedo: uploadSurfaceMap(scene, 'hedge-albedo', maps.albedo),
    detail: uploadSurfaceMap(scene, 'hedge-detail', maps.detail),
  };
}
