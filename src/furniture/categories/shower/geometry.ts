import { Color3 } from '@babylonjs/core/Maths/math.color';
import { showerPanelRects } from './panels';
import type { PieceBuilder } from '../geometryContext';

export const shower: PieceBuilder = (c) => {
  const { item, w, d, h, roles, box, material } = c;
  const tray = item.kind === 'shower' ? item.params.tray : 0;
  const glass = material('glass', new Color3(0.72, 0.84, 0.88));
  glass.alpha = 0.32;
  glass.backFaceCulling = false;
  if (tray > 0) box(w, tray, d, 0, tray / 2, 0, roles.pale);
  box(w * 0.12, 0.004, w * 0.12, 0, tray + 0.002, 0, roles.metal);
  const panelBottom = tray > 0 ? Math.min(h - 0.005, tray + 0.001) : 0;
  const panelHeight = h - panelBottom;
  const panelY = panelBottom + panelHeight / 2;
  const rects = showerPanelRects(item);
  const horizontal = rects.filter((rect) => rect.side === 'front' || rect.side === 'back');
  for (const rect of rects) {
    if (rect.side === 'left' || rect.side === 'right') {
      let zMin = rect.z - rect.sizeZ / 2;
      let zMax = rect.z + rect.sizeZ / 2;
      for (const hRect of horizontal) {
        const touchesX =
          hRect.x - hRect.sizeX / 2 < rect.x + rect.sizeX / 2 - 1e-6 &&
          hRect.x + hRect.sizeX / 2 > rect.x - rect.sizeX / 2 + 1e-6;
        if (!touchesX) continue;
        if (hRect.side === 'back') zMin = Math.max(zMin, hRect.z + hRect.sizeZ / 2 + 0.001);
        else zMax = Math.min(zMax, hRect.z - hRect.sizeZ / 2 - 0.001);
      }
      if (zMax - zMin > 1e-4)
        box(rect.sizeX, panelHeight, zMax - zMin, rect.x, panelY, (zMin + zMax) / 2, glass);
    } else {
      box(rect.sizeX, panelHeight, rect.sizeZ, rect.x, panelY, rect.z, glass);
    }
  }
  box(0.04, h * 0.5, 0.04, 0, h * 0.65, -d / 2 + 0.05, roles.metal);
  box(w * 0.22, 0.03, w * 0.22, 0, h * 0.92, -d / 2 + 0.15, roles.metal);
};
