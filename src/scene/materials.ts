import { Color3 } from '@babylonjs/core/Maths/math.color';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { HouseProject, RoomFloorFinish } from '../model/types';
import { DEFAULT_PLASTER_COLOR } from '../model/paint';
import {
  createSurfaceTextures,
  PLANKS_DETAIL_TILE,
  planksDetailData,
  planksMapData,
  type SurfaceMapData,
} from './surfaceTextures';

/**
 * Relief and roughness maps, tiled in metres. The UVs of the walls are rewritten
 * in metres by `worldScaleUvs`, and the floor polygons already are, so one scale
 * here means one grain size across the whole house.
 */
function tile(texture: Texture, uScale: number, vScale = uScale) {
  texture.uScale = uScale;
  texture.vScale = vScale;
  return texture;
}

/** Authored hex colours are sRGB; Babylon PBRMaterial.albedoColor expects linear RGB. */
const linearHex = (hex: string) => Color3.FromHexString(hex).toLinearSpace(true);

export function createMaterials(scene: Scene, finishes: HouseProject['finishes'] = {}) {
  const surfaces = createSurfaceTextures(scene);

  const plaster = new PBRMaterial('white-plaster', scene);
  plaster.albedoColor = linearHex(finishes.wallColor ?? DEFAULT_PLASTER_COLOR);
  plaster.roughness = 0.92;
  plaster.metallic = 0;
  plaster.maxSimultaneousLights = 6;
  // Half a metre per tile: plaster relief is a millimetre, so the grain has to be
  // fine enough that a wall reads as smooth from across the room.
  plaster.bumpTexture = tile(surfaces.plasterNormal, 2);
  plaster.microSurfaceTexture = tile(surfaces.plasterRoughness, 2);

  const parquet = finishes.floorFinish === 'blond-parquet';
  const wood = new PBRMaterial(parquet ? 'blond-parquet' : 'porcelain-oak', scene);
  wood.roughness = 0.58;
  wood.albedoColor = linearHex(finishes.floorTint ?? '#ffffff');
  wood.metallic = 0;
  wood.maxSimultaneousLights = 6;
  // The parquet tile is 4.8 × 3.2 m, the same footprint as the albedo below.
  const repeatU = parquet ? 1.5 : 1;
  const repeatV = parquet ? 2 : 1;
  wood.bumpTexture = tile(surfaces.woodNormal, repeatU, repeatV);
  if (parquet) wood.bumpTexture.level = 0.12;
  wood.microSurfaceTexture = tile(surfaces.woodRoughness, repeatU, repeatV);

  // Scale all three maps together so the wood grain and joints follow the boards.
  const texture = new DynamicTexture(
    'oak-tiles-4.8x3.2m',
    { width: 1024, height: 1024 },
    scene,
    true,
  );
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  let seed = 1973;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.fillStyle = parquet ? '#b69065' : '#9c886e';
  ctx.fillRect(0, 0, 1024, 1024);
  for (let row = 0; row < 16; row++) {
    const stagger = row % 2 ? 128 : 0;
    for (let col = -1; col < 5; col++) {
      const x = col * 256 + stagger,
        y = row * 64;
      const tone = Math.floor(random() * (parquet ? 28 : 18));
      ctx.fillStyle = parquet
        ? `rgb(${208 + tone},${166 + tone},${120 + tone})`
        : `rgb(${198 + tone},${176 + tone},${145 + tone})`;
      const inset = parquet ? 0.7 : 1;
      ctx.fillRect(x + inset, y + inset, 256 - 2 * inset, 64 - 2 * inset);
      for (let grain = 0; grain < 30; grain++) {
        const gy = y + 3 + random() * 57;
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.bezierCurveTo(x + 70, gy + random() * 3, x + 160, gy - random() * 4, x + 256, gy);
        ctx.strokeStyle = `rgba(92,62,32,${0.04 + random() * 0.085})`;
        ctx.lineWidth = 0.5 + random();
        ctx.stroke();
      }
    }
  }
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  texture.update();
  wood.albedoTexture = tile(texture, repeatU, repeatV);

  const concrete = new PBRMaterial('garage-concrete', scene);
  concrete.albedoColor = linearHex(finishes.garageColor ?? '#bcbdb6');
  concrete.roughness = 0.95;
  concrete.metallic = 0;
  // Garage floors are polygons, so their UVs are the parquet's 4.8 × 3.2 m tile.
  concrete.bumpTexture = tile(surfaces.concreteNormal, 4.8, 3.2);
  concrete.microSurfaceTexture = tile(surfaces.concreteRoughness, 4.8, 3.2);
  const frame = new PBRMaterial('joinery-white', scene);
  frame.albedoColor = linearHex(finishes.joineryColor ?? '#f8f7f3');
  frame.roughness = 0.32;
  frame.metallic = 0;
  const joineries = new Map<string, PBRMaterial>();
  const joinery = (color: string) => {
    let material = joineries.get(color);
    if (!material) {
      material = frame.clone(`joinery:${color}`);
      material.albedoColor = linearHex(color);
      joineries.set(color, material);
    }
    return material;
  };
  // Sandblasted glass: light passes, shapes do not.
  const frosted = new PBRMaterial('frosted-glass', scene);
  frosted.albedoColor = linearHex('#e9eeeb');
  frosted.alpha = 0.82;
  frosted.roughness = 0.9;
  frosted.metallic = 0;
  frosted.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  frosted.backFaceCulling = false;
  const glass = new PBRMaterial('clear-glass', scene);
  glass.albedoColor = linearHex('#bfd7d0');
  glass.alpha = 0.18;
  glass.roughness = 0.14;
  glass.metallic = 0.12;
  glass.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  glass.backFaceCulling = false;
  const metal = new PBRMaterial('brushed-steel', scene);
  metal.albedoColor = linearHex('#838b8a');
  metal.metallic = 0.8;
  metal.roughness = 0.26;
  // Brushing is a quarter-millimetre feature: four tiles per metre, not one.
  metal.bumpTexture = tile(surfaces.metalNormal, 4);
  metal.microSurfaceTexture = tile(surfaces.metalRoughness, 4);
  const slab = new PBRMaterial('slab-edge', scene);
  slab.albedoColor = linearHex('#ccc7bc');
  slab.roughness = 1;
  slab.metallic = 0;
  const glow = new StandardMaterial('lamp-diffuser', scene);
  glow.diffuseColor = Color3.FromHexString('#fff6e6');
  glow.emissiveColor = Color3.FromHexString('#f4dec0');
  const selection = new StandardMaterial('selected-room', scene);
  selection.diffuseColor = Color3.FromHexString('#356c58');
  selection.emissiveColor = Color3.FromHexString('#19372b');
  selection.alpha = 0.12;
  selection.backFaceCulling = false;
  selection.disableLighting = true;
  const paints = new Map<string, PBRMaterial>();
  const paint = (color: string) => {
    let material = paints.get(color);
    if (!material) {
      material = new PBRMaterial(`paint:${color}`, scene);
      material.roughness = 1;
      material.metallic = 0;
      material.maxSimultaneousLights = plaster.maxSimultaneousLights;
      material.albedoColor = linearHex(color);
      // Two millimetres off the plaster, and drawn in front of it at equal depth.
      material.zOffset = -1;
      material.backFaceCulling = false;
      paints.set(color, material);
    }
    return material;
  };
  const floors = new Map<string, PBRMaterial>();
  const floor = (finish: RoomFloorFinish) => {
    const key = `${finish.pattern}:${finish.color}:${finish.length}:${finish.width}`;
    let material = floors.get(key);
    if (!material) {
      material = piecesMaterial(scene, finish, `floor-finish:${key}`, FLOOR_UV_TILE);
      floors.set(key, material);
    }
    return material;
  };
  const wallTileMaterials = new Map<string, PBRMaterial>();
  // Wall UVs are in metres (`worldScaleUvs`): one unit is one metre.
  const wallTiles = (finish: Pick<RoomFloorFinish, 'color' | 'length' | 'width'>) => {
    const key = `wall-tiles:${finish.color}:${finish.length}:${finish.width}`;
    let material = wallTileMaterials.get(key);
    if (!material) {
      material = piecesMaterial(scene, { ...finish, pattern: 'tiles' }, key, [1, 1]);
      wallTileMaterials.set(key, material);
    }
    return material;
  };
  return {
    plaster,
    paint,
    floor,
    wallTiles,
    wood,
    concrete,
    frame,
    joinery,
    frosted,
    glass,
    metal,
    slab,
    glow,
    selection,
    texture,
    surfaces,
  };
}
export type Materials = ReturnType<typeof createMaterials>;

