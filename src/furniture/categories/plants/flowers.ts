import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Point3 } from '../shapes';

interface MeshBuf {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
}

const createBuf = (): MeshBuf => ({
  positions: [],
  normals: [],
  uvs: [],
  colors: [],
  indices: [],
});

const scatter = (n: number, seed: number) => {
  const value = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

const norm3 = (x: number, y: number, z: number): Point3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

const addVert = (buf: MeshBuf, p: Point3, n: Point3, r: number, g: number, b: number): number => {
  const index = buf.positions.length / 3;
  buf.positions.push(p[0], p[1], p[2]);
  buf.normals.push(n[0], n[1], n[2]);
  buf.uvs.push(p[0], p[2]);
  buf.colors.push(r, g, b, 1);
  return index;
};

/** Emits a triangle oriented so (b - a) × (c - a) opposes `normal` (Babylon RHS front face). */
function pushTri(buf: MeshBuf, a: number, b: number, c: number, normal: Point3) {
  const p = buf.positions;
  const ux = p[b * 3] - p[a * 3],
    uy = p[b * 3 + 1] - p[a * 3 + 1],
    uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3],
    vy = p[c * 3 + 1] - p[a * 3 + 1],
    vz = p[c * 3 + 2] - p[a * 3 + 2];
  const cx = uy * vz - uz * vy,
    cy = uz * vx - ux * vz,
    cz = ux * vy - uy * vx;
  if (cx * normal[0] + cy * normal[1] + cz * normal[2] <= 0) buf.indices.push(a, b, c);
  else buf.indices.push(a, c, b);
}

/** Emits a double-sided polygon fan or strip with consistent top/underside normals and tinting. */
function addDoubleSurface(
  buf: MeshBuf,
  pts: readonly Point3[],
  tris: readonly [number, number, number][],
  upHint: Point3,
  cols: readonly Point3[],
  backShade = 0.76,
) {
  // Average geometric face normals aligned with upHint so front faces always point toward upHint.
  let nx = 0,
    ny = 0,
    nz = 0;
  for (const [i, j, k] of tris) {
    const a = pts[i],
      b = pts[j],
      c = pts[k];
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    let cx = uy * vz - uz * vy,
      cy = uz * vx - ux * vz,
      cz = ux * vy - uy * vx;
    if (cx * upHint[0] + cy * upHint[1] + cz * upHint[2] < 0) {
      cx = -cx;
      cy = -cy;
      cz = -cz;
    }
    nx += cx;
    ny += cy;
    nz += cz;
  }
  const frontN = norm3(nx, ny, nz);
  const backN: Point3 = [-frontN[0], -frontN[1], -frontN[2]];
  const frontIdx = pts.map((p, i) => addVert(buf, p, frontN, cols[i][0], cols[i][1], cols[i][2]));
  const backIdx = pts.map((p, i) =>
    addVert(buf, p, backN, cols[i][0] * backShade, cols[i][1] * backShade, cols[i][2] * backShade),
  );
  for (const [i, j, k] of tris) {
    pushTri(buf, frontIdx[i], frontIdx[j], frontIdx[k], frontN);
    pushTri(buf, backIdx[i], backIdx[j], backIdx[k], backN);
  }
}

function toVertexData(buf: MeshBuf): VertexData {
  const data = new VertexData();
  data.positions = buf.positions;
  data.normals = buf.normals;
  data.uvs = buf.uvs;
  data.colors = buf.colors;
  data.indices = buf.indices;
  return data;
}

