import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { SHOWER_PANEL_THICKNESS, showerPanelRects, showerSwingPanels } from './panels';
import {
  defaultShowerColumn,
  SHOWER_BAR,
  showerColumnLayout,
  type ShowerColumnLayout,
} from './column';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import {
  closingRing,
  latheData,
  loftData,
  ringAt,
  superellipse,
  tubeData,
  type Point3,
} from '../shapes';
import type { PieceBuilder, PieceContext } from '../geometryContext';
import type { ShowerFloorFinish } from '../../model';

export const shower: PieceBuilder = (c) => {
  const { item, w, d, h, roles, box, material } = c;
  const params = item.kind === 'shower' ? item.params : undefined;
  const finish = params?.floorFinish;
  // Tiles lie at least 4 mm up, clear of the room floor and the 2 mm contact shadow.
  const tray = finish ? Math.max(params!.tray, FLUSH_TILES) : (params?.tray ?? 0);
  const glass = material('glass', new Color3(0.72, 0.84, 0.88));
  glass.alpha = 0.32;
  glass.backFaceCulling = false;
  // Kept out of the prepass: the occlusion then shades what is seen through the screen.
  glass.disableDepthWrite = true;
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
  if (item.kind === 'shower') {
    const params = { ...item.params, column: item.params.column ?? defaultShowerColumn(w, h) };
    showerSystem(c, showerColumnLayout({ ...item, params })!);
  }
};

/** Exposed bar, arm and rain head; a hand shower brings its thermostat, slider and hose. */
function showerSystem(c: PieceContext, column: ShowerColumnLayout) {
  const { item, w, d, h, roles, shape } = c;
  const chrome = roles.chrome;
  // Drawn against a wall at z = 0, facing +Z, then turned to the column's side.
  const wall = new TransformNode(`furniture:${item.id}:column`, c.scene);
  wall.parent = c.root;
  const side = column.side === 'left' ? -1 : column.side === 'right' ? 1 : 0;
  wall.position.set((side * w) / 2, 0, side ? 0 : -d / 2);
  wall.rotation.y = (-side * Math.PI) / 2;
  const reach = side ? w / 2 - Math.abs(column.headX) : column.headZ + d / 2;
  const put = (data: VertexData, x = 0, y = 0, z = 0, mat = chrome) =>
    shape(data, mat, x, y, z, wall);
  const headY = column.headCenterY;
  const bar = SHOWER_BAR;
  const pipe = 0.011;
  const rosette = (radius: number, x: number, y: number) => {
    const disc = [
      [radius, 0.001],
      [radius, 0.014],
      [radius * 0.85, 0.018],
      [0, 0.018],
    ] as const;
    put(latheData(disc, 24, [1]), x, y);
    put(
      tubeData(
        [
          [x, y, 0.01],
          [x, y, bar],
        ],
        pipe * 0.9,
        10,
      ),
    );
  };
  const top = Math.max(headY + 0.045, Math.min(h - pipe, headY + 0.106));
  const bottom = Math.max(h * 0.4, headY - 1);
  const bend = Math.min(0.05, top - headY - 0.03, (reach - bar) / 2);
  const corner = (z: number, turn: 1 | -1) =>
    [0, 1, 2, 3, 4].map((i): Point3 => {
      const angle = ((turn > 0 ? i : 4 - i) / 4) * (Math.PI / 2);
      return [0, top - bend + bend * Math.sin(angle), z + turn * bend * (1 - Math.cos(angle))];
    });
  const riser: Point3[] = [
    [0, bottom, bar],
    ...corner(bar, 1),
    ...corner(reach, -1),
    [0, headY + 0.02, reach],
  ];
  put(tubeData(riser, pipe, 12));
  rosette(0.03, 0, Math.min(headY, top - bend));
  const radius = column.headSize / 2;
  const outline = (r: number, y: number) =>
    ringAt(superellipse(r, r, column.headShape === 'round' ? 2 : 14, 40), y);
  const under = outline(radius * 0.94, -0.01);
  const neck = outline(radius * 0.1, 0.04);
  put(
    loftData(
      [
        closingRing(under),
        under,
        outline(radius, 0),
        outline(radius * 0.9, 0.007),
        outline(radius * 0.45, 0.016),
        outline(radius * 0.16, 0.025),
        neck,
        closingRing(neck),
      ],
      [1, 6],
    ),
    0,
    headY,
    reach,
  );
  if (!column.handShower) return;
  // Thermostat: a horizontal body on two rosettes, a handle at each end.
  const across = (from: number, to: number, r: number) =>
    put(
      tubeData(
        [
          [from, bottom, bar],
          [to, bottom, bar],
        ],
        r,
        20,
      ),
    );
  for (const x of [-0.075, 0.075]) rosette(0.035, x, bottom);
  across(-0.1, 0.1, 0.02);
  for (const x of [-1, 1]) across(x * 0.103, x * 0.156, 0.022);
  const slider = Math.max(bottom + 0.15, headY - 0.47);
  put(
    tubeData(
      [
        [-0.03, slider, bar],
        [0.035, slider, bar],
      ],
      0.015,
      12,
    ),
  );
  // The hand shower leans out of its holder; its spray face is a tilted disc.
  const grip: Point3 = [0.028, slider - 0.02, bar + 0.035];
  const throat: Point3 = [0.028, slider + 0.17, bar + 0.055];
  put(tubeData([grip, throat, [0.028, slider + 0.2, bar + 0.07]], 0.012, 12));
  const spray = [
    [0.02, -0.022],
    [0.048, -0.012],
    [0.055, 0],
    [0.05, 0.004],
    [0, 0.004],
  ] as const;
  const face = put(latheData([[0, -0.022], ...spray], 28), 0.028, slider + 0.225, bar + 0.085);
  face.rotation.x = 0.45;
  const loop = Math.max(0.12, bottom - 0.5);
  const hose: Point3[] = [
    [0, bottom - 0.015, bar],
    [-0.01, bottom - 0.15, bar + 0.01],
    [-0.035, loop + 0.12, bar + 0.02],
    [-0.025, loop + 0.03, bar + 0.025],
    [0.02, loop, bar + 0.03],
    [0.065, loop + 0.03, bar + 0.035],
    [0.08, loop + 0.13, bar + 0.035],
    [0.045, bottom, bar + 0.04],
    grip,
  ];
  put(tubeData(hose, 0.007, 8), 0, 0, 0, c.material('hose', new Color3(0.62, 0.64, 0.65)));
}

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