/** Floor UVs span this many metres per unit (`polygonMesh`'s default tile). */
const FLOOR_UV_TILE = [4.8, 3.2] as const;

/** One board or tile size and colour; `planks` staggers rows, tiles sit on a grid. */
type PieceFinish = Pick<RoomFloorFinish, 'color' | 'length' | 'width'> & {
  pattern: RoomFloorFinish['pattern'];
};

/** Four-by-four tiled grid drawn at its real size so neighbouring tiles vary slightly in tone. */
function tilesTexture(scene: Scene, finish: PieceFinish, key: string) {
  const [columns, rows] = [4, 4];
  const period = [columns * finish.length, rows * finish.width] as const;
  const scale = Math.min(1024 / period[0], 1024 / period[1]);
  const size = { width: Math.round(period[0] * scale), height: Math.round(period[1] * scale) };
  const texture = new DynamicTexture(`pieces:${key}`, size, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const base = Color3.FromHexString(finish.color);
  const shade = (factor: number) => {
    const c = base.scale(factor);
    return `rgb(${[c.r, c.g, c.b].map((x) => Math.round(Math.min(1, x) * 255)).join(',')})`;
  };
  let seed = 2024;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Joints about 3 mm wide: pale grout.
  ctx.fillStyle = '#b9b6ae';
  ctx.fillRect(0, 0, size.width, size.height);
  const piece = [finish.length * scale, finish.width * scale];
  const joint = 0.003 * scale;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const x = col * piece[0],
        y = row * piece[1];
      // Pieces of one batch: a few percent apart, not a checkerboard.
      ctx.fillStyle = shade(0.96 + random() * 0.08);
      ctx.fillRect(x + joint / 2, y + joint / 2, piece[0] - joint, piece[1] - joint);
    }
  }
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  texture.update();
  return { texture, period };
}

