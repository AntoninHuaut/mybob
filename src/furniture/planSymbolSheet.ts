import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Point2 } from '../model/types';
import type { FurnitureItem } from './model';
import { planSymbolLines, planSymbolRects } from './planSymbols';

/** Height of the strokes over their own fill. */
const STROKE_LIFT = 0.005;
/** The section plane cuts the walls, never the symbols. */
const uncut = () => new Plane(0, 1, 0, -10000);

export interface PlacedSymbol {
  item: FurnitureItem;
  /** World height of its fill, over the top of the piece. */
  height: number;
}

/** The 2D symbols of a level's furniture in Plan: one mesh of opaque fills, one of strokes. */
export class PlanSymbolSheet {
  private fills?: Mesh;
  private strokes?: Mesh;
  /** Number of points of each stroke: the same numbers keep the same mesh. */
  private strokeShape = '';
  private readonly fillMaterial: StandardMaterial;

  constructor(private readonly scene: Scene) {
    const material = new StandardMaterial('furniture-plan-symbol-fill', scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.FromHexString('#fbfaf6');
    material.diffuseColor = material.emissiveColor;
    material.specularColor = Color3.Black();
    material.backFaceCulling = false;
    material.clipPlane = uncut();
    this.fillMaterial = material;
  }

  draw(symbols: readonly PlacedSymbol[]): void {
    const corners: Vector3[] = [];
    const lines: Vector3[][] = [];
    for (const { item, height } of symbols) {
      const [cos, sin] = [Math.cos(item.rotation), Math.sin(item.rotation)];
      const place = ([x, z]: Point2, y: number) =>
        new Vector3(item.position[0] + x * cos + z * sin, y, item.position[1] - x * sin + z * cos);
      for (const rect of planSymbolRects(item)) {
        const [w, d] = [Math.max(0.02, rect.width) / 2, Math.max(0.02, rect.depth) / 2];
        for (const [x, z] of [
          [-w, -d],
          [w, -d],
          [w, d],
          [-w, d],
        ])
          corners.push(place([rect.cx + x, rect.cz + z], height));
      }
      for (const line of planSymbolLines(item))
        lines.push(line.map((point) => place(point, height + STROKE_LIFT)));
    }
    if (this.fills?.getTotalVertices() === corners.length) move(this.fills, corners);
    else {
      this.fills?.dispose();
      this.fills = this.createFills(corners);
    }
    const shape = lines.map((line) => line.length).join();
    if (this.strokes && shape === this.strokeShape) move(this.strokes, lines.flat());
    else {
      this.strokes?.dispose(false, true);
      this.strokes = this.createStrokes(lines);
    }
    this.strokeShape = shape;
  }

  private createFills(corners: readonly Vector3[]): Mesh | undefined {
    if (!corners.length) return undefined;
    const mesh = new Mesh('furniture:plan-fills', this.scene);
    const data = new VertexData();
    data.positions = flatten(corners);
    data.indices = Array.from({ length: corners.length / 4 }, (_, i) =>
      [0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner),
    ).flat();
    data.applyToMesh(mesh, true);
    mesh.material = this.fillMaterial;
    return sheet(mesh);
  }

  private createStrokes(lines: Vector3[][]): Mesh | undefined {
    if (!lines.length) return undefined;
    const mesh = CreateLineSystem('furniture:plan-strokes', { lines, updatable: true }, this.scene);
    mesh.color = Color3.FromHexString('#2b3833');
    if (mesh.material) mesh.material.clipPlane = uncut();
    return sheet(mesh);
  }

  dispose(): void {
    this.fills?.dispose();
    this.strokes?.dispose(false, true);
    this.fillMaterial.dispose();
  }
}

const flatten = (points: readonly Vector3[]) =>
  new Float32Array(points.flatMap(({ x, y, z }) => [x, y, z]));

const move = (mesh: Mesh, points: readonly Vector3[]) =>
  mesh.updateVerticesData(VertexBuffer.PositionKind, flatten(points));

function sheet(mesh: Mesh): Mesh {
  mesh.isPickable = false;
  mesh.metadata = { kind: 'furniture-plan-symbol' };
  // Its box is not read again when its points move.
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.freezeWorldMatrix();
  return mesh;
}
