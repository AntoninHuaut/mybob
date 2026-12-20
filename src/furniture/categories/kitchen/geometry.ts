import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { dressingBounds, dressingPlacements } from '../../model';
import type { PieceBuilder } from '../geometryContext';

/** Slots arrive in run order. Absorb short margins into the neighbouring appliance front. */
export function baseFrontEdges(
  start: number,
  end: number,
  slots: readonly { offset: number; width: number }[],
) {
  const edges = [start];
  let cursor = start;
  function free(to: number) {
    const length = to - cursor;
    if (length < 0.255) return;
    const count = Math.max(1, Math.round(length / 0.6));
    for (let i = 1; i < count; i++) edges.push(cursor + (length * i) / count);
    edges.push(to);
  }
  for (const { offset, width } of slots) {
    if (offset < cursor || offset + width > end) continue;
    free(offset);
    cursor = offset + width;
    if (cursor - edges[edges.length - 1] >= 0.255) edges.push(cursor);
  }
  free(end);
  if (edges.length > 1 && end - edges[edges.length - 1] < 0.255) edges.pop();
  edges.push(end);
  return edges;
}
export const kitchen: PieceBuilder = (c) => {
  const { item, scene, root, w, d, h, roles, box, material } = c;
  if (item.kind !== 'kitchen') {
    box(w, h, d, 0, h / 2, 0);
    return;
  }
  const k = item.params;
  const plinthHeight = 0.1;
  const bounds = dressingBounds(k.runDepth, k.runs);
  const top = material('worktop', Color3.FromHexString(k.worktopColor), k.worktopSurface);
  const appliance = () => {
    const finish = material('appliance', new Color3(0.12, 0.13, 0.14));
    finish.zOffset = -1;
    return finish;
  };
  dressingPlacements(k.runDepth, k.runs).forEach((placement, index) => {
    const [dx, dz] = placement.direction;
    const run = new TransformNode(`furniture:${item.id}:run`, scene);
    run.parent = root;
    run.position.set(placement.start[0] - bounds.centerX, 0, placement.start[1] - bounds.centerZ);
    run.rotation.y = Math.atan2(-dz, dx);
    const part = (
      start: number,
      length: number,
      bottom: number,
      height: number,
      depth: number,
      mat = roles.main,
    ) => box(length, height, depth, start + length / 2, bottom + height / 2, depth / 2, mat, run);
    const slots = k.slots.filter((slot) => slot.run === index).sort((a, b) => a.offset - b.offset);
    const columns = slots.filter((slot) => slot.kind === 'oven' || slot.kind === 'fridge');
    // Keep hob/sink surfaces 5 mm proud of the worktop so they never Z-fight from afar.
    const surfaceLift = 0.005;
    const hasSurfaceSlot = slots.some((slot) => slot.kind === 'sink' || slot.kind === 'hob');
    const worktopTop =
      hasSurfaceSlot && k.worktopHeight + surfaceLift > h
        ? Math.max(plinthHeight + 0.05, h - surfaceLift)
        : k.worktopHeight;
    // One straight recessed base per run, including under tall columns.
    // Recess all edges so an exposed island has no floating underside either.
    const recess = Math.min(0.04, k.runDepth / 4, placement.length / 4);
    const prevTurn = index > 0 ? k.runs[index - 1].turn : undefined;
    // The corner square belongs to the previous run: drawn twice, its surfaces would flicker.
    const corner = prevTurn ? Math.min(k.runDepth, placement.length) : 0;
    const prevHasCornerColumn =
      prevTurn === 'right' &&
      k.wallUnits !== undefined &&
      k.slots.some(
        (slot) =>
          slot.run === index - 1 &&
          (slot.kind === 'oven' || slot.kind === 'fridge') &&
          slot.offset + slot.width > k.runs[index - 1].length - k.wallUnits!.depth + 1e-6,
      );
    // Wall units are shallower than base cabinets, so after an inside turn they meet at wall-unit depth.
    const wallCorner =
      prevTurn === 'right' && k.wallUnits && !prevHasCornerColumn
        ? Math.min(k.wallUnits.depth, placement.length)
        : corner;
    // After a corner the plinth starts flush against the previous one, avoiding corner Z-fighting.
    const plinthStart = corner ? corner - recess : recess;
    box(
      placement.length - recess - plinthStart,
      plinthHeight,
      k.runDepth - 2 * recess,
      (plinthStart + placement.length - recess) / 2,
      plinthHeight / 2,
      k.runDepth / 2,
      roles.main,
      run,
    );
    const cabinet = (
      start: number,
      length: number,
      bottom: number,
      height: number,
      depth: number,
      base = false,
    ) => {
      const reveal = 0.0025;
      // Shallow upper units keep their continuous top almost to the front edge.
      const thickness = base ? 0.012 : 0.005;
      if (length < 0.02 || height < 0.02 || depth < 0.025) {
        part(start, length, bottom, height, depth);
        return;
      }
      part(start, length, bottom, height, depth - thickness);
      const end = start + length;
      const edges = base
        ? baseFrontEdges(
            start,
            end,
            slots.filter((s) => s.kind === 'sink' || s.kind === 'hob'),
          )
        : [start, end];
      for (let i = 1; i < edges.length; i++) {
        const left = edges[i - 1] + (i === 1 ? reveal : reveal / 2);
        const right = edges[i] - (i === edges.length - 1 ? reveal : reveal / 2);
        box(
          right - left,
          height - 2 * reveal,
          thickness,
          (left + right) / 2,
          bottom + height / 2,
          depth - thickness / 2,
          roles.main,
          run,
          base ? 0 : undefined,
        );
      }
    };
    let baseStart = corner;
    let wallStart = wallCorner;
    for (const column of [...columns, { offset: placement.length, width: 0 }]) {
      const baseLength = column.offset - baseStart;
      if (baseLength > 0) {
        cabinet(
          baseStart,
          baseLength,
          plinthHeight,
          worktopTop - 0.04 - plinthHeight,
          k.runDepth,
          true,
        );
        part(baseStart, baseLength, worktopTop - 0.04, 0.04, k.runDepth, top);
      }
      if (k.wallUnits) {
        const wallLength = column.offset - wallStart;
        if (wallLength > 0)
          cabinet(wallStart, wallLength, k.wallUnits.bottom, k.wallUnits.height, k.wallUnits.depth);
      }
      if (column.width > 0) {
        if ('kind' in column && column.kind === 'oven') {
          const scale = Math.min(1, h / 1.8);
          // The cabinet ends behind the appliance fronts, never in their visible plane.
          part(column.offset, column.width, plinthHeight, h - plinthHeight, k.runDepth - 0.012);
          const front = (
            left: number,
            width: number,
            base: number,
            height: number,
            mat = roles.main,
          ) =>
            box(
              width,
              height,
              0.012,
              left + width / 2,
              base + height / 2,
              k.runDepth - 0.006,
              mat,
              run,
            );
          const openings = [{ bottom: 0.775 * scale, height: 0.55 * scale }];
          if (column.microwave) openings.push({ bottom: 1.35 * scale, height: 0.4 * scale });
          let bottom = plinthHeight;
          for (const opening of openings) {
            front(column.offset, column.width, bottom, opening.bottom - bottom);
            for (const left of [column.offset, column.offset + column.width * 0.925])
              front(left, column.width * 0.075, opening.bottom, opening.height);
            front(
              column.offset + column.width * 0.075,
              column.width * 0.85,
              opening.bottom,
              opening.height,
              roles.metal,
            );
            bottom = opening.bottom + opening.height;
          }
          front(column.offset, column.width, bottom, h - bottom);
        } else part(column.offset, column.width, plinthHeight, h - plinthHeight, k.runDepth);
      }
      baseStart = Math.max(baseStart, column.offset + column.width);
      wallStart = Math.max(wallStart, column.offset + column.width);
    }
    for (const slot of slots) {
      if (slot.kind !== 'sink' && slot.kind !== 'hob') continue;
      box(
        slot.width * 0.85,
        surfaceLift,
        k.runDepth * 0.7,
        slot.offset + slot.width / 2,
        worktopTop + surfaceLift / 2,
        k.runDepth / 2,
        appliance(),
        run,
      );
      const tapHeight = Math.min(0.25, h - worktopTop - surfaceLift);
      if (slot.kind === 'sink' && tapHeight > 0) {
        box(
          0.025,
          tapHeight,
          0.025,
          slot.offset + slot.width / 2,
          worktopTop + surfaceLift + tapHeight / 2,
          k.runDepth * 0.15,
          roles.metal,
          run,
        );
      }
    }
  });
};
