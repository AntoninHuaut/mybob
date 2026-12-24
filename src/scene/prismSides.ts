import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Point2 } from '../model/types';

/** The vertical sides of a slab standing on `polygon`, from `bottom` to `top`. */
export function prismSides(
  name: string,
  polygon: Point2[],
  bottom: number,
  top: number,
  scene: Scene,
) {
  const positions: number[] = [],
    indices: number[] = [],
    uvs: number[] = [];
  let run = 0;
  polygon.forEach(([x, z], i) => {
    const [nx, nz] = polygon[(i + 1) % polygon.length];
    const length = Math.hypot(nx - x, nz - z);
    const base = positions.length / 3;
    positions.push(x, bottom, z, nx, bottom, nz, nx, top, nz, x, top, z);
    uvs.push(run, bottom, run + length, bottom, run + length, top, run, top);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    run += length;
  });
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const mesh = new Mesh(name, scene);
  Object.assign(new VertexData(), { positions, indices, normals, uvs }).applyToMesh(mesh);
  return mesh;
}