/** One arched, gently V-folded broad leaf built from 5 vertices per side (4 triangles per side). */
function addBroadLeaf(
  buf: MeshBuf,
  root: Point3,
  yaw: number,
  pitch: number,
  length: number,
  width: number,
  droop: number,
  tint: Point3,
  heightScale: number,
) {
  const dx = Math.cos(yaw),
    dz = Math.sin(yaw);
  const sx = -dz,
    sz = dx;
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  const at = (along: number, across: number, lift: number): Point3 => [
    root[0] + dx * (along * cp - lift * sp) + sx * across,
    Math.max(0.004, root[1] + along * sp + lift * cp),
    root[2] + dz * (along * cp - lift * sp) + sz * across,
  ];
  // Belly sits slightly past 40% with a lifted arch and gently drooping tip so leaves read soft, not spiky.
  const midL = length * 0.44;
  const archLift = length * 0.14;
  const cup = width * 0.22;
  const pts: Point3[] = [
    [root[0], Math.max(0, root[1]), root[2]],
    at(midL, -width * 0.5, archLift + cup),
    at(midL, 0, archLift - cup * 0.12),
    at(midL, width * 0.5, archLift + cup),
    at(length, 0, -length * droop),
  ];
  const upHint = norm3(-dx * sp, cp + 0.4, -dz * sp);
  const shadeAt = (p: Point3, gain: number): Point3 => {
    const h = Math.min(1, Math.max(0, p[1] / heightScale));
    const s = (0.56 + 0.56 * h) * gain;
    return [tint[0] * s, tint[1] * s, tint[2] * s];
  };
  const cols: Point3[] = [
    shadeAt(pts[0], 0.68),
    shadeAt(pts[1], 1.04),
    shadeAt(pts[2], 0.88),
    shadeAt(pts[3], 1.04),
    shadeAt(pts[4], 1.22),
  ];
  addDoubleSurface(
    buf,
    pts,
    [
      [0, 1, 2],
      [0, 2, 3],
      [1, 4, 2],
      [2, 4, 3],
    ],
    upHint,
    cols,
    0.74,
  );
}

/** One slender arching grass/foliage blade (5 vertices per side, 3 triangles per side). */
function addBlade(
  buf: MeshBuf,
  root: Point3,
  yaw: number,
  lean: number,
  length: number,
  baseWidth: number,
  arch: number,
  tint: Point3,
  heightScale: number,
) {
  const dx = Math.cos(yaw),
    dz = Math.sin(yaw);
  const sx = -dz,
    sz = dx;
  const midOut = length * Math.sin(lean) * 0.46;
  const midY = root[1] + length * Math.cos(lean) * 0.58;
  const tipOut = length * Math.sin(lean + arch);
  const tipY = Math.max(0.015, root[1] + length * Math.cos(lean + arch));
  const hw0 = baseWidth * 0.5;
  const hw1 = baseWidth * 0.34;
  const pts: Point3[] = [
    [root[0] - sx * hw0, root[1], root[2] - sz * hw0],
    [root[0] + sx * hw0, root[1], root[2] + sz * hw0],
    [root[0] + dx * midOut - sx * hw1, midY, root[2] + dz * midOut - sz * hw1],
    [root[0] + dx * midOut + sx * hw1, midY, root[2] + dz * midOut + sz * hw1],
    [root[0] + dx * tipOut, tipY, root[2] + dz * tipOut],
  ];
  const upHint = norm3(-dx * 0.35, 0.9, -dz * 0.35);
  const shadeAt = (p: Point3, gain: number): Point3 => {
    const h = Math.min(1, Math.max(0, p[1] / heightScale));
    const s = (0.56 + 0.56 * h) * gain;
    return [tint[0] * s, tint[1] * s, tint[2] * s];
  };
  const cols: Point3[] = [
    shadeAt(pts[0], 0.7),
    shadeAt(pts[1], 0.7),
    shadeAt(pts[2], 1.02),
    shadeAt(pts[3], 1.02),
    shadeAt(pts[4], 1.22),
  ];
  addDoubleSurface(
    buf,
    pts,
    [
      [0, 2, 1],
      [1, 2, 3],
      [2, 4, 3],
    ],
    upHint,
    cols,
    0.78,
  );
}

