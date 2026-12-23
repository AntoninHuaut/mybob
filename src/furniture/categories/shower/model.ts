import type {
  ShowerColumn,
  ShowerFloorFinish,
  ShowerPanelSide,
  ShowerParams,
  ShowerPanelSpan,
} from '../../model';
import { PAINT_COLOR } from '../../../model/paint';
import { TILE_SURFACES } from '../../../model/schema';
import { footprint, localRectangle } from '../../localFrame';
import { fail, finite, record } from '../../validation';
import {
  anyParamsCodec,
  type CategoryModel,
  type ParamsCodec,
  type SolidVolume,
} from '../categoryModel';
import { showerColumnLayout } from './column';
import { SHOWER_PANEL_THICKNESS, showerPanelRects, showerSwingPanels } from './panels';

/** Default tray height of a shower, in metres. */
export const DEFAULT_SHOWER_TRAY = 0.06;
/** Sides closed by glass on a shower whose panels are not stated. */
export const DEFAULT_SHOWER_PANELS: readonly ShowerPanelSide[] = ['left'];
export const SHOWER_SPAN_LIMITS = { min: 0.05, max: 20 };
export const SHOWER_PANEL_SIDES: ShowerPanelSide[] = ['left', 'right', 'front', 'back'];
export const SHOWER_HEAD_SHAPES = ['round', 'square'] as const;
export const SHOWER_COLUMN_SIDES = ['back', 'left', 'right'] as const;
export const SHOWER_HEAD_LIMITS = { min: 0.05, max: 0.6 };
export const SHOWER_SWING_LIMITS = { min: 0.1, max: 1.2 };
export const SHOWER_TILE_LIMITS = { min: 0.02, max: 3 };

/** Column of a shower whose settings are not stated: today's fixed square head. */
export const defaultShowerColumn = (width: number, height: number): ShowerColumn => ({
  headShape: 'square',
  headSize: Math.round(width * 220) / 1000,
  height: Math.round(height * 920) / 1000,
  handShower: false,
  side: 'back',
});

const showerCodec: ParamsCodec<ShowerParams> = {
  pack(writer, { tray, panels, panelSpans, column, floorFinish }) {
    writer.mm(tray);
    writer.u(panels.length);
    for (const side of panels) writer.oneOf(SHOWER_PANEL_SIDES, side);
    const spans = SHOWER_PANEL_SIDES.flatMap((side) =>
      panelSpans?.[side] ? [[side, panelSpans[side]] as const] : [],
    );
    writer.u(spans.length);
    for (const [side, span] of spans) {
      writer.oneOf(SHOWER_PANEL_SIDES, side);
      writer.mm(span.length);
      writer.b(span.from === 'right');
    }
    writer.b(column !== undefined);
    if (column) {
      writer.oneOf(SHOWER_HEAD_SHAPES, column.headShape);
      writer.mm(column.headSize);
      writer.mm(column.height);
      writer.b(column.handShower);
      writer.oneOf(SHOWER_COLUMN_SIDES, column.side);
    }
    writer.b(floorFinish !== undefined);
    if (floorFinish) {
      writer.color(floorFinish.color);
      writer.mm(floorFinish.length);
      writer.mm(floorFinish.width);
      writer.optOneOf(TILE_SURFACES, floorFinish.surface);
      writer.b(floorFinish.groutColor !== undefined);
      if (floorFinish.groutColor) writer.color(floorFinish.groutColor);
    }
    const swings = spans.filter(([, span]) => span.swing !== undefined);
    writer.u(swings.length);
    for (const [side, span] of swings) {
      writer.oneOf(SHOWER_PANEL_SIDES, side);
      writer.mm(span.swing!);
    }
  },
  unpack(reader) {
    const tray = reader.mm();
    const panels = Array.from({ length: reader.count(4) }, () => reader.oneOf(SHOWER_PANEL_SIDES));
    const params: ShowerParams = { tray, panels };
    const spanCount = reader.count(4);
    if (spanCount > 0) params.panelSpans = {};
    for (let n = 0; n < spanCount; n++) {
      const side = reader.oneOf(SHOWER_PANEL_SIDES);
      const span: ShowerPanelSpan = { length: reader.mm() };
      if (reader.b()) span.from = 'right';
      params.panelSpans![side] = span;
    }
    if (reader.b()) {
      params.column = {
        headShape: reader.oneOf(SHOWER_HEAD_SHAPES),
        headSize: reader.mm(),
        height: reader.mm(),
        handShower: reader.b(),
        side: reader.oneOf(SHOWER_COLUMN_SIDES),
      };
    }
    if (reader.b()) {
      const floorFinish: ShowerFloorFinish = {
        color: reader.color(),
        length: reader.mm(),
        width: reader.mm(),
      };
      const surface = reader.optOneOf(TILE_SURFACES);
      if (surface) floorFinish.surface = surface;
      if (reader.b()) floorFinish.groutColor = reader.color();
      params.floorFinish = floorFinish;
    }
    const swingCount = reader.count(4);
    for (let n = 0; n < swingCount; n++) {
      const span = params.panelSpans?.[reader.oneOf(SHOWER_PANEL_SIDES)];
      const swing = reader.mm();
      if (span) span.swing = swing;
    }
    return params;
  },
};

