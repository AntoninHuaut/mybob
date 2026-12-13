import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { PieceContext, PieceBuilder } from '../geometryContext';

/**
 * Builds a closed, smooth-shaded draped duvet mesh over the mattress with
 * rounded edges, puffed loft and gentle fabric ripples.
 */
function buildDuvetMesh(
  c: PieceContext,
  width: number,
  depth: number,
  bottomY: number,
  mattressTop: number,
  maxTopY: number,
  centerZ: number,
  mat: PBRMaterial,
): Mesh {
  const nx = 18;
  const nz = 22;
  const hw = width / 2;
  const hd = depth / 2;
  const loft = Math.max(0.04, Math.min(0.11, maxTopY - mattressTop));

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Top grid: (nx + 1) * (nz + 1) vertices
  const topYAt = (u: number, v: number) => {
    // u, v in [-1, 1]; v = -1 is head (-Z), v = +1 is foot (+Z)
    const edgeX = Math.max(0, 1 - Math.pow(Math.abs(u), 4));
    const edgeZ = Math.max(0, 1 - Math.pow(Math.abs(v), 4));
    const dome = Math.pow(edgeX * edgeZ, 0.45);
    // Gentle fold-back depression near the head so pillows sit cleanly.
    const headTaper = v < -0.55 ? 0.65 + 0.35 * ((v + 1) / 0.45) : 1;
    const ripple =
      (0.014 * Math.sin(u * Math.PI * 2.4 + 0.5) * Math.cos(v * Math.PI * 2.1) +
        0.009 * Math.sin((u * 1.6 - v * 2.7) * Math.PI)) *
      dome;
    const y = mattressTop - 0.025 + (loft * dome * headTaper + ripple);
    return Math.min(maxTopY, Math.max(bottomY + 0.02, y));
  };

  for (let iz = 0; iz <= nz; iz++) {
    const tz = iz / nz;
    const v = tz * 2 - 1;
    const z = centerZ + v * hd;
    for (let ix = 0; ix <= nx; ix++) {
      const tx = ix / nx;
      const u = tx * 2 - 1;
      const x = u * hw;
      positions.push(x, topYAt(u, v), z);
      uvs.push(tx * width, tz * depth);
    }
  }

  const row = nx + 1;
  // Wind triangles so normals point +Y in Babylon's right-handed scene.
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = iz * row + ix;
      const b = a + 1;
      const d = (iz + 1) * row + ix;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }

  // Perimeter skirt from top rim down to bottomY (with a soft rounded belly).
  const rim: { x: number; y: number; z: number; nx: number; nz: number }[] = [];
  // Foot (+Z), left to right
  for (let ix = 0; ix <= nx; ix++) {
    const u = (ix / nx) * 2 - 1;
    rim.push({ x: u * hw, y: topYAt(u, 1), z: centerZ + hd, nx: 0, nz: 1 });
  }
  // Right (+X), foot to head
  for (let iz = nz - 1; iz >= 0; iz--) {
    const v = (iz / nz) * 2 - 1;
    rim.push({ x: hw, y: topYAt(1, v), z: centerZ + v * hd, nx: 1, nz: 0 });
  }
  // Head (-Z), right to left
  for (let ix = nx - 1; ix >= 0; ix--) {
    const u = (ix / nx) * 2 - 1;
    rim.push({ x: u * hw, y: topYAt(u, -1), z: centerZ - hd, nx: 0, nz: -1 });
  }
  // Left (-X), head to foot
  for (let iz = 1; iz <= nz; iz++) {
    const v = (iz / nz) * 2 - 1;
    rim.push({ x: -hw, y: topYAt(-1, v), z: centerZ + v * hd, nx: -1, nz: 0 });
  }

  const skirtRings = 4;
  const skirtStart = positions.length / 3;
  const nRim = rim.length;
  for (let r = 0; r <= skirtRings; r++) {
    const t = r / skirtRings; // 0 at top rim, 1 at bottom hem
    const belly = Math.sin(t * Math.PI) * 0.02;
    for (let i = 0; i < nRim; i++) {
      const p = rim[i];
      const hemWave = t === 1 ? Math.sin(i * 0.85) * 0.008 : 0;
      const y = p.y * (1 - t) + (bottomY + Math.max(0, hemWave)) * t;
      // Keep the head face flush against the wall (-Z), puff the other 3 sides slightly outward.
      const bulge = p.nz < 0 ? 0 : belly;
      positions.push(p.x + p.nx * bulge, y, p.z + p.nz * bulge);
      uvs.push(i * 0.1, t * (mattressTop - bottomY));
    }
  }
  for (let r = 0; r < skirtRings; r++) {
    for (let i = 0; i < nRim - 1; i++) {
      const a = skirtStart + r * nRim + i;
      const b = a + 1;
      const d = skirtStart + (r + 1) * nRim + i;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = uvs;

  const mesh = new Mesh(`furniture:${c.item.id}:duvet`, c.scene);
  data.applyToMesh(mesh);
  mesh.parent = c.root;
  mesh.material = mat;
  mesh.checkCollisions = true;
  mesh.receiveShadows = true;
  mesh.metadata = { kind: 'furniture', id: c.item.id };
  return mesh;
}

/** Builds a smooth puffed pillow cushion centred at (cx, baseY, cz). */
function buildPillowMesh(
  c: PieceContext,
  name: string,
  width: number,
  height: number,
  depth: number,
  cx: number,
  baseY: number,
  cz: number,
  mat: PBRMaterial,
): Mesh {
  const nx = 10;
  const nz = 8;
  const hw = width / 2;
  const hd = depth / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const puff = (u: number, v: number) => {
    const r = Math.max(0, (1 - u * u) * (1 - v * v));
    return Math.pow(r, 0.55);
  };

  // Top surface
  for (let iz = 0; iz <= nz; iz++) {
    const tz = iz / nz;
    const v = tz * 2 - 1;
    for (let ix = 0; ix <= nx; ix++) {
      const tx = ix / nx;
      const u = tx * 2 - 1;
      const y = baseY + height * 0.15 + height * 0.85 * puff(u, v);
      positions.push(cx + u * hw, y, cz + v * hd);
      uvs.push(tx * width, tz * depth);
    }
  }
  const row = nx + 1;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = iz * row + ix;
      const b = a + 1;
      const d = (iz + 1) * row + ix;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }

  // Bottom surface
  const botStart = positions.length / 3;
  for (let iz = 0; iz <= nz; iz++) {
    const tz = iz / nz;
    const v = tz * 2 - 1;
    for (let ix = 0; ix <= nx; ix++) {
      const tx = ix / nx;
      const u = tx * 2 - 1;
      const y = baseY + height * 0.15 * (1 - puff(u, v));
      positions.push(cx + u * hw, y, cz + v * hd);
      uvs.push(tx * width, tz * depth);
    }
  }
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = botStart + iz * row + ix;
      const b = a + 1;
      const d = botStart + (iz + 1) * row + ix;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = uvs;

  const mesh = new Mesh(name, c.scene);
  data.applyToMesh(mesh);
  mesh.parent = c.root;
  mesh.material = mat;
  mesh.checkCollisions = true;
  mesh.receiveShadows = true;
  mesh.metadata = { kind: 'furniture', id: c.item.id };
  return mesh;
}

