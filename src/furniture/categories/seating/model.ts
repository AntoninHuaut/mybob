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

export const ottomanModel: CategoryModel = {
  presets: { ottoman: { name: 'Pouf', label: 'Pouf', width: 0.65, depth: 0.65, height: 0.42 } },
};

/** Heights as shares of the whole, and the reach of the armrests along the depth. */
export const OFFICE_CHAIR = {
  seatTop: 0.41,
  armTop: 0.55,
  arms: { back: -0.24, front: 0.12 },
  backWidth: 0.72,
  /** The back stands behind this share of the depth. */
  back: -0.2,
} as const;

export const officeChairModel: CategoryModel = {
  presets: {
    'office-chair': {
      name: 'Fauteuil de bureau',
      label: 'Fauteuil de bureau',
      width: 0.65,
      depth: 0.65,
      height: 1.1,
      color: '#3a3d40',
    },
  },
  // Seat, armrests and back apart: the seat slides under a desk as far as the armrests let it.
  solidVolumes(item) {
    const { width: w, depth: d, height: h } = item;
    const { seatTop, armTop, arms, backWidth, back } = OFFICE_CHAIR;
    const arm = (side: number) => ({
      polygon: localRectangle(
        item,
        side < 0 ? -w / 2 : w * 0.36,
        d * arms.back,
        side < 0 ? -w * 0.36 : w / 2,
        d * arms.front,
      ),
      bottom: h * seatTop,
      top: h * armTop,
    });
    return [
      {
        polygon: localRectangle(item, -w / 2, -d / 2, w / 2, d / 2),
        bottom: 0,
        top: h * seatTop,
      },
      arm(-1),
      arm(1),
      {
        polygon: localRectangle(item, (-w * backWidth) / 2, -d / 2, (w * backWidth) / 2, d * back),
        bottom: h * seatTop,
        top: h,
      },
    ];
  },
};
