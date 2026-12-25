import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Point2 } from '../model/types';
import { bounds } from '../model/geometry';
import { shadowOpacity } from './modelShadow';
import { triangulateRings } from './triangulate';

const SIZE = 128;
/** How far the meadow reaches before it is gone, as a share of the plot's larger side. */
const SPREAD = 0.5;
/** Below the lawn, so that a surface drawn up to the plot's edge never flickers with it. */
const DROP = 0.02;
/** Darker than the lawn: the plot must still read as the subject. */
const SHADE = 0.72;

/** The plot's lawn material, faded out by an opacity map reaching `spread` metres past the plot. */
function fadingLawn(scene: Scene, lawn: PBRMaterial, plot: Point2[], spread: number) {
  const { center, width, depth } = bounds(plot);
  const [w, d] = [width + 2 * spread, depth + 2 * spread];
  const pixels = new Uint8Array(SIZE * SIZE * 4).fill(255);
  for (let row = 0; row < SIZE; row++)
    for (let column = 0; column < SIZE; column++) {
      const x = center[0] + ((column + 0.5) / SIZE - 0.5) * w;
      const z = center[1] + ((row + 0.5) / SIZE - 0.5) * d;
      pixels[(row * SIZE + column) * 4 + 3] = Math.round(255 * shadowOpacity([x, z], plot, spread));
    }
  const fade = RawTexture.CreateRGBATexture(pixels, SIZE, SIZE, scene, false);
  fade.name = 'model-ground-fade';
  fade.hasAlpha = true;
  fade.wrapU = fade.wrapV = Texture.CLAMP_ADDRESSMODE;
  // The second UV set spans the quad once; the first one is in plan metres, like the lawn's.
  fade.coordinatesIndex = 1;

  const material = new PBRMaterial('model-ground', scene);
  material.albedoColor = lawn.albedoColor.scale(SHADE);
  material.albedoTexture = lawn.albedoTexture;
  material.opacityTexture = fade;
  material.roughness = lawn.roughness;
  material.metallic = lawn.metallic;
  material.maxSimultaneousLights = lawn.maxSimultaneousLights;
  return material;
}

/**
 * The meadow around Vue 3D's plot, fading into the background instead of ending on a cut edge.
 * The plot is a hole in it, so that nothing lowered inside the plot is ever covered.
 */
export function createModelGround(
  scene: Scene,
  plot: Point2[],
  plotTop: number,
  lawn: PBRMaterial,
): Mesh {
  const { center, width, depth } = bounds(plot);
  const spread = Math.max(width, depth) * SPREAD;
  const [halfWidth, halfDepth] = [width / 2 + spread, depth / 2 + spread];
  const quad: Point2[] = [
    [center[0] - halfWidth, center[1] - halfDepth],
    [center[0] + halfWidth, center[1] - halfDepth],
    [center[0] + halfWidth, center[1] + halfDepth],
    [center[0] - halfWidth, center[1] + halfDepth],
  ];
  const rings = [quad, plot];
  const points = rings.flat();
  const data = new VertexData();
  data.positions = points.flatMap(([x, z]) => [x, 0, z]);
  data.normals = points.flatMap(() => [0, 1, 0]);
  data.uvs = points.flat();
  data.uvs2 = points.flatMap(([x, z]) => [
    (x - center[0]) / (2 * halfWidth) + 0.5,
    (z - center[1]) / (2 * halfDepth) + 0.5,
  ]);
  data.indices = triangulateRings(rings);
  const mesh = new Mesh('model-ground', scene);
  data.applyToMesh(mesh);
  mesh.position.y = plotTop - DROP;
  mesh.material = fadingLawn(scene, lawn, plot, spread);
  // No sun shadow: under a low sun, the edge of the shadow map would draw a line across it.
  mesh.isPickable = false;
  mesh.metadata = { kind: 'model-ground' };
  mesh.freezeWorldMatrix();
  mesh.setEnabled(false);
  return mesh;
}
