import { Color3 } from '@babylonjs/core/Maths/math.color';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { drawOver } from './depthOffset';
import type { HouseProject, RoomFloorFinish } from '../model/types';
import type { FurnitureItem } from '../furniture/model';
import { CATEGORY_MODELS } from '../furniture/categories/models';
import { DEFAULT_PLASTER_COLOR } from '../model/paint';
import {
  FINISH_DETAIL_SIZE,
  finishKey,
  finishLayout,
  finishMaps,
  houseFloor,
  type FinishMaps,
  type PieceFinish,
} from './finishMaps';
import { WOOD_GAIN, furnitureMaps } from './surfaceMaps';
import {
  createRoughnessTexture,
  createSurfaceTextures,
  PLANKS_DETAIL_TILE,
  redChannel,
  uploadSurfaceMap,
  type SurfaceMapData,
} from './surfaceTextures';
import { MINERAL_DETAIL_TILE, type TileFinish } from './tileMaps';

/** Only the displayed level contributes furniture materials. */
export function furnitureFinishes(items: readonly FurnitureItem[]): PieceFinish[] {
  const finishes = new Map<string, PieceFinish>();
  for (const item of items) {
    const finish = CATEGORY_MODELS[item.kind].floorFinish?.(item);
    if (finish) finishes.set(finishKey(finish), finish);
  }
  return [...finishes.values()];
}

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
  finishMaps.startScene();
  const surfaces = createSurfaceTextures(scene);

  const plaster = new PBRMaterial('white-plaster', scene);
  plaster.albedoColor = linearHex(finishes.wallColor ?? DEFAULT_PLASTER_COLOR);
  plaster.roughness = 0.92;
  plaster.metallic = 0;
  plaster.maxSimultaneousLights = 6;
  // Half a metre per tile: plaster relief is a millimetre, so the grain has to be
  // fine enough that a wall reads as smooth from across the room.
  plaster.bumpTexture = tile(surfaces.plasterNormal, 2);
  // Painted plasterboard: enough grain to break the flat shade, too little to read as roughcast.
  plaster.bumpTexture.level = 0.35;
  plaster.microSurfaceTexture = tile(surfaces.plasterRoughness, 2);

  const parquet = finishes.floorFinish === 'blond-parquet';
  const wood = piecesMaterial(
    scene,
    houseFloor(finishes),
    parquet ? 'blond-parquet' : 'porcelain-oak',
    FLOOR_UV_TILE,
  );
  wood.albedoColor = linearHex(finishes.floorTint ?? '#ffffff');
  // Varnished: a room's own planks are matte stoneware.
  wood.roughness = 0.65;

  const concrete = new PBRMaterial('garage-concrete', scene);
  concrete.albedoColor = linearHex(finishes.garageColor ?? '#bcbdb6');
  concrete.roughness = 0.95;
  concrete.metallic = 0;
  // Floor polygons' UVs span 4.8 × 3.2 m.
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
  // An exterior leaf faces the sky: the room's reflections drew its windows on the garage door.
  const outdoor: PBRMaterial[] = [];
  const outdoorJoinery = (color?: string) => {
    const name = `joinery-outdoor:${color ?? ''}`;
    let material = joineries.get(name);
    if (!material) {
      material = frame.clone(name);
      if (color) material.albedoColor = linearHex(color);
      material.roughness = 0.5;
      joineries.set(name, material);
      outdoor.push(material);
    }
    return material;
  };
  // Sandblasted glass: light passes, shapes do not.
  const frosted = new PBRMaterial('frosted-glass', scene);
  frosted.albedoColor = linearHex('#e9eeeb');
  frosted.alpha = 0.96;
  frosted.roughness = 0.9;
  frosted.metallic = 0;
  frosted.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  // Opaque enough to write normals for SSAO: its far face would turn them outward, and the pane black.
  frosted.backFaceCulling = true;
  const glass = createClearGlass(scene);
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
  let stairBoards: PBRMaterial | undefined;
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
      material.roughness = plaster.roughness;
      material.bumpTexture = plaster.bumpTexture;
      material.microSurfaceTexture = plaster.microSurfaceTexture;
      material.metallic = 0;
      material.maxSimultaneousLights = plaster.maxSimultaneousLights;
      material.albedoColor = linearHex(color);
      // Two millimetres off the plaster, and drawn in front of it at equal depth.
      drawOver(material);
      material.backFaceCulling = false;
      paints.set(color, material);
    }
    return material;
  };
  const floors = new Map<string, PBRMaterial>();
  const floor = (finish: RoomFloorFinish) => {
    const key = finishKey(finish);
    let material = floors.get(key);
    if (!material) {
      material = piecesMaterial(scene, finish, `floor-finish:${key}`, FLOOR_UV_TILE);
      floors.set(key, material);
    }
    return material;
  };
  const wallTileMaterials = new Map<string, PBRMaterial>();
  // Wall UVs are in metres (`worldScaleUvs`): one unit is one metre.
  const wallTiles = (finish: TileFinish) => {
    const tiles: PieceFinish = { ...finish, pattern: 'tiles' };
    const key = `wall-${finishKey(tiles)}`;
    let material = wallTileMaterials.get(key);
    if (!material) {
      material = piecesMaterial(scene, tiles, key, [1, 1]);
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
    /** Solid exterior leaves, and the list of them: they reflect the sky in every view. */
    outdoorJoinery,
    outdoor,
    frosted,
    glass,
    metal,
    slab,
    /** Open flights: darker than the floors, to stand out from them seen from above. */
    get stairWood() {
      if (stairBoards) return stairBoards;
      stairBoards = new PBRMaterial('stair-wood', scene);
      stairBoards.albedoColor = linearHex('#c39a68').scaleInPlace(WOOD_GAIN);
      stairBoards.albedoTexture = uploadSurfaceMap(
        scene,
        'stair-wood:albedo',
        furnitureMaps.source('woodAlbedo'),
      );
      stairBoards.bumpTexture = uploadSurfaceMap(
        scene,
        'stair-wood:normal',
        furnitureMaps.source('woodNormal'),
      );
      stairBoards.bumpTexture.level = 0.35;
      stairBoards.roughness = 0.6;
      stairBoards.metallic = 0;
      return stairBoards;
    },
    glow,
    selection,
    surfaces,
  };
}
export type Materials = ReturnType<typeof createMaterials>;

