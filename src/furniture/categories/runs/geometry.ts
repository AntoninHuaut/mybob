import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { dressingBounds, dressingPlacements } from '../../model';
import type { PieceBuilder } from '../geometryContext';

export const dressing: PieceBuilder = (c) => {
  const { item, scene, root, w, d, h, roles, box } = c;
  const panel = Math.min(w, d, h) * 0.05;
  const chain = item.kind === 'dressing' ? item.params : undefined;
  const runDepth = chain?.runDepth ?? d;
  const runs = chain?.runs ?? [{ length: w }];
  const bounds = dressingBounds(runDepth, runs);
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
    part(innerLen, 0.025, 0.025, 0, h * 0.88, 0, roles.metal);
    part(innerLen, panel, depth - panel, 0, h * 0.55, panel / 2);
  });
};
