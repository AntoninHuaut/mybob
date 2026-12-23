import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { dressingBounds, dressingPlacements, type DressingBay } from '../../model';
import { PLAIN_FRAME } from './model';
import type { PieceBuilder } from '../geometryContext';

const PANEL = 0.018;
const PLINTH = 0.06;
const DRAWER_GAP = 0.022;

type Part = (
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  mat?: PBRMaterial,
) => Mesh;

/** The wood map runs along u: swapping the axes stands its grain up on a tall panel. */
function upright(mesh: Mesh) {
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind)!;
  const turned = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i += 2) [turned[i], turned[i + 1]] = [uvs[i + 1], uvs[i]];
  mesh.setVerticesData(VertexBuffer.UVKind, turned);
}

/** One frame and its fittings, centred on x, its back at z = 0 and its front at `depth`. */
function bayParts(part: Part, bay: DressingBay, h: number, depth: number, metal: PBRMaterial) {
  const inner = bay.open ? bay.width : bay.width - 2 * PANEL;
  upright(part(inner, h - PLINTH, 0.006, 0, (h + PLINTH) / 2, 0.003));
  if (!bay.open) {
    for (const side of [-1, 1])
      upright(part(PANEL, h, depth, (side * (bay.width - PANEL)) / 2, h / 2, depth / 2));
    part(inner, PANEL, depth, 0, h - PANEL / 2, depth / 2);
    part(inner, PANEL, depth, 0, PLINTH + PANEL / 2, depth / 2);
    part(inner, PLINTH, PANEL, 0, PLINTH / 2, depth - 0.03);
  }
  const shelfDepth = bay.shelfDepth ?? depth - 0.01;
  for (const top of bay.shelves) part(inner, PANEL, shelfDepth, 0, top - PANEL / 2, shelfDepth / 2);
  for (const height of bay.rails) part(inner, 0.03, 0.015, 0, height, depth / 2, metal);
  for (const { bottom, height } of bay.drawers) {
    part(inner - 0.006, height, PANEL, 0, bottom + height / 2, depth - 0.03);
    // A dark body a little lower than its front: the joint under each drawer reads as a gap.
    const below = Math.min(DRAWER_GAP, bottom);
    const body = height - 0.02 + below;
    part(inner - 0.012, body, depth - 0.06, 0, bottom - below + body / 2, depth / 2 - 0.012, metal);
  }
}

export const dressing: PieceBuilder = (c) => {
  const { item, scene, root, w, d, h, roles, box } = c;
  const panel = Math.min(w, d, h) * 0.05;
  const chain = item.kind === 'dressing' ? item.params : undefined;
  const runDepth = chain?.runDepth ?? d;
  const runs = chain?.runs ?? [{ length: w }];
  const bounds = dressingBounds(runDepth, runs);
  if (chain?.bays) {
    const placements = dressingPlacements(runDepth, runs);
    for (const bay of chain.bays) {
      const {
        start,
        direction: [dx, dz],
      } = placements[bay.run];
      const along = bay.offset + bay.width / 2;
      const frame = new TransformNode(`furniture:${item.id}:bay`, scene);
      frame.parent = root;
      frame.position.set(
        start[0] - bounds.centerX + dx * along,
        0,
        start[1] - bounds.centerZ + dz * along,
      );
      frame.rotation.y = Math.atan2(-dz, dx);
      bayParts(
        (width, height, thickness, x, y, z, mat = roles.main) =>
          box(width, height, thickness, x, y, z, mat, frame),
        bay,
        h,
        runDepth,
        roles.metal,
      );
    }
    return;
  }
  // One open carcass per run, turned to follow the chain without redrawing inside corners.
  dressingPlacements(runDepth, runs).forEach((placement, index) => {
    const prevTurn = index > 0 ? runs[index - 1].turn : undefined;
    const corner = prevTurn === 'right' ? Math.min(runDepth, placement.length) : 0;
    const length = placement.length - corner;
    if (length <= 1e-4) return;
    const [dx, dz] = placement.direction;
    const rx = -dz,
      rz = dx;
    const startX = placement.start[0] - bounds.centerX;
    const startZ = placement.start[1] - bounds.centerZ;
    const run = new TransformNode(`furniture:${item.id}:run`, scene);
    run.parent = root;
    run.position.set(
      startX + dx * (corner + length / 2) + (rx * runDepth) / 2,
      0,
      startZ + dz * (corner + length / 2) + (rz * runDepth) / 2,
    );
    run.rotation.y = Math.atan2(-dz, dx);
    const depth = runDepth;
    const part = (
      width: number,
      height: number,
      thickness: number,
      x: number,
      y: number,
      z: number,
      mat = roles.main,
    ) => box(width, height, thickness, x, y, z, mat, run);
    const side = Math.min(panel, length / 3);
    const innerLen = length - 2 * side;
    for (const sx of [-1, 1]) part(side, h, depth, sx * (length / 2 - side / 2), h / 2, 0);
    part(innerLen, h, panel, 0, h / 2, -depth / 2 + panel / 2);
    part(innerLen, panel, depth - panel, 0, h - panel / 2, panel / 2);
    part(innerLen, panel, depth - panel, 0, panel / 2, panel / 2);
    part(innerLen, 0.025, 0.025, 0, h * PLAIN_FRAME.rail, 0, roles.metal);
    part(innerLen, panel, depth - panel, 0, h * PLAIN_FRAME.shelf, panel / 2);
  });
};