/** Floor UVs span this many metres per unit (`polygonMesh`'s default tile). */
const FLOOR_UV_TILE = [4.8, 3.2] as const;

/** Without a map the texture is allocated at its size, to be filled later. */
function finishTexture(
  scene: Scene,
  name: string,
  map: SurfaceMapData | undefined,
  size: number,
  uScale: number,
  vScale: number,
  roughness = false,
): RawTexture {
  const texture = roughness
    ? createRoughnessTexture(scene, size, map)
    : RawTexture.CreateRGBATexture(
        map?.data ?? null,
        size,
        size,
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
export function piecesMaterial(
  scene: Scene,
  finish: PieceFinish,
  key: string,
  uvMetres: readonly [number, number],
) {
  const material = new PBRMaterial(key, scene);
  const planks = finish.pattern === 'planks';
  const kind = planks ? 'planks' : 'tiles';
  const answer = finishMaps.get(finish);
  const maps = answer instanceof Promise ? undefined : answer;
  const { size, reliefSize, period } = finishLayout(finish);
  const upload = (
    name: 'albedo' | 'normal' | 'roughness' | 'detail',
    span: readonly [number, number] = period,
    texels = size,
  ) =>
    finishTexture(
      scene,
      `${kind}-${name}:${key}`,
      maps?.[name],
      texels,
      uvMetres[0] / span[0],
      uvMetres[1] / span[1],
      name === 'roughness',
    );
  const textures: Partial<Record<keyof FinishMaps, RawTexture>> = {
    albedo: (material.albedoTexture = upload('albedo')),
    normal: (material.bumpTexture = upload('normal', period, reliefSize)),
    roughness: (material.microSurfaceTexture = upload('roughness', period, reliefSize)),
  };
  material.bumpTexture!.level = planks ? 0.24 : 0.3;
  if (planks || finish.surface === 'mineral') {
    textures.detail = material.detailMap.texture = upload(
      'detail',
      planks ? PLANKS_DETAIL_TILE : MINERAL_DETAIL_TILE,
      FINISH_DETAIL_SIZE,
    );
    material.detailMap.isEnabled = true;
    material.detailMap.diffuseBlendLevel = planks ? 0.12 : 0.14;
    material.detailMap.roughnessBlendLevel = planks ? 0.18 : 0.2;
    material.detailMap.bumpLevel = planks ? 0.14 : 0.2;
  }
  // Tile maps hold the roughness itself: Babylon multiplies it into this factor.
  material.roughness = planks ? 0.85 : 1;
  if (answer instanceof Promise) {
    // Pending data keeps the view's preparation behind its overlay until the pixels are in.
    scene.addPendingData(material);
    void answer.then((ready) => {
      if (scene.isDisposed) return;
      for (const [name, texture] of Object.entries(textures)) {
        // A texture released meanwhile has no internal texture left to fill.
        if (!texture.getInternalTexture()) continue;
        const map = ready[name as keyof FinishMaps]!;
        texture.update(name === 'roughness' ? redChannel(map) : map.data);
      }
      scene.removePendingData(material);
    });
  }
  material.metallic = 0;
  material.maxSimultaneousLights = 6;
  // A wall zone is one-sided geometry on either face of its wall.
  material.backFaceCulling = false;
  return material;
}

export function createClearGlass(scene: Scene) {
  const glass = new PBRMaterial('clear-glass', scene);
  glass.albedoColor = linearHex('#bfd7d0');
  glass.alpha = 0.18;
  glass.roughness = 0.14;
  glass.metallic = 0.12;
  glass.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  glass.backFaceCulling = false;
  // Kept out of the prepass: the occlusion then shades what is seen through the pane.
  glass.disableDepthWrite = true;
  return glass;
}
