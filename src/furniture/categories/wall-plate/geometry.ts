import type { WallPlatePost } from '../../model';
import type { Drawing } from '../drawing';
import type { PieceBuilder } from '../geometryContext';
import { postOffsets } from './model';

const LINE = '#c3c3bd';
const WELL = '#e3e3de';
const DARK = '#33363a';
const METAL = '#a9adb0';

type Shape = Drawing['shapes'][number];
const rect = (x: number, y: number, width: number, height: number, color: string): Shape => ({
  kind: 'rect',
  x,
  y,
  width,
  height,
  color,
});
const ring = (x: number, y: number, outer: number, inner: number, color: string): Shape => ({
  kind: 'ring',
  x,
  y,
  outer,
  inner,
  color,
});

/** One mechanism, in metres from its centre. */
const FRONTS: Record<WallPlatePost, (x: number, color: string) => Shape[]> = {
  // French socket: two holes and the earth pin above them.
  socket: (x) => [
    ring(x, 0, 0.0215, 0, LINE),
    ring(x, 0, 0.02, 0, WELL),
    ring(x - 0.0095, 0, 0.0029, 0, DARK),
    ring(x + 0.0095, 0, 0.0029, 0, DARK),
    ring(x, 0.0115, 0.0029, 0, METAL),
  ],
  rj45: (x) => [rect(x, 0, 0.024, 0.026, WELL), rect(x, -0.002, 0.014, 0.012, DARK)],
  tv: (x) => [
    ring(x, 0, 0.012, 0, WELL),
    ring(x, 0, 0.0075, 0.005, METAL),
    ring(x, 0, 0.0018, 0, DARK),
  ],
  cable: (x) => [ring(x, -0.012, 0.007, 0, LINE), ring(x, -0.012, 0.0045, 0, DARK)],
  switch: (x, color) => [rect(x, 0, 0.047, 0.047, LINE), rect(x, 0, 0.0445, 0.0445, color)],
  shutter: (x, color) => [
    rect(x, 0, 0.047, 0.047, LINE),
    rect(x, 0, 0.0445, 0.0445, color),
    rect(x, 0, 0.047, 0.0015, LINE),
    ...[-1, 1].flatMap((side): Shape[] => [
      {
        kind: 'bar',
        from: [x - 0.005, side * 0.009],
        to: [x, side * 0.014],
        width: 0.0016,
        color: DARK,
      },
      {
        kind: 'bar',
        from: [x, side * 0.014],
        to: [x + 0.005, side * 0.009],
        width: 0.0016,
        color: DARK,
      },
    ]),
  ],
};

export const plateDrawing = (
  posts: readonly WallPlatePost[],
  width: number,
  height: number,
  color: string,
): Drawing => ({
  width,
  height,
  ground: color,
  shapes: postOffsets(posts, width).flatMap((x, index) => FRONTS[posts[index]](x, color)),
});

/** A thin plate and its mechanisms, drawn on its front; `plateAim.ts` reads its metadata. */
export const wallPlate: PieceBuilder = ({ item, w, h, d, box, drawing, color }) => {
  if (item.kind !== 'wall-plate') return;
  const gap = Math.min(0.001, d * 0.1);
  const margin = Math.min(w, h) * 0.04;
  const front = plateDrawing(item.params.posts, w - 2 * margin, h - 2 * margin, color);
  for (const mesh of [box(w, h, d - gap, 0, h / 2, -gap / 2), drawing(front, 0, h / 2, d / 2)])
    mesh.metadata.plate = { ...item.params, width: w };
};
