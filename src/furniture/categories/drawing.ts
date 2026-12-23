import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Point2 } from '../../model/types';
import type { SurfaceMapData } from '../../scene/surfaceMaps';

type DrawnShape = { color: string } & (
  | { kind: 'rect'; x: number; y: number; width: number; height: number }
  | { kind: 'ring'; x: number; y: number; outer: number; inner: number }
  | { kind: 'bar'; from: Point2; to: Point2; width: number }
);

/**
 * Details of a front thinner than a pixel from across the garden (grilles, fins, breakers),
 * drawn flat. As geometry they shimmer when the view turns; a texture averages with distance.
 * Metres from the centre, y upwards; later shapes cover earlier ones.
 */
export interface Drawing {
  width: number;
  height: number;
  /** Cut to the ellipse that fills the frame. */
  round?: boolean;
  ground: string;
  shapes: readonly DrawnShape[];
}

/** Signed distance to the shape's edge, negative inside, and the box that holds it. */
function outline(shape: DrawnShape) {
  if (shape.kind === 'bar') {
    const { from, to, width } = shape;
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const length = dx * dx + dy * dy;
    return {
      x: (from[0] + to[0]) / 2,
      y: (from[1] + to[1]) / 2,
      reach: [(Math.abs(dx) + width) / 2, (Math.abs(dy) + width) / 2],
      distance: (x: number, y: number) => {
        const along = ((x - from[0]) * dx + (y - from[1]) * dy) / length;
        const t = Math.max(0, Math.min(1, along));
        const [ox, oy] = [x - from[0] - t * dx, y - from[1] - t * dy];
        return Math.sqrt(ox * ox + oy * oy) - width / 2;
      },
    };
  }
  const { x: cx, y: cy } = shape;
  if (shape.kind === 'ring') {
    const { outer, inner } = shape;
    return {
      x: cx,
      y: cy,
      reach: [outer, outer],
      distance: (x: number, y: number) => {
        const radius = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
        return Math.max(radius - outer, inner - radius);
      },
    };
  }
  const [rx, ry] = [shape.width / 2, shape.height / 2];
  return {
    x: cx,
    y: cy,
    reach: [rx, ry],
    distance: (x: number, y: number) => Math.max(Math.abs(x - cx) - rx, Math.abs(y - cy) - ry),
  };
}

const bytes = (color: string) => {
  const { r, g, b } = Color3.FromHexString(color);
  return [r * 255, g * 255, b * 255];
};

/** The drawing stretched over a square map, bottom row first, edges blended over one texel. */
export function drawingMap({ width, height, ground, shapes }: Drawing, size: number) {
  const pixels = new Float32Array(size * size * 3);
  const base = bytes(ground);
  for (let i = 0; i < pixels.length; i++) pixels[i] = base[i % 3];
  const texel = Math.max(width, height) / size;
  const span = (centre: number, reach: number, side: number) => [
    Math.max(0, Math.floor(((centre - reach - texel) / side + 0.5) * size)),
    Math.min(size - 1, Math.ceil(((centre + reach + texel) / side + 0.5) * size)),
  ];
  for (const shape of shapes) {
    const color = bytes(shape.color);
    const { x: cx, y: cy, reach, distance } = outline(shape);
    const [left, right] = span(cx, reach[0], width);
    const [bottom, top] = span(cy, reach[1], height);
    // A line thinner than a texel never covers one whole.
    const most = shape.kind === 'bar' ? Math.min(1, shape.width / texel) : 1;
    for (let row = bottom; row <= top; row++)
      for (let column = left; column <= right; column++) {
        const x = ((column + 0.5) / size - 0.5) * width;
        const y = ((row + 0.5) / size - 0.5) * height;
        const cover = Math.min(most, Math.max(0, 0.5 - distance(x, y) / texel));
        if (!cover) continue;
        const at = (row * size + column) * 3;
        for (let i = 0; i < 3; i++) pixels[at + i] += (color[i] - pixels[at + i]) * cover;
      }
  }
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    for (let k = 0; k < 3; k++) data[i * 4 + k] = Math.round(pixels[i * 3 + k]);
    data[i * 4 + 3] = 255;
  }
  return { size, data } satisfies SurfaceMapData;
}

/** The flat face that carries the drawing, looking towards +z, its UVs filling the map once. */
export function drawingData({ width, height, round }: Drawing): VertexData {
  const sides = 48;
  const corners: Point2[] = round
    ? Array.from({ length: sides }, (_, i): Point2 => {
        const angle = (i / sides) * Math.PI * 2;
        return [Math.cos(angle) / 2, Math.sin(angle) / 2];
      })
    : [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ];
  const data = new VertexData();
  data.positions = corners.flatMap(([x, y]) => [x * width, y * height, 0]);
  data.normals = corners.flatMap(() => [0, 0, 1]);
  data.uvs = corners.flatMap(([x, y]) => [x + 0.5, y + 0.5]);
  data.indices = corners.slice(2).flatMap((_, i) => [0, i + 2, i + 1]);
  return data;
}
