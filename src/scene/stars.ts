import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';

const COUNT = 5000;
/** Inside the orbit camera's 1000 m far plane. */
const DISTANCE = 900;

/** Directions spread evenly over the whole sphere, the same on every load, with a brightness each. */
export function starField(count = COUNT): { positions: number[]; brightness: number[] } {
  let seed = 20261225;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const positions: number[] = [];
  const brightness: number[] = [];
  for (let i = 0; i < count; i++) {
    const y = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const ring = Math.sqrt(1 - y * y);
    positions.push(ring * Math.cos(angle), y, ring * Math.sin(angle));
    // Many faint stars, a few bright ones.
    brightness.push(0.3 + 0.7 * random() ** 3);
  }
  return { positions, brightness };
}

/**
 * Vue 3D's stars: one draw of points that turn with the view, unlike the flat gradient behind
 * them. All around, since the camera looks down on the house and never sees above the horizon.
 */
export function createStars(scene: Scene): Mesh {
  const { positions, brightness } = starField();
  const data = new VertexData();
  data.positions = positions.map((value) => value * DISTANCE);
  data.colors = brightness.flatMap((b) => [b * 0.86, b * 0.92, b, 1]);
  data.indices = brightness.map((_, i) => i);
  const material = new StandardMaterial('stars', scene);
  material.disableLighting = true;
  material.emissiveColor = Color3.White();
  material.pointsCloud = true;
  material.pointSize = 2;
  // The section plane cuts the house, never the sky.
  material.clipPlane = new Plane(0, 1, 0, -10000);
  const mesh = new Mesh('stars', scene);
  data.applyToMesh(mesh);
  mesh.material = material;
  mesh.infiniteDistance = true;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  mesh.metadata = { kind: 'stars' };
  mesh.setEnabled(false);
  return mesh;
}
