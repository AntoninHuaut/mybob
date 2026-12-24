import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Point2 } from '../model/types';
import { bounds, polygonSignedArea } from '../model/geometry';
import { prismSides } from './prismSides';

/** Thickness of the plinth, as a share of the plot's larger side. */
const THICKNESS = 0.055;
const MIN_THICKNESS = 0.3;
const MAX_THICKNESS = 2;

export function plinthThickness(plot: Point2[]): number {
  const { width, depth } = bounds(plot);
  return Math.min(MAX_THICKNESS, Math.max(MIN_THICKNESS, Math.max(width, depth) * THICKNESS));
}

/**
 * The slab Vue 3D's model stands on: the plot's edge carried down to the table. Sides only,
 * since the ground closes it above and nothing ever shows it from below.
 */
export function createModelPlinth(scene: Scene, plot: Point2[], top: number): Mesh {
  const outward = polygonSignedArea(plot) > 0 ? plot : [...plot].reverse();
  const mesh = prismSides('model-plinth', outward, top - plinthThickness(plot), top, scene);
  const material = new PBRMaterial('model-plinth', scene);
  material.albedoColor = Color3.FromHexString('#cdbfa8').toLinearSpace();
  material.metallic = 0;
  material.roughness = 0.9;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.metadata = { kind: 'model-plinth' };
  mesh.freezeWorldMatrix();
  mesh.setEnabled(false);
  return mesh;
}
