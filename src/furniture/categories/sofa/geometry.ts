import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import earcut from 'earcut';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Point2 } from '../../../model/types';
import { polygonSignedArea } from '../../../model/geometry';
import type { PieceBuilder } from '../geometryContext';

/** Six 4×4 grids projected onto a rounded box, with matching normals across face boundaries. */
function seatData(w: number, h: number, d: number) {
  const half = [w / 2, h / 2, d / 2];
  const radius = Math.min(0.025, 0.18 * h, w / 4, d / 4);
  const crown = Math.min(0.006, h * 0.05);
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const grids = half.map((r) => [-r, -r + radius, 0, r - radius, r]);
  for (let axis = 0; axis < 3; axis++)
    for (const side of [-1, 1]) {
      const u = (axis + 1) % 3,
        v = (axis + 2) % 3;
      const start = positions.length / 3;
      for (let j = 0; j < 5; j++)
        for (let i = 0; i < 5; i++) {
          const p = [0, 0, 0];
          p[axis] = side * half[axis];
          p[u] = grids[u][i];
          p[v] = grids[v][j];
          const core = p.map((value, k) =>
            Math.max(-half[k] + radius, Math.min(half[k] - radius, value)),
          );
          const delta = p.map((value, k) => value - core[k]);
          const length = Math.hypot(...delta);
          const n = delta.map((value) => value / length);
          const point = core.map((value, k) => value + radius * n[k]);
          const t = point[0] / half[0];
          const weight = point[1] / h + 0.5;
          point[1] -= crown * t * t * weight;
          n[0] += (2 * crown * t * weight * n[1]) / half[0];
          n[1] /= 1 - (crown * t * t) / h;
          const magnitude = Math.hypot(...n);
          positions.push(...point);
          normals.push(...n.map((value) => value / magnitude));
          uvs.push(point[u], point[v]);
          if (i && j) {
            const a = start + j * 5 + i;
            if (side > 0) indices.push(a - 6, a - 1, a, a - 6, a, a - 5);
            else indices.push(a - 6, a - 5, a, a - 6, a, a - 1);
          }
        }
    }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  return data;
}

