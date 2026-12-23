import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { createFurniture, type FurnitureKind } from './model';
import { buildPieceParts } from './pieceParts';
import { drawingMap } from './categories/drawing';
import type { SurfaceMapData } from '../scene/surfaceMaps';

/** Towards the eye: in front of the piece, on its right and above. */
const EYE = new Vector3(0.55, 0.5, 1).normalize();
const RIGHT = new Vector3(EYE.z, 0, -EYE.x).normalize();
const UP = Vector3.Cross(EYE, RIGHT);
const LIGHT = new Vector3(0.25, 0.9, 0.55).normalize();

/** Texels on a side of a drawn face: enough for even lines in a picture. */
const DRAWING_SIZE = 192;

export interface Picture {
  width: number;
  height: number;
  /** RGBA, transparent around the piece. */
  data: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * A new piece of `kind` as it stands in the house, drawn on the processor from its real shape:
 * no shader to compile, and the view on screen is left alone.
 */
export function furniturePicture(
  engine: AbstractEngine,
  kind: FurnitureKind,
  width: number,
  height: number,
): Picture {
  const scene = new Scene(engine, { virtual: true });
  scene.useRightHandedSystem = true;
  try {
    const material = (name: string, color: Color3) => {
      const plain = new PBRMaterial(name, scene);
      plain.albedoColor = color.toLinearSpace(true);
      return plain;
    };
    const root = buildPieceParts(
      createFurniture({ kind }),
      scene,
      material,
      (finish) => material('tiles', Color3.FromHexString(finish.color)),
      (drawing) => {
        const plain = material('drawing', Color3.White());
        plain.metadata = { map: drawingMap(drawing, DRAWING_SIZE) };
        return plain;
      },
    );
    const triangles: Triangle[] = [];
    for (const mesh of root.getChildMeshes()) {
      const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
      const indices = mesh.getIndices();
      const finish = mesh.material as PBRMaterial | null;
      if (!positions || !indices || !finish) continue;
      const world = mesh.computeWorldMatrix(true);
      const { r, g, b } = finish.albedoColor.toGammaSpace(true);
      const map: SurfaceMapData | undefined = finish.metadata?.map;
      const uvs = map && mesh.getVerticesData(VertexBuffer.UVKind);
      const uv = (i: number) => [uvs![indices[i] * 2], uvs![indices[i] * 2 + 1]];
      const corner = (i: number) => {
        const p = Vector3.TransformCoordinates(
          Vector3.FromArray(positions as ArrayLike<number>, indices[i] * 3),
          world,
        );
        return new Vector3(Vector3.Dot(p, RIGHT), Vector3.Dot(p, UP), Vector3.Dot(p, EYE));
      };
      for (let i = 0; i < indices.length; i += 3)
        triangles.push({
          corners: [corner(i), corner(i + 1), corner(i + 2)],
          color: [r, g, b],
          alpha: finish.alpha,
          drawn: map && { map, uvs: [uv(i), uv(i + 1), uv(i + 2)] },
        });
    }
    // Glass goes over what stands behind it.
    triangles.sort((one, other) => other.alpha - one.alpha);
    return rasterize(triangles, width, height);
  } finally {
    scene.dispose();
  }
}

interface Triangle {
  corners: Vector3[];
  color: number[];
  alpha: number;
  /** A drawn face takes its colour from its map. */
  drawn?: { map: SurfaceMapData; uvs: number[][] };
}

function drawnColor({ map, uvs }: NonNullable<Triangle['drawn']>, weights: number[]): number[] {
  const [column, row] = [0, 1].map((axis) => {
    const at = weights.reduce((sum, weight, i) => sum + weight * uvs[i][axis], 0);
    return Math.max(0, Math.min(map.size - 1, Math.floor(at * map.size)));
  });
  const texel = (row * map.size + column) * 4;
  return [0, 1, 2].map((i) => map.data[texel + i] / 255);
}

function rasterize(triangles: Triangle[], width: number, height: number): Picture {
  const data = new Uint8ClampedArray(width * height * 4);
  const depth = new Float32Array(width * height).fill(-Infinity);
  const all = triangles.flatMap(({ corners }) => corners);
  const [xs, ys] = [all.map((p) => p.x), all.map((p) => p.y)];
  const range = (values: number[]) => {
    let [low, high] = [Infinity, -Infinity];
    for (const v of values) [low, high] = [Math.min(low, v), Math.max(high, v)];
    return [low, high];
  };
  const [[left, right], [bottom, top]] = [range(xs), range(ys)];
  const scale = 0.94 * Math.min(width / (right - left), height / (top - bottom));
  const px = (p: Vector3) => width / 2 + (p.x - (left + right) / 2) * scale;
  const py = (p: Vector3) => height / 2 - (p.y - (bottom + top) / 2) * scale;
  // The light, in the axes of the picture.
  const light = [Vector3.Dot(LIGHT, RIGHT), Vector3.Dot(LIGHT, UP), Vector3.Dot(LIGHT, EYE)];
  for (const { corners, color: plain, alpha, drawn } of triangles) {
    const [a, b, c] = corners;
    const normal = Vector3.Cross(b.subtract(a), c.subtract(a));
    if (normal.lengthSquared() < 1e-16) continue;
    normal.normalize();
    // Faces are drawn from both sides: their winding is not relied on.
    if (normal.z < 0) normal.scaleInPlace(-1);
    const shade =
      0.55 + 0.5 * Math.max(0, normal.x * light[0] + normal.y * light[1] + normal.z * light[2]);
    const [ax, ay, bx, by, cx, cy] = [px(a), py(a), px(b), py(b), px(c), py(c)];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-9) continue;
    const firstY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const lastY = Math.min(height - 1, Math.ceil(Math.max(ay, by, cy)));
    const firstX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const lastX = Math.min(width - 1, Math.ceil(Math.max(ax, bx, cx)));
    for (let y = firstY; y <= lastY; y++)
      for (let x = firstX; x <= lastX; x++) {
        const [sx, sy] = [x + 0.5, y + 0.5];
        const u = ((bx - sx) * (cy - sy) - (by - sy) * (cx - sx)) / area;
        const v = ((cx - sx) * (ay - sy) - (cy - sy) * (ax - sx)) / area;
        const w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        const z = u * a.z + v * b.z + w * c.z;
        const at = y * width + x;
        if (z <= depth[at]) continue;
        const color = drawn ? drawnColor(drawn, [u, v, w]) : plain;
        const behind = data[at * 4 + 3] / 255;
        const cover = alpha + behind * (1 - alpha);
        for (let i = 0; i < 3; i++)
          data[at * 4 + i] =
            (color[i] * shade * 255 * alpha + data[at * 4 + i] * behind * (1 - alpha)) / cover;
        data[at * 4 + 3] = cover * 255;
        if (alpha === 1) depth[at] = z;
      }
  }
  return { width, height, data };
}
