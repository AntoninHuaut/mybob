import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import earcut from 'earcut';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Point2 } from '../../../model/types';
import { polygonSignedArea } from '../../../model/geometry';
import type { PieceBuilder } from '../geometryContext';
import { bolsterData, ringAt, softBoxData, type Point3 } from '../shapes';
import { windsWithNormal } from '../../../scene/beveledBox';
import { cushionData, type PackedMesh } from '../packedMesh';
import { BACK_CUSHION, SEAT_CUSHION } from './cushionMeshes';

/** A closed solid of any outline: flat-shaded sides, smooth over the rounded top edge. */
function prismData(rings: Point3[][]): VertexData {
  const count = rings[0].length;
  const data = new VertexData();
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    const [ax, , az] = rings[0][i],
      [bx, , bz] = rings[0][next];
    const length = Math.hypot(bx - ax, bz - az);
    const out = [(bz - az) / length, (ax - bx) / length];
    const start = positions.length / 3;
    rings.forEach((ring, k) => {
      const before = rings[Math.max(1, k - 1)],
        after = rings[Math.min(rings.length - 1, k + 1)];
      // The profile's slope tilts the side's normal; the last ring faces up.
      const run = (before[i][0] - after[i][0]) * out[0] + (before[i][2] - after[i][2]) * out[1];
      const rise = after[i][1] - before[i][1];
      const size = Math.hypot(run, rise);
      const [flat, up] = k === 0 || size < 1e-9 ? [1, 0] : [rise / size, run / size];
      for (const [x, y, z] of [ring[i], ring[next]]) {
        positions.push(x, y, z);
        normals.push(out[0] * flat, up, out[1] * flat);
        uvs.push(...(Math.abs(out[0]) > Math.abs(out[1]) ? [z, y] : [x, y]));
      }
      if (k) {
        const b = start + 2 * k;
        indices.push(b - 2, b - 1, b + 1, b - 2, b + 1, b);
      }
    });
  }
  for (const [ring, up] of [
    [rings[0], -1],
    [rings[rings.length - 1], 1],
  ] as const) {
    const start = positions.length / 3;
    for (const [x, y, z] of ring) {
      positions.push(x, y, z);
      normals.push(0, up, 0);
      uvs.push(x, z);
    }
    const faces = earcut(ring.flatMap(([x, , z]) => [x, z]));
    for (let i = 0; i < faces.length; i += 3) {
      const corners = faces.slice(i, i + 3);
      const points = corners.map((k) => ring[k]);
      if (windsWithNormal(points, [0, up, 0])) corners.reverse();
      indices.push(...corners.map((k) => start + k));
    }
  }
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  return data;
}

