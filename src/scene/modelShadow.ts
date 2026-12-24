import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Point2 } from '../model/types';
import { bounds, pointInPolygon } from '../model/geometry';
import { smoothstep } from './surfaceMaps';
import { triangulateRings } from './triangulate';

const SIZE = 128;
/** How far the shadow fades out, as a share of the base's larger side. */
const SPREAD = 0.13;
const OPACITY = 0.32;

function edgeDistance([x, z]: Point2, [ax, az]: Point2, [bx, bz]: Point2) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
  const k = Math.max(0, Math.min(1, t));
  return Math.hypot(x - ax - dx * k, z - az - dz * k);
}

/** Opacity of the shadow at a point: full under the base, fading to nothing at `spread`. */
export function shadowOpacity(point: Point2, base: Point2[], spread: number): number {
  if (pointInPolygon(point, base)) return 1;
  let nearest = Infinity;
  for (let i = 0; i < base.length; i++)
    nearest = Math.min(nearest, edgeDistance(point, base[i], base[(i + 1) % base.length]));
  return (1 - smoothstep(0, spread, nearest)) ** 2;
}

/**
 * The soft shadow Vue 3D's model casts on the table it stands on: one blended quad around the
 * plot, or the house when there is none, drawn once and never lit. The house's footprint is cut
 * out so a basement or a lowered garage is never covered.
 */
export function createModelShadow(scene: Scene, base: Point2[], house: Point2[], y: number): Mesh {
  // A house may stand over the edge of its plot, and its hole must stay inside the quad.
  const extent = bounds([...base, ...house]);
  const spread = Math.max(extent.width, extent.depth) * SPREAD;
  const [cx, cz] = extent.center;
  const halfWidth = extent.width / 2 + spread;
  const halfDepth = extent.depth / 2 + spread;

  const pixels = new Uint8Array(SIZE * SIZE * 4).fill(255);
  for (let row = 0; row < SIZE; row++)
    for (let column = 0; column < SIZE; column++) {
      const x = cx + (((column + 0.5) / SIZE) * 2 - 1) * halfWidth;
      const z = cz + (((row + 0.5) / SIZE) * 2 - 1) * halfDepth;
      pixels[(row * SIZE + column) * 4 + 3] = Math.round(255 * shadowOpacity([x, z], base, spread));
    }
  const texture = RawTexture.CreateRGBATexture(pixels, SIZE, SIZE, scene, false);
  texture.name = 'model-shadow';
  texture.hasAlpha = true;
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;

  const material = new StandardMaterial('model-shadow', scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.diffuseColor = material.emissiveColor = Color3.FromHexString('#2f322a');
  material.disableLighting = true;
  material.alpha = OPACITY;
  material.backFaceCulling = false;

  const quad: Point2[] = [
    [cx - halfWidth, cz - halfDepth],
    [cx + halfWidth, cz - halfDepth],
    [cx + halfWidth, cz + halfDepth],
    [cx - halfWidth, cz + halfDepth],
  ];
  const rings = [quad, house];
  const points = rings.flat();
  const data = new VertexData();
  data.positions = points.flatMap(([x, z]) => [x, 0, z]);
  data.normals = points.flatMap(() => [0, 1, 0]);
  data.uvs = points.flatMap(([x, z]) => [
    (x - cx) / (2 * halfWidth) + 0.5,
    (z - cz) / (2 * halfDepth) + 0.5,
  ]);
  data.indices = triangulateRings(rings);
  const mesh = new Mesh('model-shadow', scene);
  data.applyToMesh(mesh);
  mesh.position.y = y;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.metadata = { kind: 'model-shadow' };
  mesh.freezeWorldMatrix();
  mesh.setEnabled(false);
  return mesh;
}