export const sofa: PieceBuilder = (c) => {
  const { item, scene, root, w, d, h, roles, box, legs } = c;
  const roundedCushion = (
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = box(width, height, depth, x, y, z, roles.soft);
    seatData(width, height, depth).applyToMesh(mesh);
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
      polygon: Point2[],
      bottom: number,
      thickness: number,
      mat: PBRMaterial,
    ) => {
      const positions: number[] = [],
        indices: number[] = [],
        count = polygon.length;
      for (const y of [bottom, bottom + thickness])
        for (const [x, z] of polygon) positions.push(x, y, z);
      const caps = earcut(polygon.flat());
      const capNormals: number[] = [];
      VertexData.ComputeNormals(
        polygon.flatMap(([x, z]) => [x, 0, z]),
        caps,
        capNormals,
      );
      if (capNormals[1] < 0)
        for (let i = 0; i < caps.length; i += 3)
          [caps[i + 1], caps[i + 2]] = [caps[i + 2], caps[i + 1]];
      for (let i = 0; i < caps.length; i += 3) {
        indices.push(caps[i] + count, caps[i + 1] + count, caps[i + 2] + count);
        indices.push(caps[i], caps[i + 2], caps[i + 1]);
      }
      const signedArea = polygonSignedArea(polygon);
      for (let i = 0; i < count; i++) {
        const a = polygon[i],
          b = polygon[(i + 1) % count],
          start = positions.length / 3;
        positions.push(
          a[0],
          bottom,
          a[1],
          b[0],
          bottom,
          b[1],
          b[0],
          bottom + thickness,
          b[1],
          a[0],
          bottom + thickness,
          a[1],
        );
        const faces = signedArea > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        indices.push(...faces.map((index) => start + index));
      }
      const normals: number[] = [];
      VertexData.ComputeNormals(positions, indices, normals);
      const data = new VertexData();
      data.positions = positions;
      data.indices = indices;
      data.normals = normals;
      data.uvs = positions.flatMap((_, i) => {
        if (i % 3 !== 0) return [];
        const x = positions[i],
          y = positions[i + 1],
          z = positions[i + 2];
        return Math.abs(normals[i]) > 0.5
          ? [z, y]
          : Math.abs(normals[i + 1]) > 0.5
            ? [x, z]
            : [x, y];
      });
      const mesh = new Mesh(`furniture:${item.id}:${name}`, scene);
      data.applyToMesh(mesh);
      mesh.parent = root;
      mesh.material = mat;
      mesh.checkCollisions = true;
      mesh.receiveShadows = true;
      mesh.metadata = { kind: 'furniture', id: item.id };
    };
    if (item.params.upholstery) {
      const u = item.params.upholstery;
      // Laid out with the return on +X, then mirrored for a left return.
      const at = (x: number) => sideSign * x;
      const back = -d / 2;
      const plinth = 0.04;
      const cushion = Math.min(0.14, u.seatHeight * 0.4);
      const baseTop = u.seatHeight - cushion;
      const backDepth = Math.min(0.24, seatDepth * 0.3);
      const frame = Math.min(0.1, backDepth / 2);
      const seatBack = back + backDepth;
      const gap = 0.006;
      const corner = shape === 'corner';
      const returnLeft = w / 2 - returnWidth;
      const returnRight = corner ? w / 2 - backDepth : w / 2;
      upholstery('plinth', outline(0.03), 0, plinth, roles.main);
      upholstery('continuous-base', outline(0), plinth, baseTop - plinth, roles.main);
      box(
        w,
        u.backHeight - 0.08 - plinth,
        frame,
        0,
        plinth + (u.backHeight - 0.08 - plinth) / 2,
        back + frame / 2,
      );
      // One segment per seat, then the return's own: seat, back cushion and headrest each.
      const seatWidth = (returnLeft - (-w / 2 + u.armWidth)) / u.seats;
      const segments = Array.from({ length: u.seats }, (_, i) => ({
        x: -w / 2 + u.armWidth + seatWidth * (i + 0.5),
        width: seatWidth,
      }));
      segments.push({ x: (returnLeft + returnRight) / 2, width: returnRight - returnLeft });
      for (const [i, segment] of segments.entries()) {
        const front = i < u.seats ? -d / 2 + seatDepth : d / 2;
        roundedCushion(
          segment.width - gap,
          cushion,
          front - seatBack - gap,
          at(segment.x),
          baseTop + cushion / 2,
          (seatBack + front) / 2,
        );
        roundedCushion(
          segment.width - gap,
          u.backHeight - baseTop,
          backDepth - frame,
          at(segment.x),
          (baseTop + u.backHeight) / 2,
          back + frame + (backDepth - frame) / 2,
        );
        if (u.headrests && h - u.backHeight > 0.02)
          box(
            segment.width * 0.9,
            h - u.backHeight + 0.04,
            0.14,
            at(segment.x),
            (u.backHeight - 0.04 + h) / 2,
            back + frame + 0.07,
            roles.soft,
          );
      }
      if (corner) {
        // The corner return keeps a backrest along its outer side.
        box(
          frame,
          u.backHeight - 0.08 - plinth,
          d - frame,
          at(w / 2 - frame / 2),
          plinth + (u.backHeight - 0.08 - plinth) / 2,
          frame / 2,
        );
        box(
          backDepth - frame,
          u.backHeight - baseTop,
          d / 2 - seatBack,
          at(w / 2 - frame - (backDepth - frame) / 2),
          (baseTop + u.backHeight) / 2,
          (seatBack + d / 2) / 2,
          roles.soft,
        );
      }
      // Padded arms: a body under a wider pad that overhangs the seat. A chaise keeps a short one at its back.
      const pad = Math.min(0.12, u.armHeight - baseTop);
      const arm = (x: number, depth: number, inward: number) => {
        box(
          u.armWidth,
          u.armHeight - pad - plinth,
          depth,
          at(x),
          plinth + (u.armHeight - pad - plinth) / 2,
          back + depth / 2,
        );
        box(
          u.armWidth + 0.05,
          pad,
          depth - 0.02,
          at(x + inward * 0.025),
          u.armHeight - pad / 2,
          back + depth / 2 + 0.01,
        );
      };
      arm(-w / 2 + u.armWidth / 2, seatDepth, 1);
      if (!corner) arm(w / 2 - u.armWidth / 2, Math.min(seatDepth, backDepth + 0.3), -1);
      return;
    }
    regionalLegs(w, seatDepth, 0, rowZ);
    regionalLegs(returnWidth, returnDepth, returnX, returnZ);
    upholstery('continuous-base', outline(0), h * 0.12, h * 0.28, roles.main);
    upholstery(
      'continuous-seat',
      outline(Math.min(0.015, seatDepth * 0.02, returnWidth * 0.02, returnDepth * 0.02)),
      h * 0.4,
      h * 0.16,
      roles.soft,
    );
    box(w, h * 0.6, seatDepth * 0.18, 0, h * 0.7, -d / 2 + seatDepth * 0.09);
    const arm = Math.min(w * 0.08, returnWidth * 0.15);
    for (const sx of [-1, 1]) {
      if (shape === 'corner' && sx === sideSign) continue;
      box(
        arm,
        h * 0.37,
        seatDepth * 0.83,
        sx * (w / 2 - arm / 2),
        h * 0.585,
        rowZ + seatDepth * 0.085,
      );
    }
    if (shape === 'corner')
      box(
        arm,
        h * 0.6,
        d - seatDepth * 0.18,
        sideSign * (w / 2 - arm / 2),
        h * 0.7,
        seatDepth * 0.09,
      );
  } else {
    legs(h * 0.12);
    box(w, h * 0.28, d, 0, h * 0.26, 0);
    roundedCushion(w * 0.84, h * 0.16, d * 0.77, 0, h * 0.48, d * 0.06);
    box(w, h * 0.6, d * 0.18, 0, h * 0.7, -d * 0.41);
    for (const side of [-1, 1])
      box(w * 0.08, h * 0.37, d * 0.83, side * w * 0.46, h * 0.585, d * 0.085);
    // A discreet seam makes the seating direction legible from above.
    box(w * 0.012, 0.005, d * 0.7, 0, h * 0.56 - 0.0015, d * 0.06);
  }
};