export const showerModel: CategoryModel = {
  floorFinish(item) {
    const tiles = item.kind === 'shower' && item.params?.floorFinish;
    return tiles ? { ...tiles, pattern: 'tiles' } : undefined;
  },
  codec: anyParamsCodec(showerCodec),
  presets: {
    shower: { name: 'Douche', label: 'Douche', width: 0.9, depth: 0.9, height: 2 },
  },
  validate(item) {
    if (item.kind !== 'shower') return;
    if (item.params === undefined) fail('Les paramètres de la douche sont manquants.');
    const { tray, panels, panelSpans, column, floorFinish } = item.params;
    if (!finite(tray) || tray < 0 || tray > 0.4 || tray >= item.height)
      fail('La hauteur du bac doit rester sous la hauteur de la douche, entre 0 et 40 cm.');
    if (
      !Array.isArray(panels) ||
      panels.length > SHOWER_PANEL_SIDES.length ||
      !panels.every((side) => SHOWER_PANEL_SIDES.includes(side)) ||
      new Set(panels).size !== panels.length
    )
      fail('Les parois de la douche sont invalides.');
    if (panelSpans !== undefined) {
      if (
        !record(panelSpans) ||
        !Object.entries(panelSpans).every(
          ([side, span]) =>
            SHOWER_PANEL_SIDES.includes(side as ShowerPanelSide) &&
            panels.includes(side as ShowerPanelSide) &&
            record(span) &&
            finite(span.length) &&
            span.length >= SHOWER_SPAN_LIMITS.min &&
            span.length <= SHOWER_SPAN_LIMITS.max &&
            (span.from === undefined ||
              (span.from === 'right' && (side === 'front' || side === 'back'))),
        )
      )
        fail('La longueur d’une paroi de douche est invalide.');
      if (
        !Object.values(panelSpans).every(
          (span) =>
            span?.swing === undefined ||
            (finite(span.swing) &&
              span.swing >= SHOWER_SWING_LIMITS.min &&
              span.swing <= SHOWER_SWING_LIMITS.max),
        )
      )
        fail('Le volet battant d’une paroi de douche doit mesurer entre 10 et 120 cm.');
    }
    if (floorFinish !== undefined) {
      const size = (value: unknown) =>
        finite(value) && value >= SHOWER_TILE_LIMITS.min && value <= SHOWER_TILE_LIMITS.max;
      if (
        !record(floorFinish) ||
        typeof floorFinish.color !== 'string' ||
        !PAINT_COLOR.test(floorFinish.color) ||
        !size(floorFinish.length) ||
        !size(floorFinish.width) ||
        (floorFinish.surface !== undefined && !TILE_SURFACES.includes(floorFinish.surface)) ||
        (floorFinish.groutColor !== undefined &&
          (typeof floorFinish.groutColor !== 'string' || !PAINT_COLOR.test(floorFinish.groutColor)))
      )
        fail('Le carrelage du sol de la douche est invalide (carreaux de 2 à 300 cm).');
    }
    if (column !== undefined) {
      if (
        !record(column) ||
        !SHOWER_HEAD_SHAPES.includes(column.headShape) ||
        !SHOWER_COLUMN_SIDES.includes(column.side) ||
        !finite(column.headSize) ||
        column.headSize < SHOWER_HEAD_LIMITS.min ||
        column.headSize > SHOWER_HEAD_LIMITS.max ||
        !finite(column.height) ||
        column.height <= tray ||
        column.height > item.height ||
        typeof column.handShower !== 'boolean'
      )
        fail('La colonne de douche est invalide.');
    }
  },
  // Open air above the tray: only the tray, the glass panels and the shower column block a window.
  windowVolumes(item) {
    const { depth: d, height: h } = item;
    const tray = item.kind === 'shower' ? item.params.tray : 0;
    const rect = (x: number, z: number, sizeX: number, sizeZ: number) =>
      localRectangle(item, x - sizeX / 2, z - sizeZ / 2, x + sizeX / 2, z + sizeZ / 2);
    const volumes: SolidVolume[] = [{ polygon: footprint(item), bottom: 0, top: tray }];
    for (const p of showerPanelRects(item))
      volumes.push({ polygon: rect(p.x, p.z, p.sizeX, p.sizeZ), bottom: tray, top: h });
    // A flap swings back into line with its panel, so it is counted closed.
    for (const f of showerSwingPanels(item)) {
      const t = SHOWER_PANEL_THICKNESS;
      const [cx, cz] = [f.hingeX + (f.dirX * f.length) / 2, f.hingeZ + (f.dirZ * f.length) / 2];
      volumes.push({
        polygon: rect(cx, cz, f.dirX ? f.length : t, f.dirZ ? f.length : t),
        bottom: tray,
        top: h,
      });
    }
    const column = showerColumnLayout(item);
    if (column) {
      volumes.push({
        polygon: rect(column.barX, column.barZ, 0.04, 0.04),
        bottom: h * 0.4,
        top: column.headCenterY,
      });
      volumes.push({
        polygon: rect(column.headX, column.headZ, column.headSize, column.headSize),
        bottom: column.headCenterY - 0.02,
        top: column.headCenterY + 0.02,
      });
    } else {
      volumes.push({
        polygon: rect(0, -d / 2 + 0.05, 0.04, 0.04),
        bottom: h * 0.4,
        top: h * 0.95,
      });
    }
    return volumes.filter((v) => v.top > v.bottom);
  },
  complete(item, input) {
    if (item.kind !== 'shower') return;
    const { tray, panels, panelSpans, column, floorFinish } = input.params ?? {};
    item.params = {
      tray: tray ?? DEFAULT_SHOWER_TRAY,
      panels: panels ?? [...DEFAULT_SHOWER_PANELS],
    };
    if (panelSpans && Object.keys(panelSpans).length) item.params.panelSpans = panelSpans;
    if (column) item.params.column = column;
    if (floorFinish) item.params.floorFinish = floorFinish;
  },
};
