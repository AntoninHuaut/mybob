import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { PieceContext, PieceBuilder } from '../geometryContext';

/**
 * Builds a plump, draped duvet over the lower portion of the mattress:
 * - starts behind a thick, rounded top fold (just in front of the pillows),
 * - puffs up with noticeable volume and soft organic folds across the top,
 * - drapes down the left, right and foot sides of the mattress to a wavy hem.
 */
function buildDuvetMesh(
  c: PieceContext,
  width: number,
  duvetStartZ: number,
  duvetEndZ: number,
  hemY: number,
  mattressTop: number,
  maxTopY: number,
  mat: PBRMaterial,
): Mesh {
  const nx = 22;
  const nz = 22;
  const hw = width / 2;
  const duvetD = duvetEndZ - duvetStartZ;
  const centerZ = (duvetStartZ + duvetEndZ) / 2;
  const hd = duvetD / 2;
  const loft = Math.max(0.06, Math.min(0.13, maxTopY - mattressTop));

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Top surface height: u in [-1, 1] (left..right), v in [-1, 1] (top fold..foot)
  const topYAt = (u: number, v: number) => {
    const edgeX = Math.max(0, 1 - Math.pow(Math.abs(u), 4));
    const edgeFoot = Math.max(0, 1 - Math.pow(Math.max(0, v), 4));
    // Thick rounded roll along the top fold (v = -1)
    const edgeHead = Math.max(0, 1 - Math.pow(Math.max(0, -v), 3));
    const dome = Math.pow(edgeX * edgeFoot * edgeHead, 0.42);
    // Pronounced soft pillowy folds so lighting clearly sculpts the duvet's volume.
    const folds =
      (0.022 * Math.sin(u * Math.PI * 2.3 + 0.6) * Math.cos(v * Math.PI * 1.8) +
        0.015 * Math.sin((u * 1.4 - v * 2.5) * Math.PI) +
        0.01 * Math.cos(u * Math.PI * 3.8 + v * 1.5)) *
      dome;
    // Slight ridge near the top fold (v around -0.75) like a turned-back duvet cuff.
    const cuff = Math.exp(-Math.pow((v + 0.78) / 0.22, 2)) * 0.025 * edgeX;
    const y = mattressTop + 0.015 + loft * dome + cuff + folds;
    return Math.min(maxTopY, Math.max(hemY + 0.03, y));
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
      uvs.push(tx * width, tz * duvetD);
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

  // Perimeter drape: foot (+Z), right (+X), top fold (-Z), left (-X).
  // The foot and sides drape all the way down to `hemY` (top of the box spring);
  // the top fold (-Z) tucks neatly onto the mattress top (`mattressTop - 0.01`).
  const rim: { x: number; y: number; z: number; nx: number; nz: number; bottom: number }[] = [];
  for (let ix = 0; ix <= nx; ix++) {
    const u = (ix / nx) * 2 - 1;
    rim.push({ x: u * hw, y: topYAt(u, 1), z: duvetEndZ, nx: 0, nz: 1, bottom: hemY });
  }
  for (let iz = nz - 1; iz >= 0; iz--) {
    const v = (iz / nz) * 2 - 1;
    // Near the top fold (v -> -1), the side drape rises gently to meet the mattress top.
    const sideBottom = v < -0.75 ? hemY + (mattressTop - hemY) * ((-0.75 - v) / 0.25) : hemY;
    rim.push({ x: hw, y: topYAt(1, v), z: centerZ + v * hd, nx: 1, nz: 0, bottom: sideBottom });
  }
  for (let ix = nx - 1; ix >= 0; ix--) {
    const u = (ix / nx) * 2 - 1;
    rim.push({
      x: u * hw,
      y: topYAt(u, -1),
      z: duvetStartZ,
      nx: 0,
      nz: -1,
      bottom: mattressTop - 0.01,
    });
  }
  for (let iz = 1; iz <= nz; iz++) {
    const v = (iz / nz) * 2 - 1;
    const sideBottom = v < -0.75 ? hemY + (mattressTop - hemY) * ((-0.75 - v) / 0.25) : hemY;
    rim.push({ x: -hw, y: topYAt(-1, v), z: centerZ + v * hd, nx: -1, nz: 0, bottom: sideBottom });
  }

  const skirtRings = 5;
  const skirtStart = positions.length / 3;
  const nRim = rim.length;
  for (let r = 0; r <= skirtRings; r++) {
    const t = r / skirtRings;
    const belly = Math.sin(t * Math.PI) * 0.025;
    for (let i = 0; i < nRim; i++) {
      const p = rim[i];
      const hemWave = t === 1 && p.nz >= 0 ? Math.sin(i * 0.75) * 0.012 + 0.008 : 0;
      const y = p.y * (1 - t) + (p.bottom + hemWave) * t;
      // Softly round the top fold (-Z) and billow the side/foot drapes slightly.
      const bulge =
        p.nz < 0 ? Math.sin(t * Math.PI) * 0.018 : belly * (0.7 + 0.3 * Math.sin(i * 0.6));
      positions.push(p.x + p.nx * bulge, y, p.z + p.nz * bulge);
      uvs.push(i * 0.1, t * (p.y - p.bottom));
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
    // Keep the pale mattress visible underneath (especially at the head behind the duvet fold)
    // while inset slightly so the draped duvet stays within the bed's footprint.
    const inset = 0.04;
    const matW = Math.max(0.1, w - inset * 2);
    const matD = Math.max(0.1, bodyD - inset);
    box(
      matW,
      mattressHeight,
      matD,
      0,
      mattressBottom + mattressHeight / 2,
      bodyZ - inset / 2,
      roles.pale,
    );

    const beddingMat = material('bed-bedding', Color3.FromHexString(beddingColor));
    beddingMat.roughness = 0.94;
    beddingMat.metallic = 0;

    const headroom = Math.max(0, h - mattressTop);
    const pillowD = Math.min(0.45, bodyD * 0.23);
    const headEdgeZ = bodyZ - bodyD / 2;
    // Duvet starts just in front of the pillows with a thick rounded fold, draping down to the box spring.
    const duvetStartZ = headEdgeZ + pillowD + 0.04;
    const duvetEndZ = bodyZ + bodyD / 2 - 0.02;
    buildDuvetMesh(c, w - 0.03, duvetStartZ, duvetEndZ, mattressBottom, mattressTop, h, beddingMat);

    const pillowH = Math.min(0.16, headroom);
    if (pillowH >= 0.03) {
      const pillowZ = headEdgeZ + pillowD / 2 + 0.04;
      if (w >= 1.1) {
        for (const [idx, side] of ([-1, 1] as const).entries())
          buildPillowMesh(
            c,
            `furniture:${item.id}:pillow:${idx}`,
            w * 0.42,
            pillowH,
            pillowD,
            side * w * 0.24,
            mattressTop,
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
          mattressTop,
          pillowZ,
          beddingMat,
        );
      }
    }
  } else {
    box(w, mattressHeight, bodyD, 0, mattressBottom + mattressHeight / 2, bodyZ, roles.pale);
  }
};