/** A slender 3-sided curved stem from base to blossom tip, plus a small calyx cup at the top. */
function addStem(
  buf: MeshBuf,
  base: Point3,
  mid: Point3,
  top: Point3,
  baseR: number,
  topR: number,
  calyxR: number,
  heightScale: number,
) {
  const path: readonly [Point3, number][] = [
    [base, baseR],
    [mid, (baseR + topR) * 0.52],
    [top, topR],
  ];
  const rings: number[][] = [];
  const sides = 3;
  for (let r = 0; r < path.length; r++) {
    const [pt, rad] = path[r];
    const prev = path[Math.max(0, r - 1)][0];
    const next = path[Math.min(path.length - 1, r + 1)][0];
    const t = norm3(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
    // Tangent-orthogonal frame for the triangular cross-section.
    const ref: Point3 = Math.abs(t[0]) < 0.8 ? [1, 0, 0] : [0, 0, 1];
    const u = norm3(
      t[1] * ref[2] - t[2] * ref[1],
      t[2] * ref[0] - t[0] * ref[2],
      t[0] * ref[1] - t[1] * ref[0],
    );
    const v: Point3 = [
      t[1] * u[2] - t[2] * u[1],
      t[2] * u[0] - t[0] * u[2],
      t[0] * u[1] - t[1] * u[0],
    ];
    const h = Math.min(1, Math.max(0, pt[1] / heightScale));
    const s = 0.5 + 0.42 * h;
    const ring: number[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      const n = norm3(ca * u[0] + sa * v[0], ca * u[1] + sa * v[1], ca * u[2] + sa * v[2]);
      const p: Point3 = [pt[0] + n[0] * rad, pt[1] + n[1] * rad, pt[2] + n[2] * rad];
      ring.push(addVert(buf, p, n, 0.78 * s, 0.92 * s, 0.7 * s));
    }
    rings.push(ring);
  }
  for (let r = 0; r < rings.length - 1; r++) {
    const a = rings[r],
      b = rings[r + 1];
    for (let i = 0; i < sides; i++) {
      const ni = (i + 1) % sides;
      const n = norm3(
        buf.normals[a[i] * 3] + buf.normals[b[ni] * 3],
        buf.normals[a[i] * 3 + 1] + buf.normals[b[ni] * 3 + 1],
        buf.normals[a[i] * 3 + 2] + buf.normals[b[ni] * 3 + 2],
      );
      pushTri(buf, a[i], a[ni], b[ni], n);
      pushTri(buf, a[i], b[ni], b[i], n);
    }
  }
  // Tiny flared calyx directly under the flower head.
  const tipDir = norm3(top[0] - mid[0], top[1] - mid[1], top[2] - mid[2]);
  const ref: Point3 = Math.abs(tipDir[0]) < 0.8 ? [1, 0, 0] : [0, 0, 1];
  const u = norm3(
    tipDir[1] * ref[2] - tipDir[2] * ref[1],
    tipDir[2] * ref[0] - tipDir[0] * ref[2],
    tipDir[0] * ref[1] - tipDir[1] * ref[0],
  );
  const v: Point3 = [
    tipDir[1] * u[2] - tipDir[2] * u[1],
    tipDir[2] * u[0] - tipDir[0] * u[2],
    tipDir[0] * u[1] - tipDir[1] * u[0],
  ];
  const cupBase: Point3 = [
    top[0] - tipDir[0] * calyxR * 0.7,
    top[1] - tipDir[1] * calyxR * 0.7,
    top[2] - tipDir[2] * calyxR * 0.7,
  ];
  const baseIdx = addVert(buf, cupBase, [-tipDir[0], -tipDir[1], -tipDir[2]], 0.62, 0.76, 0.56);
  const rimIdx: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    const out: Point3 = [ca * u[0] + sa * v[0], ca * u[1] + sa * v[1], ca * u[2] + sa * v[2]];
    const n = norm3(out[0] - tipDir[0] * 0.5, out[1] - tipDir[1] * 0.5, out[2] - tipDir[2] * 0.5);
    rimIdx.push(
      addVert(
        buf,
        [top[0] + out[0] * calyxR, top[1] + out[1] * calyxR, top[2] + out[2] * calyxR],
        n,
        0.74,
        0.88,
        0.64,
      ),
    );
  }
  for (let i = 0; i < 4; i++) {
    const ni = (i + 1) % 4;
    const n = norm3(
      buf.normals[rimIdx[i] * 3] + buf.normals[rimIdx[ni] * 3],
      buf.normals[rimIdx[i] * 3 + 1] + buf.normals[rimIdx[ni] * 3 + 1],
      buf.normals[rimIdx[i] * 3 + 2] + buf.normals[rimIdx[ni] * 3 + 2],
    );
    pushTri(buf, baseIdx, rimIdx[i], rimIdx[ni], n);
  }
}

