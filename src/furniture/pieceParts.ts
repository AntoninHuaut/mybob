import type { Scene } from '@babylonjs/core/scene';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { beveledBox } from '../scene/beveledBox';
import { PIECE_BUILDERS } from './categories/geometry';
import { drawingData, type Drawing } from './categories/drawing';
import type { PieceContext, PieceRoles } from './categories/geometryContext';
import type { FurnitureItem } from './model';

/**
 * Where a piece sits on the metre-periodic surface maps: a fixed shift drawn from its id, so
 * two identical pieces side by side never show the same grain or cleavage.
 */
function surfaceMapOrigin(id: string): [number, number, number] {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const next = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507)) >>> 0) / 4294967296;
  return [next(), next(), next()];
}

/** The meshes of a piece, one per part, under a root left at the origin. */
export function buildPieceParts(
  item: FurnitureItem,
  scene: Scene,
  material: PieceContext['material'],
  tiles: PieceContext['tiles'],
  drawn: (drawing: Drawing) => PBRMaterial,
): TransformNode {
  const root = new TransformNode(`furniture:${item.id}`, scene);
  root.metadata = { kind: 'furniture', id: item.id };
  const color = /^#[\da-f]{6}$/i.test(item.color) ? item.color : '#c4b39f';
  const baseColor = Color3.FromHexString(color);
  const roles: PieceRoles = {
    get main() {
      return material('finish', baseColor, item.surface);
    },
    get cloth() {
      return item.surface ? this.main : material('upholstery', baseColor);
    },
    get ceramic() {
      return item.surface ? this.main : material('ceramic', baseColor);
    },
    get chrome() {
      return material('chrome', new Color3(0.86, 0.87, 0.88));
    },
    get soft() {
      return material('fabric', baseColor.scale(1.13));
    },
    get wood() {
      return material('feet', new Color3(0.37, 0.28, 0.21));
    },
    get pale() {
      return material('linen', new Color3(0.91, 0.9, 0.85));
    },
    get metal() {
      return material('handles', new Color3(0.25, 0.27, 0.28));
    },
  };
  const w = item.width,
    d = item.depth,
    h = item.height;
  let part = 0;
  const mapOrigin = surfaceMapOrigin(item.id);
  const place = (
    mesh: Mesh,
    x: number,
    y: number,
    z: number,
    mat: PBRMaterial,
    parent: TransformNode,
  ) => {
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    mesh.material = mat;
    mesh.checkCollisions = true;
    mesh.receiveShadows = true;
    mesh.metadata = { kind: 'furniture', id: item.id };
    return mesh;
  };
  const box = (
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    mat = roles.main,
    parent: TransformNode = root,
    bevel = 0.004,
  ) => {
    const mesh = beveledBox(
      `furniture:${item.id}:part:${part++}`,
      Math.max(0.005, width),
      Math.max(0.005, height),
      Math.max(0.005, depth),
      Math.min(bevel, width / 5, height / 5, depth / 5),
      scene,
      // Parts continue one sheet across the piece, as cut from a single board.
      [mapOrigin[0] + x, mapOrigin[1] + y, mapOrigin[2] + z],
    );
    return place(mesh, x, y, z, mat, parent);
  };
  const shape: PieceContext['shape'] = (
    data,
    mat = roles.main,
    x = 0,
    y = 0,
    z = 0,
    parent = root,
  ) => {
    const mesh = new Mesh(`furniture:${item.id}:part:${part++}`, scene);
    data.applyToMesh(mesh);
    return place(mesh, x, y, z, mat, parent);
  };
  const legs = (top: number, thickness = Math.min(w, d) * 0.08) => {
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        box(
          thickness,
          top,
          thickness,
          x * (w / 2 - thickness),
          top / 2,
          z * (d / 2 - thickness),
          roles.wood,
        );
  };
  const cylinder = (
    diameter: number,
    height: number,
    x: number,
    y: number,
    z: number,
    mat = roles.main,
  ) => {
    const mesh = CreateCylinder(`furniture:${item.id}:part:${part++}`, { diameter, height }, scene);
    return place(mesh, x, y, z, mat, root);
  };
  PIECE_BUILDERS[item.kind]({
    item,
    scene,
    root,
    w,
    d,
    h,
    color,
    roles,
    material,
    box,
    shape,
    cylinder,
    tiles,
    drawn,
    drawing: (drawing, x, y, z) => shape(drawingData(drawing), drawn(drawing), x, y, z),
    legs,
  });
  return root;
}
