import { Color3 } from '@babylonjs/core/Maths/math.color';
import { showerPanelRects } from './panels';
import { showerColumnLayout } from './column';
import type { PieceBuilder } from '../geometryContext';

export const shower: PieceBuilder = (c) => {
  const { item, w, d, h, roles, box, cylinder, material } = c;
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
  const column = showerColumnLayout(item);
  const settings = item.kind === 'shower' ? item.params.column : undefined;
  if (column === undefined || settings === undefined) {
    box(0.04, h * 0.5, 0.04, 0, h * 0.65, -d / 2 + 0.05, roles.metal);
    box(w * 0.22, 0.03, w * 0.22, 0, h * 0.92, -d / 2 + 0.15, roles.metal);
    return;
  }
  const { headShape, height, handShower, side } = settings;
  const barBottom = h * 0.4;
  const barTop = Math.max(barBottom + 0.02, height - 0.02);
  box(
    0.04,
    barTop - barBottom,
    0.04,
    column.barX,
    (barBottom + barTop) / 2,
    column.barZ,
    roles.metal,
  );
  if (headShape === 'round')
    cylinder(column.headSize, 0.03, column.headX, height, column.headZ, roles.metal);
  else box(column.headSize, 0.03, column.headSize, column.headX, height, column.headZ, roles.metal);
  if (handShower) {
    // The hand shower hangs on the slide bar, towards the inside of the shower.
    const nx = side === 'left' ? 1 : side === 'right' ? -1 : 0;
    const nz = side === 'back' ? 1 : 0;
    const handY = Math.max(barBottom + 0.15, Math.min(1.15, barTop - 0.15));
    box(0.04, 0.18, 0.04, column.barX + nx * 0.05, handY, column.barZ + nz * 0.05, roles.metal);
  }
};
