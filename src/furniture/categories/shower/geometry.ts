import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { SHOWER_PANEL_THICKNESS, showerPanelRects, showerSwingPanels } from './panels';
import { showerColumnLayout } from './column';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import type { ShowerFloorFinish } from '../../model';

export const shower: PieceBuilder = (c) => {
  const { item, w, d, h, roles, box, cylinder, material } = c;
  const params = item.kind === 'shower' ? item.params : undefined;
  const finish = params?.floorFinish;
  // Tiles lie at least 4 mm up, clear of the room floor and the 2 mm contact shadow.
  const tray = finish ? Math.max(params!.tray, FLUSH_TILES) : (params?.tray ?? 0);
  const glass = material('glass', new Color3(0.72, 0.84, 0.88));
  glass.alpha = 0.32;
  glass.backFaceCulling = false;
  if (finish) {
    // The tray's sides stay plain, 2 mm under the tiles so they never z-fight; a flush floor has
    // none, as a part is at least 5 mm tall.
    const sides = tray - 0.002;
    if (sides >= 0.005) box(w, sides, d, 0, sides / 2, 0, roles.pale);
    tiledFloor(c, finish, tray);
  } else if (tray > 0) box(w, tray, d, 0, tray / 2, 0, roles.pale);
  box(w * 0.12, 0.005, w * 0.12, 0, tray + 0.0025, 0, roles.metal);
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
  for (const flap of showerSwingPanels(item)) {
    const pivot = new TransformNode(`furniture:${item.id}:swing:${flap.side}`, c.scene);
    pivot.parent = c.root;
    pivot.position.set(flap.hingeX, 0, flap.hingeZ);
    // A 2 mm gap from the hinge, as the fixed panel and the flap never touch.
    const length = Math.max(0.005, flap.length - 0.002);
    const along = 0.002 + length / 2;
    const t = SHOWER_PANEL_THICKNESS;
    const mesh = box(
      flap.dirX ? length : t,
      panelHeight,
      flap.dirZ ? length : t,
      flap.dirX * along,
      panelY,
      flap.dirZ * along,
      glass,
      pivot,
    );
    // Open 90° inward by default, so the visitor walks straight in; E, a click or the trigger shuts it.
    let open = true;
    pivot.rotation.y = flap.openAngle;
    mesh.metadata = {
      ...mesh.metadata,
      toggle: () => {
        open = !open;
        pivot.rotation.y = open ? flap.openAngle : 0;
      },
    };
  }
  const column = showerColumnLayout(item);
  if (column === undefined) {
    box(0.04, h * 0.5, 0.04, 0, h * 0.65, -d / 2 + 0.05, roles.metal);
    box(w * 0.22, 0.03, w * 0.22, 0, h * 0.92, -d / 2 + 0.15, roles.metal);
    return;
  }
  const barBottom = h * 0.4;
  const barTop = Math.max(barBottom + 0.02, column.headCenterY - 0.02);
  box(
    0.04,
    barTop - barBottom,
    0.04,
    column.barX,
    (barBottom + barTop) / 2,
    column.barZ,
    roles.metal,
  );
  if (column.headShape === 'round')
    cylinder(column.headSize, 0.03, column.headX, column.headCenterY, column.headZ, roles.metal);
  else
    box(
      column.headSize,
      0.03,
      column.headSize,
      column.headX,
      column.headCenterY,
      column.headZ,
      roles.metal,
    );
  if (column.handShower) {
    // The hand shower hangs on the slide bar, towards the inside of the shower.
    const nx = Math.sign(column.barX);
    const nz = column.barZ === 0 ? 0 : 1;
    const handY = Math.max(barBottom + 0.15, Math.min(1.15, barTop - 0.15));
    box(0.04, 0.18, 0.04, column.barX + nx * 0.05, handY, column.barZ + nz * 0.05, roles.metal);
  }
};

/** Lowest top of a tiled shower floor, metres above the room floor. */
const FLUSH_TILES = 0.004;

/** The shower floor's tiles, their UVs in metres so the grid keeps its real size. */
function tiledFloor(c: PieceContext, finish: ShowerFloorFinish, top: number) {
  const { item, w, d } = c;
  const floor = CreateGround(`furniture:${item.id}:shower-floor`, { width: w, height: d }, c.scene);
  const positions = floor.getVerticesData(VertexBuffer.PositionKind)!;
  const uvs: number[] = [];
  for (let i = 0; i < positions.length; i += 3) uvs.push(positions[i], positions[i + 2]);
  floor.setVerticesData(VertexBuffer.UVKind, uvs);
  floor.parent = c.root;
  floor.position.y = top;
  floor.material = c.tiles(finish);
  floor.checkCollisions = false;
  floor.receiveShadows = true;
  floor.metadata = { kind: 'furniture', id: item.id };
}
