import type { ShowerPanelSide, ShowerParams, ShowerPanelSpan } from '../../model';
import { footprint, localRectangle } from '../../localFrame';
import { fail, finite, record } from '../../validation';
import {
  anyParamsCodec,
  type CategoryModel,
  type ParamsCodec,
  type SolidVolume,
} from '../categoryModel';
import { showerPanelRects } from './panels';

/** Default tray height of a shower, in metres. */
export const DEFAULT_SHOWER_TRAY = 0.06;
/** Sides closed by glass on a shower whose panels are not stated. */
export const DEFAULT_SHOWER_PANELS: readonly ShowerPanelSide[] = ['left'];
export const SHOWER_SPAN_LIMITS = { min: 0.05, max: 20 };
export const SHOWER_PANEL_SIDES: ShowerPanelSide[] = ['left', 'right', 'front', 'back'];

const showerCodec: ParamsCodec<ShowerParams> = {
  pack(writer, { tray, panels, panelSpans }) {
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
    return params;
  },
};

export const showerModel: CategoryModel = {
  codec: anyParamsCodec(showerCodec),
  presets: {
    shower: { name: 'Douche', label: 'Douche', width: 0.9, depth: 0.9, height: 2 },
  },
  validate(item) {
    if (item.kind !== 'shower') return;
    if (item.params === undefined) fail('Les paramètres de la douche sont manquants.');
    const { tray, panels, panelSpans } = item.params;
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
    volumes.push({ polygon: rect(0, -d / 2 + 0.05, 0.04, 0.04), bottom: h * 0.4, top: h * 0.95 });
    return volumes.filter((v) => v.top > v.bottom);
  },
  complete(item, input) {
    if (item.kind !== 'shower') return;
    const { tray, panels, panelSpans } = input.params ?? {};
    item.params = {
      tray: tray ?? DEFAULT_SHOWER_TRAY,
      panels: panels ?? [...DEFAULT_SHOWER_PANELS],
    };
    if (panelSpans && Object.keys(panelSpans).length) item.params.panelSpans = panelSpans;
  },
};
