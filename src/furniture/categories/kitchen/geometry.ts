import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { dressingBounds, dressingPlacements } from '../../model';
import type { PieceBuilder } from '../geometryContext';
import { closingRing, loftData, ringAt, superellipse, tubeData, type Point3 } from '../shapes';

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
  const { item, scene, root, w, d, h, roles, box, shape, material } = c;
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
  const vitro = () => {
    const finish = material('vitro', new Color3(0.035, 0.037, 0.04));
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
    const sinks = slots
      .filter((slot) => slot.kind === 'sink')
      .map(({ offset, width }) => ({ from: offset + width * 0.075, to: offset + width * 0.925 }));
    const sinkBack = k.runDepth * 0.15;
    const sinkFront = k.runDepth * 0.85;
    const bowl = Math.min(0.17, (worktopTop - plinthHeight) / 3);
    /** Splits a span at the sink openings it contains. */
    const aroundSinks = (start: number, end: number) => {
      const spans: { from: number; to: number; open: boolean }[] = [];
      let cursor = start;
      for (const { from, to } of sinks) {
        if (from < cursor || to > end) continue;
        spans.push({ from: cursor, to: from, open: false }, { from, to, open: true });
        cursor = to;
      }
      return [...spans, { from: cursor, to: end, open: false }];
    };
    // One straight recessed base per run, including under tall columns.
    // Recess all edges so an exposed island has no floating underside either.
    const recess = Math.min(0.04, k.runDepth / 4, placement.length / 4);
    const prevTurn = index > 0 ? k.runs[index - 1].turn : undefined;
    // After an inside turn the corner square belongs to the previous run: drawn twice, its
    // surfaces would flicker. An outside (left) turn shares no square.
    const corner = prevTurn === 'right' ? Math.min(k.runDepth, placement.length) : 0;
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
      if (base) {
        // The carcass drops under a sink bowl, behind a back panel that keeps its height.
        for (const { from, to, open } of aroundSinks(start, start + length)) {
          part(from, to - from, bottom, open ? height - bowl : height, depth - thickness);
          if (open) part(from, to - from, bottom + height - bowl, bowl, 0.012);
        }
      } else part(start, length, bottom, height, depth - thickness);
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
        const spans = aroundSinks(baseStart, baseStart + baseLength);
        // Pieces of a cut worktop meet without a bevel, so no joint shows between them.
        const slab = (from: number, to: number, back: number, front: number) =>
          box(
            to - from,
            0.04,
            front - back,
            (from + to) / 2,
            worktopTop - 0.02,
            (back + front) / 2,
            top,
            run,
            spans.length > 1 ? 0 : undefined,
          );
        for (const { from, to, open } of spans)
          if (open) {
            slab(from, to, 0, sinkBack);
            slab(from, to, sinkFront, k.runDepth);
          } else slab(from, to, 0, k.runDepth);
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
            // Glass door, its bright handle, then the control panel, all in the front plane.
            const bands = [
              { from: 0, to: 0.8, mat: vitro() },
              { from: 0.8, to: 0.835, mat: roles.chrome },
              { from: 0.835, to: 1, mat: roles.metal },
            ];
            for (const { from, to, mat } of bands)
              front(
                column.offset + column.width * 0.075,
                column.width * 0.85,
                opening.bottom + from * opening.height,
                (to - from) * opening.height,
                mat,
              );
            bottom = opening.bottom + opening.height;
          }
          front(column.offset, column.width, bottom, h - bottom);
        } else {
          // Built-in fridge: freezer door below, tall fridge door above.
          const split = plinthHeight + (h - plinthHeight) * 0.34;
          part(column.offset, column.width, plinthHeight, h - plinthHeight, k.runDepth - 0.012);
          for (const [from, to] of [
            [plinthHeight, split],
            [split, h],
          ])
            box(
              column.width - 0.005,
              to - from - 0.0025,
              0.012,
              column.offset + column.width / 2,
              (from + to) / 2,
              k.runDepth - 0.006,
              roles.main,
              run,
              0,
            );
        }
      }
      baseStart = Math.max(baseStart, column.offset + column.width);
      wallStart = Math.max(wallStart, column.offset + column.width);
    }
    for (const slot of slots) {
      const centre = slot.offset + slot.width / 2;
      const wide = slot.width * 0.85;
      const deep = k.runDepth * 0.7;
      const surface = worktopTop + surfaceLift;
      if (slot.kind === 'hob') {
        box(
          wide,
          surfaceLift,
          deep,
          centre,
          surface - surfaceLift / 2,
          k.runDepth / 2,
          vitro(),
          run,
          0,
        );
        if (h - surface < 0.001) continue;
        const marking = material('marking', new Color3(0.13, 0.135, 0.14));
        marking.zOffset = -4;
        const large = Math.min(wide * 0.2, deep * 0.24);
        for (const [sx, sz, r] of [
          [-1, -1, large * 0.8],
          [1, -1, large],
          [-1, 1, large],
          [1, 1, large * 0.8],
        ]) {
          const disc = (radius: number) => ringAt(superellipse(radius, radius, 2, 28), 0.0012);
          const x = centre + sx * wide * 0.24;
          const z = k.runDepth / 2 + sz * deep * 0.24;
          shape(loftData([disc(r), closingRing(disc(r))]), marking, x, surface, z, run);
        }
      } else if (slot.kind === 'sink') {
        // A wide sink keeps a drainer beside its bowl.
        const drainer = wide > 0.6 ? wide * 0.36 : 0;
        const bowlX = drainer / 2;
        const rx = (wide - drainer) / 2 - 0.03;
        const rz = deep * 0.37;
        const bowlZ = deep * 0.07;
        const edge = (y: number, inset: number) =>
          ringAt(superellipse(wide / 2 - inset, deep / 2 - inset, 40, 32), y);
        const basin = (y: number, inset: number): Point3[] =>
          superellipse(rx - inset, rz - inset, 7, 32, bowlZ).map(([x, z]) => [x + bowlX, y, z]);
        const floor = basin(-bowl + 0.02, 0.05);
        const sink = loftData(
          [
            edge(-surfaceLift, 0),

            edge(0, 0),
            basin(0, 0),
            basin(-0.006, 0.006),
            basin(-bowl + 0.04, 0.016),
            floor,
            closingRing(floor, -bowl + 0.016),
          ],
          [1, 2],
        );
        shape(sink, appliance(), centre, surface, k.runDepth / 2, run);
        // Waste, facing up at the bottom of the bowl.
        const waste = [ringAt(superellipse(0.035, 0.035, 2, 20), 0)];
        waste.push(closingRing(waste[0], -0.002));
        const wasteZ = k.runDepth / 2 + bowlZ;
        shape(loftData(waste), roles.chrome, centre + bowlX, surface - bowl + 0.0195, wasteZ, run);
        const height = Math.min(0.32, h - surface);
        if (height < 0.03) continue;
        for (let groove = 0; drainer && groove < 5; groove++) {
          const x = centre - wide / 2 + drainer * (0.2 + groove * 0.16);
          box(0.006, 0.005, deep * 0.6, x, surface, k.runDepth / 2 + bowlZ, appliance(), run);
        }
        const reach = Math.min(0.2, height * 0.6);
        const bend = reach / 2;
        const arc = Array.from({ length: 7 }, (_, i): Point3 => {
          const angle = (i / 6) * Math.PI;
          return [0, height - 0.012 - bend + bend * Math.sin(angle), bend - bend * Math.cos(angle)];
        });
        const tapZ = sinkBack + deep * 0.06;
        const spout: Point3[] = [[0, 0, 0], ...arc, [0, height - 0.04 - bend, reach]];
        shape(tubeData(spout, 0.011, 12), roles.chrome, centre + bowlX, surface, tapZ, run);
        const lever: Point3[] = [
          [0.012, height * 0.2, 0],
          [0.06, height * 0.24, 0],
        ];
        shape(tubeData(lever, 0.006, 8), roles.chrome, centre + bowlX, surface, tapZ, run);
      }
    }
  });
};