/** One blossom with 5–6 rounded, cupped petals around a domed golden centre. */
function addBlossom(
  petalBuf: MeshBuf,
  centerBuf: MeshBuf,
  origin: Point3,
  upAxis: Point3,
  radius: number,
  petalCount: number,
  slender: boolean,
  spin: number,
  seed: number,
  bud = false,
) {
  const up = norm3(upAxis[0], upAxis[1], upAxis[2]);
  const ref: Point3 = Math.abs(up[0]) < 0.8 ? [1, 0, 0] : [0, 0, 1];
  const basisX = norm3(
    up[1] * ref[2] - up[2] * ref[1],
    up[2] * ref[0] - up[0] * ref[2],
    up[0] * ref[1] - up[1] * ref[0],
  );
  const basisZ: Point3 = [
    up[1] * basisX[2] - up[2] * basisX[1],
    up[2] * basisX[0] - up[0] * basisX[2],
    up[0] * basisX[1] - up[1] * basisX[0],
  ];
  const bloomShade = 0.92 + 0.16 * scatter(seed, 19);
  const bloomWarm = (scatter(seed, 23) - 0.5) * 0.12;
  const ptColor = (gain: number): Point3 => [
    bloomShade * gain * (1 + bloomWarm),
    bloomShade * gain,
    bloomShade * gain * (1 - bloomWarm * 0.7),
  ];

  const count = bud ? 4 : petalCount;
  for (let i = 0; i < count; i++) {
    const a = spin + (i / count) * Math.PI * 2 + (scatter(seed + i * 7, 3) - 0.5) * 0.18;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    const radial: Point3 = [
      ca * basisX[0] + sa * basisZ[0],
      ca * basisX[1] + sa * basisZ[1],
      ca * basisX[2] + sa * basisZ[2],
    ];
    const tangent: Point3 = [
      -sa * basisX[0] + ca * basisZ[0],
      -sa * basisX[1] + ca * basisZ[1],
      -sa * basisX[2] + ca * basisZ[2],
    ];
    const len = radius * (0.9 + 0.18 * scatter(seed + i * 11, 5));
    const wMid = len * (bud ? 0.34 : slender ? 0.23 : 0.35);
    const wTip = len * (bud ? 0.16 : slender ? 0.13 : 0.21);
    const cupMid = len * (bud ? 0.45 : 0.14 + 0.08 * scatter(seed + i * 13, 7));
    const cupTip = len * (bud ? 0.95 : 0.22 + 0.1 * scatter(seed + i * 17, 9));
    const reachMid = bud ? 0.42 : 0.56;
    const reachTip = bud ? 0.52 : 0.98;
    const at = (r: number, t: number, u: number): Point3 => [
      origin[0] + radial[0] * r + tangent[0] * t + up[0] * u,
      origin[1] + radial[1] * r + tangent[1] * t + up[1] * u,
      origin[2] + radial[2] * r + tangent[2] * t + up[2] * u,
    ];
    const pts: Point3[] = [
      at(len * 0.12, 0, len * 0.02),
      at(len * reachMid, -wMid, cupMid),
      at(len * reachTip, -wTip, cupTip),
      at(len * reachTip, wTip, cupTip),
      at(len * reachMid, wMid, cupMid),
    ];
    const cols: Point3[] = [
      ptColor(0.68),
      ptColor(1.0),
      ptColor(1.13),
      ptColor(1.13),
      ptColor(1.0),
    ];
    // For buds, the outer side faces radially outward; for open petals, the inner face looks up.
    const hint = bud
      ? norm3(radial[0] + up[0] * 0.3, radial[1] + up[1] * 0.3, radial[2] + up[2] * 0.3)
      : norm3(up[0] - radial[0] * 0.2, up[1] - radial[1] * 0.2, up[2] - radial[2] * 0.2);
    addDoubleSurface(
      petalBuf,
      pts,
      [
        [0, 1, 2],
        [0, 2, 3],
        [0, 3, 4],
      ],
      hint,
      cols,
      0.8,
    );
  }

  if (bud) return;
  // Domed golden centre sitting proudly above the petal throats.
  const cRad = radius * (slender ? 0.3 : 0.28);
  const cHigh = radius * 0.21;
  const sides = 6;
  const apex: Point3 = [
    origin[0] + up[0] * (cHigh + radius * 0.03),
    origin[1] + up[1] * (cHigh + radius * 0.03),
    origin[2] + up[2] * (cHigh + radius * 0.03),
  ];
  const base: Point3 = [
    origin[0] + up[0] * (radius * 0.02),
    origin[1] + up[1] * (radius * 0.02),
    origin[2] + up[2] * (radius * 0.02),
  ];
  const apexIdx = addVert(centerBuf, apex, up, 1.15, 1.08, 0.85);
  const baseIdx = addVert(centerBuf, base, [-up[0], -up[1], -up[2]], 0.72, 0.58, 0.38);
  const rimIdx: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = spin + (i / sides) * Math.PI * 2;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    const radial: Point3 = [
      ca * basisX[0] + sa * basisZ[0],
      ca * basisX[1] + sa * basisZ[1],
      ca * basisX[2] + sa * basisZ[2],
    ];
    const p: Point3 = [
      origin[0] + radial[0] * cRad + up[0] * (radius * 0.055),
      origin[1] + radial[1] * cRad + up[1] * (radius * 0.055),
      origin[2] + radial[2] * cRad + up[2] * (radius * 0.055),
    ];
    const n = norm3(
      radial[0] * 0.6 + up[0] * 0.8,
      radial[1] * 0.6 + up[1] * 0.8,
      radial[2] * 0.6 + up[2] * 0.8,
    );
    rimIdx.push(addVert(centerBuf, p, n, 0.86, 0.7, 0.44));
  }
  for (let i = 0; i < sides; i++) {
    const ni = (i + 1) % sides;
    const topN = norm3(
      centerBuf.normals[rimIdx[i] * 3] + centerBuf.normals[rimIdx[ni] * 3] + up[0],
      centerBuf.normals[rimIdx[i] * 3 + 1] + centerBuf.normals[rimIdx[ni] * 3 + 1] + up[1],
      centerBuf.normals[rimIdx[i] * 3 + 2] + centerBuf.normals[rimIdx[ni] * 3 + 2] + up[2],
    );
    pushTri(centerBuf, apexIdx, rimIdx[i], rimIdx[ni], topN);
    pushTri(centerBuf, baseIdx, rimIdx[ni], rimIdx[i], [-up[0], -up[1], -up[2]]);
  }
}