export const bed: PieceBuilder = (c) => {
  const { item, w, d, h, roles, box, cylinder, material } = c;
  const params = item.kind === 'bed' ? item.params : undefined;

  // Legacy rendering when no parametric skin is set.
  if (!params) {
    const legT = Math.min(w, d) * 0.08;
    for (const sx of [-1, 1])
      for (const z of [-d * 0.45 + legT, d / 2 - legT])
        box(legT, h * 0.12, legT, sx * (w / 2 - legT), h * 0.06, z, roles.wood);
    box(w, h, d * 0.05, 0, h / 2, -d * 0.475);
    box(w, h * 0.28, d * 0.95, 0, h * 0.26, d * 0.025);
    box(w * 0.96, h * 0.27, d * 0.93, 0, h * 0.535, d * 0.025, roles.pale);
    box(w * 0.94, h * 0.035, d * 0.58, 0, h * 0.6875, d * 0.17, roles.soft);
    for (const side of [-1, 1])
      box(w * 0.38, h * 0.12, d * 0.17, side * w * 0.23, h * 0.73, -d * 0.3, roles.pale);
    return;
  }

  const { headboard, legShape, legHeight, legColor, baseHeight, mattressHeight, beddingColor } =
    params;

  const headD = headboard ? Math.min(0.08, d * 0.05) : 0;
  if (headboard) box(w, h, headD, 0, h / 2, -d / 2 + headD / 2);

  const bodyD = d - headD;
  const bodyZ = headD / 2;

  if (legHeight > 0) {
    const legMat = material('bed-legs', Color3.FromHexString(legColor));
    const legSize = Math.min(0.06, Math.min(w, bodyD) * 0.05);
    const insetX = Math.min(0.1, w * 0.07);
    const insetZ = Math.min(0.1, bodyD * 0.06);
    // Double beds get paired central support legs matching twin box springs.
    const legXs =
      w >= 1.35
        ? [-w / 2 + insetX, -0.07, 0.07, w / 2 - insetX]
        : [-w / 2 + insetX, w / 2 - insetX];
    const legZs = [bodyZ - bodyD / 2 + insetZ, bodyZ + bodyD / 2 - insetZ];
    for (const x of legXs) {
      for (const z of legZs) {
        if (legShape === 'round') cylinder(legSize, legHeight, x, legHeight / 2, z, legMat);
        else box(legSize, legHeight, legSize, x, legHeight / 2, z, legMat);
      }
    }
  }

  const baseY = legHeight + baseHeight / 2;
  if (w >= 1.35 && !headboard) {
    const halfW = w / 2 - 0.002;
    box(halfW, baseHeight, bodyD, -w / 4, baseY, bodyZ);
    box(halfW, baseHeight, bodyD, w / 4, baseY, bodyZ);
  } else {
    box(w, baseHeight, bodyD, 0, baseY, bodyZ);
  }

  const mattressBottom = legHeight + baseHeight;
  const mattressTop = mattressBottom + mattressHeight;

  if (beddingColor) {
    const beddingMat = material('bed-bedding', Color3.FromHexString(beddingColor));
    beddingMat.roughness = 0.94;
    beddingMat.metallic = 0;
    const headroom = Math.max(0, h - mattressTop);
    // Puffed duvet with rounded edges and gentle waves over the mattress.
    buildDuvetMesh(c, w, bodyD, mattressBottom, mattressTop, h, bodyZ, beddingMat);
    const pillowH = Math.min(0.14, headroom);
    if (pillowH >= 0.03) {
      const pillowD = Math.min(0.45, bodyD * 0.23);
      const pillowZ = bodyZ - bodyD / 2 + pillowD / 2 + 0.08;
      const pillowBaseY = Math.min(mattressTop + 0.02, h - pillowH);
      if (w >= 1.1) {
        for (const [idx, side] of ([-1, 1] as const).entries())
          buildPillowMesh(
            c,
            `furniture:${item.id}:pillow:${idx}`,
            w * 0.43,
            pillowH,
            pillowD,
            side * w * 0.24,
            pillowBaseY,
            pillowZ,
            beddingMat,
          );
      } else {
        buildPillowMesh(
          c,
          `furniture:${item.id}:pillow:0`,
          w * 0.72,
          pillowH,
          pillowD,
          0,
          pillowBaseY,
          pillowZ,
          beddingMat,
        );
      }
    }
  } else {
    box(w, mattressHeight, bodyD, 0, mattressBottom + mattressHeight / 2, bodyZ, roles.pale);
  }
};
