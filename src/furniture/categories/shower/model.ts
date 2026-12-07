import type { ShowerPanelSide } from '../../model';
import { footprint, localRectangle } from '../../localFrame';
import { fail, finite, record } from '../../validation';
import type { CategoryModel, SolidVolume } from '../categoryModel';
import { showerPanelRects } from './panels';

export const SHOWER_SPAN_LIMITS = { min: 0.05, max: 20 };
export const SHOWER_PANEL_SIDES: ShowerPanelSide[] = ['left', 'right', 'front', 'back'];

export const showerModel: CategoryModel = {
  fields: ['showerTray', 'showerPanels', 'showerPanelSpans'],
  presets: {
    shower: { name: 'Douche', label: 'Douche', width: 0.9, depth: 0.9, height: 2 },
  },
  validate(item, owner) {
    if (item.showerTray !== undefined) {
      if (
        !owner ||
        !finite(item.showerTray) ||
        item.showerTray < 0 ||
        item.showerTray > 0.4 ||
        item.showerTray >= item.height
      )
        fail('La hauteur du bac doit rester sous la hauteur de la douche, entre 0 et 40 cm.');
    }
    if (item.showerPanels !== undefined) {
      if (
        !owner ||
        !Array.isArray(item.showerPanels) ||
        item.showerPanels.length > SHOWER_PANEL_SIDES.length ||
        !item.showerPanels.every((side) => SHOWER_PANEL_SIDES.includes(side)) ||
        new Set(item.showerPanels).size !== item.showerPanels.length
      )
        fail('Les parois de la douche sont invalides.');
    }
    if (item.showerPanelSpans !== undefined) {
      const spans = item.showerPanelSpans;
      if (
        !owner ||
        !record(spans) ||
        !Object.entries(spans).every(
          ([side, span]) =>
            SHOWER_PANEL_SIDES.includes(side as ShowerPanelSide) &&
            (item.showerPanels ?? ['left']).includes(side as ShowerPanelSide) &&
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
    const tray = item.showerTray ?? 0.06;
    const rect = (x: number, z: number, sizeX: number, sizeZ: number) =>
      localRectangle(item, x - sizeX / 2, z - sizeZ / 2, x + sizeX / 2, z + sizeZ / 2);
    const volumes: SolidVolume[] = [{ polygon: footprint(item), bottom: 0, top: tray }];
    for (const p of showerPanelRects(item))
      volumes.push({ polygon: rect(p.x, p.z, p.sizeX, p.sizeZ), bottom: tray, top: h });
    volumes.push({ polygon: rect(0, -d / 2 + 0.05, 0.04, 0.04), bottom: h * 0.4, top: h * 0.95 });
    return volumes.filter((v) => v.top > v.bottom);
  },
  complete(item, input) {
    item.showerTray = input.showerTray ?? 0.06;
    item.showerPanels = input.showerPanels ?? ['left'];
    if (input.showerPanelSpans && Object.keys(input.showerPanelSpans).length)
      item.showerPanelSpans = input.showerPanelSpans;
  },
};
