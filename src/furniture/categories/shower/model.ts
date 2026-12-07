import type { ShowerPanelSide } from '../../model';
import { fail, finite, record } from '../../validation';
import type { CategoryModel } from '../categoryModel';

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
  complete(item, input) {
    item.showerTray = input.showerTray ?? 0.06;
    item.showerPanels = input.showerPanels ?? ['left'];
    if (input.showerPanelSpans && Object.keys(input.showerPanelSpans).length)
      item.showerPanelSpans = input.showerPanelSpans;
  },
};
