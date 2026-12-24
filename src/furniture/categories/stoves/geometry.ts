import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import { boardData, legData } from '../shapes';

const PANE = new Color3(0.05, 0.055, 0.06);

type Span = readonly [from: number, to: number];

const pane = (c: PieceContext) => c.material('screen', PANE);

/** Two sides and a back, open at the front; the caller closes it above and below. */
function niche(
  c: PieceContext,
  mat: PBRMaterial,
  [low, high]: Span,
  width: number,
  depth: number,
  wall: number,
) {
  const { w, d, box } = c;
  const [y, height] = [(low + high) / 2, high - low];
  const side = (w - width) / 2;
  for (const s of [-1, 1]) box(side, height, d - wall, s * (w / 2 - side / 2), y, -wall / 2, mat);
  const back = d - wall - depth;
  box(width, height, back, 0, y, -d / 2 + back / 2, mat);
  return { y, height, front: d / 2 - wall };
}

/** Split logs piled up, their ends towards the front, as many as the opening takes. */
function logs(c: PieceContext, [floor, ceiling]: Span, width: number, [back, front]: Span) {
  const { shape, roles } = c;
  const height = ceiling - floor;
  const radius = Math.min(0.045, height / 4, width / 2.2);
  const length = Math.min(0.33, (front - back) * 0.8);
  // Capped: a stove may be metres wide.
  const rows = Math.min(4, Math.max(1, Math.floor((height * 0.8) / (radius * 1.75))));
  for (let row = 0; row < rows; row++) {
    const count = Math.max(1, Math.min(8, Math.floor(width / (radius * 2.1))) - (row % 2));
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * radius * 2.08;
      const uneven = ((row * 5 + i * 3) % 4) / 4;
      const size = radius * (0.88 + uneven * 0.14);
      const log = legData([0, -length / 2, 0], [0, length / 2, 0], size, 7);
      const mesh = shape(log, roles.wood, x, floor + radius * (1 + row * 1.72), front - length / 2);
      mesh.position.z -= uneven * (front - back - length) * 0.8;
      mesh.rotation.x = Math.PI / 2;
    }
  }
}

/** Steel frame, dark pane and bar handle, standing proud of the body. */
function fireDoor(c: PieceContext, [low, high]: Span, width: number, proud: number) {
  const { d, box, roles } = c;
  const [y, height] = [(low + high) / 2, high - low];
  const rim = Math.min(0.035, width * 0.09, height * 0.2);
  const z = d / 2 - proud;
  for (const s of [-1, 1]) {
    box(rim, height, proud * 0.6, s * (width / 2 - rim / 2), y, z + proud * 0.3, roles.metal);
    box(
      width - 2 * rim,
      rim,
      proud * 0.6,
      0,
      y + s * (height / 2 - rim / 2),
      z + proud * 0.3,
      roles.metal,
    );
  }
  box(width - 2 * rim, height - 2 * rim, proud * 0.3, 0, y, z + proud * 0.15, pane(c));
  box(
    Math.min(0.014, rim),
    height * 0.42,
    proud * 0.4,
    width / 2 - rim / 2,
    y,
    z + proud * 0.8,
    roles.chrome,
  );
}

export const stove: PieceBuilder = (c) => {
  const { item, w, d, h, roles, box, shape } = c;
  if (item.kind === 'fireplace') {
    // Hearth, two jambs and a lintel round an open fire, under a mantel shelf.
    const [hearth, mantel] = [h * 0.08, h * 0.07];
    const lintel = h * 0.7;
    const width = w * 0.66;
    const inset = Math.min(0.03, d * 0.06);
    shape(boardData(w, hearth, d, 0.004), roles.main, 0, hearth / 2);
    const opening = niche(c, roles.main, [hearth, lintel], width, d * 0.6, inset);
    box(w, h - mantel - lintel, d - inset, 0, (h - mantel + lintel) / 2, -inset / 2);
    shape(boardData(w, mantel, d, 0.006), roles.main, 0, h - mantel / 2);
    box(width, opening.height, 0.01, 0, opening.y, opening.front - d * 0.6 + 0.006, pane(c));
    logs(c, [hearth, (lintel + hearth) / 2], width * 0.55, [
      opening.front - d * 0.58,
      opening.front - d * 0.1,
    ]);
    return;
  }

  const pellet = item.kind === 'pellet-stove';
  const steel = roles.metal;
  const proud = Math.min(0.03, d * 0.08);
  const [plinth, top] = [Math.min(0.04, h * 0.05), Math.min(0.025, h * 0.03)];
  const firebox = pellet ? h * 0.3 : h * 0.36;
  box(w * 0.92, plinth, d * 0.9, 0, plinth / 2, -proud / 2, steel);
  if (pellet) box(w, firebox - plinth, d - proud, 0, (firebox + plinth) / 2, -proud / 2, steel);
  else {
    // The wood store under the fire.
    const board = Math.min(0.012, h * 0.02);
    const floor = plinth + board;
    box(w, board, d - proud, 0, plinth + board / 2, -proud / 2, steel);
    const wall = Math.min(0.02, w * 0.04);
    const store = niche(c, steel, [floor, firebox], w - 2 * wall, d * 0.82, proud);
    logs(c, [floor, firebox], w - 2 * wall, [
      store.front - d * 0.82,
      store.front - Math.min(0.03, d * 0.08),
    ]);
  }
  const body = h - top - firebox;
  box(w, body, d - proud, 0, firebox + body / 2, -proud / 2, steel, undefined, 0.01);
  shape(boardData(w, top, d, 0.02, 0.004), steel, 0, h - top / 2);
  const roof = h - top - body * (pellet ? 0.24 : 0.08);
  fireDoor(c, [firebox + body * 0.05, roof], w * 0.84, proud);
  if (pellet) {
    box(w * 0.4, body * 0.08, 0.006, 0, (roof + h - top) / 2, d / 2 - proud + 0.003, pane(c));
  }
};