export interface FlowerBedMeshes {
  foliage: VertexData;
  petals: VertexData;
  accent: VertexData;
  centers: VertexData;
}

/**
 * Loose irregular clusters of broad leaves, arching blades and petalled blossoms on slender stems.
 * Stays inside [-w/2, w/2] × [0, h] × [-d/2, d/2] without stretching petal proportions.
 */
export function flowerBedData(w: number, d: number, h: number): FlowerBedMeshes {
  const foliage = createBuf();
  const petals = createBuf();
  const accent = createBuf();
  const centers = createBuf();

  const area = w * d;
  const plantScale = Math.min(1.85, Math.max(0.7, Math.pow(area / 2.64, 0.28)));
  const clumpCount = Math.round(Math.min(30, Math.max(12, 10 + Math.sqrt(area) * 6.8)));
  const halfW = w / 2;
  const halfD = d / 2;

  // Four organic focal drifts so plants cluster richly with irregular coves and no bare shadow patch.
  const foci: [number, number][] = [
    [-halfW * 0.34, -halfD * 0.1],
    [halfW * 0.3, halfD * 0.14],
    [halfW * 0.04, -halfD * 0.24],
    [-halfW * 0.06, halfD * 0.22],
  ];

  // Irregular organic boundary radius so the silhouette never looks oval or rectilinear.
  const edgeReach = (angle: number) =>
    0.84 +
    0.11 * Math.sin(angle * 2 + 0.65) +
    0.09 * Math.cos(angle * 3 - 1.1) +
    0.05 * Math.sin(angle * 5 + 0.3);

  const maxLeafReach = Math.min(halfW * 0.42, halfD * 0.44, 0.3 * plantScale);
  const padX = Math.min(halfW * 0.23, maxLeafReach * 0.8);
  const padZ = Math.min(halfD * 0.23, maxLeafReach * 0.8);

  interface PlantClump {
    x: number;
    z: number;
    tall: number;
    radius: number;
    style: 'broad' | 'grass' | 'mixed';
    flowers: number;
    tint: Point3;
  }

  // Sunlit tree-matched palette: deep emerald base clumps + warm olive/meadow blades.
  const tints: Point3[] = [
    [0.92, 1.04, 0.86], // lush deep garden green
    [1.14, 1.08, 0.72], // warm sunlit meadow olive
    [1.02, 1.07, 0.82], // fresh mid green
  ];

  const clumps: PlantClump[] = [];
  // Four irregular edge lobes so the bed spans its box naturally without forming an ellipse.
  const anchors: [number, number][] = [
    [0.14, 0.94],
    [Math.PI + 0.24, 0.95],
    [Math.PI * 0.5 - 0.2, 0.93],
    [Math.PI * 1.5 + 0.18, 0.94],
  ];

  for (let n = 0; n < clumpCount; n++) {
    let x: number;
    let z: number;
    let out: number;
    if (n < anchors.length) {
      const [angle, reach] = anchors[n];
      x = Math.cos(angle) * reach * (halfW - padX);
      z = Math.sin(angle) * reach * (halfD - padZ);
      out = 0.82;
    } else {
      const focus = foci[n % foci.length];
      const angle = n * 2.39996 + scatter(n, 2) * 0.75;
      const spread = 0.16 + 0.84 * Math.sqrt(scatter(n, 3));
      const rawX = focus[0] + Math.cos(angle) * spread * (halfW - padX) * 0.82;
      const rawZ = focus[1] + Math.sin(angle) * spread * (halfD - padZ) * 0.82;
      const polar = Math.atan2(rawZ / Math.max(0.01, halfD), rawX / Math.max(0.01, halfW));
      const limit = edgeReach(polar);
      const nx = rawX / Math.max(0.01, halfW - padX);
      const nz = rawZ / Math.max(0.01, halfD - padZ);
      const dist = Math.hypot(nx, nz);
      const scale = dist > limit ? limit / dist : 1;
      x = nx * scale * (halfW - padX);
      z = nz * scale * (halfD - padZ);
      out = Math.min(1, dist * scale);
    }

    const rScale = 0.82 + 0.4 * scatter(n, 5);
    const radius = Math.min(maxLeafReach * rScale, halfW - Math.abs(x), halfD - Math.abs(z));
    const centerBias = 1 - 0.3 * out;
    const tall = n === anchors.length ? h * 0.97 : h * centerBias * (0.64 + 0.36 * scatter(n, 6));
    const roll = scatter(n, 8);
    const style: PlantClump['style'] = roll < 0.38 ? 'broad' : roll < 0.64 ? 'grass' : 'mixed';
    // Restrained flowering across the drifts: greenery dominates while blooms gather in 3–4 loose sprays.
    const bloomsHere =
      n === anchors.length ||
      n === anchors.length + 1 ||
      (n >= anchors.length &&
        scatter(n, 11) > 0.46 &&
        (style !== 'grass' || scatter(n, 12) > 0.62));
    const flowers = !bloomsHere
      ? 0
      : n === anchors.length
        ? 3
        : 1 + Math.floor(scatter(n, 13) * 2.1);

    clumps.push({
      x,
      z,
      tall,
      radius: Math.max(0.11, radius),
      style,
      flowers,
      tint: tints[n % tints.length],
    });
  }

  const blossomBaseR = Math.min(0.079 * plantScale, Math.min(w, d) * 0.115, h * 0.19);

  clumps.forEach((clump, ci) => {
    const { x, z, tall, radius, style, flowers, tint } = clump;
    // Layered broad-leaf rosette rooted at ground level: low arching outer leaves + taller upright inner leaves.
    const broadCount = style === 'broad' ? 9 : style === 'mixed' ? 7 : flowers > 0 ? 5 : 4;
    for (let i = 0; i < broadCount; i++) {
      const a = (i / broadCount) * Math.PI * 2 + (scatter(ci * 17 + i, 1) - 0.5) * 0.9;
      const tier = i % 3;
      const offset =
        radius *
        (tier === 2 ? 0.04 + 0.1 * scatter(ci * 17 + i, 2) : 0.08 + 0.22 * scatter(ci * 17 + i, 2));
      const rx = x + Math.cos(a) * offset;
      const rz = z + Math.sin(a) * offset;
      const len = Math.min(
        radius *
          (tier === 0 ? 1.12 : tier === 1 ? 0.95 : 1.02) *
          (0.84 + 0.28 * scatter(ci * 17 + i, 3)),
        tall * (tier === 2 ? 0.84 : 0.72),
      );
      const pitch =
        tier === 0
          ? 0.26 + 0.22 * scatter(ci * 17 + i, 4)
          : tier === 1
            ? 0.56 + 0.26 * scatter(ci * 17 + i, 4)
            : 0.84 + 0.24 * scatter(ci * 17 + i, 4);
      const droop = tier === 0 ? 0.3 : tier === 1 ? 0.22 : 0.16;
      addBroadLeaf(
        foliage,
        [rx, 0.004, rz],
        a,
        pitch,
        len,
        len *
          (tier === 2
            ? 0.36 + 0.12 * scatter(ci * 17 + i, 5)
            : 0.48 + 0.16 * scatter(ci * 17 + i, 5)),
        droop,
        tint,
        h,
      );
    }

    // Slender arching blades add vertical grace and airy meadow texture among the stems.
    const bladeCount = style === 'grass' ? 9 : style === 'mixed' ? 6 : 4;
    const bladeTint: Point3 = [tint[0] * 1.1, tint[1] * 1.05, tint[2] * 0.82];
    for (let i = 0; i < bladeCount; i++) {
      const a = (i / bladeCount) * Math.PI * 2 + scatter(ci * 29 + i, 7) * 0.9;
      const offset = radius * 0.28 * scatter(ci * 29 + i, 8);
      const rx = x + Math.cos(a) * offset;
      const rz = z + Math.sin(a) * offset;
      const len = Math.min(tall * (0.64 + 0.34 * scatter(ci * 29 + i, 9)), radius * 1.9);
      const lean = 0.2 + 0.34 * scatter(ci * 29 + i, 10);
      const arch = 0.36 + 0.38 * scatter(ci * 29 + i, 11);
      addBlade(
        foliage,
        [rx, 0, rz],
        a,
        lean,
        len,
        Math.min(0.032 * plantScale, len * 0.13),
        arch,
        bladeTint,
        h,
      );
    }

    // Loose spray of petalled blossoms on gently curving stems.
    for (let fi = 0; fi < flowers; fi++) {
      const seed = ci * 43 + fi * 13 + 7;
      const angle = (fi / Math.max(1, flowers)) * Math.PI * 2 + scatter(seed, 1) * 1.8;
      const rootR = radius * (0.06 + 0.22 * scatter(seed, 2));
      const bx = x + Math.cos(angle) * rootR;
      const bz = z + Math.sin(angle) * rootR;
      const isAccent = (ci + fi * 2) % 3 === 1 && !(ci === anchors.length && fi === 0);
      const isBud = fi === flowers - 1 && flowers >= 3 && scatter(seed, 14) > 0.4;
      const bRad =
        blossomBaseR * (isBud ? 0.54 : isAccent ? 0.84 : 1.0) * (0.86 + 0.3 * scatter(seed, 3));
      const stemH =
        ci === anchors.length && fi === 0
          ? Math.max(0.12, h - bRad * 0.45)
          : tall * (isBud ? 0.72 : 0.68 + 0.32 * scatter(seed, 4));
      const sway = Math.min(radius * (0.3 + 0.32 * scatter(seed, 5)), stemH * 0.35);
      const tx = Math.max(
        -halfW + bRad * 1.05,
        Math.min(halfW - bRad * 1.05, bx + Math.cos(angle) * sway),
      );
      const tz = Math.max(
        -halfD + bRad * 1.05,
        Math.min(halfD - bRad * 1.05, bz + Math.sin(angle) * sway),
      );
      const ty = Math.min(h - bRad * 0.38, Math.max(0.08, stemH));
      const mx = (bx + tx) * 0.5 + Math.cos(angle) * sway * 0.16;
      const mz = (bz + tz) * 0.5 + Math.sin(angle) * sway * 0.16;
      const my = ty * 0.55;

      const stemBaseR = Math.min(0.008 * plantScale, bRad * 0.13);
      addStem(
        foliage,
        [bx, 0, bz],
        [mx, my, mz],
        [tx, ty, tz],
        stemBaseR,
        stemBaseR * 0.58,
        bRad * 0.3,
        h,
      );

      // Two small cauline leaves along each open stem.
      const stemLeaves = isBud ? 1 : 2;
      for (let li = 0; li < stemLeaves; li++) {
        const tLeaf = 0.34 + li * 0.25;
        const lx = bx + (tx - bx) * tLeaf;
        const ly = ty * tLeaf;
        const lz = bz + (tz - bz) * tLeaf;
        const la = angle + (li ? 2.1 : -1.2) + scatter(seed + li, 6) * 0.5;
        const lLen = bRad * (1.05 + 0.45 * scatter(seed + li, 7));
        addBroadLeaf(foliage, [lx, ly, lz], la, 0.36, lLen, lLen * 0.48, 0.2, tint, h);
      }

      // Tilt blossoms slightly outward so petals & centres read from both overview and eye level.
      const tilt = isBud ? 0.18 : 0.24 + 0.36 * scatter(seed, 8);
      const outDir = Math.atan2(tz - z, tx - x);
      const upAxis: Point3 = [
        Math.cos(outDir) * Math.sin(tilt),
        Math.cos(tilt),
        Math.sin(outDir) * Math.sin(tilt),
      ];
      addBlossom(
        isAccent && !isBud ? accent : petals,
        centers,
        [tx, ty, tz],
        upAxis,
        bRad,
        isAccent ? 6 : 5,
        isAccent,
        scatter(seed, 9) * Math.PI * 2,
        seed,
        isBud,
      );
    }
  });

  // Safety clamp only if a stray leaf tip crept past the piece box (never distorts petals).
  for (const buf of [foliage, petals, accent, centers]) {
    const p = buf.positions;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i] < -halfW) p[i] = -halfW;
      else if (p[i] > halfW) p[i] = halfW;
      if (p[i + 1] < 0) p[i + 1] = 0;
      else if (p[i + 1] > h) p[i + 1] = h;
      if (p[i + 2] < -halfD) p[i + 2] = -halfD;
      else if (p[i + 2] > halfD) p[i + 2] = halfD;
    }
  }

  return {
    foliage: toVertexData(foliage),
    petals: toVertexData(petals),
    accent: toVertexData(accent),
    centers: toVertexData(centers),
  };
}
