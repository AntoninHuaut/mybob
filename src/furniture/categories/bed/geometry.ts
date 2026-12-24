import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PieceBuilder } from '../geometryContext';
import { cushionData, duvetData } from '../packedMesh';
import { softBoxData } from '../shapes';
import { DUVET, PILLOW } from './beddingMeshes';
import { defaultBedParams } from './model';

/** How far inside the bed's edges the mattress stays, to leave the duvet room to fall. */
const DUVET_MARGIN = 0.065;

export const bed: PieceBuilder = (c) => {
  const { item, w, d, h, roles, box, shape, cylinder, material } = c;
  const params = item.kind === 'bed' ? item.params : undefined;
  const { headboard, legShape, legHeight, legColor, baseHeight, mattressHeight, beddingColor } =
    params ?? defaultBedParams(h);

  const headD = headboard ? Math.min(0.08, d * 0.05) : 0;
  if (headboard) box(w, h, headD, 0, h / 2, -d / 2 + headD / 2);

  const bodyD = d - headD;
  const bodyZ = headD / 2;

  if (legHeight > 0) {
    const legMat = params ? material('bed-legs', Color3.FromHexString(legColor)) : roles.wood;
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

  const mattress = (margin: number, from: number, to: number, top = mattressTop) => {
    const height = top - mattressBottom;
    const soft = { radius: Math.min(0.04, height / 4), crown: 0, steps: 2 };
    const data = softBoxData(w - margin * 2, height, to - from, soft);
    shape(data, roles.pale, 0, mattressBottom + height / 2, (from + to) / 2);
  };
  const [head, foot] = [bodyZ - bodyD / 2, bodyZ + bodyD / 2];
  // A bed never set up is shown made, in its own colour.
  if (params && !beddingColor) {
    mattress(0, head, foot);
    return;
  }

  const bedding = beddingColor
    ? material('bed-bedding', Color3.FromHexString(beddingColor))
    : roles.soft;
  if (beddingColor) {
    bedding.roughness = 0.94;
    bedding.metallic = 0;
  }
  const headroom = h - mattressTop;
  const loft = Math.max(0.02, Math.min(0.1, headroom));
  // Without room above the mattress, the duvet sinks into it rather than rise over the bed's height.
  const bedTop = Math.min(mattressTop, h - loft);
  const margin = Math.min(DUVET_MARGIN, w / 6, bodyD / 6);
  const pillowDepth = Math.min(0.48, bodyD * 0.24);
  const duvetHead = head + pillowDepth * 0.92;
  // Two blocks end to end: the bare head at its full width, the rest drawn in under the duvet.
  const covered = duvetHead + Math.min(0.05, bodyD * 0.05);
  mattress(margin * 0.6, head, covered, bedTop);
  mattress(margin, covered, foot - margin, bedTop);
  const gap = Math.min(0.005, margin / 4);
  const duvet = duvetData(DUVET, {
    width: w - 2 * gap,
    length: foot - gap - duvetHead,
    drop: bedTop - mattressBottom,
    loft,
    margin: margin - gap,
  });
  shape(duvet, bedding, 0, bedTop, duvetHead);

  const pillowHeight = Math.min(0.17, headroom);
  if (pillowHeight < 0.03) return;
  const pair = w >= 1.1;
  const pillow = cushionData(PILLOW, 'up', w * (pair ? 0.46 : 0.76), pillowHeight, pillowDepth);
  for (const side of pair ? [-1, 1] : [0])
    shape(
      pillow,
      bedding,
      side * w * 0.24,
      mattressTop + pillowHeight / 2,
      head + pillowDepth / 2 + Math.min(0.01, pillowDepth * 0.02),
    );
};