export const sofa: PieceBuilder = (c) => {
  const { item, w, d, h, roles, box, legs, shape: place } = c;
  type Block = [width: number, height: number, depth: number, x: number, y: number, z: number];
  const cushion = (...[width, height, depth, x, y, z]: Block) =>
    place(
      softBoxData(width, height, depth, { radius: 0.045, crown: 0.012, steps: 2 }),
      roles.soft,
      x,
      y,
      z,
    );
  const padded = (...[width, height, depth, x, y, z]: Block) =>
    place(
      softBoxData(width, height, depth, { radius: 0.035, crown: 0, steps: 2 }),
      roles.cloth,
      x,
      y,
      z,
    );
  /** `count` equal cushions side by side between two points of a seat or a back. */
  const cushions = (
    from: number,
    to: number,
    block: (x: number, width: number) => Block,
    put: (...block: Block) => unknown = cushion,
  ) => {
    const count = Math.max(1, Math.round((to - from) / 0.8));
    const width = (to - from) / count;
    for (let i = 0; i < count; i++) put(...block(from + width * (i + 0.5), width - 0.006));
  };
  if (item.kind === 'sofa' && item.params) {
    const { side, seatDepth, returnWidth, shape } = item.params;
    const sideSign = side === 'left' ? -1 : 1;
    const rowZ = -d / 2 + seatDepth / 2;
    const returnDepth = d - seatDepth;
    const returnX = sideSign * (w / 2 - returnWidth / 2);
    const returnZ = seatDepth / 2;
    const regionalLegs = (width: number, depth: number, x: number, z: number) => {
      const t = Math.min(width, depth, h) * 0.08;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          box(
            t,
            h * 0.12,
            t,
            x + sx * (width / 2 - t),
            h * 0.06,
            z + sz * (depth / 2 - t),
            roles.wood,
          );
    };
    const join = -d / 2 + seatDepth;
    const outline = (inset: number): Point2[] =>
      [
        [-w / 2 + inset, -d / 2 + inset],
        [w / 2 - inset, -d / 2 + inset],
        [w / 2 - inset, join - inset],
        [-w / 2 + returnWidth - inset, join - inset],
        [-w / 2 + returnWidth - inset, d / 2 - inset],
        [-w / 2 + inset, d / 2 - inset],
      ].map(([x, z]) => [side === 'left' ? x : -x, z] as Point2);
    // One closed prism per upholstery layer: no internal seam or empty slit at the elbow.
    const upholstery = (
      name: string,
      inset: number,
      bottom: number,
      thickness: number,
      mat: PBRMaterial,
      round = 0,
    ) => {
      const ring = (y: number, shrink: number) => {
        const polygon = outline(inset + shrink);
        const ordered = polygonSignedArea(polygon) > 0 ? polygon : [...polygon].reverse();
        return ringAt(ordered, y);
      };
      const top = bottom + thickness;
      const profile = round
        ? [0, 30, 60, 90].map((degrees) => {
            const a = (degrees * Math.PI) / 180;
            return ring(top - round * (1 - Math.sin(a)), round * (1 - Math.cos(a)));
          })
        : [ring(top, 0)];
      const mesh = place(prismData([ring(bottom, 0), ...profile]), mat);
      mesh.name = `furniture:${item.id}:${name}`;
    };
    if (item.params.upholstery) {
      const u = item.params.upholstery;
      const cloth = roles.cloth;
      // Laid out with the return on +X, then mirrored for a left return.
      const bolster = (from: number, to: number, side: Point2[], radius: number, round = radius) =>
        place(bolsterData(side, to - from, radius, round), cloth, (sideSign * (from + to)) / 2);
      const block = (from: number, to: number, y: [number, number], z: [number, number]) =>
        place(
          softBoxData(to - from, y[1] - y[0], z[1] - z[0], { radius: 0.02, crown: 0, steps: 2 }),
          cloth,
          (sideSign * (from + to)) / 2,
          (y[0] + y[1]) / 2,
          (z[0] + z[1]) / 2,
        );
      const back = -d / 2;
      const runFront = back + seatDepth;
      const corner = shape === 'corner';
      const foot = 0.03;
      const seatPad = Math.min(0.19, u.seatHeight * 0.42);
      const baseTop = u.seatHeight - seatPad;
      const backDepth = Math.min(0.36, seatDepth * 0.34);
      const shell = backDepth * 0.35;
      const lumbar = back + backDepth;
      const gap = 0.004;
      const left = -w / 2 + u.armWidth;
      // A return narrower than its arm or back still keeps half its width to sit on.
      const returnSide = Math.min(corner ? backDepth : u.armWidth, returnWidth / 2);
      const returnShell = Math.min(shell, returnSide * 0.35);
      const right = w / 2 - returnSide;
      const returnLeft = w / 2 - returnWidth;
      // Recessed feet, under the run and under the return's own seat.
      const plinth = (from: number, to: number, z0: number, z1: number) =>
        box(
          to - from,
          foot + 0.01,
          z1 - z0,
          (sideSign * (from + to)) / 2,
          (foot + 0.01) / 2,
          (z0 + z1) / 2,
          cloth,
        );
      plinth(-w / 2 + 0.06, w / 2 - 0.06, back + 0.06, runFront - 0.08);
      const returnInset = Math.min(0.06, (right - returnLeft) / 4);
      plinth(returnLeft + returnInset, right - returnInset, runFront - 0.08, d / 2 - 0.08);
      block(left, corner ? w / 2 - 0.03 : right, [foot, u.backHeight - 0.03], [back, back + shell]);
      // One segment per seat, then the return's own: base, seat, back and headrest each.
      const seatWidth = (returnLeft - left) / u.seats;
      const segments = Array.from({ length: u.seats }, (_, i) => ({
        from: left + seatWidth * i,
        to: left + seatWidth * (i + 1),
        front: runFront,
      }));
      segments.push({ from: returnLeft, to: right, front: d / 2 });
      for (const { from, to, front } of segments) {
        const [a, b] = [from + gap / 2, to - gap / 2];
        block(a, b, [foot, baseTop - gap], [back + shell, front - 0.015]);
        const puffed = (
          mesh: PackedMesh,
          facing: 'up' | 'front',
          y: [number, number],
          z: [number, number],
        ) =>
          place(
            cushionData(mesh, facing, b - a, y[1] - y[0], z[1] - z[0]),
            cloth,
            (sideSign * (a + b)) / 2,
            (y[0] + y[1]) / 2,
            (z[0] + z[1]) / 2,
          );
        puffed(
          SEAT_CUSHION,
          'up',
          [baseTop, u.seatHeight],
          [Math.max(back + shell, lumbar - 0.08), front],
        );
        puffed(
          BACK_CUSHION,
          'front',
          [u.seatHeight - 0.03, u.backHeight],
          [back + shell, lumbar + 0.015],
        );
        // Adjustable headrests share one pose, so their row stays closed from end to end.
        const rise = h - u.backHeight;
        if (u.headrests && rise > 0.02) {
          const lean = Math.min(rise * 0.3, backDepth * 0.25);
          const thick = Math.min(0.13, backDepth * 0.4);
          // On a very shallow seat the headrest would lean out behind the sofa.
          const face = Math.max(lumbar - 0.075, back + lean + thick * 0.85);
          bolster(
            a,
            b,
            [
              [face - thick, u.backHeight + 0.003],
              [face, u.backHeight + 0.003],
              [face - lean, h],
              [face - lean - thick * 0.85, h],
            ],
            0.025,
            0.045,
          );
        }
      }
      if (corner) {
        // The corner return keeps a backrest along its outer side.
        const z: [number, number] = [back + shell, d / 2];
        block(w / 2 - returnShell, w / 2, [foot, u.backHeight - 0.03], z);
        block(right, w / 2 - returnShell, [baseTop, u.backHeight], [lumbar, d / 2]);
      }
      // Arms: a slab under a pad that overhangs the seat and dips towards the front.
      const pad = Math.min(0.14, (u.armHeight - baseTop) * 0.6);
      const dip = Math.min(0.2, seatDepth * 0.25);
      const drop = Math.min(pad * 0.75, u.armHeight - pad - baseTop + 0.05);
      const under = u.armHeight - pad;
      const arm = (outer: number, inward: 1 | -1, width: number) => {
        const span = (reach: number, inset: number): [number, number] => {
          const ends = [outer + inward * inset, outer + inward * reach];
          return [Math.min(...ends), Math.max(...ends)];
        };
        bolster(
          ...span(width - gap, Math.min(0.032, width / 4)),
          [
            [back + 0.01, foot],
            [runFront - 0.025, foot],
            [runFront - 0.015, under - drop],
            [runFront - dip, under + 0.01],
            [back + 0.01, under + 0.01],
          ],
          0.025,
          0.03,
        );
        bolster(
          ...span(width + 0.045, 0),
          [
            [back, under],
            [runFront - dip, under],
            [runFront - 0.012, under - drop],
            [runFront, under - drop + pad * 0.55],
            [runFront - dip * 0.85, u.armHeight],
            [back, u.armHeight],
          ],
          0.05,
          0.055,
        );
      };
      arm(-w / 2, 1, u.armWidth);
      if (!corner) arm(w / 2, -1, returnSide);
      return;
    }
    regionalLegs(w, seatDepth, 0, rowZ);
    regionalLegs(returnWidth, returnDepth, returnX, returnZ);
    upholstery('continuous-base', 0, h * 0.12, h * 0.28, roles.cloth);
    const seatTop = h * 0.56;
    upholstery(
      'continuous-seat',
      Math.min(0.015, seatDepth * 0.02, returnWidth * 0.02, returnDepth * 0.02),
      h * 0.4,
      seatTop - h * 0.4,
      roles.soft,
      Math.min(0.03, h * 0.05),
    );
    const frame = seatDepth * 0.1;
    const pad = seatDepth * 0.17;
    const arm = Math.min(w * 0.08, returnWidth * 0.15);
    const corner = shape === 'corner';
    const back = -d / 2;
    const backBase = h * 0.4;
    const backTop = h * 0.975;
    padded(w, backTop - backBase, frame, 0, (backTop + backBase) / 2, back + frame / 2);
    // Laid out with the return on +X, then mirrored for a left return.
    cushions(-w / 2 + arm, w / 2 - (corner ? frame : arm), (x, width) => [
      width,
      h - seatTop,
      pad,
      sideSign * x,
      (h + seatTop) / 2,
      back + frame + pad / 2,
    ]);
    const armTop = h * 0.77;
    for (const sx of [-1, 1]) {
      if (corner && sx === sideSign) continue;
      const depth = seatDepth - frame;
      const y = (armTop + backBase) / 2;
      padded(arm, armTop - backBase, depth, sx * (w / 2 - arm / 2), y, back + frame + depth / 2);
    }
    if (corner) {
      const outer = w / 2 - frame / 2;
      const y = (backTop + backBase) / 2;
      padded(frame, backTop - backBase, d - frame, sideSign * outer, y, frame / 2);
      cushions(back + frame + pad, d / 2, (z, depth) => [
        pad,
        h - seatTop,
        depth,
        sideSign * (w / 2 - frame - pad / 2),
        (h + seatTop) / 2,
        z,
      ]);
    }
  } else {
    const foot = h * 0.12;
    const arm = Math.min(0.22, Math.max(0.1, w * 0.09), w * 0.2);
    const inner = w - 2 * arm;
    const seatBase = h * 0.38;
    const seatTop = h * 0.56;
    const frame = d * 0.12;
    const pad = d * 0.17;
    const back = -d / 2;
    legs(foot);
    // Set back from every face it meets, so no two of them share a plane.
    const chassis = d - frame - 0.01;
    padded(
      inner + 0.02,
      seatBase - foot - 0.004,
      chassis,
      0,
      (seatBase + foot + 0.004) / 2,
      frame / 2 - 0.015,
    );
    padded(w, h * 0.975 - foot, frame, 0, (h * 0.975 + foot) / 2, back + frame / 2);
    for (const side of [-1, 1])
      padded(
        arm,
        h * 0.74 - foot,
        d - frame,
        side * (w / 2 - arm / 2),
        (h * 0.74 + foot) / 2,
        frame / 2,
      );
    const puffed =
      (mesh: PackedMesh, facing: 'up' | 'front') =>
      (...[width, height, depth, x, y, z]: Block) =>
        place(cushionData(mesh, facing, width, height, depth), roles.soft, x, y, z);
    cushions(
      -inner / 2,
      inner / 2,
      (x, width) => [width, seatTop - seatBase, d - frame, x, (seatTop + seatBase) / 2, frame / 2],
      puffed(SEAT_CUSHION, 'up'),
    );
    cushions(
      -inner / 2,
      inner / 2,
      (x, width) => [width, h - seatTop, pad, x, (h + seatTop) / 2, back + frame + pad / 2],
      puffed(BACK_CUSHION, 'front'),
    );
  }
};
