import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder } from '../geometryContext';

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
    // Duvet wraps the mattress down to the top edge of the box spring.
    box(w, mattressHeight, bodyD, 0, mattressBottom + mattressHeight / 2, bodyZ, beddingMat);
    const headroom = Math.max(0, h - mattressTop);
    const quiltH = Math.min(0.025, headroom);
    if (quiltH >= 0.008) {
      box(
        w * 0.96,
        quiltH,
        bodyD * 0.78,
        0,
        mattressTop + quiltH / 2,
        bodyZ + bodyD * 0.09,
        beddingMat,
      );
    }
    const pillowH = Math.min(0.12, headroom);
    if (pillowH >= 0.03) {
      const pillowD = Math.min(0.42, bodyD * 0.21);
      const pillowZ = bodyZ - bodyD / 2 + pillowD / 2 + 0.06;
      if (w >= 1.1) {
        for (const side of [-1, 1])
          box(
            w * 0.42,
            pillowH,
            pillowD,
            side * w * 0.24,
            mattressTop + pillowH / 2,
            pillowZ,
            beddingMat,
          );
      } else {
        box(w * 0.72, pillowH, pillowD, 0, mattressTop + pillowH / 2, pillowZ, beddingMat);
      }
    }
  } else {
    box(w, mattressHeight, bodyD, 0, mattressBottom + mattressHeight / 2, bodyZ, roles.pale);
  }
};
