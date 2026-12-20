import type { Scene } from '@babylonjs/core/scene';
import type { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { FurnitureItem, FurnitureSurface, ShowerFloorFinish } from '../model';

export interface PieceRoles {
  readonly main: PBRMaterial;
  readonly soft: PBRMaterial;
  readonly wood: PBRMaterial;
  readonly pale: PBRMaterial;
  readonly metal: PBRMaterial;
}

/** What a piece builder may use: it adds meshes under `root`; the layer merges and owns them. */
export interface PieceContext {
  item: FurnitureItem;
  scene: Scene;
  root: TransformNode;
  /** Outer width, depth and height in metres. */
  w: number;
  d: number;
  h: number;
  roles: PieceRoles;
  /** Named material, shared and released by the layer. */
  material: (name: string, color: Color3, surface?: FurnitureSurface) => PBRMaterial;
  box: (
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    mat?: PBRMaterial,
    parent?: TransformNode,
    bevel?: number,
  ) => Mesh;
  /** Vertical-axis cylinder of the given diameter, centred at (x, z), from y−height/2 to y+height/2. */
  cylinder: (
    diameter: number,
    height: number,
    x: number,
    y: number,
    z: number,
    mat?: PBRMaterial,
  ) => Mesh;
  /** Shared tiled material for a surface whose UVs are in metres. */
  tiles: (finish: ShowerFloorFinish) => PBRMaterial;
  /** Four corner legs of the given height. */
  legs: (top: number, thickness?: number) => void;
}

export type PieceBuilder = (context: PieceContext) => void;