function uploadMap(
  scene: Scene,
  name: string,
  map: SurfaceMapData,
  uScale: number,
  vScale: number,
): RawTexture {
  const texture = RawTexture.CreateRGBATexture(
    map.data,
    map.size,
    map.size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  texture.name = name;
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 16;
  return tile(texture, uScale, vScale) as RawTexture;
}

/** `uvMetres`: how many metres one UV unit spans on the surface, along u and v. */
function piecesMaterial(
  scene: Scene,
  finish: PieceFinish,
  key: string,
  uvMetres: readonly [number, number],
) {
  const material = new PBRMaterial(key, scene);
  if (finish.pattern === 'planks') {
    const maps = planksMapData(finish);
    const uScale = uvMetres[0] / maps.period[0];
    const vScale = uvMetres[1] / maps.period[1];
    material.albedoTexture = uploadMap(scene, `planks-albedo:${key}`, maps.albedo, uScale, vScale);
    material.bumpTexture = uploadMap(scene, `planks-normal:${key}`, maps.normal, uScale, vScale);
    material.bumpTexture.level = 0.24;
    material.microSurfaceTexture = uploadMap(
      scene,
      `planks-roughness:${key}`,
      maps.roughness,
      uScale,
      vScale,
    );
    material.detailMap.texture = uploadMap(
      scene,
      `planks-detail:${key}`,
      planksDetailData(),
      uvMetres[0] / PLANKS_DETAIL_TILE[0],
      uvMetres[1] / PLANKS_DETAIL_TILE[1],
    );
    material.detailMap.isEnabled = true;
    material.detailMap.diffuseBlendLevel = 0.12;
    material.detailMap.roughnessBlendLevel = 0.18;
    material.detailMap.bumpLevel = 0.14;
    material.roughness = 0.85;
  } else {
    const { texture, period } = tilesTexture(scene, finish, key);
    material.albedoTexture = tile(texture, uvMetres[0] / period[0], uvMetres[1] / period[1]);
    material.roughness = 0.5;
  }
  material.metallic = 0;
  material.maxSimultaneousLights = 6;
  // A wall zone is one-sided geometry on either face of its wall.
  material.backFaceCulling = false;
  return material;
}
