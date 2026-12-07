import { localRectangle } from '../../localFrame';
import type { FurnitureItem } from '../../model';
import type { CategoryModel, SolidVolume } from '../categoryModel';

/** Seat block plus a backrest band, so a table top over the seat is not an overlap. */
const seatAndBack = (item: FurnitureItem, seatTop: number, backWidth: number): SolidVolume[] => {
  const { width: w, depth: d, height: h } = item;
  return [
    { polygon: localRectangle(item, -w / 2, -d / 2, w / 2, d / 2), bottom: 0, top: seatTop },
    {
      polygon: localRectangle(item, -backWidth / 2, -d / 2, backWidth / 2, -d * 0.4),
      bottom: seatTop,
      top: h,
    },
  ];
};

export const chairModel: CategoryModel = {
  presets: { chair: { name: 'Chaise', label: 'Chaise', width: 0.45, depth: 0.5, height: 0.85 } },
  solidVolumes: (item) => seatAndBack(item, item.height * 0.53, item.width),
};

export const stoolModel: CategoryModel = {
  presets: {
    stool: { name: 'Tabouret haut', label: 'Tabouret haut', width: 0.45, depth: 0.45, height: 1 },
  },
  solidVolumes: (item) => seatAndBack(item, item.height * 0.71, item.width * 0.9),
};

export const bedModel: CategoryModel = {
  presets: { bed: { name: 'Lit', label: 'Lit', width: 1.6, depth: 2, height: 0.55 } },
};

export const ottomanModel: CategoryModel = {
  presets: { ottoman: { name: 'Pouf', label: 'Pouf', width: 0.65, depth: 0.65, height: 0.42 } },
};
