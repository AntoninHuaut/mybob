import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { beveledBoxFacets, facetsData } from '../../../scene/beveledBox';
import type { Drawing } from '../drawing';
import type { PieceBuilder } from '../geometryContext';

const PANEL = 0.03;
/** Side of a 12-inch sleeve. */
const SLEEVE = 0.315;
const SPINE_COLORS = [
  ...['#1f2326', '#e9e4d6', '#8c3527', '#2f4858', '#c79a4b', '#4f6a5e', '#d9d2c3', '#5b3a4a'],
  ...['#b9b4a8', '#22313c', '#c8693f', '#efece3', '#6d7f8a', '#3a2c28', '#a8432f', '#8a8f6a'],
];

/** One spine per colour, side by side, with its title: each record shows one of them. */
const SPINES: Drawing = {
  width: SPINE_COLORS.length,
  height: 10,
  ground: '#e9e4d6',
  shapes: SPINE_COLORS.flatMap((color, i) => {
    const x = i + 0.5 - SPINE_COLORS.length / 2;
    const title = ['#efece3', '#c79a4b', '#1f2326'][i === 0 || i === 3 ? 0 : i % 3];
    return [
      { kind: 'rect' as const, color, x, y: 0, width: 1, height: 10 },
      { kind: 'rect' as const, color: title, x, y: 1.6 - (i % 4), width: 0.3, height: 3 },
      { kind: 'rect' as const, color: title, x, y: -3.9, width: 0.3, height: 0.7 },
    ];
  }),
};

/** Steady picks: a shelf keeps its records from one build to the next. */
function picker(seed: number) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** Records standing in one compartment, their spines towards +z, merged into one shape. */
function recordsData(
  cells: readonly { left: number; right: number; bottom: number; top: number }[],
  front: number,
  back: number,
) {
  const parts: VertexData[] = [];
  const next = picker(4219);
  const depth = Math.min(SLEEVE, front - back - 0.02);
  for (const { left, right, bottom, top } of cells) {
    const end = right - 0.004 - next() * 0.12 * (right - left);
    for (let x = left + 0.004; ;) {
      const width = 0.005 + next() * 0.008;
      if (x + width > end) break;
      const height = Math.min(SLEEVE, top - bottom - 0.01) * (0.985 + next() * 0.015);
      const pull = next() * 0.008;
      // The back and the underside never show.
      const facets = beveledBoxFacets(width - 0.0006, height, depth, 0)
        .slice(0, 6)
        .filter(({ normal }) => normal[2] >= 0 && normal[1] >= 0);
      const centre = [x + width / 2, bottom + height / 2, front - 0.01 - pull - depth / 2];
      const data = facetsData(facets);
      const color = Math.floor(next() * SPINE_COLORS.length);
      for (let i = 0; i < data.positions!.length / 3; i++) {
        const [px, py] = [data.positions![i * 3], data.positions![i * 3 + 1]];
        data.uvs![i * 2] = (color + 0.5 + (px / width) * 0.8) / SPINE_COLORS.length;
        data.uvs![i * 2 + 1] = data.normals![i * 3 + 2] > 0.5 ? 0.5 + (py / height) * 0.98 : 0.02;
        for (let axis = 0; axis < 3; axis++) data.positions![i * 3 + axis] += centre[axis];
      }
      parts.push(data);
      x += width;
    }
  }
  return parts.length ? parts[0].merge(parts.slice(1)) : undefined;
}

export const cubeShelf: PieceBuilder = (c) => {
  const { item, w, d, h, box, shape, drawn } = c;
  const { columns, rows, filling } =
    item.kind === 'cube-shelf' ? item.params : { columns: 1, rows: 1, filling: 'empty' };
  const panel = Math.min(PANEL, w / (columns * 4), h / (rows * 4), d / 4);
  const backing = 0.006;
  const cell = {
    width: (w - panel * (columns + 1)) / columns,
    height: (h - panel * (rows + 1)) / rows,
  };
  const left = (column: number) => -w / 2 + panel + column * (cell.width + panel);
  const bottom = (row: number) => panel + row * (cell.height + panel);
  for (let row = 0; row <= rows; row++)
    box(w, panel, d, 0, bottom(row) - panel / 2, 0, undefined, undefined, 0.003);
  for (let row = 0; row < rows; row++)
    for (let column = 0; column <= columns; column++)
      box(
        panel,
        cell.height,
        d - 0.002,
        left(column) - panel / 2,
        bottom(row) + cell.height / 2,
        0,
        undefined,
        undefined,
        0,
      );
  box(w - panel, h - panel, backing, 0, h / 2, -d / 2 + backing);
  if (filling !== 'records') return;
  const cells = Array.from({ length: rows * columns }, (_, i) => {
    const [x, y] = [left(i % columns), bottom(Math.floor(i / columns))];
    return { left: x, right: x + cell.width, bottom: y, top: y + cell.height };
  });
  const records = recordsData(cells, d / 2, -d / 2 + 2 * backing);
  if (records) shape(records, drawn(SPINES));
};
