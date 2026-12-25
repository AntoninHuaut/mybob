import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { drawOver } from '../scene/depthOffset';
import { pointInPolygon, siteSurfaceHeightAt, SURFACE_LIFT } from '../model/geometry';
import type { ProjectSite } from '../model/types';
import type { PlacementLevel } from './checks';
import { CATEGORY_MODELS } from './categories/models';
import { footprintParts, type FurnitureItem } from './model';

/** Pieces mounted above this height above the floor cast no floor contact shadow. */
export const CONTACT_SHADOW_ELEVATION_LIMIT = 0.05;
export const CONTACT_ALPHA_WITH_AO = 0.28;
export const CONTACT_ALPHA_WITHOUT_AO = 0.44;

/**
 * True when a furniture piece stands near enough to the floor to ground with a contact shadow.
 * Showers sit flush on the floor and carry their own tiled floor mesh just above it.
 */
export function hasContactShadow(item: Pick<FurnitureItem, 'elevation' | 'kind'>): boolean {
  return item.kind !== 'shower' && (item.elevation ?? 0) <= CONTACT_SHADOW_ELEVATION_LIMIT;
}

/**
 * Height of a piece's contact shadow in its own frame: just over the floor or, in the garden,
 * over the highest surface drawn there, so a piece straddling an edge is covered too.
 */
export function contactHeight(
  item: Pick<FurnitureItem, 'elevation' | 'position'>,
  level: PlacementLevel,
  site: ProjectSite | undefined,
): number {
  const outside =
    site && level.houseOutline && !pointInPolygon(item.position, level.houseOutline)
      ? site.elevation + Math.max(siteSurfaceHeightAt(site, item.position), SURFACE_LIFT.terrace)
      : 0;
  return outside + 0.002 - (item.elevation ?? 0);
}

/** One local, blurred rounded-rect alpha tile shared by every floor-standing footprint. */
export function contactMaterial(scene: Scene, alpha = CONTACT_ALPHA_WITH_AO): StandardMaterial {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  const half = 0.76;
  const radius = 0.16;
  const feather = 0.22;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;
      const qx = Math.max(Math.abs(nx) - (half - radius), 0);
      const qy = Math.max(Math.abs(ny) - (half - radius), 0);
      const dist = Math.hypot(qx, qy) - radius;
      const t = Math.max(0, Math.min(1, 1 - dist / feather));
      const smooth = t * t * (3 - 2 * t);
      const idx = (y * size + x) * 4;
      pixels[idx] = 255;
      pixels[idx + 1] = 255;
      pixels[idx + 2] = 255;
      pixels[idx + 3] = Math.round(255 * smooth * smooth);
    }
  const texture = RawTexture.CreateRGBATexture(pixels, size, size, scene, false);
  texture.hasAlpha = true;
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  const material = new StandardMaterial('furniture-contact', scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.diffuseColor = material.emissiveColor = Color3.FromHexString('#1d1914');
  material.disableLighting = true;
  material.alpha = alpha;
  material.backFaceCulling = false;
  drawOver(material);
  return material;
}

/** Keep the empty corner of sofas and dressing chains empty, including rotation. */
export function contactShadow(
  item: FurnitureItem,
  root: TransformNode,
  material: StandardMaterial,
): Mesh {
  const positions: number[] = [],
    indices: number[] = [],
    uvs: number[] = [];
  const round = CATEGORY_MODELS[item.kind].round;
  if (round) {
    // A fan across the tile's middle row, from its centre to its edge: the same fade, all around.
    const sides = 24;
    positions.push(0, 0, 0);
    uvs.push(0.5, 0.5);
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      positions.push(
        Math.cos(angle) * (item.width / 2 + 0.08),
        0,
        Math.sin(angle) * (item.depth / 2 + 0.08),
      );
      uvs.push(1, 0.5);
      indices.push(0, i + 1, ((i + 1) % sides) + 1);
    }
  }
  const parts = round ? [] : footprintParts({ ...item, position: [0, 0], rotation: 0 });
  for (const polygon of parts) {
    const cx = polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length;
    const cz = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length;
    const start = positions.length / 3;
    for (const [i, [x, z]] of polygon.entries()) {
      positions.push(x + Math.sign(x - cx) * 0.08, 0, z + Math.sign(z - cz) * 0.08);
      uvs.push(
        ...[
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ][i],
      );
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.uvs = uvs;
  data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
  const mesh = new Mesh(`furniture-contact:${item.id}`, root.getScene());
  data.applyToMesh(mesh);
  mesh.parent = root;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.checkCollisions = false;
  mesh.metadata = { kind: 'furniture-contact', id: item.id };
  return mesh;
}
