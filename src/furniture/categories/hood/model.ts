import type { FurnitureItem } from '../../model';
import { localRectangle } from '../../localFrame';
import type { CategoryModel } from '../categoryModel';

/** The flat canopy, and the duct cover that rises against the wall to the full height. */
export function hoodParts({
  width,
  depth,
  height,
}: Pick<FurnitureItem, 'width' | 'depth' | 'height'>) {
  return {
    canopy: Math.min(0.062, height * 0.4),
    duct: { width: Math.min(0.235, width * 0.5), depth: Math.min(0.22, depth * 0.6) },
  };
}

export const hoodModel: CategoryModel = {
  presets: {
    hood: {
      name: 'Hotte',
      label: 'Hotte',
      width: 0.9,
      depth: 0.5,
      height: 0.7,
      elevation: 1.6,
      color: '#2a2b2c',
    },
  },
  solidVolumes(item) {
    const { width: w, depth: d, height } = item;
    const { canopy, duct } = hoodParts(item);
    return [
      { polygon: localRectangle(item, -w / 2, -d / 2, w / 2, d / 2), bottom: 0, top: canopy },
      {
        polygon: localRectangle(item, -duct.width / 2, -d / 2, duct.width / 2, duct.depth - d / 2),
        bottom: canopy,
        top: height,
      },
    ];
  },
};
