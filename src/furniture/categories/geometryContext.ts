import type { Scene } from '@babylonjs/core/scene';
import type { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { FurnitureItem, FurnitureSurface, ShowerFloorFinish } from '../model';
import type { Drawing } from './drawing';

export interface PieceRoles {
  readonly main: PBRMaterial;
  /** Upholstered body: woven cloth of the chosen colour, or the chosen surface. */
  readonly cloth: PBRMaterial;
  readonly soft: PBRMaterial;
  readonly wood: PBRMaterial;
  readonly pale: PBRMaterial;
  readonly metal: PBRMaterial;
  /** Glazed body of the chosen colour, or the chosen surface. */
  readonly ceramic: PBRMaterial;
  readonly chrome: PBRMaterial;
}

/** What a piece builder may use: it adds meshes under `root`; the caller merges and owns them. */
export interface PieceContext {
  item: FurnitureItem;
  scene: Scene;
  root: TransformNode;
  /** Outer width, depth and height in metres. */
  w: number;
  d: number;
  h: number;
  /** The piece's colour, always a valid hex code. */
  color: string;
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
  /** Any other shape, from `shapes.ts`, placed at (x, y, z). */
  shape: (
    data: VertexData,
    mat?: PBRMaterial,
    x?: number,
    y?: number,
    z?: number,
    parent?: TransformNode,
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
  /** The material of a drawing, for a shape whose UVs pick their own part of it. */
  drawn: (drawing: Drawing) => PBRMaterial;
  /** A flat drawn face looking towards +z, its centre at (x, y, z). */
  drawing: (drawing: Drawing, x: number, y: number, z: number) => Mesh;
  /** Four corner legs of the given height. */
  legs: (top: number, thickness?: number) => void;
}

export type PieceBuilder = (context: PieceContext) => void;
